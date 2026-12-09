# The film

The film that presents repath, and the project that renders it. 1920 by 1080, 60 frames a second,
50 seconds.

It is made of the app itself. The page of the film mounts the page of the app from `web/`, with
its engine, and what happens in it is done with a real pointer and real keys: the parts are put
down, the wires are routed and the circuits are solved while the film is recorded.

- `out/` — the finished film, in three files: the silent master (`repath.mp4`), the one with
  sound (`repath-sound.mp4`) and the cut for X (`repath-x.mp4`).
- `score.mjs` — what happens, and when. The picture and the sound both read it.
- `src/` — the page: the stage, the words over each chapter, the mark, the pointer.
- `serve.mjs` — serves that page on 127.0.0.1:5199.
- `record.mjs` — renders the film frame by frame in a headless browser and hands the frames to
  ffmpeg. The clock of the page is moved by hand, so the result is the same on every machine.
- `sound.mjs` — the sound, made from the score.
- `tools/` — the cut for X, and a sheet of stills.

## To render it again

The film takes what it needs from the app in `web/`, so build the engine and install the app's
dependencies first. It also needs `ffmpeg` on the PATH (or its path in `FFMPEG`).

```sh
(cd web && npm ci && npm run wasm)
cd brand/video
node record.mjs        # out/repath.mp4
node sound.mjs         # out/repath-sound.mp4
node tools/x.mjs       # out/repath-x.mp4
```

To look at one moment and not the whole film:

```sh
node record.mjs --at 12.5,22.9          # out/stills/<seconds>.png
node record.mjs --range 6,14,0.25
node serve.mjs                          # the page in a browser; add ?at=<beat> to the address
```

One render at a time: each one holds port 5199.
