// The matching and coaching rules. No page code here, so it can be tested on its own
// and reused when the real iPhone app is built.

export const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const speed = pace => 1000 / pace; // pace is seconds per km, speed is metres per second

// Steps per minute expected at a pace. A straight line through the runner's own easy pace.
export function cadenceAt(pace, m) {
  return clamp(m.easyCadence + m.slope * (speed(pace) - speed(m.easyPace)), 110, 205);
}

// A song fits when its beat, or twice its beat, lands on the step rate.
export function matchTempo(bpm, target) {
  return [1, 2]
    .map(k => ({ k, err: Math.abs(bpm * k - target) / target }))
    .sort((a, b) => a.err - b.err)[0];
}

export const LEVEL_DROP = 0.04;
export const MAX_LEVEL = 4;

const KINDS = {
  warm: { name: 'Warm up', pace: 1.1, cap: 0.76, energy: 2 },
  easy: { name: 'Easy', pace: 1, cap: 0.78, energy: 3 },
  tempo: { name: 'Steady hard', pace: 0.87, cap: 0.9, energy: 4 },
  fast: { name: 'Fast', pace: 0.8, cap: 0.95, energy: 5 },
  jog: { name: 'Jog', pace: 1.2, cap: 0.86, energy: 2 },
  cool: { name: 'Cool down', pace: 1.18, cap: 0.8, energy: 1 },
};
export const kinds = KINDS;

export function step(kind, min, easyPace) {
  return { kind, sec: Math.round(min * 60), pace: Math.round(easyPace * KINDS[kind].pace) };
}

export function presets(easyPace) {
  const s = (k, m) => step(k, m, easyPace);
  return {
    easy: { name: 'Easy run', steps: [s('warm', 5), s('easy', 20), s('cool', 5)] },
    intervals: {
      name: 'Intervals',
      steps: [s('warm', 8), ...Array.from({ length: 5 }, () => [s('fast', 3), s('jog', 2)]).flat(), s('cool', 5)],
    },
    tempo: { name: 'Tempo run', steps: [s('warm', 8), s('tempo', 20), s('cool', 6)] },
    long: { name: 'Long run', steps: [s('warm', 5), s('easy', 50), s('cool', 5)] },
  };
}

export const totalSec = steps => steps.reduce((a, s) => a + s.sec, 0);

export function stepAt(steps, t) {
  let start = 0;
  for (let i = 0; i < steps.length; i++) {
    if (t < start + steps[i].sec) return { i, start, end: start + steps[i].sec, step: steps[i] };
    start += steps[i].sec;
  }
  return null;
}

const noise = (id, seed) => {
  let h = seed * 2654435761;
  for (const c of String(id)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return ((h >>> 0) % 1000) / 1000;
};

// Fill the workout from `from` to the end. `level` is how far the coach has eased the
// current step down (0 = as planned).
export function buildPlaylist(steps, songs, model, opts = {}) {
  const { from = 0, level = 0, seed = 1, cut = true, tolerance = 0.03, avoid = [], played = [] } = opts;
  const pool = songs.filter(s => !avoid.includes(s.id));
  const total = totalSec(steps);
  if (!pool.length || from >= total) return [];
  const first = stepAt(steps, from).i;
  const targetOf = i => cadenceAt(steps[i].pace, model) * (i === first ? 1 - LEVEL_DROP * level : 1);
  const uses = {};
  played.forEach(id => (uses[id] = (uses[id] || 0) + 1));
  let last = played.at(-1);
  const out = [];
  let t = from;
  while (t < total && out.length < 500) {
    const here = stepAt(steps, t);
    const target = targetOf(here.i);
    const energy = level && here.i === first ? 1 : KINDS[steps[here.i].kind].energy;
    // Play on through a step change unless the step rate really moves.
    let stop = total;
    if (cut) {
      let end = here.end;
      for (let i = here.i + 1; i < steps.length; i++) {
        if (Math.abs(targetOf(i) - target) > 4) { stop = end; break; }
        end += steps[i].sec;
      }
    }
    let best = null;
    for (const song of pool) {
      if (song.id === last && pool.length > 1) continue;
      const sec = Math.min(song.sec, stop - t);
      const m = matchTempo(song.bpm, target);
      const gap = stop - t - sec;
      const cost = m.err * 100 * 1.5 + Math.abs(song.energy - energy) * 1.2 + (uses[song.id] || 0) * 5
        + (gap > 0 && gap < 45 ? 3 : 0) + noise(song.id, seed) * 1.5;
      if (!best || cost < best.cost) best = { cost, song, sec, m };
    }
    out.push({ song: best.song, start: t, sec: best.sec, target, times: best.m.k, err: best.m.err, fits: best.m.err <= tolerance });
    uses[best.song.id] = (uses[best.song.id] || 0) + 1;
    last = best.song.id;
    t += best.sec;
  }
  return out;
}

// Heart-rate coach. Call once per second. It waits out normal wobble before acting:
// 20 s over the limit eases the music down a notch, 45 s safely under brings it back.
export const newCoach = () => ({ level: 0, over: 0, under: 0, since: 999, step: -1, event: null });

export function coachTick(c, { hr, cap, stepIndex, stepTime }) {
  const n = { ...c, event: null, since: c.since + 1 };
  if (stepIndex !== c.step) return { ...newCoach(), step: stepIndex };
  if (stepTime < 60 || !hr) return n; // let the heart catch up with a new step
  n.over = hr > cap ? c.over + 1 : 0;
  n.under = hr < cap * 0.96 ? c.under + 1 : 0;
  if (n.over >= 20 && n.since >= 45 && n.level < MAX_LEVEL) return { ...n, level: n.level + 1, over: 0, since: 0, event: 'ease' };
  if (n.under >= 45 && n.since >= 90 && n.level > 0) return { ...n, level: n.level - 1, under: 0, since: 0, event: 'lift' };
  return n;
}

// Pretend runner, for trying the app without a watch. `effort` 0.15 = 15% too fast.
export function simulate(prev, { pace, model, effort, level, maxHr, t }) {
  const easy = speed(model.easyPace);
  const v = speed(pace) * (1 + effort) * (1 - 0.06 * level);
  const speedNow = prev.speed + (v - prev.speed) / 12;
  const goal = maxHr * clamp(0.74 + 0.42 * (speedNow / easy - 1) + Math.min(0.02, t / 120000), 0.45, 0.99);
  const hr = prev.hr + (goal - prev.hr) / 40;
  return { speed: speedNow, hr, dist: prev.dist + speedNow };
}

// Read a TCX file, the format Garmin Connect exports.
export function parseTcx(xml) {
  const tag = (s, n) => s.match(new RegExp(`<(?:\\w+:)?${n}[^>]*>\\s*([^<]+?)\\s*</`))?.[1];
  const raw = [...xml.matchAll(/<Trackpoint[^>]*>([\s\S]*?)<\/Trackpoint>/g)].map(([, p]) => ({
    at: Date.parse(tag(p, 'Time')),
    dist: parseFloat(tag(p, 'DistanceMeters')),
    hr: parseFloat(p.match(/<HeartRateBpm[^>]*>[\s\S]*?<Value>\s*(\d+)/)?.[1]),
    cad: 2 * parseFloat(tag(p, 'RunCadence') ?? tag(p, 'Cadence')), // Garmin counts one foot
  })).filter(p => Number.isFinite(p.at));
  if (raw.length < 2) throw new Error('No recorded points in this file.');
  const t0 = raw[0].at;
  const samples = [];
  let dist = 0, mark = null;
  for (const p of raw) {
    const t = Math.round((p.at - t0) / 1000);
    if (Number.isFinite(p.dist)) dist = Math.max(dist, p.dist);
    if (mark && t - mark.t < 10) continue;
    const pace = mark && dist > mark.dist ? (t - mark.t) / ((dist - mark.dist) / 1000) : null;
    samples.push({ t, hr: p.hr || null, cad: p.cad || null, pace, dist });
    mark = { t, dist };
  }
  const sec = Math.round((raw.at(-1).at - t0) / 1000);
  return { date: t0, sec, dist, samples };
}

const median = a => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];

// Learn the runner's own pace-to-step-rate line from a recorded run.
export function tune(samples, model) {
  const p = samples.filter(s => s.pace > 150 && s.pace < 600 && s.cad > 130 && s.cad < 215);
  if (p.length < 20) return null;
  const v = p.map(s => speed(s.pace)), mv = v.reduce((a, b) => a + b) / v.length;
  const mc = p.reduce((a, s) => a + s.cad, 0) / p.length;
  const sxx = v.reduce((a, x) => a + (x - mv) ** 2, 0);
  const sxy = v.reduce((a, x, i) => a + (x - mv) * (p[i].cad - mc), 0);
  const spread = Math.sqrt(sxx / v.length);
  return {
    easyPace: Math.round(median(p.map(s => s.pace))),
    easyCadence: Math.round(median(p.map(s => s.cad))),
    slope: spread > 0.25 ? clamp(sxy / sxx, 2, 20) : model.slope, // one steady run can't show a slope
  };
}

export const average = a => { const b = a.filter(Number.isFinite); return b.length ? b.reduce((x, y) => x + y, 0) / b.length : null; };

// Share of time in each fifth-of-effort zone, by percent of max heart rate.
export function zones(samples, maxHr) {
  const z = [0, 0, 0, 0, 0];
  samples.forEach(s => { if (s.hr) z[clamp(Math.floor((s.hr / maxHr - 0.5) * 10), 0, 4)]++; });
  const n = z.reduce((a, b) => a + b, 0);
  return n ? z.map(x => x / n) : null;
}

export function tapTempo(times) {
  if (times.length < 4) return null;
  const gaps = times.slice(1).map((t, i) => t - times[i]);
  return Math.round(60000 / median(gaps));
}
