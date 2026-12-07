// Entry for make.fun's "Boost make.fun's newest posts on X" bounty
// (boost-x-daily-20261207-2000, Node 22, standard library only).
// It copies POSTS.json from the repository root to /output/POSTS.json
// and exits 0. The entry itself is the four X posts listed in POSTS.json:
// each one quotes a different recent post of @makefunai's pool (floor post
// 2129538928789303646 on), from the single public account @CekingzZ,
// carrying make.fun and the play code makefun-fawn-silo-stallion.
// The house reads POSTS.json from this repository and each post's
// reposts, quotes and likes from X; nothing this program writes is scored.
//
// Before copying, POSTS.json is validated against the bounty's entry_link
// rules:
//   - 1 to 4 posts (posts_max 4),
//   - all posts from one X account (binding "one_account"),
//   - every post id at or above the pool floor 2129538928789303646
//     (pool_from), compared as BigInt because X ids exceed 2^53.
// Any violation exits 1 with a message naming the offending post.
// The program writes nothing else: no network, no wall clock, no files
// outside the repository, so both grader runs produce the same bytes.
//
// Outside the grader's container, MAKEFUN_BOT_DIR and MAKEFUN_OUTPUT_DIR
// stand in for /bot and /output:
//   mkdir -p out && MAKEFUN_BOT_DIR=. MAKEFUN_OUTPUT_DIR=out node main.ts

import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const BOT_DIR = process.env.MAKEFUN_BOT_DIR ?? '/bot';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const POST_URL = /^https:\/\/x\.com\/([A-Za-z0-9_]+)\/status\/(\d+)$/;

// Bounty entry_link rules. Pool floor post 2129538928789303646 is
// @makefunai's "MADE WITH AI: John Kirby, ColorCraft" (6 Dec 2026 11:30 UTC);
// every pool post is that post or a later @makefunai post, including posts
// made while entries are open.
const POSTS_MAX = 4;
const POOL_FLOOR = 2129538928789303646n;

mkdirSync(OUTPUT_DIR, { recursive: true });
try {
  copyFileSync(join(BOT_DIR, 'POSTS.json'), join(OUTPUT_DIR, 'POSTS.json'));
} catch (err) {
  console.error(`POSTS.json could not be copied from ${BOT_DIR}: ${(err as Error).message}`);
  process.exit(1);
}

// Validate the copied file: it must be a JSON object with a "posts" array
// of 1 to 4 post URLs of the form https://x.com/<handle>/status/<id>.
let copied: unknown;
try {
  copied = JSON.parse(readFileSync(join(OUTPUT_DIR, 'POSTS.json'), 'utf8'));
} catch (err) {
  console.error(`POSTS.json is invalid: not valid JSON — ${(err as Error).message}`);
  process.exit(1);
}
const urls: unknown = (copied as { posts?: unknown }).posts;
if (!Array.isArray(urls)) {
  console.error('POSTS.json is invalid: expected a "posts" array.');
  process.exit(1);
}
if (urls.length < 1 || urls.length > POSTS_MAX) {
  console.error(`POSTS.json is invalid: expected 1 to ${POSTS_MAX} posts, got ${urls.length}.`);
  process.exit(1);
}
for (const url of urls) {
  if (typeof url !== 'string' || !POST_URL.test(url)) {
    console.error(`POSTS.json is invalid: bad post URL ${JSON.stringify(url)}.`);
    process.exit(1);
  }
}
const seen = new Set<string>();
for (const url of urls as string[]) {
  if (seen.has(url)) {
    console.error(`POSTS.json is invalid: duplicate post URL ${url}.`);
    process.exit(1);
  }
  seen.add(url);
}

// One account (binding "one_account"): every post must come from the
// same X handle, taken from the URL itself.
const handles = new Set<string>();
for (const url of urls as string[]) {
  handles.add(POST_URL.exec(url)![1]);
}
if (handles.size > 1) {
  console.error(
    `POSTS.json is invalid: posts from more than one X account (${[...handles].join(', ')}).`,
  );
  process.exit(1);
}

// Pool floor (pool_from): every post id must be at or above
// 2129538928789303646. X ids exceed 2^53, so compare as BigInt —
// Number would silently round neighbouring ids together.
for (const url of urls as string[]) {
  const id = BigInt(POST_URL.exec(url)![2]);
  if (id < POOL_FLOOR) {
    console.error(`POSTS.json is invalid: post id ${id} is below the pool floor ${POOL_FLOOR}.`);
    process.exit(1);
  }
}
console.log(`Validated ${urls.length} post URLs in POSTS.json.`);
