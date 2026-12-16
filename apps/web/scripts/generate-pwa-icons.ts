/**
 * Generate the PWA/TWA icon set from the Yada Ilm brand mark.
 *
 * The mark is produced by scripts/process-brand.py from the source artwork, and
 * this rasterises it into the legacy file names the service worker shell cache,
 * the Trusted Web Activity wrapper and iOS still expect. There is one source of
 * truth for the drawing: apps/web/public/brand/yada-ilm-mark.png.
 *
 * The maskable variant is not just a resize. Android crops a maskable icon to
 * whatever shape the launcher's mask is, cutting up to a quarter of the width off
 * each side, so the brand mark is inset into a full-bleed background that already
 * sits in its safe zone.
 *
 *   npx tsx scripts/generate-pwa-icons.ts
 */

import { join } from 'node:path';
import sharp from 'sharp';

const OUT = join(__dirname, '..', 'public');
const SOURCE = join(OUT, 'brand', 'yada-ilm-mark.png');
const MASKABLE = join(OUT, 'brand', 'yada-ilm-maskable-512.png');

async function main(): Promise<void> {
  // The stock icon renders as-is at the standard sizes.
  for (const size of [192, 512]) {
    await sharp(SOURCE).resize(size, size).png().toFile(join(OUT, `icon-${size}.png`));
    console.log(`  icon-${size}.png`);
  }

  // Already composed on a full-bleed background with the mark inside the safe zone.
  await sharp(MASKABLE).resize(512, 512).png().toFile(join(OUT, 'icon-maskable-512.png'));
  console.log('  icon-maskable-512.png');

  // iOS does not read the manifest, and takes its home-screen icon from this file.
  // Without it an installed iOS shortcut gets a screenshot of the page.
  await sharp(SOURCE).resize(180, 180).png().toFile(join(OUT, 'apple-touch-icon.png'));
  console.log('  apple-touch-icon.png');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
