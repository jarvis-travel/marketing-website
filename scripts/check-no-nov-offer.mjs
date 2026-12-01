#!/usr/bin/env node
// Retired-offer guard (JAR-4810): fails if any November-offer artifact reappears on the
// pricing page or any component it renders. pricing.ts is EXEMPT; source is comment-stripped.

import { readFileSync, readdirSync, statSync, existsSync, realpathSync } from 'node:fs';
import { join, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(import.meta.dirname, '..');
const PAGE = 'src/app/pages/PricingPage.tsx';
// Where the page's offer could hide: the page, and every component under these
// trees. Recursive, the same shape as check-prices.mjs's COMPONENT_DIRS.
const SCAN_DIRS = ['src/app/pages', 'src/app/components'];
// The one file EXEMPT from the sweep: the generated data contract.
const EXEMPT = new Set(['src/app/data/pricing.ts']);

// Each marker is present only when the offer is on the page, and absent from the
// regular catalogue. Any hit on any one fails the run, naming what came back.
// Amounts are deliberately not listed: a typed dollar amount is lint:prices's
// job, and the offer's amounts are only ever rendered through priceOf().
const OFFER_MARKERS = [
  [/\bjt_explore_annual_nov2026\b/, 'the November offer Price (jt_explore_annual_nov2026) is wired in again'],
  [/\bEARLY_ACCESS_(?:LOOKUP_KEY|COUPON)\b/, 'the offer data (EARLY_ACCESS_LOOKUP_KEY / EARLY_ACCESS_COUPON) is read again'],
  [/\bearlyAccess(?:PriceOf|SavingPercent)\b/, 'the offer-math helpers (earlyAccessPriceOf / earlyAccessSavingPercent) are used again'],
  [/\bofferKey\b/, 'a cadence carries an offerKey again (the offer wiring)'],
  // A struck price, in any of the shapes it takes: the semantic element, the
  // utility class, or the inline style.
  [/<s>|<s\s|<del\b|<strike\b|\bline-through\b|textDecoration:\s*['"]line-through/i, 'a struck price is back'],
  [/Regular price/, "the struck price's screen-reader label (\"Regular price\") is back"],
  [/\bfirst[\s-]*year\b/i, 'the "first year" framing is back (a first-year price beside a renewal)'],
  // Any end date, not just Nov 30: the next dated offer must not sail through the
  // guard that was written to stop this class of defect.
  [/Ends\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s*\d/i, 'an offer end date ("Ends Nov 30") is back'],
  [/until you cancel/i, 'the renewal sentence ("Then $X per year until you cancel") is back'],
  [/58\s*(?:%|percent)/i, 'the offer badge percentage (58%) is back — the badge must be derived, not typed'],
];

// Proof the guard is reading the real Annual card and not an empty, renamed or
// gutted file. Asserted structurally (not on a helper name) so a refactor of this
// file does not trip it, and so a leftover comment naming the annual key cannot
// satisfy it. Since JAR-4286 the amounts arrive at runtime from /prices.json, so
// the assertions name the plan constants, the cadence wiring and the derived
// badge rather than the old priceOf()/annualSavingPercent() helpers.
const PRESENT = [
  [/const ANNUAL: PriceLookupKey = 'jt_explore_annual'/, 'the Annual lookup key (jt_explore_annual)'],
  [/const MONTHLY: PriceLookupKey = 'jt_explore_monthly'/, 'the Monthly lookup key (jt_explore_monthly)'],
  [/\{\s*key: 'annual'[\s\S]{0,120}?lookupKey: ANNUAL/, 'the Annual cadence wired to ANNUAL'],
  [/appJoinUrl\(\s*cadence\.lookupKey\s*\)/, "the Join CTA carrying the selected cadence's lookup key"],
  [/const badgePct =[\s\S]{0,240}?savingPct\(/, 'the badge derived from the amounts (savingPct), not typed'],
  [/fetch\('\/prices\.json'/, 'the runtime price feed (/prices.json) as the amount source'],
];

/**
 * `text` with comments removed, blanked to the same lines. Mirrors
 * check-prices.mjs: line comments and multi-line block comments are stripped,
 * statefully, so a narrative comment cannot fail the guard and a line of code
 * cannot hide behind one.
 */
function withoutComments(text) {
  const out = [];
  let inBlock = false;
  for (const line of text.split('\n')) {
    let code = line;
    if (inBlock) {
      const end = code.indexOf('*/');
      if (end === -1) {
        out.push('');
        continue;
      }
      code = code.slice(end + 2);
      inBlock = false;
    }
    const start = code.indexOf('/*');
    if (start !== -1) {
      const end = code.indexOf('*/', start + 2);
      if (end === -1) {
        code = code.slice(0, start);
        inBlock = true;
      } else {
        code = code.slice(0, start) + code.slice(end + 2);
      }
    }
    out.push(code.replace(/\/\/.*$/, ''));
  }
  return out.join('\n');
}

function sourceFiles(root, dir) {
  const out = [];
  let entries;
  try {
    entries = readdirSync(join(root, dir));
  } catch {
    return out; // directory absent in this checkout
  }
  for (const entry of entries) {
    const rel = join(dir, entry);
    const abs = join(root, rel);
    if (statSync(abs).isDirectory()) {
      out.push(...sourceFiles(root, rel));
    } else if (['.ts', '.tsx'].includes(extname(entry))) {
      out.push(rel.split(sep).join('/'));
    }
  }
  return out;
}

export function checkNoNovOffer(root = ROOT) {
  const problems = [];
  const pagePath = join(root, PAGE);
  // Fail closed BY NAME when the page this guard watches is not there: a rename
  // or a move must never read as "nothing to report".
  if (!existsSync(pagePath)) {
    return [`${PAGE}: missing — the pricing page this guard watches is gone (moved or renamed?), so nothing was checked`];
  }
  const scanned = new Set();
  for (const dir of SCAN_DIRS) {
    for (const rel of sourceFiles(root, dir)) {
      if (scanned.has(rel) || EXEMPT.has(rel)) continue;
      scanned.add(rel);
      const code = withoutComments(readFileSync(join(root, rel), 'utf8'));
      for (const [re, why] of OFFER_MARKERS) {
        if (re.test(code)) problems.push(`${rel}: ${why} (the November offer is retired, JAR-4810)`);
      }
    }
  }

  // Fail closed if the sweep found nothing to read: zero files would otherwise
  // report success without having looked at the page at all.
  if (!scanned.size) {
    problems.push(`scanned no source files under ${SCAN_DIRS.join(', ')} — the guard is watching nothing`);
    return problems;
  }

  const page = readFileSync(pagePath, 'utf8');
  for (const [re, missing] of PRESENT) {
    if (!re.test(page)) problems.push(`${PAGE}: cannot find ${missing}`);
  }
  return problems;
}

/**
 * True when this module IS the process's entry point. Compares REAL paths on both
 * sides: `import.meta.url` is already resolved, so comparing it against
 * `pathToFileURL(argv[1])` made an invocation through a symlink match nothing and
 * dispatch no guard at all — a green check that read no file.
 */
function invokedDirectly() {
  if (!process.argv[1]) return false; // `node -e "import('./...')"`, a test import
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (invokedDirectly()) {
  // Reads from the working directory so a contract test can aim it at a fixture
  // repo; the workflow runs from the repo root, which is the same thing.
  const cwd = process.cwd();
  // The one failure a caller cannot act on from the problem list: refuse loudly,
  // with its own status, the way the sibling guards do for an absent input.
  if (!existsSync(join(cwd, PAGE))) {
    console.error(`no-nov-offer: ${PAGE} does not exist under ${cwd} — refusing to report a pass on a page it never read.`);
    process.exit(2);
  }
  const problems = checkNoNovOffer(cwd);
  for (const p of problems) console.error(`  ${p}`);
  console.log(problems.length ? `\n${problems.length} problem(s)` : 'pricing page OK: the retired November offer is gone — no struck price, first-year line, end date or 58% badge');
  process.exit(problems.length ? 1 : 0);
}
