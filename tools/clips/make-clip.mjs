#!/usr/bin/env node
/**
 * Build a HyperFrames composition for any Ilm passage.
 *
 *   node make-clip.mjs nt:John:3:16
 *   ./render.sh render clips/nt-john-3-16 -o renders/john-3-16.mp4 --quality draft
 *
 * Fetches the verbatim passage and its spoken audio from the Ilm API, then
 * writes a self-contained project (index.html + assets/voice.mp3). Nothing is
 * generated: the card carries the stored translation, its citation and the
 * passageKey, and the audio is the same TTS the app serves.
 */

import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import ffprobe from 'ffprobe-static';

const API = (process.env.ILM_API_URL ?? 'https://ilm-api.fly.dev').replace(/\/+$/, '');
const LANG = process.env.ILM_CLIP_LANG ?? 'en';

const CORPUS = {
  quran: 'QURAN',
  torah: 'TORAH',
  talmud: 'TALMUD',
  ot: 'OLD TESTAMENT',
  nt: 'NEW TESTAMENT',
  enoch: '1 ENOCH',
  gita: 'BHAGAVAD GITA',
  dhammapada: 'DHAMMAPADA',
  tao: 'TAO TE CHING',
};

const esc = (value) =>
  String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/** Split a long verse on sentence/word boundaries; the TTS route caps at 500. */
function splitSpeech(text, max = 450) {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return [clean];

  const chunks = [];
  let buffer = '';
  for (const sentence of clean.match(/[^.!?]+[.!?]*\s*/g) ?? [clean]) {
    if (sentence.length > max) {
      for (const word of sentence.split(/\s+/)) {
        if (buffer && buffer.length + word.length + 1 > max) {
          chunks.push(buffer.trim());
          buffer = '';
        }
        buffer += (buffer ? ' ' : '') + word;
      }
    } else if (buffer && buffer.length + sentence.length > max) {
      chunks.push(buffer.trim());
      buffer = sentence;
    } else {
      buffer += sentence;
    }
  }
  if (buffer.trim()) chunks.push(buffer.trim());
  return chunks;
}

function audioSeconds(file) {
  try {
    const out = execFileSync(ffprobe.path, [
      '-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', file,
    ]);
    const seconds = Number(String(out).trim());
    return Number.isFinite(seconds) && seconds > 0 ? seconds : 8;
  } catch {
    return 8;
  }
}

function composition({ text, original, originalLang, reference, passageKey, corpus, audioDuration, videoDuration }) {
  const baseFont = text.length > 380 ? 44 : text.length > 260 ? 50 : text.length > 160 ? 56 : 62;
  // Leave room for the original script above the translation.
  const fontSize = original ? baseFont - 6 : baseFont;
  const originalFont = original && original.length > 140 ? 34 : 40;

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=1080, height=1920" />
    <script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script>
    <style>
      :root { --ground: #0c0a09; --ink: #fafaf9; --muted: #a8a29e; --accent: #34d399; }
      * { margin: 0; padding: 0; box-sizing: border-box; }
      html, body { width: 1080px; height: 1920px; overflow: hidden; background: var(--ground); }
      #root { position: relative; width: 100%; height: 100%; color: var(--ink); font-family: 'EB Garamond', Georgia, serif; }
      #glow { position: absolute; inset: 0; }
      #glow-inner { position: absolute; inset: 0; background: radial-gradient(60% 45% at 50% 42%, rgba(52,211,153,.16), rgba(12,10,9,0) 70%); transform-origin: 50% 42%; }
      #stage { position: absolute; top: 300px; left: 130px; width: 820px; height: 940px; display: flex; flex-direction: column; justify-content: space-between; }
      .head { display: flex; align-items: center; justify-content: space-between; }
      .brand { font-family: Inter, Helvetica, sans-serif; font-size: 30px; letter-spacing: 10px; color: var(--accent); font-weight: 700; }
      .chip { font-family: Inter, Helvetica, sans-serif; font-size: 28px; letter-spacing: 2px; color: #a7f3d0; border: 1px solid #059669; background: #064e3b; padding: 8px 18px; border-radius: 999px; }
      .verse { font-size: ${fontSize}px; line-height: 1.28; max-width: 780px; font-weight: 400; }
      /* dir=auto plus font fallback: the headless browser picks the RTL face
         for Arabic/Hebrew glyphs. A cloud render without those fonts would
         need them bundled, which the local path does not. */
      .original { font-size: ${originalFont}px; line-height: 1.5; max-width: 780px; color: #d6d3d1; margin-bottom: 22px; }
      .ref { font-family: Inter, Helvetica, sans-serif; font-size: 28px; color: var(--muted); margin-top: 30px; }
      .key { font-family: 'JetBrains Mono', monospace; font-size: 28px; color: #a8a29e; margin-top: 10px; }
      .foot { display: flex; justify-content: space-between; font-family: Inter, Helvetica, sans-serif; font-size: 28px; color: #a8a29e; border-top: 1px solid #292524; padding-top: 18px; }
      .url { color: var(--accent); font-weight: 600; }
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-duration="${videoDuration}" data-width="1080" data-height="1920" data-fps="30">
      <div id="glow" class="clip" data-start="0" data-duration="${videoDuration}" data-track-index="0">
        <div id="glow-inner"></div>
      </div>

      <div id="stage" class="clip" data-start="0" data-duration="${videoDuration}" data-track-index="1">
        <div class="head">
          <div id="brand" class="brand">ILM</div>
          <div id="chip" class="chip">${esc(corpus)}</div>
        </div>

        <div>
          ${original ? `<p id="original" class="original" dir="auto" lang="${esc(originalLang)}">${esc(original)}</p>` : ''}
          <p id="verse" class="verse">“${esc(text)}”</p>
          <div id="ref" class="ref">${esc(reference)}</div>
          <div id="key" class="key">${esc(passageKey)}</div>
        </div>

        <div id="foot" class="foot">
          <span>Primary source · no commentary</span>
          <span class="url">ilm.pabandi.com</span>
        </div>
      </div>

      <audio id="voice" data-start="0" data-duration="${audioDuration}" data-track-index="2" data-volume="1" src="assets/voice.mp3"></audio>
    </div>

    <script>
      const tl = gsap.timeline({ paused: true });
      tl.fromTo('#glow-inner', { opacity: 0, scale: 1 }, { opacity: 1, scale: 1.08, duration: ${videoDuration}, ease: 'none' }, 0);
      tl.fromTo('#verse', { opacity: 0, y: 24 }, { opacity: 1, y: 0, duration: 1.1, ease: 'power2.out' }, 0.35);
      tl.fromTo('#ref', { opacity: 0, y: 16 }, { opacity: 1, y: 0, duration: 0.6, ease: 'power2.out' }, 1.35);
      tl.fromTo('#key', { opacity: 0 }, { opacity: 1, duration: 0.5 }, 1.6);
      tl.fromTo('#foot', { opacity: 0 }, { opacity: 1, duration: 0.7 }, 1.9);
      window.__timelines = window.__timelines || {};
      window.__timelines['main'] = tl;
      tl.seek(0);
    </script>
  </body>
</html>
`;
}

async function fetchPassage(passageKey) {
  const res = await fetch(`${API}/api/passages/by-key/${encodeURIComponent(passageKey)}`, {
    signal: AbortSignal.timeout(20_000),
  });
  const envelope = await res.json().catch(() => null);
  if (!res.ok || !envelope?.success || !envelope.data) {
    throw new Error(`Passage not found: ${passageKey} (HTTP ${res.status})`);
  }
  return envelope.data;
}

/** Language tag for the original script, used by the browser's font fallback. */
const ORIGINAL_LANG = {
  quran: 'ar', torah: 'he', talmud: 'he', ot: 'he', nt: 'grc',
  enoch: 'en', gita: 'sa', dhammapada: 'pi', tao: 'zh',
};

/** Quran recitation URL: surah and verse, zero-padded to three digits. */
function recitationUrl(passageKey) {
  const parts = passageKey.split(':');
  if (parts[0] !== 'quran' || parts.length < 4) return null;
  const surah = String(Number(parts[1])).padStart(3, '0');
  const verse = String(Number(parts[3])).padStart(3, '0');
  return `https://everyayah.com/data/Alafasy_128kbps/${surah}${verse}.mp3`;
}

async function fetchAudio(passage, { recite = false } = {}) {
  if (recite) {
    const url = recitationUrl(passage.passageKey);
    if (!url) {
      console.warn('No recitation for that corpus; using TTS.');
    } else {
      const res = await fetch(url, { signal: AbortSignal.timeout(40_000) });
      if (res.ok) return Buffer.from(await res.arrayBuffer());
      console.warn(`Recitation unavailable (HTTP ${res.status}); using TTS.`);
    }
  }

  const text = passage.translation;
  const pieces = [];
  for (const chunk of splitSpeech(text)) {
    const res = await fetch(`${API}/api/tts?text=${encodeURIComponent(chunk)}&lang=${encodeURIComponent(LANG)}`, {
      signal: AbortSignal.timeout(40_000),
    });
    if (!res.ok) throw new Error(`TTS failed for a ${chunk.length}-character chunk (HTTP ${res.status})`);
    pieces.push(Buffer.from(await res.arrayBuffer()));
  }
  // MPEG frames concatenate cleanly, which is how the API serves long text too.
  return Buffer.concat(pieces);
}

async function buildClip(passageKey, options) {
  console.log(`Fetching ${passageKey} from ${API}…`);
  const passage = await fetchPassage(passageKey);
  const text = passage.translation;
  if (!text) throw new Error('That passage has no translation text');

  console.log(options.recite && passage.textId === 'quran' ? 'Fetching recitation…' : 'Synthesising audio…');
  const audio = await fetchAudio(passage, options);

  const slug = passageKey.replace(/[^a-z0-9]+/gi, '-').toLowerCase().replace(/^-|-$/g, '');
  const dir = path.join(process.cwd(), 'clips', slug);
  await mkdir(path.join(dir, 'assets'), { recursive: true });

  const audioFile = path.join(dir, 'assets', 'voice.mp3');
  await writeFile(audioFile, audio);

  const seconds = audioSeconds(audioFile);
  const audioDuration = seconds.toFixed(2);
  const videoDuration = (seconds + 1.6).toFixed(1);

  await writeFile(
    path.join(dir, 'index.html'),
    composition({
      text,
      original: passage.originalText ?? '',
      originalLang: ORIGINAL_LANG[passage.textId] ?? 'und',
      reference: `${passage.book} ${passage.chapter}:${passage.verse}`,
      passageKey: passage.passageKey,
      corpus: CORPUS[passage.textId] ?? String(passage.textId).toUpperCase(),
      audioDuration,
      videoDuration,
    })
  );

  console.log(`\nWrote ${path.relative(process.cwd(), dir)} (${audioDuration}s audio, ${videoDuration}s video)`);
  console.log(`\n  ./render.sh check clips/${slug}`);
  console.log(`  ./render.sh render clips/${slug} -o renders/${slug}.mp4 --quality draft\n`);
}

async function main() {
  const args = process.argv.slice(2);
  const recite = args.includes('--recite');
  const keys = args.filter((arg) => !arg.startsWith('--'));

  if (keys.length === 0 || keys.some((key) => key.split(':').length < 4)) {
    console.error('usage: node make-clip.mjs [--recite] <textId:book:chapter:verse> [...]');
    process.exit(1);
  }

  // One bad key should not stop a batch.
  for (const key of keys) {
    try {
      await buildClip(key, { recite });
    } catch (error) {
      console.error(`${key}: ${error instanceof Error ? error.message : error}`);
    }
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
