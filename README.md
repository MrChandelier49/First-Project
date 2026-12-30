# Downbeat (working name)

Open the app: https://mrchandelier49.github.io/First-Project/

A workout log that builds playlists to match your running pace, and brings in calmer songs when your heart rate runs high.

This first version is a web page with made-up songs and a pretend runner. Spotify can be connected from the app's own web address. Garmin and Apple are not connected.

## What works

- **Plan:** pick or edit a workout and get a playlist whose beat matches your step rate.
- **Run:** play out a pretend run and watch the music react to heart rate.
- **Log:** save workouts, add them by hand, or import a TCX file exported from Garmin Connect.
- **Music:** add your own songs, with a tap-the-beat button for tempo.
- **Spotify:** sign in, bring in your liked songs, and save a workout playlist to your account. Song tempo comes from [ReccoBeats](https://reccobeats.com/docs/documentation/terms-of-service), a free outside service.
- **Obsidian:** save workouts, weeks, plans, playlist links and your own songs as linked notes, in Chrome or Edge on a computer. Songs from Spotify are left out, because [its terms](https://developer.spotify.com/terms) don't allow lasting copies.
- **You:** set your easy pace, step rate and highest heart rate, or learn pace and steps from an imported run.

Everything is saved in the browser you use.

## What the real app has to work around

Checked 30 December 2026.

| Need | What we found | Plan |
| --- | --- | --- |
| Song tempo | Spotify stopped giving new apps tempo data in November 2024, and its [policy](https://developer.spotify.com/policy) says not to analyze its content | Look it up on ReccoBeats, or tap the beat. ReccoBeats says data tied to Spotify song IDs is still covered by Spotify's terms, so check this before any public launch |
| Spotify playlists | Allowed, but a new app is [limited to five users and the developer needs Premium](https://developer.spotify.com/blog/2026-02-06-update-on-developer-access-and-platform-security) | Fine for personal use. A public launch would need Spotify's approval |
| Live heart rate | The Forerunner 235 [broadcasts over ANT+](https://www8.garmin.com/manuals/webhelp/forerunner230/EN-US/GUID-0C4E7DFB-E1C4-4EA8-885B-4DF88B3CD341.html), which iPhones can't receive | A Bluetooth heart-rate strap. A custom watch app might also work, but is untested |
| Heart rate after a run | Garmin Connect can export it | Import works in this version |
| iPhone app from Windows | [Possible with a cloud build](https://expo.dev/blog/apple-developer-program-explained-free-vs-paid), which needs Apple's $99 a year program | Decide once the web version feels right |

## Next steps

1. Use real songs and a real Garmin run to check that the matching feels right.
2. Let the app change Spotify songs during a run.
3. Build the iPhone app with GPS and a Bluetooth heart-rate strap.

## For developers

No build step. `npm start` serves the page, and `npm test` checks the matching and coaching rules in `js/engine.js`.

The step-rate line, heart-rate limits and coaching timings are starting guesses. They have not been tested on real runs.
