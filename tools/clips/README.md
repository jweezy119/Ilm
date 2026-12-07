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

## Any passage

```bash
npm run clip -- nt:John:3:16
./render.sh check clips/nt-john-3-16
./render.sh render clips/nt-john-3-16 -o renders/nt-john-3-16.mp4 --quality draft
```

`make-clip.mjs` fetches the verbatim passage and its TTS audio from the Ilm API
(`ILM_API_URL`, default production), writes a self-contained project under
`clips/<slug>/` (gitignored), and prints the render commands. Long verses are
split for TTS and the MP3 frames concatenated, the same way the API serves them.
The card shows only the stored text, citation and passageKey.

Possible next steps: render the original script with a bundled RTL font,
batch several passages into one clip, or add a "Recite" variant using the Quran
recitation audio instead of TTS.

## Why not AutoClip

[AutoClip](https://github.com/artbyjazi/autoclip) cuts *long existing footage*
into short clips (Whisper transcript → LLM highlight picking → 9:16 reframe →
burned captions). Ilm has no long-form video to cut, and its highlight stage is
an LLM choosing moments. It would fit later if Ilm produced podcast or lecture
video that needed clipping; it is not a way to create a clip from a verse.
