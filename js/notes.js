// Turns the app's data into linked Obsidian notes, and writes them into a vault folder.
// Spotify's terms don't allow lasting copies of its song data, so notes hold only the
// person's own workouts and songs, and link to Spotify playlists instead of listing them.
import * as E from './engine.js';

const START = '%% Downbeat updates everything from here %%';
const END = '%% to here. Anything you write outside is kept. %%';
export const FOLDER = 'Downbeat';
export const HOME = 'Downbeat data';

const p2 = n => String(n).padStart(2, '0');
export const ymd = t => { const d = new Date(t); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };
const hm = t => { const d = new Date(t); return p2(d.getHours()) + p2(d.getMinutes()); };
const clock = s => { s = Math.round(s); const h = Math.floor(s / 3600); return h ? `${h}:${p2(Math.floor(s / 60) % 60)}:${p2(s % 60)}` : `${Math.floor(s / 60)}:${p2(s % 60)}`; };
const fileName = s => s.replace(/[\\/:*?"<>|#^[\]\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/\.+$/, '').slice(0, 90) || 'Untitled';
const text = s => String(s ?? '').replace(/[\r\n]+/g, ' ').replace(/([\\`*_[\]<>|#%~=$])/g, '\\$1');
const link = n => `[[${n}]]`;
const monday = t => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate() - (d.getDay() + 6) % 7).getTime(); };

export function splits(run, unit) {
  const out = []; let t0 = 0, mark = unit, prev = { t: 0, dist: 0 }, hrs = [];
  for (const s of run.samples || []) {
    if (s.hr) hrs.push(s.hr);
    while (s.dist >= mark && s.dist > prev.dist) {
      const t = prev.t + (mark - prev.dist) / (s.dist - prev.dist) * (s.t - prev.t);
      out.push({ sec: t - t0, hr: E.average(hrs) }); t0 = t; mark += unit; hrs = [];
    }
    prev = s;
  }
  return out;
}

const props = o => ['---', ...Object.entries(o).filter(([, v]) => v !== null && v !== undefined && v !== '').map(([k, v]) => `${k}: ${v}`), '---', ''].join('\n');
const note = (folder, name, meta, body) => ({ path: [folder, `${name}.md`].filter(Boolean).join('/'), head: `${props(meta)}\n# ${text(name)}\n\n`, body: `${START}\n\n${body.filter(x => x !== null && x !== undefined && x !== false).join('\n').trim()}\n\n${END}\n` });

export function buildNotes(S) {
  const per = S.unit === 'mi' ? 1609.344 : 1000, u = S.unit;
  const pace = secPerKm => clock(secPerKm * per / 1000), dist = m => (m / per).toFixed(2);
  const runs = S.runs.filter(r => !r.sample).sort((a, b) => a.date - b.date);
  const songs = S.songs.filter(s => !s.demo && !s.uri);
  const lists = S.playlists || [];
  const out = [], used = new Set();
  const unique = n => { let x = n, i = 2; while (used.has(x.toLowerCase())) x = `${n} ${i++}`; used.add(x.toLowerCase()); return x; };
  const runName = new Map(runs.map(r => [r, unique(fileName(`${ymd(r.date)} ${hm(r.date)} ${r.name}`))]));
  const songName = new Map(songs.map(s => [s, unique(fileName(`${s.title}${s.artist ? ` - ${s.artist}` : ''} (song)`))]));
  const listName = new Map(lists.map(l => [l, unique(fileName(`${ymd(l.date)} ${hm(l.date)} ${l.name} playlist`))]));
  const weeks = new Map();
  runs.forEach(r => { const w = monday(r.date); weeks.set(w, [...(weeks.get(w) || []), r]); });
  const weekName = w => `Running week of ${ymd(w)}`;
  const back = `Back to ${link(HOME)}`;
  const stats = r => ({
    pace: r.dist > 0 ? r.sec / (r.dist / 1000) : null,
    hr: r.hr || E.average((r.samples || []).map(s => s.hr || NaN)),
    top: Math.max(0, ...(r.samples || []).map(s => s.hr || 0)) || null,
    cad: E.average((r.samples || []).map(s => s.cad || NaN)),
  });

  for (const r of runs) {
    const s = stats(r), z = r.samples && E.zones(r.samples, S.maxHr), sp = splits(r, per), pretend = / \(pretend\)$/.test(r.name);
    const played = r.songs || [], own = played.map(x => ({ x, song: songs.find(y => y.title === x.title) })).filter(o => o.song && !o.x.sp);
    const eased = played.filter(x => x.eased).length;
    out.push(note(`${FOLDER}/Workouts`, runName.get(r), {
      tags: `[downbeat/${pretend ? 'pretend-run' : 'workout'}]`, date: ymd(r.date), minutes: (r.sec / 60).toFixed(1), [`distance_${u}`]: r.dist ? dist(r.dist) : null,
      average_heart_rate: s.hr && Math.round(s.hr), top_heart_rate: s.top, steps_a_minute: s.cad && Math.round(s.cad),
    }, [
      pretend ? 'A pretend run from the app, not a real workout.\n' : null,
      `- Time: ${clock(r.sec)}`, r.dist ? `- Distance: ${dist(r.dist)} ${u}` : null, s.pace ? `- Average pace: ${pace(s.pace)} per ${u}` : null,
      s.hr ? `- Average heart rate: ${Math.round(s.hr)}${s.top ? `, highest ${s.top}` : ''}` : null, s.cad ? `- Steps a minute: ${Math.round(s.cad)}` : null,
      `- Source: ${r.imported ? 'Garmin file' : pretend ? 'pretend run' : 'added by hand'}`, `- Week: ${link(weekName(monday(r.date)))}`,
      sp.length ? `\n## Splits\n\n| ${u} | Time | Average heart rate |\n| --- | --- | --- |\n${sp.map((x, i) => `| ${i + 1} | ${clock(x.sec)} | ${x.hr ? Math.round(x.hr) : ''} |`).join('\n')}` : null,
      z ? `\n## Time at each effort\n\n| Effort | Heart rate | Share |\n| --- | --- | --- |\n${['Very light', 'Light', 'Moderate', 'Hard', 'Very hard'].map((n, i) => `| ${n} | ${i ? `${Math.round(S.maxHr * (0.5 + i / 10))} and up` : `under ${Math.round(S.maxHr * 0.6)}`} | ${Math.round(z[i] * 100)}% |`).join('\n')}\n\nBased on a highest heart rate of ${S.maxHr}. See ${link('My running profile')}.` : null,
      played.length ? `\n## Music\n\n- Songs played: ${played.length}${eased ? `\n- Times a calmer song came in because heart rate ran high: ${eased}` : ''}${own.map(o => `\n- ${clock(o.x.at)}: ${link(songName.get(o.song))}`).join('')}${own.length < played.length ? '\n- Songs from Spotify and starter songs are not listed.' : ''}` : null,
      `\n${back}`,
    ]));
  }
  for (const [w, rs] of weeks) {
    const real = rs.filter(r => !/ \(pretend\)$/.test(r.name)), sum = k => real.reduce((a, r) => a + (r[k] || 0), 0);
    out.push(note(`${FOLDER}/Weeks`, weekName(w), { tags: '[downbeat/week]', date: ymd(w), workouts: real.length, minutes: Math.round(sum('sec') / 60), [`distance_${u}`]: dist(sum('dist')) }, [
      `- Workouts: ${real.length}`, `- Distance: ${dist(sum('dist'))} ${u}`, `- Time: ${clock(sum('sec'))}`, real.length < rs.length ? '- Pretend runs are linked below but not counted.' : null,
      '\n## Workouts\n', ...rs.map(r => `- ${link(runName.get(r))}`), `\n${back}`,
    ]));
  }
  for (const s of songs) {
    const heard = runs.filter(r => (r.songs || []).some(x => x.title === s.title && !x.sp));
    out.push(note(`${FOLDER}/Songs`, songName.get(s), { tags: '[downbeat/song]', bpm: s.bpm, energy: s.energy }, [
      s.artist ? `- Artist: ${text(s.artist)}` : null, `- Beats a minute: ${s.bpm}${s.bpm <= 105 ? ` (two steps a beat: ${s.bpm * 2} steps a minute)` : ''}`, `- Length: ${clock(s.sec)}`,
      `- Energy: ${s.energy} of 5`, heard.length ? `\n## Played in\n\n${heard.map(r => `- ${link(runName.get(r))}`).join('\n')}` : null, `\n${back}`,
    ]));
  }
  for (const l of lists) {
    const id = l.url.match(/^https:\/\/open\.spotify\.com\/playlist\/(\w+)/)?.[1]; if (!id) continue;
    out.push(note(`${FOLDER}/Playlists`, listName.get(l), { tags: '[downbeat/playlist]', date: ymd(l.date), songs: l.count }, [
      `- For: ${text(l.name)}`, `- Songs: ${l.count}`, `- [Open in Spotify](https://open.spotify.com/playlist/${id})`,
      `\n<iframe src="https://open.spotify.com/embed/playlist/${id}" width="100%" height="380"></iframe>\n`, 'Spotify shows the songs live, so they are not copied into this note.', `\n${back}`,
    ]));
  }
  const plans = [...Object.values(E.presets(S.model.easyPace)), ...(S.plan.id === 'custom' ? [S.plan] : [])];
  for (const w of plans) out.push(note(`${FOLDER}/Plans`, fileName(`${w.name} plan`), { tags: '[downbeat/plan]', minutes: Math.round(E.totalSec(w.steps) / 60) }, [
    `| Step | Minutes | Pace per ${u} | Steps a minute | Heart rate limit |\n| --- | --- | --- | --- | --- |\n${w.steps.map(s => `| ${E.kinds[s.kind].name} | ${+(s.sec / 60).toFixed(1)} | ${pace(s.pace)} | ${Math.round(E.cadenceAt(s.pace, S.model))} | ${Math.round(S.maxHr * E.kinds[s.kind].cap)} |`).join('\n')}`,
    `\nThe numbers come from ${link('My running profile')}.`, `\n${back}`,
  ]));
  out.push(note(FOLDER, 'My running profile', { tags: '[downbeat/profile]' }, [
    `- Easy pace: ${pace(S.model.easyPace)} per ${u}`, `- Steps a minute at that pace: ${S.model.easyCadence}`, `- Highest heart rate: ${S.maxHr}`,
    '\nThese start as guesses until they are set in the app, under You, or learned from a Garmin run. Heart rate limits are a guide, not medical advice.', `\n${back}`,
  ]));
  const section = (t, names) => names.length ? `\n## ${t}\n\n${names.map(n => `- ${link(n)}`).join('\n')}` : null;
  out.push(note(FOLDER, HOME, { tags: "[downbeat]" }, [
    `Written by the [[Workout music app]]. Last saved ${ymd(Date.now())}.`, `\n- ${link('My running profile')}`,
    section('Weeks', [...weeks.keys()].reverse().map(weekName)), section('Workouts', runs.map(r => runName.get(r)).reverse()),
    section('Plans', plans.map(w => fileName(`${w.name} plan`))), section('Playlists', lists.map(l => listName.get(l)).reverse()), section('Songs I added', songs.map(s => songName.get(s))),
    '\nSongs brought in from Spotify stay in the app, because Spotify does not allow lasting copies of its song data.',
  ]));
  return out;
}

// Keep what the person wrote outside the marked part. Null means the note isn't ours.
export function merge(old, n) {
  if (old === null || !old.trim()) return n.head + n.body;
  const a = old.indexOf(START), b = old.indexOf(END, a);
  if (a < 0 || b < 0) return null;
  // Refresh our own properties at the top, but not tags or ones the person added.
  let top = old.slice(0, a);
  const front = top.match(/^---\n[\s\S]*?\n---/)?.[0];
  if (front) {
    let next = front;
    for (const line of n.head.split('\n---')[0].split('\n').slice(1)) {
      const key = line.split(':')[0];
      if (key !== 'tags') next = next.replace(new RegExp(`^${key}:.*$`, 'm'), () => line);
    }
    top = next + top.slice(front.length);
  }
  return top + n.body.trimEnd() + old.slice(b + END.length);
}

export async function writeNotes(root, notes) {
  let written = 0; const skipped = [];
  for (const n of notes) {
    const parts = n.path.split('/'), file = parts.pop();
    let dir = root; for (const p of parts) dir = await dir.getDirectoryHandle(p, { create: true });
    const h = await dir.getFileHandle(file, { create: true });
    const old = (await (await h.getFile()).text()).replace(/\r\n/g, '\n'), now = merge(old, n);
    if (now === null) { skipped.push(n.path); continue; }
    if (now !== old) { const w = await h.createWritable(); await w.write(now); await w.close(); }
    written++;
  }
  return { written, skipped };
}
