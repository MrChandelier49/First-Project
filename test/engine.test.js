import test from 'node:test';
import assert from 'node:assert/strict';
import * as e from '../js/engine.js';
import { songs } from '../js/data.js';

const model = { easyPace: 354, easyCadence: 164, slope: 7 };

test('faster pace means a higher step rate', () => {
  assert.equal(Math.round(e.cadenceAt(354, model)), 164);
  assert.ok(e.cadenceAt(280, model) > 166);
});

test('a song at half the step rate counts as a match', () => {
  assert.deepEqual(e.matchTempo(82, 164), { k: 2, err: 0 });
  assert.equal(e.matchTempo(164, 164).k, 1);
});

for (const [id, w] of Object.entries(e.presets(354))) {
  test(`${id}: playlist covers the whole workout, in time, without back-to-back repeats`, () => {
    const pl = e.buildPlaylist(w.steps, songs, model);
    let t = 0;
    pl.forEach((p, i) => {
      assert.equal(p.start, t); assert.ok(p.sec > 0 && p.sec <= p.song.sec);
      if (i) assert.notEqual(p.song.id, pl[i - 1].song.id);
      t += p.sec;
    });
    assert.equal(t, e.totalSec(w.steps));
    assert.ok(pl.every(p => p.fits), 'sample library should fit every step');
  });
}

test('intervals: songs change when the step rate changes', () => {
  const { steps } = e.presets(354).intervals;
  const starts = new Set(e.buildPlaylist(steps, songs, model).map(p => p.start));
  let t = 0;
  for (const s of steps.slice(0, -2)) { t += s.sec; assert.ok(starts.has(t), `no change at ${t}`); }
});

test('banned songs stay out, and an empty library gives an empty playlist', () => {
  const { steps } = e.presets(354).easy;
  const id = e.buildPlaylist(steps, songs, model)[0].song.id;
  assert.ok(!e.buildPlaylist(steps, songs, model, { avoid: [id] }).some(p => p.song.id === id));
  assert.deepEqual(e.buildPlaylist(steps, [], model), []);
});

const run = (c, n, hr, stepTime = 100) => {
  const ev = [];
  for (let i = 0; i < n; i++) { c = e.coachTick(c, { hr, cap: 155, stepIndex: 0, stepTime }); if (c.event) ev.push(c.event); }
  return [c, ev];
};

test('coach eases after 20 s over the limit, not before, and never in the first minute', () => {
  let c = e.coachTick(e.newCoach(), { hr: 170, cap: 155, stepIndex: 0, stepTime: 0 });
  assert.deepEqual(run(c, 60, 170, 30)[1], []);
  assert.deepEqual(run(c, 19, 170)[1], []);
  assert.deepEqual(run(c, 20, 170)[1], ['ease']);
  assert.equal(run(c, 2000, 170)[0].level, e.MAX_LEVEL);
});

test('coach lifts again once heart rate has settled', () => {
  let c = { ...e.newCoach(), step: 0 };
  [c] = run(c, 20, 170);
  assert.equal(c.level, 1);
  const [d, ev] = run(c, 120, 140);
  assert.equal(d.level, 0); assert.deepEqual(ev, ['lift']);
});

test('easing picks a slower-feeling song', () => {
  const { steps } = e.presets(354).easy;
  const a = e.buildPlaylist(steps, songs, model, { from: 600 })[0];
  const b = e.buildPlaylist(steps, songs, model, { from: 600, level: 3 })[0];
  assert.ok(b.song.bpm * b.times < a.song.bpm * a.times - 10);
  assert.ok(b.fits);
});

test('closed loop: an over-eager easy run comes back under the limit', () => {
  const { steps } = e.presets(354).easy; const maxHr = 194;
  let c = e.newCoach(), r = { speed: 2, hr: 100, dist: 0 }, peak = 0, eased = 0;
  for (let t = 0; t < 1500; t++) {
    const s = e.stepAt(steps, t);
    r = e.simulate(r, { pace: s.step.pace, model, effort: 0.2, level: c.level, maxHr, t });
    c = e.coachTick(c, { hr: r.hr, cap: maxHr * e.kinds[s.step.kind].cap, stepIndex: s.i, stepTime: t - s.start });
    if (c.event === 'ease') eased++;
    peak = Math.max(peak, r.hr);
  }
  assert.ok(eased > 0); assert.ok(peak < maxHr * 0.87);
});

test('reads a Garmin TCX file and learns from it', () => {
  const pts = Array.from({ length: 60 }, (_, i) => `<Trackpoint><Time>${new Date(1.79e12 + i * 10000).toISOString()}</Time>
    <DistanceMeters>${i * 30}</DistanceMeters><HeartRateBpm><Value>150</Value></HeartRateBpm>
    <Extensions><ns3:TPX><ns3:Speed>3</ns3:Speed><ns3:RunCadence>84</ns3:RunCadence></ns3:TPX></Extensions></Trackpoint>`).join('');
  const w = e.parseTcx(`<TrainingCenterDatabase><Lap><DistanceMeters>9999</DistanceMeters><Track>${pts}</Track></Lap></TrainingCenterDatabase>`);
  assert.equal(w.sec, 590); assert.equal(w.dist, 1770);
  assert.equal(w.samples[5].hr, 150); assert.equal(w.samples[5].cad, 168);
  assert.deepEqual(e.tune(w.samples, model), { easyPace: 333, easyCadence: 168, slope: 7 });
  assert.throws(() => e.parseTcx('<gpx></gpx>'));
});

test('tap tempo', () => {
  assert.equal(e.tapTempo([0, 500, 1000, 1500, 2000]), 120);
  assert.equal(e.tapTempo([0, 500]), null);
});
