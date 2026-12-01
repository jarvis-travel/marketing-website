#!/usr/bin/env node
// Retired-offer guard. The November offer (struck $99, $29.99 first year, $59.99
// renewal, "Ends Nov 30", a 58% badge) was retired on 2026-12-01 when core went
// GA and annual checkout returned to the regular $99 (JAR-4810). The page's offer
// was static, so it kept promising $29.99 while checkout charged $99 — the page
// and the till disagreed for hours.
//
// This guard fails if any offer artifact reappears anywhere the pricing page is
// built from: the page itself and every component under the trees it renders
// from. A guard that read only PricingPage.tsx would pass the one refactor that
// matters — the offer moved into a <NovOffer /> component, or the page moved and
// left a re-export behind — because the artifact is then still rendered and no
// other gate sees it (`check-prices.mjs` catches dollar literals and
// formatPrice(<literal>); a struck `priceOf()` amount is neither).
//
// It reads raw SOURCE — imports, JSX and comments alike — with comments stripped
// first, so a doc comment may still explain the offer's history (the precedent is
// check-prices.mjs, which lets comments name an old price) while any line of code
// that would put the offer back fails. It is deliberately one-sided: it forbids
// the offer, it does not re-describe the regular catalogue (`lint:prices` owns
// the amounts).
//
// Why a guard and not a component test: this repo has no component-test runner;
// its pins are fail-closed source guards with contract tests, wired into
// test:scripts and CI. This mirrors that shape (same CLI/import split, same
// fail-closed posture, exit 1 on any violation).
//
// src/app/data/pricing.ts is EXEMPT and must stay so: the nov2026 Price, the
// ea_annual_30off coupon and EARLY_ACCESS_LOOKUP_KEY live there until JAR-4812
// retires them in Stripe, and `check-prices.mjs` reconciles them. This guard
// forbids the offer on anything the page renders, never in the data contract.

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, extname, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = join(import.meta.dirname, '..');
const PAGE = 'src/app/pages/PricingPage.tsx';
// Where the page's offer could hide: the page, and every component under these
// trees. Recursive, the same shape as check-prices.mjs's COMPONENT_DIRS.
const SCAN_DIRS = ['src/app/pages', 'src/app/components'];
// The one file allowed to name the offer: the generated data contract.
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
  [/58\s*(?:%|percent)/i, 'the offer badge percentage (58%) is back — the badge must be derived, not typed'],
];

// Proof the guard is reading the real Annual card and not an empty, renamed or
// gutted file. Asserted structurally (not on a helper name) so JAR-4286's
// refactor of this file does not trip it, and so a leftover comment naming the
// annual key cannot satisfy it.
const PRESENT = [
  [/key:\s*'annual'[\s\S]{0,160}?lookupKey:\s*'jt_explore_annual'/, 'the Annual cadence wired to jt_explore_annual'],
  [/key:\s*'monthly'[\s\S]{0,160}?lookupKey:\s*'jt_explore_monthly'/, 'the Monthly cadence wired to jt_explore_monthly'],
  [/appJoinUrl\(\s*cadence\.lookupKey\s*\)/, "the Join CTA carrying the selected cadence's lookup key"],
  [/BADGE_PCT\s*=\s*annualSavingPercent\(\)/, 'the badge derived from PRICES (annualSavingPercent), not typed'],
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

  const page = readFileSync(join(root, PAGE), 'utf8');
  for (const [re, missing] of PRESENT) {
    if (!re.test(page)) problems.push(`${PAGE}: cannot find ${missing}`);
  }
  return problems;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  // Reads from the working directory so a contract test can aim it at a fixture
  // repo; the workflow runs from the repo root, which is the same thing.
  const problems = checkNoNovOffer(process.cwd());
  for (const p of problems) console.error(`  ${p}`);
  console.log(problems.length ? `\n${problems.length} problem(s)` : 'pricing page OK: the retired November offer is gone — no struck price, first-year line, end date or 58% badge');
  process.exit(problems.length ? 1 : 0);
}
