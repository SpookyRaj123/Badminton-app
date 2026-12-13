# Video tracker (prototype)

Offline Python scripts that turn a badminton video filmed from a **fixed camera** into a tracking
file for the [3D replay page](../replay.html): both players' floor positions, 3D joints and the camera.

This was the prototype. The app now does the same thing in the browser (`lab/tracker.js` and
`lab/track-core.js`), with a few fixes these scripts lack: it rejects pose feet above the horizon or
far from the player, and it assigns players near the net using where they were a moment ago. Use
these scripts for experiments.

## Setup

```sh
python3 -m venv cv
./cv/bin/pip install "mediapipe==0.10.21" "opencv-python-headless<4.11" "numpy<2"
```

Make a working folder with your video at `clip/clip.mp4` and an empty `proto/` folder. Run every
script from that working folder. A clean frame with the whole court and no title overlay goes in
`proto/frame2.png`:

```sh
ffmpeg -ss 5 -i clip/clip.mp4 -frames:v 1 proto/frame2.png
```

## Steps

| Step | Script | What it does |
| --- | --- | --- |
| 1 | `calibrate.py` (any video) **or** `lines.py` → `merge.py` → `fit.py` | Court calibration: a homography from court metres to pixels (`proto/H.npy`). |
| 2 | `camera.py` | Solves the camera's focal length, position and angle from the calibration (`proto/camera.json`). |
| 3 | `track.py STEP LIMIT OUT` | Finds both players in every STEP-th frame. It uses background subtraction, then MediaPipe Pose for feet and 3D joints. Example: `track.py 3 1e9 proto/tracks.json` runs at 10 samples/s for the whole video. |
| 4 | `analyze.py IN OUT` | Works out who is who from shirt colour, which survives end changes. It maps positions onto each player's own half and lifts the joints into court 3D. It also adds heatmaps, time by zone and distance covered. |

Open the result in `lab/replay.html` ("Open tracking data") and add the same video to watch them in sync.

## Known limits

- The automatic line detection (`merge.py`, `fit.py`) was tuned on the first test clip. Its watermark
  masks and line numbers are specific to that clip. For a new video, use `calibrate.py` with four
  clicked corners.
- `camera.py` uses the near net post's top as an extra clue. Update its pixel position for your
  video, or drop it.
- `track.py` also masks the test clip's watermarks (`floor[400:, ...] = 0`); remove those lines.
- It handles one player per half, so singles only. Doubles needs a per-half tracker for two people.
- No shuttle yet. It needs at least 720p at 60 fps, ideally filmed from behind the baseline.
