# Videos

The film that presents repath, and ten short videos of one feature each. They are the real app with a
real pointer and real keys: a score moves them, the clock of the page is moved by hand, and each frame
is drawn when it is due. The sound is made from the same score. No music, picture or recording is
downloaded.

| Folder | What it says |
|---|---|
| `film` | Everything once, in 72 s |
| `01-breadboard` | A drawing becomes a breadboard, and is a drawing again |
| `02-walk-around` | A breadboard in 3D has a back |
| `03-sketch` | An Arduino sketch is changed, compiled and run in the page |
| `04-debug` | A sketch stops at a line and shows its variables |
| `05-decode` | SPI, I²C and a serial line, read |
| `06-scope` | XY, measurements and math |
| `07-bench` | A curve tracer and a pattern generator |
| `08-faults` | An LED burns, a pin floats, a rail has no power |
| `09-agent` | A recorded session of an agent on the MCP server |
| `10-link` | A link that holds the circuit, and a live circuit in a page |

## Draw them

Needs `npm ci`, `npm run wasm` and `npm run avr` in `web/`, and ffmpeg on the PATH or in `FFMPEG`.

```sh
node record.mjs 01-breadboard --list              # the scenes, and when each one starts
node record.mjs 01-breadboard --at 2,5.5 --size 0.5   # look at some moments
node record.mjs 01-breadboard --size 0.5 --fps 30     # a draft
node record.mjs 01-breadboard --shape both            # 1920x1080 and 1080x1920
node tools/sheet.mjs 01-breadboard-wide               # a contact sheet
node record.mjs film --sound pulse --over a.mp4 --to b.mp4   # the same picture, another sound
```

The head of `record.mjs` has every option. Everything goes to `out/`, which is not in git.

A full render keeps a processor busy for a long time, so the **Film** workflow does it: each video is cut
in lots, drawn side by side, and joined. Its artifacts are kept for 7 days.

## Write one

A video is a folder in `videos/` with a `score.mjs`, and the circuits and sketches it needs. A scene is
a circuit, a few words and a hand. It starts from nothing, so scenes are drawn in any order.

- `kit/score.mjs` is how a score is written, and the two shapes.
- `kit/app.mjs` is **the one file that knows what the app looks like**: where a button is, and how a hand
  places a part or makes a breadboard. When the app changes, change it there and no score changes.
- `kit/scenes.mjs` has the opening and the end that they share.
- `kit/sound.mjs` has the sound of every video in one setting, `STYLE`: `calm`, `quiet` or `pulse`. Each is a
  file of `kit/sound/`. A scene that starts a new `chapter` is where the music changes.
- `kit/page/` is the stage: the words, the pointer, the finger, and the cards.

A score finds things by role and label, or by the name of a part, a pin or a hole. Never by a place in
pixels.

Words are few and large: a video has to work with no sound. They must be true of the app that is online.
