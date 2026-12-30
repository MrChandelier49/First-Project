import test from 'node:test';
import assert from 'node:assert/strict';
import * as N from '../js/notes.js';

const samples = Array.from({ length: 121 }, (_, i) => ({ t: i * 10, dist: i * 30, hr: 150, cad: 168 }));
const S = {
  unit: 'km', maxHr: 194, model: { easyPace: 354, easyCadence: 164, slope: 7 }, plan: { id: 'easy' },
  runs: [
    { id: 'a', name: 'Lunch: run / [test]', date: new Date(2026, 11, 29, 12, 5).getTime(), sec: 1200, dist: 3600, samples, imported: true,
      songs: [{ title: 'Secret Spotify', at: 0, beat: 164, sp: true }, { title: 'Mine', at: 200, beat: 164 }] },
    { id: 's', name: 'Sample one', date: Date.now(), sec: 9, dist: 9, sample: true },
  ],
  songs: [{ id: 'sp:1', uri: 'spotify:track:1', title: 'Secret Spotify', artist: 'Hidden Artist', bpm: 164, sec: 200, energy: 3 },
    { id: 'u1', title: 'Mine', artist: 'Me', bpm: 82, sec: 200, energy: 3 }],
  playlists: [{ name: 'Easy run', url: 'https://open.spotify.com/playlist/AbC1', date: new Date(2026, 11, 29, 9).getTime(), count: 9 }],
};
const notes = N.buildNotes(S), all = notes.map(n => n.path + n.head + n.body).join('\n');

test('no Spotify song data and no sample runs reach the notes', () => {
  assert.ok(!/Secret Spotify|Hidden Artist|spotify:track|Sample one/.test(all));
  assert.match(all, /embed\/playlist\/AbC1/);
});
test('every link inside the notes points to a note that exists', () => {
  const names = new Set(notes.map(n => n.path.split('/').pop().slice(0, -3)));
  assert.equal(names.size, notes.length);
  for (const [, l] of all.matchAll(/\[\[(.*?)\]\]/g)) assert.ok(names.has(l) || l === 'Workout music app', l);
  assert.ok(notes.every(n => n.path.startsWith('Downbeat/') && !/[\\:*?"<>|#^[\]]/.test(n.path)));
});
test('splits', () => {
  const s = N.splits(S.runs[0], 1000);
  assert.equal(s.length, 3); assert.ok(Math.abs(s[0].sec - 333.3) < 0.1); assert.ok(Math.abs(s[2].sec - 333.3) < 0.1); assert.equal(s[1].hr, 150);
});
test('saving again keeps what the person wrote and leaves other notes alone', () => {
  const n = notes[0], first = N.merge(null, n);
  assert.equal(N.merge(first, n), first);
  const edited = first.replace('# ', 'my own words\n# ') + '\nfelt great\n';
  const again = N.merge(edited, { ...n, body: n.body.replace('Time: 20:00', 'Time: 21:00') });
  assert.match(again, /my own words/); assert.match(again, /felt great/); assert.match(again, /21:00/); assert.ok(!again.includes('Time: 20:00'));
  assert.equal(N.merge('someone else wrote this', n), null);
});
test('properties refresh, but tags and added ones stay', () => {
  const n = notes.find(x => x.path.includes('/Weeks/')), first = N.merge(null, n);
  const mine = first.replace('tags: [downbeat/week]', 'tags: [mine]\nmood: good');
  const out = N.merge(mine, { ...n, head: n.head.replace('workouts: 1', 'workouts: 4') });
  assert.match(out, /workouts: 4/); assert.match(out, /tags: \[mine\]/); assert.match(out, /mood: good/);
});
