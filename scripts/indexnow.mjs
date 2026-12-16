#!/usr/bin/env node
/**
 * Submit public pages to IndexNow (Bing, Yandex and others that share it).
 *
 * The key is a file served from the site root: apps/web/public/<key>.txt must
 * exist and contain exactly the key, which is how the search engine proves the
 * submitter controls the host. Nothing is sent without --submit.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const SITE = (process.env.NEXT_PUBLIC_SITE_URL || 'https://yadailm.org').replace(/\/+$/, '');
const PUBLIC_DIR = join(process.cwd(), 'apps/web/public');

const keyFile = readdirSync(PUBLIC_DIR).find((file) => /^[a-f0-9]{32}\.txt$/.test(file));
if (!keyFile) {
  console.error('No IndexNow key file found in apps/web/public (expected <32 hex>.txt).');
  process.exit(1);
}
const key = readFileSync(join(PUBLIC_DIR, keyFile), 'utf8').trim();

// The hub pages. Everything else is reached through the sitemap, which the
// search engine crawls on its own.
const DEFAULT_PATHS = [
  '/en',
  '/ar',
  '/he',
  '/en/ask',
  '/en/figures',
  '/en/topics',
  '/en/developers',
  '/en/passage/quran/2/1/255',
];

const explicit = process.argv.slice(2).filter((arg) => arg.startsWith('http'));
const urlList = explicit.length > 0 ? explicit : DEFAULT_PATHS.map((path) => `${SITE}${path}`);

const payload = {
  host: new URL(SITE).host,
  key,
  keyLocation: `${SITE}/${keyFile}`,
  urlList,
};

if (!process.argv.includes('--submit')) {
  console.log(JSON.stringify(payload, null, 2));
  console.log('\nDry run. Pass --submit to send.');
  process.exit(0);
}

const response = await fetch('https://api.indexnow.org/indexnow', {
  method: 'POST',
  headers: { 'content-type': 'application/json; charset=utf-8' },
  body: JSON.stringify(payload),
});

console.log(`IndexNow: ${response.status} ${response.statusText} for ${urlList.length} URLs`);
if (!response.ok) process.exit(1);
