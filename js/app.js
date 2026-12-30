import * as E from './engine.js';
import { songs as demoSongs } from './data.js';
import * as Sp from './spotify.js';
import * as N from './notes.js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const view = $('#view');
const KM = 1000, MI = 1609.344;

/* ---------- saved state ---------- */
const KEY = 'downbeat1';
const defaults = {
  unit: 'mi', maxHr: 194, model: { easyPace: 354, easyCadence: 164, slope: 7 },
  songs: demoSongs, runs: null, plan: null, seed: 1, avoid: [], cut: true, auto: true, draft: {}, noBeat: [], playlists: [],
};
let S;
try { S = { ...defaults, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { S = { ...defaults }; }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { /* storage is off: carry on */ } };
if (!S.plan) S.plan = { id: 'easy', ...E.presets(S.model.easyPace).easy };
if (!S.runs) S.runs = sampleRuns();

/* ---------- formatting ---------- */
const per = () => (S.unit === 'mi' ? MI : KM);
const mmss = s => { s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };
const pace = p => (p ? mmss(p * per() / KM) : '–');
const dist = m => (m / per()).toFixed(2);
const parseClock = v => { const p = String(v).trim().split(':').map(Number); return p.length && p.length < 4 && p.every(n => Number.isFinite(n) && n >= 0) ? p.reduce((a, n) => a * 60 + n, 0) : NaN; };
const day = t => new Date(t).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
const beat = p => Math.round(p.song.bpm * p.times);
const tone = kind => (kind === 'warm' || kind === 'cool' || kind === 'jog' ? 'calm' : kind === 'fast' || kind === 'tempo' ? 'hard' : '');

let undo = null, toastTimer;
function toast(msg, onUndo) {
  undo = onUndo || null;
  $('#toast').innerHTML = `<span>${esc(msg)}</span>${undo ? '<button class="plain" data-do="undo">Undo</button>' : ''}`;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('#toast').innerHTML = ''; }, 7000);
}

/* ---------- playlist ---------- */
const playlist = (o = {}) => E.buildPlaylist(S.plan.steps, S.songs, S.model, { seed: S.seed, avoid: S.avoid, cut: S.cut, ...o });

function lanes(pl, now = -1) {
  const total = E.totalSec(S.plan.steps);
  const h = b => E.clamp((b - 100) / 90, 0.08, 1) * 100;
  return `<div class="lanes" role="img" aria-label="Tempo of each song across the workout">${pl.map(p => {
    const k = E.stepAt(S.plan.steps, p.start).step.kind, w = p.sec / total * 100;
    const cls = now < 0 ? '' : now >= p.start + p.sec ? 'past' : now >= p.start ? 'now' : '';
    return `<div class="bar ${tone(k)} ${cls}" title="${esc(p.song.title)}, ${beat(p)} beats a minute" style="left:${p.start / total * 100}%;width:${w}%;height:${h(beat(p))}%">${w > 5.5 ? beat(p) : ''}</div>`;
  }).join('')}</div>
  <div class="steps" aria-hidden="true">${S.plan.steps.map(s => `<span style="width:${s.sec / total * 100}%">${s.sec / total > 0.12 ? E.kinds[s.kind].name : ''}</span>`).join('')}</div>`;
}

/* ---------- screens ---------- */
const screens = {
  plan() {
    const pl = playlist(), steps = S.plan.steps, total = E.totalSec(steps);
    const metres = steps.reduce((a, s) => a + s.sec / s.pace * KM, 0);
    const off = pl.filter(p => !p.fits).length;
    return `<section class="track"><div class="in">
      <h1>${esc(S.plan.name)}, ${Math.round(total / 60)} minutes</h1>
      <div class="row" style="margin-top:14px">${Object.entries(E.presets(S.model.easyPace)).map(([id, w]) => `<button data-do="preset" data-id="${id}" aria-pressed="${S.plan.id === id}">${w.name}</button>`).join('')}</div>
      ${pl.length ? lanes(pl) : '<p style="margin-top:24px">No songs left to pick from. Add some under Music, or bring back the ones you skipped.</p>'}
      <div class="key"><span><i style="background:#ffc9ba"></i>Take it gently</span><span><i style="background:#fff"></i>Easy pace</span><span><i style="background:var(--pop)"></i>Work</span><span>Number on each bar: beats a minute to step to</span></div>
      <div class="row between" style="margin-top:18px"><p>About ${dist(metres)} ${S.unit}. ${off ? `${off} of ${pl.length} songs are a loose match; more songs would help.` : 'Every song lands on your step rate.'}</p>
      <button class="go" data-do="start" ${pl.length ? '' : 'disabled'}>Try this run</button></div>
    </div></section>
    <section class="band"><div class="in two">
      <div><div class="row between"><h2>Playlist</h2><div class="row"><button class="plain" data-do="shuffle">Mix it up</button><button class="plain" data-do="copy">Copy list</button></div></div>
        ${Sp.connected() && S.songs.some(s => s.uri) ? '<div class="row" style="margin:10px 0"><button class="solid" data-do="tospotify">Save to Spotify</button><small class="soft" id="splink">Spotify plays whole songs, so the saved list can drift from your steps on intervals.</small></div>' : ''}
        <ol class="songs">${pl.map(p => `<li><span class="num">${beat(p)}</span><span><b>${esc(p.song.title)}</b><small class="soft">${esc(p.song.artist)}, from ${mmss(p.start)} for ${mmss(p.sec)}${p.times === 2 ? `. ${p.song.bpm} beats, two steps each` : ''}${p.fits ? '' : `. ${Math.round(p.err * 100)}% off`}</small></span><button class="plain" data-do="ban" data-id="${esc(p.song.id)}" aria-label="Not ${esc(p.song.title)}">Not this</button></li>`).join('')}</ol>
        ${S.avoid.length ? `<button class="plain" data-do="unban">Bring back ${S.avoid.length} skipped ${S.avoid.length > 1 ? 'songs' : 'song'}</button>` : ''}
        ${S.songs.some(s => s.demo) ? '<small class="soft">The starter songs are made up. Add real ones under Music.</small>' : ''}</div>
      <div><h2>Steps</h2>
        <div class="steprow" style="margin-top:12px"><small class="soft">Effort</small><small class="soft">Minutes</small><small class="soft">Pace /${S.unit}</small></div>
        ${steps.map((s, i) => `<div class="steprow">
          <select data-step="${i}" data-k="kind" id="sk${i}" aria-label="Step ${i + 1} effort">${Object.entries(E.kinds).map(([k, v]) => `<option value="${k}" ${k === s.kind ? 'selected' : ''}>${v.name}</option>`).join('')}</select>
          <input data-step="${i}" data-k="min" id="sm${i}" inputmode="decimal" value="${+(s.sec / 60).toFixed(1)}" aria-label="Step ${i + 1} minutes">
          <input data-step="${i}" data-k="pace" id="sp${i}" value="${pace(s.pace)}" aria-label="Step ${i + 1} pace">
          <button class="plain" data-do="rmstep" data-i="${i}" aria-label="Remove step ${i + 1}" ${steps.length < 2 ? 'disabled' : ''}>✕</button></div>`).join('')}
        <div class="row" style="margin-top:12px"><button data-do="addstep">Add a step</button></div>
        <label class="c" style="margin-top:12px"><input type="checkbox" id="cut" ${S.cut ? 'checked' : ''}>Change song right when the pace changes</label></div>
    </div></section>`;
  },

  run() {
    if (!R) return `<section class="track"><div class="in stack"><h1>Nothing running yet</h1><p>Pick a workout and try it. This page plays out a pretend run, so you can see how the music reacts before a watch is connected.</p><button class="go" data-do="start">Try ${esc(S.plan.name.toLowerCase())}</button></div></section>`;
    return `<section class="track"><div class="in"><div class="row between"><h1 id="rstep"></h1><span class="num" id="rclock" style="font-size:34px"></span></div>
      <div class="dials"><div><span class="num" id="rhr"></span><br><span id="rcap"></span></div><div><span class="num" id="rpace"></span><br>pace per ${S.unit}</div><div><span class="num" id="rcad"></span><br>steps a minute</div><div><span class="num" id="rdist"></span><br>${S.unit === 'mi' ? 'miles' : 'kilometres'}</div></div>
      <div class="say" id="rsay"></div><div id="rlanes"></div></div></section>
    <section class="band"><div class="in two"><div><h2 id="rsong"></h2><p class="soft" id="rartist"></p><div class="prog" style="background:var(--rule)"><i id="rprog" style="background:var(--track)"></i></div><p id="rnext" style="margin-top:14px"></p>
      <div class="row" style="margin-top:18px"><button class="solid" data-do="pause" id="rpause"></button><button data-do="skip">Skip song</button><button data-do="finish">Finish and save</button><button class="plain" data-do="discard">Discard</button></div></div>
      <div><h2>Pretend runner</h2><label class="f" style="margin-top:12px"><span id="reffl"></span><input type="range" id="effort" min="-10" max="35" step="5" value="${Math.round(R.effort * 100)}"></label>
      <p class="soft"><small>Drag right to run too hard, then watch the heart rate and the next song.</small></p>
      <div class="row" style="margin-top:14px">Speed ${[1, 10, 40].map(x => `<button data-do="rate" data-x="${x}" aria-pressed="${R.rate === x}">${x}×</button>`).join('')}</div>
      <label class="c" style="margin-top:8px"><input type="checkbox" id="auto" ${S.auto ? 'checked' : ''}>Switch songs for me when my heart rate runs high</label></div></div></section>`;
  },

  log() {
    const now = new Date(), mon = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (now.getDay() + 6) % 7).getTime();
    const wk = S.runs.filter(r => r.date >= mon), sum = k => wk.reduce((a, r) => a + (r[k] || 0), 0);
    const d = S.draft.log || {};
    return `<section class="track"><div class="in"><h1>This week</h1><div class="week" style="margin-top:12px"><div><span class="num">${dist(sum('dist'))}</span> ${S.unit}</div><div><span class="num">${mmss(sum('sec'))}</span> time</div><div><span class="num">${wk.length}</span> ${wk.length === 1 ? 'workout' : 'workouts'}</div></div></div></section>
    <section class="band"><div class="in"><div class="row between"><h2>Workouts</h2><label class="btn">Import from Garmin<input type="file" id="tcx" accept=".tcx" hidden></label></div>
      <p class="soft" style="margin:8px 0 16px"><small>On the Garmin Connect website, open a run, choose the gear icon, then Export to TCX. Pick that file here. It stays in this browser.</small></p>
      ${[...S.runs].sort((a, b) => b.date - a.date).map(r => `<details class="run" data-run="${esc(r.id)}"><summary><span><b>${esc(r.name)}</b><br><small class="soft">${day(r.date)}${r.sample ? ', sample' : ''}</small></span><span class="row" style="gap:20px"><span><span class="num">${r.dist ? dist(r.dist) : '–'}</span> ${S.unit}</span><span class="num">${mmss(r.sec)}</span></span></summary><div class="body"></div></details>`).join('') || '<p>No workouts yet. Try a run, import one, or add one below.</p>'}
    </div></section>
    <section class="band"><div class="in stack"><h2>Obsidian</h2><p>Save your workouts, weeks, plans, playlists and own songs as linked notes. They go in a folder called Downbeat inside your vault. Press it again any time to update them.</p>
      ${window.showDirectoryPicker && self === top ? '<button class="solid" data-do="vault">Save to Obsidian</button>' : self === top ? '<button class="solid" data-do="onefile">Download as one note</button><p class="soft"><small>To write straight into your vault, open this page in Chrome or Edge on your computer.</small></p>' : '<p>This works from the app’s own web address, not from this preview.</p>'}
      <p class="soft" id="vmsg"></p></div></section>
    <section class="band alt"><div class="in stack"><h2>Add a workout by hand</h2><form id="addrun" class="form" data-draft="log">
      <label class="f">What was it<input id="l-name" name="name" value="${esc(d.name)}" placeholder="Morning run" required></label>
      <label class="f">Date<input id="l-date" name="date" type="date" value="${esc(d.date)}"></label>
      <label class="f">Time (min:sec)<input id="l-time" name="time" value="${esc(d.time)}" placeholder="32:10" required></label>
      <label class="f">Distance (${S.unit})<input id="l-dist" name="dist" inputmode="decimal" value="${esc(d.dist)}" placeholder="3.4"></label>
      <label class="f">Average heart rate<input id="l-hr" name="hr" inputmode="numeric" value="${esc(d.hr)}" placeholder="148"></label>
      <button class="solid">Save workout</button></form></div></section>`;
  },

  music() {
    const d = S.draft.song || {};
    return `<section class="track"><div class="in stack"><h1>${S.songs.length} songs, by beat</h1>
      <form id="addsong" class="form" data-draft="song">
      <label class="f">Song<input id="m-title" name="title" value="${esc(d.title)}" style="color:var(--ink)" required></label>
      <label class="f">Artist<input id="m-artist" name="artist" value="${esc(d.artist)}" style="color:var(--ink)"></label>
      <label class="f">Length<input id="m-len" name="len" value="${esc(d.len)}" placeholder="3:30" style="color:var(--ink)"></label>
      <label class="f">Beats a minute<input id="m-bpm" name="bpm" inputmode="numeric" value="${esc(d.bpm)}" style="color:var(--ink)" required></label>
      <label class="f">Energy<select id="m-energy" name="energy" style="color:var(--ink)">${['Calm', 'Mellow', 'Steady', 'Driving', 'All out'].map((x, i) => `<option value="${i + 1}" ${+(d.energy || 3) === i + 1 ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
      <button type="button" data-do="tap">Tap the beat</button><button class="go">Add song</button></form>
      <p><small>Don't know the beat? Play the song and press Tap the beat in time with it, at least four times.</small></p></div></section>
    <section class="band"><div class="in"><div class="row between"><label class="f" style="flex:1 1 220px;max-width:360px">Find a song<input id="find" type="search"></label>${S.songs.some(s => s.demo) ? '<button data-do="nodemo">Remove the made-up songs</button>' : '<button data-do="demo">Add the made-up songs</button>'}</div>
      <ul class="songs" id="lib" style="margin-top:16px"></ul>
      ${S.noBeat.length ? `<details style="margin-top:20px"><summary>${S.noBeat.length} songs still need a beat</summary><ul class="songs">${S.noBeat.map(s => `<li><span></span><span><b>${esc(s.title)}</b><small class="soft">${esc(s.artist)}</small></span><button class="plain" data-do="setbeat" data-id="${esc(s.id)}">Set beat</button></li>`).join('')}</ul></details>` : ''}</div></section>
    <section class="band alt"><div class="in stack"><h2>Spotify</h2>${spotifyBox()}</div></section>`;
  },

  you() {
    const m = S.model, eg = [['Easy', 1], ['Steady hard', 0.87], ['Fast', 0.8]];
    return `<section class="track"><div class="in"><h1>How you run</h1><div class="week" style="margin-top:14px">${eg.map(([n, x]) => `<div>${n}, ${pace(m.easyPace * x)}<br><span class="num">${Math.round(E.cadenceAt(m.easyPace * x, m))}</span> steps a minute</div>`).join('')}</div></div></section>
    <section class="band"><div class="in stack"><form class="form" id="me">
      <label class="f">Easy pace per ${S.unit}<input id="y-pace" value="${pace(m.easyPace)}"></label>
      <label class="f">Steps a minute at that pace<input id="y-cad" inputmode="numeric" value="${m.easyCadence}"></label>
      <label class="f">Highest heart rate<input id="y-max" inputmode="numeric" value="${S.maxHr}"></label>
      <label class="f">Units<select id="y-unit"><option value="mi" ${S.unit === 'mi' ? 'selected' : ''}>Miles</option><option value="km" ${S.unit === 'km' ? 'selected' : ''}>Kilometres</option></select></label></form>
      <p>To find your steps a minute, count one foot for 30 seconds on an easy run and multiply by four. Importing a Garmin run fills it in for you.</p>
      <p>If you don't know your highest heart rate, 208 minus 0.7 times your age is a common estimate. It can be off by 10 beats or more, so treat the limits as a guide and not as medical advice.</p>
      <button class="plain" data-do="reset">Start over with sample data</button></div></section>`;
  },
};

function spotifyBox() {
  if (self !== top || !location.protocol.startsWith('http')) return '<p>Spotify can only connect from the app’s own web address, not from this preview.</p>';
  if (Sp.connected()) return `<p id="spmsg">Connected. Bring in your newest 500 liked songs and look up their beats.</p><div class="row"><button class="solid" data-do="spimport">Get my liked songs</button><button class="plain" data-do="spoff">Disconnect</button></div>`;
  return `<p>In your Spotify app's settings, add this exact redirect address: <b style="overflow-wrap:anywhere">${esc(Sp.redirectUri())}</b> <button class="plain" data-do="copyuri">Copy</button></p>
    <form id="spform" class="form"><label class="f">Client ID<input id="sp-id" name="client" value="${esc(Sp.clientId())}" autocomplete="off" required></label><button class="solid">Connect Spotify</button></form>
    <p><small class="soft">Never paste the client secret here. This app doesn't need it.</small></p>`;
}

function libList() {
  const q = ($('#find')?.value || '').toLowerCase();
  const list = S.songs.filter(s => `${s.title} ${s.artist}`.toLowerCase().includes(q)).sort((a, b) => a.bpm - b.bpm);
  $('#lib').innerHTML = list.map(s => `<li><span class="num">${s.bpm}</span><span><b>${esc(s.title)}</b><small class="soft">${esc(s.artist)}${s.artist ? ', ' : ''}${mmss(s.sec)}${s.demo ? ', made up' : ''}</small></span><button class="plain" data-do="rmsong" data-id="${esc(s.id)}" aria-label="Remove ${esc(s.title)}">Remove</button></li>`).join('') || '<li><span></span><span>No songs match.</span></li>';
}

function runBody(r) {
  const z = r.samples && E.zones(r.samples, S.maxHr);
  const avgHr = r.hr || E.average((r.samples || []).map(s => s.hr || NaN));
  const canTune = r.imported && E.tune(r.samples, S.model);
  return `<p>${r.dist ? `Average pace ${pace(r.sec / (r.dist / KM))} per ${S.unit}. ` : ''}${avgHr ? `Average heart rate ${Math.round(avgHr)}.` : ''}</p>
    ${r.samples?.some(s => s.hr) ? '<svg class="hr" role="img" aria-label="Heart rate across the run"></svg>' : ''}
    ${z ? ['Very light', 'Light', 'Moderate', 'Hard', 'Very hard'].map((n, i) => `<div class="z"><span>${n}</span><span><i style="width:${z[i] * 100}%"></i></span><span>${Math.round(z[i] * 100)}%</span></div>`).join('') : ''}
    ${r.songs?.length ? `<h3 style="margin-top:20px">What played</h3><ol class="songs">${r.songs.map(s => `<li><span class="num">${s.beat}</span><span><b>${esc(s.title)}</b><small class="soft">from ${mmss(s.at)}${s.eased ? ', brought in to slow you down' : ''}</small></span></li>`).join('')}</ol>` : ''}
    <div class="row" style="margin-top:12px">${canTune ? `<button class="solid" data-do="tune" data-id="${esc(r.id)}">Match music to this run (${canTune.easyCadence} steps at ${pace(canTune.easyPace)})</button>` : ''}<button class="plain" data-do="rmrun" data-id="${esc(r.id)}">Delete workout</button></div>`;
}

function drawHr(svg, r) {
  const w = svg.clientWidth, h = 190, p = r.samples.filter(s => s.hr); if (!w || p.length < 2) return;
  const lo = Math.min(...p.map(s => s.hr)) - 5, hi = Math.max(...p.map(s => s.hr)) + 5;
  const x = t => 34 + t / r.sec * (w - 38), y = v => 160 - (v - lo) / (hi - lo) * 145;
  const top = Math.round(hi - 5), low = Math.round(lo + 5);
  const flags = (r.songs || []).filter(s => s.eased);
  svg.innerHTML = [top, low].map(v => `<line x1="34" x2="${w}" y1="${y(v)}" y2="${y(v)}" stroke="var(--rule)"/><text x="0" y="${y(v) + 5}">${v}</text>`).join('')
    + flags.map(s => `<line x1="${x(s.at)}" x2="${x(s.at)}" y1="12" y2="160" stroke="var(--soft)" stroke-dasharray="3 4"/>`).join('')
    + `<path d="M${p.map(s => `${x(s.t).toFixed(1)} ${y(s.hr).toFixed(1)}`).join('L')}" fill="none" stroke="var(--link)" stroke-width="2.5" stroke-linejoin="round"/>`
    + `<text x="34" y="${h - 6}">${flags.length ? 'Dashed: a calmer song came in' : 'Start'}</text><text x="${w}" y="${h - 6}" text-anchor="end">${mmss(r.sec)}</text>`;
}

/* ---------- the pretend run ---------- */
let R = null, timer = null;
function startRun() {
  if (!playlist().length) return toast('Add some songs first.');
  R = { t: 0, rate: 10, effort: 0, paused: false, body: { speed: 1.5, hr: 95, dist: 0 }, coach: E.newCoach(), samples: [], songs: [], played: [], queue: [], cur: null, stepI: 0, tip: null };
  queue(); nextSong();
  clearInterval(timer); timer = setInterval(tick, 250);
  go('run');
}
const queue = () => { R.queue = playlist({ from: R.t, level: R.coach.level, played: R.played }); };
function nextSong(eased) {
  R.cur = R.queue.shift(); R.tip = null;
  if (!R.cur) return;
  R.played.push(R.cur.song.id);
  R.songs.push({ title: R.cur.song.title, beat: beat(R.cur), at: R.t, eased: !!eased, sp: !!R.cur.song.uri });
}
function advance() {
  const s = E.stepAt(S.plan.steps, R.t);
  if (!s) return finishRun();
  R.body = E.simulate(R.body, { pace: s.step.pace, model: S.model, effort: R.effort, level: R.coach.level, maxHr: S.maxHr, t: R.t });
  const cap = S.maxHr * E.kinds[s.step.kind].cap;
  const was = R.coach.level;
  R.coach = E.coachTick(R.coach, { hr: R.body.hr, cap, stepIndex: s.i, stepTime: R.t - s.start });
  if (s.i !== R.stepI) { R.stepI = s.i; if (was) { queue(); nextSong(); } }
  if (R.coach.event) {
    queue();
    if (R.coach.event === 'ease') {
      if (S.auto) { nextSong(true); R.said = { ease: true, text: `Heart rate went over ${Math.round(cap)}. Switched to “${R.cur.song.title}” at ${beat(R.cur)} to bring you down.` }; }
      else { R.tip = R.queue[0]; R.said = { ease: true, text: `Heart rate is over ${Math.round(cap)}. “${R.tip.song.title}” at ${beat(R.tip)} would slow you down.` }; }
    } else R.said = { text: `Heart rate has settled. Picking the beat back up from the next song.` };
    R.saidAt = R.t;
  }
  if (R.said && R.t - R.saidAt > 90) { R.said = null; R.tip = null; }
  R.t++;
  if (R.t % 10 === 0) R.samples.push({ t: R.t, hr: Math.round(R.body.hr), pace: KM / R.body.speed, dist: R.body.dist });
  if (R.cur && R.t >= R.cur.start + R.cur.sec) { queue(); nextSong(R.coach.level > 0); }
}
function tick() {
  if (!R || R.paused) return;
  R.acc = (R.acc || 0) + R.rate / 4;
  while (R && R.acc >= 1) { R.acc--; advance(); }
  if (R) paintRun();
}
function paintRun() {
  if (!$('#rhr') || !R.cur) return;
  const s = E.stepAt(S.plan.steps, R.t); if (!s) return;
  const cap = Math.round(S.maxHr * E.kinds[s.step.kind].cap), hot = R.body.hr > cap;
  const put = (id, v) => { const e = $(id); if (e.textContent !== v) e.textContent = v; };
  put('#rstep', `${E.kinds[s.step.kind].name}, ${mmss(s.end - R.t)} left`);
  put('#rclock', mmss(R.t));
  put('#rhr', String(Math.round(R.body.hr))); $('#rhr').classList.toggle('hot', hot);
  put('#rcap', hot ? `heart rate, over ${cap}` : `heart rate, limit ${cap}`);
  put('#rpace', pace(KM / R.body.speed)); put('#rcad', String(beat(R.cur))); put('#rdist', dist(R.body.dist));
  put('#rsong', R.cur.song.title); put('#rartist', `${R.cur.song.artist}, ${beat(R.cur)} beats a minute`);
  $('#rprog').style.width = `${(R.t - R.cur.start) / R.cur.sec * 100}%`;
  put('#rnext', R.queue.length ? `Next: ${(R.tip || R.queue.find(q => q !== R.tip)).song.title}` : 'Last song');
  put('#rpause', R.paused ? 'Resume' : 'Pause');
  put('#reffl', R.effort > 0 ? `Running ${Math.round(R.effort * 100)}% too fast` : R.effort < 0 ? `Running ${-Math.round(R.effort * 100)}% slow` : 'Running at the planned pace');
  const say = R.said || { text: hot ? 'Heart rate is over the limit. Giving it a few seconds to settle.' : 'On track. The music matches your steps.' };
  const key = say.text + !!R.tip;
  if ($('#rsay').dataset.k !== key) {
    $('#rsay').dataset.k = key; $('#rsay').className = `say ${say.ease ? 'ease' : ''}`;
    $('#rsay').innerHTML = `<p>${esc(say.text)}</p>${R.tip ? '<button data-do="usetip">Play it now</button>' : ''}`;
  }
  const lk = `${R.cur.start}|${R.queue.length}|${R.coach.level}`;
  if ($('#rlanes').dataset.k !== lk) { $('#rlanes').dataset.k = lk; $('#rlanes').innerHTML = lanes([R.cur, ...R.queue], R.t); }
}
function finishRun() {
  clearInterval(timer);
  const r = R; R = null;
  if (r.t < 30) { toast('Too short to save.'); return go('plan'); }
  const id = `r${Date.now()}`;
  S.runs.push({ id, name: `${S.plan.name} (pretend)`, date: Date.now(), sec: r.t, dist: r.body.dist, samples: r.samples, songs: r.songs });
  save(); go('log');
  const d = document.querySelector(`[data-run="${id}"]`); if (d) d.open = true;
  toast('Saved to your log.');
}

/* ---------- sample log ---------- */
function sampleRuns() {
  const mk = (name, ago, plan, effort) => {
    const p = E.presets(S.model.easyPace)[plan].steps, total = E.totalSec(p), samples = [];
    let b = { speed: 1.5, hr: 98, dist: 0 };
    for (let t = 0; t < total; t++) {
      b = E.simulate(b, { pace: E.stepAt(p, t).step.pace, model: S.model, effort, level: 0, maxHr: S.maxHr, t });
      if (t % 10 === 0) samples.push({ t, hr: Math.round(b.hr + 2 * Math.sin(t / 37)), dist: b.dist });
    }
    return { id: `s${ago}`, name, date: Date.now() - ago * 864e5, sec: total, dist: b.dist, samples, sample: true };
  };
  return [mk('Easy run', 1, 'easy', 0.03), mk('Intervals', 4, 'intervals', 0), mk('Long run', 8, 'long', -0.02)];
}

/* ---------- moving around ---------- */
let shown;
function show() {
  const id = location.hash.slice(1), name = screens[id] ? id : 'plan';
  const same = shown === name; shown = name;
  view.innerHTML = screens[name]();
  document.querySelectorAll('nav a').forEach(a => (a.hash === `#${name}` ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  if (name === 'music') libList();
  if (name === 'run' && R) paintRun();
  if (!same) scrollTo(0, 0);
}
const go = n => { if (location.hash === `#${n}`) show(); else { location.hash = n; show(); } };
const redraw = () => { save(); const f = document.activeElement?.id; show(); if (f) document.getElementById(f)?.focus(); };
addEventListener('hashchange', () => { if (location.hash.slice(1) !== shown) show(); });

/* ---------- actions ---------- */
let taps = [];
const custom = () => { S.plan.id = 'custom'; S.plan.name = 'My workout'; };
const drop = (list, id, what) => {
  const i = S[list].findIndex(x => x.id === id), x = S[list][i]; if (i < 0) return;
  S[list] = S[list].filter(y => y.id !== id); redraw();
  toast(`${what} removed.`, () => { S[list].splice(i, 0, x); S[list] = [...S[list]]; redraw(); });
};
const acts = {
  preset: b => { S.plan = { id: b.dataset.id, ...E.presets(S.model.easyPace)[b.dataset.id] }; redraw(); },
  start: startRun,
  shuffle: () => { S.seed++; redraw(); },
  ban: b => { S.avoid.push(b.dataset.id); redraw(); },
  unban: () => { S.avoid = []; redraw(); },
  copy: async () => {
    const text = playlist().map(p => `${p.song.title} - ${p.song.artist} (${p.song.bpm} BPM)`).join('\n');
    try { await navigator.clipboard.writeText(text); toast('Playlist copied.'); } catch { toast('This browser blocked copying.'); }
  },
  addstep: () => { custom(); S.plan.steps.push(E.step('easy', 5, S.model.easyPace)); redraw(); },
  rmstep: b => { custom(); S.plan.steps.splice(+b.dataset.i, 1); redraw(); },
  pause: () => { R.paused = !R.paused; paintRun(); },
  skip: () => { R.played.push(R.cur.song.id); queue(); nextSong(R.coach.level > 0); paintRun(); },
  usetip: () => { queue(); nextSong(true); R.said = null; paintRun(); },
  finish: finishRun,
  discard: () => { clearInterval(timer); R = null; go('plan'); },
  rate: b => { R.rate = +b.dataset.x; document.querySelectorAll('[data-do=rate]').forEach(x => x.setAttribute('aria-pressed', x === b)); },
  rmrun: b => drop('runs', b.dataset.id, 'Workout'),
  rmsong: b => drop('songs', b.dataset.id, 'Song'),
  nodemo: () => { const old = S.songs; S.songs = S.songs.filter(s => !s.demo); redraw(); toast('Made-up songs removed.', () => { S.songs = old; redraw(); }); },
  demo: () => { S.songs = [...S.songs, ...demoSongs]; redraw(); },
  tap: () => {
    const now = performance.now(); if (taps.length && now - taps.at(-1) > 2500) taps = [];
    taps.push(now); taps = taps.slice(-12);
    const b = E.tapTempo(taps); if (b) { $('#m-bpm').value = b; keepDraft($('#addsong')); }
  },
  tune: b => {
    const r = S.runs.find(x => x.id === b.dataset.id), old = S.model; S.model = E.tune(r.samples, old);
    S.plan = { id: 'easy', ...E.presets(S.model.easyPace).easy }; save(); go('you');
    toast('Pace and steps updated from your run.', () => { S.model = old; redraw(); });
  },
  reset: () => { const old = S; S = { ...defaults, avoid: [], draft: {}, playlists: [] }; S.plan = { id: 'easy', ...E.presets(S.model.easyPace).easy }; S.runs = sampleRuns(); redraw(); toast('Back to the sample data.', () => { S = old; redraw(); }); },
  copyuri: async () => { try { await navigator.clipboard.writeText(Sp.redirectUri()); toast('Address copied.'); } catch { toast('This browser blocked copying.'); } },
  spoff: () => { // Spotify requires its data to go when someone disconnects
    const names = new Set(S.songs.filter(s => s.uri).map(s => s.title));
    S.runs.forEach(r => r.songs?.forEach(x => { if (x.sp || names.has(x.title)) { x.title = 'A Spotify song'; x.sp = true; } }));
    S.songs = S.songs.filter(s => !s.uri); S.noBeat = []; S.avoid = []; if (!S.songs.length) S.songs = demoSongs;
    Sp.disconnect(); redraw(); toast('Spotify disconnected, and its songs were removed.');
  },
  vault: async b => {
    const say = t => { const e = $('#vmsg'); if (e) e.textContent = t; };
    let root; try { root = await showDirectoryPicker({ id: 'vault', mode: 'readwrite' }); } catch (e) { return say(e.name === 'AbortError' ? 'Nothing was saved.' : 'The browser would not open that folder.'); }
    b.disabled = true;
    try {
      const isVault = await root.getDirectoryHandle('.obsidian').then(() => true, () => false);
      if (!isVault) return say(`“${root.name}” is not an Obsidian vault. Pick the vault's main folder, the one that holds your Index note.`);
      say('Saving…');
      const { written, skipped } = await N.writeNotes(root, N.buildNotes(S));
      say(`Saved ${written} notes. In Obsidian, open “${N.HOME}”.${skipped.length ? ` Left ${skipped.length} alone because they were not made by this app.` : ''}`);
    } catch { say('The notes could not all be saved. Check that the browser is allowed to edit that folder, then try again.'); } finally { b.disabled = false; }
  },
  onefile: () => {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([N.buildNotes(S).reverse().map(n => n.head.replace(/^---[\s\S]*?---\n+/, '') + n.body.replace(/%%.*%%\n?/g, '').replace(/\[\[(.*?)\]\]/g, '$1')).join('\n')], { type: 'text/markdown' }));
    a.download = `${N.HOME}.md`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  },
  spimport: async b => {
    const say = t => { const e = $('#spmsg'); if (e) e.textContent = t; };
    b.disabled = true;
    try {
      const got = await Sp.savedSongs(500, n => say(`Reading your liked songs: ${n}`));
      const known = new Set(S.songs.filter(s => s.uri).map(s => s.id)), fresh = got.filter(s => !known.has(s.id));
      const { withBeat, without } = await Sp.addTempo(fresh, n => say(`Looking up beats: ${n} of ${fresh.length}`));
      const old = S.songs.filter(s => !s.demo);
      S.songs = old.length + withBeat.length ? [...old, ...withBeat] : S.songs;
      S.noBeat = without; S.avoid = []; redraw();
      toast(`Added ${withBeat.length} songs. ${without.length ? `${without.length} have no beat on file.` : ''}`);
    } catch (e) { redraw(); say(e.message === 'Failed to fetch' ? 'Could not reach the service. Check your connection and try again.' : e.message); }
  },
  setbeat: b => { const s = S.noBeat.find(x => x.id === b.dataset.id); S.draft.song = { title: s.title, artist: s.artist, len: mmss(s.sec), energy: 3, from: s.id }; taps = []; redraw(); scrollTo(0, 0); $('#m-bpm').focus(); },
  tospotify: async b => {
    const list = playlist({ cut: false }).filter(p => p.song.uri);
    if (!list.length) return toast('None of these songs came from Spotify.');
    b.disabled = true;
    try {
      const url = await Sp.savePlaylist(`${S.plan.name}, ${Math.round(E.totalSec(S.plan.steps) / 60)} min`, list.map(p => p.song.uri));
      S.playlists.push({ name: S.plan.name, url, date: Date.now(), count: list.length }); save();
      if ($('#splink')) $('#splink').innerHTML = `Saved ${list.length} songs. <a href="${esc(/^https:/.test(url) ? url : '')}" target="_blank" rel="noopener" style="color:var(--link)">Open it in Spotify</a>`;
    } catch (e) { b.disabled = false; toast(e.message); }
  },
  undo: () => { const u = undo; $('#toast').innerHTML = ''; u?.(); },
};
document.addEventListener('click', e => { const b = e.target.closest('[data-do]'); if (b && !b.disabled) acts[b.dataset.do](b); });

const keepDraft = f => { const k = f.dataset.draft; S.draft[k] = { ...Object.fromEntries(new FormData(f)), from: S.draft[k]?.from }; save(); };
document.addEventListener('input', e => {
  if (e.target.id === 'find') libList();
  if (e.target.id === 'effort' && R) { R.effort = e.target.value / 100; paintRun(); }
  if (e.target.form?.dataset.draft) keepDraft(e.target.form);
});
document.addEventListener('change', async e => {
  const el = e.target, { step, k } = el.dataset;
  if (step) {
    const s = S.plan.steps[step], v = k === 'min' ? parseFloat(el.value) * 60 : k === 'pace' ? parseClock(el.value) * KM / per() : 0;
    if (k === 'min' && !(v >= 30 && v <= 18000)) { toast('Minutes should be between 0.5 and 300.'); return redraw(); }
    if (k === 'pace' && !(v >= 140 && v <= 900)) { toast('Write the pace like 9:30.'); return redraw(); }
    custom();
    if (k === 'kind') Object.assign(s, E.step(el.value, s.sec / 60, S.model.easyPace));
    if (k === 'min') s.sec = Math.round(v);
    if (k === 'pace') s.pace = v;
    redraw();
  }
  if (el.id === 'cut') { S.cut = el.checked; redraw(); }
  if (el.id === 'auto') { S.auto = el.checked; save(); }
  if (el.id === 'y-unit') { S.unit = el.value; redraw(); }
  if (el.id === 'y-pace') { const v = parseClock(el.value) * KM / per(); if (v >= 160 && v <= 700) { S.model = { ...S.model, easyPace: v }; S.plan = { id: 'easy', ...E.presets(v).easy }; } else toast('Write the pace like 9:30.'); redraw(); }
  if (el.id === 'y-cad') { const v = +el.value; if (v >= 120 && v <= 210) S.model = { ...S.model, easyCadence: v }; else toast('Steps a minute is usually between 140 and 200.'); redraw(); }
  if (el.id === 'y-max') { const v = +el.value; if (v >= 120 && v <= 230) S.maxHr = v; else toast('Highest heart rate should be between 120 and 230.'); redraw(); }
  if (el.id === 'tcx' && el.files[0]) {
    try {
      const r = E.parseTcx(await el.files[0].text()), id = `g${Date.now()}`;
      S.runs = S.runs.filter(x => !(x.imported && x.date === r.date));
      S.runs.push({ id, name: 'Garmin run', imported: true, ...r }); redraw();
      const d = document.querySelector(`[data-run="${id}"]`); d.open = true; d.scrollIntoView({ block: 'nearest' }); toast('Run imported.');
    } catch { el.value = ''; toast('That file could not be read. Export the run as TCX and try again.'); }
  }
});
document.addEventListener('submit', e => {
  e.preventDefault(); const f = e.target, d = Object.fromEntries(new FormData(f));
  if (f.id === 'spform') return Sp.signIn(d.client.trim());
  if (f.id === 'addsong') {
    const bpm = +d.bpm, sec = d.len ? parseClock(d.len) : 210;
    if (!(bpm >= 40 && bpm <= 220)) return toast('Beats a minute should be between 40 and 220.');
    if (!(sec >= 30 && sec <= 3600)) return toast('Write the length like 3:30.');
    const from = S.noBeat.find(s => s.id === S.draft.song?.from);
    S.noBeat = S.noBeat.filter(s => s !== from);
    S.songs = [...S.songs, { id: from?.id || `u${Date.now()}`, uri: from?.uri, title: d.title.trim(), artist: d.artist.trim(), bpm, sec, energy: +d.energy }];
    S.draft.song = {}; taps = []; redraw(); toast('Song added.');
  }
  if (f.id === 'addrun') {
    const sec = parseClock(d.time), m = d.dist ? parseFloat(d.dist) * per() : 0, hr = d.hr ? +d.hr : null;
    if (!(sec > 0)) return toast('Write the time like 32:10.');
    if (!(m >= 0) || (hr !== null && !(hr > 30 && hr < 240))) return toast('Check the distance and heart rate.');
    const [y, mo, da] = (d.date || '').split('-').map(Number);
    S.runs.push({ id: `m${Date.now()}`, name: d.name.trim(), date: y ? new Date(y, mo - 1, da, 12).getTime() : Date.now(), sec, dist: m, hr });
    S.draft.log = {}; redraw(); toast('Workout saved.');
  }
});
// Fill in a workout's details when it is opened.
const sizer = new ResizeObserver(es => es.forEach(({ target }) => { const r = S.runs.find(x => x.id === target.closest('[data-run]')?.dataset.run); if (r) drawHr(target, r); }));
document.addEventListener('toggle', e => {
  const d = e.target; if (!d.matches?.('[data-run]') || !d.open) return;
  const r = S.runs.find(x => x.id === d.dataset.run); d.querySelector('.body').innerHTML = runBody(r);
  const svg = d.querySelector('svg'); if (svg) { sizer.disconnect(); sizer.observe(svg); drawHr(svg, r); }
}, true);
// Keep a pretend run going when a new version of the page arrives.
const hot = window.claude?.hot;
hot?.snapshot(() => (R ? { R } : null));
const boot = d => { if (d?.R) { R = d.R; timer = setInterval(tick, 250); } show(); };
hot?.ready ? hot.ready(boot) : boot(hot?.data);
Sp.finishSignIn().then(ok => { if (ok) { go('music'); toast('Spotify connected.'); } }).catch(e => { go('music'); toast(e.message); });
