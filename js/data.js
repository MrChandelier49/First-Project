// Made-up songs, so the app can be tried before Spotify is connected.
// Title, artist, beats per minute, length, energy from 1 (calm) to 5 (all out).
const rows = `
Slow Harbor|Mira Vale|69|4:05|1
Window Seat|Tall Pines|71|3:48|1
Porch Light|Mira Vale|73|4:12|1
Long Way Down|Ember & Ash|75|3:56|1
Soft Landing|Night Ferry|77|4:20|1
Paper Lanterns|Tall Pines|79|3:39|1
Second Wind|Ember & Ash|80|3:31|2
Morning Shift|The Overpass|80|3:22|2
Loose Laces|Kid Meridian|81|3:14|2
Sunday Miles|Night Ferry|81|4:02|2
Corner Store|The Overpass|82|3:27|3
Good Company|Kid Meridian|82|3:41|3
Halfway There|Juno Park|83|3:18|3
Blue Hour|Night Ferry|140|3:50|1
Drift|Mira Vale|145|4:08|1
Easy Does It|Tall Pines|151|3:36|1
Low Tide|Night Ferry|157|3:58|1
Warm Engine|The Overpass|160|3:24|2
First Light|Juno Park|161|3:33|2
Shake It Loose|Kid Meridian|161|2:58|2
Steady Hands|Ember & Ash|163|3:44|3
River Road|Tall Pines|164|3:29|3
Copper Wire|Static Bloom|164|3:12|3
Open Lanes|Juno Park|165|3:52|3
Keep the Light On|The Overpass|165|3:21|3
Hold the Line|Static Bloom|166|3:26|4
Redline Radio|Voltage Club|167|3:09|4
City in Motion|Juno Park|167|3:37|4
No Brakes|Voltage Club|168|3:04|4
Up and Over|Kid Meridian|168|3:16|5
Last Lap|Voltage Club|169|3:11|5
Firework Season|Static Bloom|170|3:28|5
Big Finish|Voltage Club|171|3:02|5
Lightning Drill|Static Bloom|172|3:07|5
Sprint Weather|Voltage Club|174|3:19|5
Finish Line Kids|Juno Park|85|3:13|5`;
export const songs = rows.trim().split('\n').map((r, i) => {
  const [title, artist, bpm, len, energy] = r.split('|');
  const [m, s] = len.split(':').map(Number);
  return { id: `demo${i}`, title, artist, bpm: +bpm, sec: m * 60 + s, energy: +energy, demo: true };
});
