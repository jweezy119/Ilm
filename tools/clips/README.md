# Local clip renderer

Zero-cost vertical video for Ilm passages, rendered on your own machine with
[HyperFrames](https://github.com/heygen-com/hyperframes) (Apache 2.0). No render
server, no GPU rental, no per-clip fee.

`verse-clip/` is a working 1080×1920 composition: John 3:16, its TTS audio, an
11-second animated card. `renders/verse.mp4` was produced here in 9.6 seconds.

## Requirements

- Node.js >= 22.19
- `npm install` in this folder (HyperFrames CLI, `ffmpeg-static`, `ffprobe-static`)
- The first render downloads a headless Chrome build (~150 MB), cached under
  `~/.cache`

Nothing needs root. `render.sh` links the static FFmpeg binaries into `.bin`
and points HyperFrames at them.

## Render

```bash
./render.sh check verse-clip      # lint, layout, contrast, audio, motion
./render.sh snapshot verse-clip --at 1,5,9
./render.sh render verse-clip -o renders/verse.mp4 --quality draft
```

The output is H.264 / 1080×1920 / `yuv420p` with AAC audio, which Instagram
Reels, YouTube Shorts and TikTok all accept. `--quality delivery` is the final
quality; `draft` is what the 9.6s render above used.

## Editing

`verse-clip/index.html` is the whole video: HTML, CSS and a paused GSAP
timeline. The verse text, reference and passageKey are plain markup; the audio
is `verse-clip/assets/voice.mp3`. Change them and re-render.

Rules that matter (enforced by `check`): every timed element needs
`class="clip"`, `data-start` and `data-duration`; keep content inside the
288–1248 px safe band; never fetch the network or use `Date.now()` at render
time.

## Next step

The composition is still hand-written for one verse. The obvious follow-up is a
small script that takes a `passageKey`, fetches the passage and TTS from the
Ilm API, and writes a fresh composition folder, so any verse can be rendered
without editing HTML.

## Why not AutoClip

[AutoClip](https://github.com/artbyjazi/autoclip) cuts *long existing footage*
into short clips (Whisper transcript → LLM highlight picking → 9:16 reframe →
burned captions). Ilm has no long-form video to cut, and its highlight stage is
an LLM choosing moments. It would fit later if Ilm produced podcast or lecture
video that needed clipping; it is not a way to create a clip from a verse.
