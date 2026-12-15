# 🏸 Shuttle Stats

A badminton training and stats app. Log matches rally by rally, see where you win and lose points, and get a ranked list of what to work on, with drills.

Plain HTML, CSS and JavaScript (ES modules). There's no build step and no backend. All data stays on your device in IndexedDB, and the app works offline as an installable PWA.

## Features

- **Quick logger.** Each rally takes three taps: the **zone** on your half of the court, the **final shot**, then the **outcome**. The forehand/backhand and rally-length toggles keep their last value. Scoring follows badminton rules: 21 points, win by 2, capped at 30, best of 3. The app tracks the server and service court (right on even, left on odd), and flags game point, match point and the interval at 11. There's an undo button. In doubles, a lost-point error takes one extra tap to say who made it (you or your partner).
- **Log from video.** Choose "From a video" when creating a match, or tap **🎬 Video** in the logger, then pick a video file on your device. The video plays next to the logger. Your first tap on a rally pauses it (you can turn this off) and the outcome tap resumes it. Every rally is stamped with the video time. There's frame stepping, a speed control from 0.25× to 2×, and keyboard shortcuts for laptops (below). The video is never uploaded or copied into the app; it only remembers the file's name and size, so pick the same file again to carry on where you left off.
- **Match summary.** Shows the result, a momentum chart for each game, a zone heatmap, unforced errors by shot, and the shot+zone pair that cost you the most points ("biggest leak").
- **Rally clips.** For matches logged from video, the summary lists every rally as a clip. Filter by outcome (e.g. "my unforced errors"), zone and shot, then play one clip or all of them in a row. Tapping a zone on the heatmap shows that zone's rallies.
- **Dashboard.** You can filter by mode (singles/doubles) and date range. It shows:
  - points won on serve vs receive
  - unforced errors by shot
  - a court heatmap of points lost by zone
  - win rate by rally length
  - clutch stats (either score 18+, and after losing 3+ points in a row)
  - attacking vs defensive shot mix
- **Work on this.** Every shot type, zone, rally length, serve/receive and clutch category is scored. Your top 3 weaknesses come with the numbers behind them and 2–3 singles drills from the built-in library. Singles and doubles are ranked separately.
- **Progress.** A weekly line chart for each of your current top weaknesses, plus points won per week.
- **Data.** Export and import everything as JSON, export rallies as CSV, switch between dark and light themes, and add or remove demo data.

## Keyboard shortcuts (logging from video)

| Keys | Action |
|---|---|
| Space | Play / pause |
| ← → | Back / forward 1 s (Shift: 5 s) |
| , . | Previous / next frame |
| [ ] | Slower / faster |
| Q W · A S · Z X | Zone: front, mid, back (left key = left zone) |
| V C D M N K L R P B | Serve, clear, drop, smash, net shot, net kill, lift, drive, push, block |
| 1 2 3 | Won: my winner, opponent forced error, opponent error |
| 4 5 6 | Lost: opponent winner, my forced error, my error |
| F | Toggle forehand / backhand |
| ? | Show what every logger button means |
| 7 8 9 | Short / medium / long rally |
| U or Backspace | Undo |

Phones usually record MP4 (H.264 or HEVC). Chrome, Safari and Edge play H.264. HEVC plays on Safari, and in Chrome only on some devices.

## How the numbers work

- **Final shot** is the last shot of the rally. For a winner it's the shot that won the point; for an error it's the shot that went out or into the net.
- **Zone** is where you were on your half when the rally ended. It's seen from your side, facing the net.
- **Weakness score.** For each category, points lost per rally, with your unforced errors counted as 1.5 points. Small samples are pulled toward your overall average by 20 rallies' worth, so one bad day doesn't dominate. A category needs **at least 15 rallies** to be ranked. Partner errors in doubles are left out, because they aren't your weakness.
- **Drill choice.** If most of the points in a shot category are your own errors, you get technique drills. If most are the opponent's winners, you get drills on how to respond.
- **Attacking shots** are smash, drop, net kill, drive and push. **Defensive shots** are clear, lift, net shot and block. Serves are counted separately.

## 3D replay from video (beta)

Turn a singles video into a 3D replay of both players. Open it from a match's page ("3D replay") so
the result is saved with that match, or from **Data → 3D replay from a video** for any video.

1. **Mark the court.** Tap a dot on the court diagram, then the same spot on the video. You need at
   least 4 points spread over both halves. Any visible line crossing works, so side-on footage is
   fine. A yellow court is drawn over the video so you can check the fit.
2. **Track.** It finds both players in every sample (5 or 10 a second) and works out their 3D
   poses. A person detector (EfficientDet-Lite0) finds the people standing on the court, so a
   player who stands still, like a feeder in a drill, is still found, and the umpire and line
   judges beside the court are ignored. Moving-pixel blobs fill in when it misses someone. MediaPipe
   Pose then places the feet and joints. It all runs in the browser, and nothing is uploaded. Expect
   it to take roughly as long as the video.
3. **Watch.** You get an orbitable 3D court (video angle, behind, side, top) that plays in sync with
   the video. Each player gets a movement heatmap, time in each zone and distance covered. On a
   match, pick which player is you, and the match page shows your numbers.

**Rallies and shots (beta).** With "Shuttle" on (the default), tracking also follows the shuttle in
every frame. The replay then marks each rally on the timeline, counts the shots in each one and who
hit them, and draws the shuttle's trail over the "Video angle" view. N / P jump between rallies. The
counts are approximate: the shuttle is a speck only a few pixels across, so fast, flat shots against
a busy background are often missed. 1080p at 60 fps, filmed from behind the baseline, helps a lot.
With the shuttle on, tracking runs no faster than the video plays (`lab/shuttle-core.js`).

Works best with a fixed camera (tripod) that sees the whole court. Singles only for now.
iPhone videos are usually HEVC, which Chrome on Windows and Linux often can't show (it plays the
sound only). The page says so; use Safari, convert the video to MP4 (H.264), or film with
Settings → Camera → Formats → Most Compatible. Replays are
stored on this device but aren't in the JSON backup; use "Download data" on the replay page to keep one.

`lab/tracker/` holds the original Python prototype of the same pipeline.

## Run locally

Any static file server works. ES modules and the service worker won't run from `file://`.

```sh
python3 -m http.server 8080
# open http://localhost:8080
```

## Deploy to GitHub Pages

1. Push this repository to GitHub.
2. Go to **Settings → Pages → Build and deployment**, choose **Deploy from a branch**, select your branch and the `/ (root)` folder, then save.
3. After a minute the app is live at `https://<user>.github.io/<repo>/`.

Every path is relative, so the app works under the `/<repo>/` sub-path. `.nojekyll` stops GitHub from processing the files.

**Install on your phone.** Open the Pages URL. On Android/Chrome, use **Add to Home screen / Install app**. On iPhone/Safari, use **Share → Add to Home Screen**.

**After changing any file**, bump `VERSION` in `sw.js` so installed copies pick up the update. If you add a file, also add it to the `ASSETS` list (a test checks this).

## Tests

```sh
npm test   # node --test: scoring rules, stats, weakness ranking, drills, video clips, import/export, PWA file list
```

Requires Node 18+. There are no dependencies to install.

## Project layout

```
index.html              app shell + bottom tab bar
manifest.webmanifest    PWA manifest
sw.js                   offline cache (app shell)
css/styles.css          mobile-first styles, dark + light themes
js/app.js               hash router
js/db.js                IndexedDB (matches, rallies) + small prefs
js/scoring.js           badminton scoring rules (pure)
js/stats.js             dashboard statistics (pure)
js/weakness.js          weakness scoring + weekly trends (pure)
js/drills.js            drill library + category → drill plan
js/charts.js            SVG bars, segmented bar, line chart, tooltips
js/court.js             SVG half-court (logger + heatmap)
js/widgets.js           stat cards shared by dashboard and summary
js/io.js                JSON / CSV export, validated import
js/video.js             video player, clip ranges, file matching
js/demo.js              demo data generator
js/views/*.js           one module per screen
tests/*.test.js         unit tests
lab/replay.html         3D replay page (main.js controller, replay.js 3D viewer)
lab/calib.js            court-marking screen
lab/tracker.js          in-browser player tracking (person detector + MediaPipe Pose)
lab/track-core.js       calibration, camera solve, identity, analysis (pure, tested)
lab/shuttle-core.js     shuttle specks → flights → rallies and shots (pure, tested)
lab/vendor/             three.js (minimal bundle), MediaPipe tasks-vision, pose and person models
lab/tracker/            original offline tracker (Python prototype)
```
