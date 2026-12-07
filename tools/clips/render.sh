#!/usr/bin/env bash
# Render a HyperFrames composition with a locally installed FFmpeg.
#
# HyperFrames looks for `ffmpeg`/`ffprobe` on PATH. We do not have root here,
# so the binaries come from the ffmpeg-static / ffprobe-static packages and are
# linked into .bin. Every argument is passed straight to the HyperFrames CLI.
#
#   ./render.sh check verse-clip
#   ./render.sh snapshot verse-clip --at 1,5,9
#   ./render.sh render verse-clip -o renders/verse.mp4 --quality draft
set -euo pipefail
cd "$(dirname "$0")"

mkdir -p .bin renders
ln -sf "$(node -e "console.log(require('ffmpeg-static'))")" .bin/ffmpeg
ln -sf "$(node -e "console.log(require('ffprobe-static').path)")" .bin/ffprobe

PATH="$PWD/.bin:$PATH" \
HYPERFRAMES_FFMPEG_PATH="$PWD/.bin/ffmpeg" \
HYPERFRAMES_FFPROBE_PATH="$PWD/.bin/ffprobe" \
exec npx hyperframes "$@"
