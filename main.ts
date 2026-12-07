#!/usr/bin/env node
/**
 * boost-x-daily — validator for this entry's X post links.
 *
 * What this program does, in plain language:
 *   1. It opens POSTS.json sitting next to this file.
 *   2. It expects one JSON object with a single key, "posts",
 *      holding a list of links to posts on X.
 *   3. It checks every link against the rules of the bounty
 *      "Boost make.fun's newest posts on X":
 *        - there must be between 1 and 4 links, no more, no fewer;
 *        - every link must point at a post by the account CekingzZ;
 *        - every link must look like
 *          https://x.com/CekingzZ/status/<digits>;
 *        - no link may appear twice;
 *        - every status id must be at least the bounty floor, so
 *          only genuinely recent posts count.
 *   4. It prints one line per post saying whether that post passed,
 *      then a final verdict line, and exits 0 when everything
 *      passed or 1 when anything failed.
 *
 * Runtime: Node.js 22. Standard library only — no packages to
 * install, no network calls, no credentials, nothing leaves
 * this machine. Run it with `node main.ts`.
 */

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// ---------------------------------------------------------------------------
// Bounty rules, written out as named constants so a reader can see
// every magic number in one place instead of hunting through code.
// ---------------------------------------------------------------------------

/** Smallest number of post links the bounty accepts. */
const MIN_POST_COUNT = 1;

/** Largest number of post links the bounty accepts. */
const MAX_POST_COUNT = 4;

/**
 * Lowest status id the bounty still counts as "newest".
 * Anything below this floor is an older post and does not qualify.
 * Compared as a BigInt because status ids are far too large for
 * a regular JavaScript number to hold exactly.
 */
const STATUS_ID_FLOOR = 2129538928789303646n;

/**
 * The exact shape a qualifying link must have. The capture group
 * grabs the numeric status id at the end of the URL.
 */
const POST_URL_PATTERN = /^https:\/\/x\.com\/CekingzZ\/status\/(\d+)$/;

/** The one X handle every link in this entry must belong to. */
const EXPECTED_HANDLE = "CekingzZ";

/** Name of the data file read from the same folder as this script. */
const POSTS_FILE_NAME = "POSTS.json";

/** Exit code used when every check passes. */
const EXIT_ALL_OK = 0;

/** Exit code used when at least one check fails. */
const EXIT_SOMETHING_WRONG = 1;

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

/**
 * Print the short usage text and stop. Triggered by --help or -h.
 * Nothing is validated in this mode; the program just explains
 * itself and exits successfully.
 */
function showHelp(): void {
  console.log(`boost-x-daily — X post link validator
Usage:
  node main.ts            validate POSTS.json in this folder
  node main.ts --help     show this help text and exit

Rules checked for every link in POSTS.json:
  - between ${MIN_POST_COUNT} and ${MAX_POST_COUNT} links in total
  - each link matches https://x.com/${EXPECTED_HANDLE}/status/<digits>
  - every link comes from the same account, ${EXPECTED_HANDLE}
  - no link repeated twice
  - every status id is at least ${STATUS_ID_FLOOR} (the bounty floor)

Exit code 0 means all links passed; exit code 1 means at least
one link failed, and the failing lines say why.`);
}

/**
 * Work out the folder this script lives in, then read POSTS.json
 * from that same folder and parse it. Any problem reading or
 * parsing the file is reported as a thrown error with a clear
 * message, so the caller can print it and exit 1.
 */
function loadPostLinks(): unknown {
  const scriptFolder = dirname(fileURLToPath(import.meta.url));
  const postsPath = join(scriptFolder, POSTS_FILE_NAME);
  let rawText: string;
  try {
    rawText = readFileSync(postsPath, "utf8");
  } catch (readError) {
    throw new Error(
      `could not read ${POSTS_FILE_NAME}: ${
        readError instanceof Error ? readError.message : String(readError)
      }`,
    );
  }
  try {
    return JSON.parse(rawText);
  } catch (parseError) {
    throw new Error(
      `${POSTS_FILE_NAME} is not valid JSON: ${
        parseError instanceof Error ? parseError.message : String(parseError)
      }`,
    );
  }
}

/**
 * Pull the numeric status id out of a single link. Returns the id
 * as a BigInt when the link has the right shape, or null when it
 * does not match the expected pattern at all.
 */
function extractStatusId(link: string): bigint | null {
  const match = POST_URL_PATTERN.exec(link);
  if (match === null) {
    return null;
  }
  return BigInt(match[1]);
}

// ---------------------------------------------------------------------------
// Per-post and whole-list checks
// ---------------------------------------------------------------------------

/** One post's verdict: its position, id (when known), and verdicts. */
interface PostVerdict {
  position: number;
  link: string;
  statusId: string | null;
  problems: string[];
}

/**
 * Check a single link and collect every problem found with it.
 * A link with an empty problems list passed all its own checks.
 * Duplicate detection is handled by the caller, which sees the
 * whole list; this function only judges the link on its own.
 */
function checkSinglePost(link: unknown, position: number): PostVerdict {
  const verdict: PostVerdict = {
    position,
    link: typeof link === "string" ? link : String(link),
    statusId: null,
    problems: [],
  };

  if (typeof link !== "string") {
    verdict.problems.push("link is not a text string");
    return verdict;
  }

  // A clean status URL has no query string and no fragment. Links
  // copied from a browser sometimes carry tracking junk after a
  // "?" or "#"; those are not the canonical post URL, so reject
  // them instead of silently accepting a decorated link.
  if (link.includes("?") || link.includes("#")) {
    verdict.problems.push(
      "link must be a plain status URL without query or fragment parts",
    );
    return verdict;
  }

  // The pattern itself pins the handle to CekingzZ, so a link that
  // matches it is automatically from the right account. A link that
  // fails the pattern gets a precise complaint instead of a shrug.
  const statusId = extractStatusId(link);
  if (statusId === null) {
    if (link.includes("x.com/") && !link.includes(`x.com/${EXPECTED_HANDLE}/status/`)) {
      verdict.problems.push(
        `link is not a post by @${EXPECTED_HANDLE} (expected https://x.com/${EXPECTED_HANDLE}/status/<digits>)`,
      );
    } else {
      verdict.problems.push(
        "link does not match https://x.com/CekingzZ/status/<digits>",
      );
    }
    return verdict;
  }

  verdict.statusId = statusId.toString();

  if (statusId < STATUS_ID_FLOOR) {
    verdict.problems.push(
      `status id ${statusId} is below the bounty floor ${STATUS_ID_FLOOR}`,
    );
  }

  return verdict;
}

/**
 * Validate the whole parsed document: shape of the data, number
 * of links, then every link, then duplicates across the list.
 * Returns the per-post verdicts plus any list-level problems.
 */
function validateDocument(document: unknown): {
  verdicts: PostVerdict[];
  listProblems: string[];
} {
  const listProblems: string[] = [];

  if (typeof document !== "object" || document === null || Array.isArray(document)) {
    return {
      verdicts: [],
      listProblems: ["POSTS.json must contain one JSON object with a \"posts\" key"],
    };
  }

  const posts = (document as { posts?: unknown }).posts;

  if (!Array.isArray(posts)) {
    return {
      verdicts: [],
      listProblems: ["\"posts\" must be an array of X post links"],
    };
  }

  if (posts.length < MIN_POST_COUNT) {
    listProblems.push(
      `only ${posts.length} post link(s) found, but at least ${MIN_POST_COUNT} is required`,
    );
  }
  if (posts.length > MAX_POST_COUNT) {
    listProblems.push(
      `${posts.length} post links found, but at most ${MAX_POST_COUNT} are allowed`,
    );
  }

  const verdicts = posts.map((link, index) => checkSinglePost(link, index + 1));

  // Duplicates: same link text twice means the same post counted
  // twice, which the bounty does not allow. Report each repeat
  // once, against the later occurrence.
  const seenLinks = new Set<string>();
  for (const verdict of verdicts) {
    if (seenLinks.has(verdict.link)) {
      verdict.problems.push("duplicate link: this post already appears above");
    } else {
      seenLinks.add(verdict.link);
    }
  }

  return { verdicts, listProblems };
}

// ---------------------------------------------------------------------------
// Reporting and entry point
// ---------------------------------------------------------------------------

/**
 * Print one summary line per post, then the final verdict.
 * Returns true when every post passed and no list-level problem
 * exists, false otherwise.
 */
function reportResults(
  verdicts: PostVerdict[],
  listProblems: string[],
): boolean {
  console.log(`Checking ${verdicts.length} post link(s) from ${POSTS_FILE_NAME}...`);

  for (const verdict of verdicts) {
    const idLabel = verdict.statusId ?? "(no id)";
    if (verdict.problems.length === 0) {
      console.log(`  #${verdict.position}  id ${idLabel}  PASS`);
    } else {
      console.log(`  #${verdict.position}  id ${idLabel}  FAIL — ${verdict.problems.join("; ")}`);
    }
  }

  for (const problem of listProblems) {
    console.log(`  list problem: ${problem}`);
  }

  const passedCount = verdicts.filter((v) => v.problems.length === 0).length;
  const failedCount = verdicts.length - passedCount;
  const allGood = failedCount === 0 && listProblems.length === 0;

  console.log(
    `Result: ${passedCount} passed, ${failedCount} failed` +
      (listProblems.length > 0 ? `, ${listProblems.length} list problem(s)` : "") +
      ` — ${allGood ? "ALL POSTS PASS" : "VALIDATION FAILED"}`,
  );

  return allGood;
}

/**
 * Entry point: --help short-circuits to the help text; anything
 * else runs the validation and exits 0 or 1 accordingly.
 */
function main(): number {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    showHelp();
    return EXIT_ALL_OK;
  }

  let document: unknown;
  try {
    document = loadPostLinks();
  } catch (error) {
    console.error(
      `ERROR: ${error instanceof Error ? error.message : String(error)}`,
    );
    return EXIT_SOMETHING_WRONG;
  }

  const { verdicts, listProblems } = validateDocument(document);
  const allGood = reportResults(verdicts, listProblems);

  if (!allGood) {
    console.error(
      "ERROR: one or more checks failed — fix the link(s) above and run again.",
    );
    return EXIT_SOMETHING_WRONG;
  }

  return EXIT_ALL_OK;
}

process.exit(main());
