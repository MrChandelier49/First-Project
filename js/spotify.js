// Spotify sign-in (no secret needed), reading saved songs, and saving playlists.
// The sign-in lives only in this browser.
const KEY = 'downbeat-spotify';
const SCOPES = 'user-library-read playlist-modify-private';
const API = 'https://api.spotify.com/v1';
const TOKEN = 'https://accounts.spotify.com/api/token';
const wait = ms => new Promise(r => setTimeout(r, ms));

const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
const store = v => localStorage.setItem(KEY, JSON.stringify(v));

export const redirectUri = () => location.origin + location.pathname;
export const clientId = () => load().clientId || '';
export const connected = () => !!load().refresh;
export const disconnect = () => store({ clientId: clientId() });

const b64 = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = () => b64(crypto.getRandomValues(new Uint8Array(48)));

export async function signIn(id) {
  const verifier = random(), state = random();
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  store({ clientId: id, verifier, state });
  location.assign('https://accounts.spotify.com/authorize?' + new URLSearchParams({
    client_id: id, response_type: 'code', redirect_uri: redirectUri(), scope: SCOPES, state,
    code_challenge_method: 'S256', code_challenge: b64(new Uint8Array(hash)),
  }));
}

async function token(params) {
  const s = load();
  const res = await fetch(TOKEN, { method: 'POST', body: new URLSearchParams({ client_id: s.clientId, ...params }) });
  if (!res.ok) {
    if (res.status === 400 || res.status === 401) disconnect();
    throw new Error('Spotify sign-in did not go through. Connect again.');
  }
  const t = await res.json();
  store({ clientId: s.clientId, access: t.access_token, refresh: t.refresh_token || s.refresh, until: Date.now() + (t.expires_in - 60) * 1000 });
  return t.access_token;
}

// Call on page load. Returns true when the person has just come back from signing in.
export async function finishSignIn() {
  const q = new URLSearchParams(location.search);
  if (!q.has('state') || !(q.has('code') || q.has('error'))) return false;
  const s = load();
  history.replaceState(null, '', location.pathname + '#music');
  if (q.get('state') !== s.state) throw new Error('That sign-in was out of date. Connect again.');
  if (q.has('error')) throw new Error('Spotify was not connected.');
  await token({ grant_type: 'authorization_code', code: q.get('code'), redirect_uri: redirectUri(), code_verifier: s.verifier });
  return true;
}

async function call(path, opts = {}, tries = 0) {
  const s = load();
  const access = s.until > Date.now() ? s.access : await token({ grant_type: 'refresh_token', refresh_token: s.refresh });
  const res = await fetch(API + path, { ...opts, headers: { Authorization: `Bearer ${access}`, 'Content-Type': 'application/json' } });
  if (res.status === 429 && tries < 3) {
    const sec = +res.headers.get('Retry-After') || 2;
    if (sec <= 30) { await wait(sec * 1000); return call(path, opts, tries + 1); }
    throw new Error('Spotify asked us to slow down. Try again later.');
  }
  if (res.status === 401 && tries < 1) { store({ ...load(), until: 0 }); return call(path, opts, tries + 1); }
  if (res.status === 403) throw new Error('Spotify refused. Check that your account has Premium and is listed under User Management in your Spotify app.');
  if (!res.ok) throw new Error(`Spotify answered with an error (${res.status}). Try again.`);
  return res.json();
}

export async function savedSongs(max, progress) {
  const out = [];
  for (let offset = 0; offset < max; offset += 50) {
    const page = await call(`/me/tracks?limit=50&offset=${offset}`);
    for (const { track: t } of page.items) {
      if (t?.id && !t.is_local) out.push({ id: `sp:${t.id}`, uri: t.uri, title: t.name, artist: t.artists.map(a => a.name).join(', '), sec: Math.round(t.duration_ms / 1000) });
    }
    progress?.(out.length);
    if (!page.next) break;
  }
  return out;
}

// Spotify no longer shares tempo with new apps, so it comes from ReccoBeats.
export async function addTempo(songs, progress) {
  const found = new Map();
  for (let i = 0; i < songs.length; i += 40) {
    const ids = songs.slice(i, i + 40).map(s => s.id.slice(3));
    const url = `https://api.reccobeats.com/v1/audio-features?ids=${ids.join(',')}`;
    let res = await fetch(url);
    if (res.status === 429) { await wait(Math.min(30, +res.headers.get('Retry-After') || 5) * 1000); res = await fetch(url); }
    if (res.ok) for (const f of (await res.json()).content || []) {
      const id = f.href?.match(/track\/(\w+)/)?.[1];
      if (id && f.tempo >= 40 && f.tempo <= 220) found.set(`sp:${id}`, f);
    } else if (res.status !== 404) throw new Error('The song tempo service is not answering. Try again later.');
    progress?.(Math.min(i + 40, songs.length));
  }
  const withBeat = [], without = [];
  for (const s of songs) {
    const f = found.get(s.id);
    if (f) withBeat.push({ ...s, bpm: Math.round(f.tempo), energy: Math.min(5, Math.max(1, Math.ceil((f.energy ?? 0.5) * 5))) });
    else without.push(s);
  }
  return { withBeat, without };
}

export async function savePlaylist(name, uris) {
  const p = await call('/me/playlists', { method: 'POST', body: JSON.stringify({ name, public: false, description: 'Made with Downbeat' }) });
  for (let i = 0; i < uris.length; i += 100) {
    await call(`/playlists/${p.id}/items`, { method: 'POST', body: JSON.stringify({ uris: uris.slice(i, i + 100) }) });
  }
  return p.external_urls?.spotify || `https://open.spotify.com/playlist/${p.id}`;
}
