#!/usr/bin/env node
// Retired-offer guard. The November offer (struck $99, $29.99 first year, $59.99
// renewal, "Ends Nov 30", a 58% badge) was retired on 2026-12-01 when core went
// GA and annual checkout returned to the regular $99 (JAR-4810). The page's offer
// was static, so it kept promising $29.99 while checkout charged $99 — the page
// and the till disagreed for hours.
//
// This guard fails if any offer artifact reappears on the pricing page. It reads
// the page's TEXT, not its imports or its render, because that is where the offer
// lived and where a bad rebase (e.g. JAR-4286's /prices.json refactor on this same
// file) would bring it back. It is deliberately one-sided: it forbids the offer,
// it does not re-describe the regular catalogue (lint:prices owns the amounts).
//
// Why a guard and not a component test: this repo has no component-test runner;
// its pins are fail-closed source guards with contract tests, wired into
// test:scripts and CI. This mirrors that shape (same CLI/import split, same
// fail-closed posture, exit 1 on any violation).
//
// The nov2026 Price and the ea_annual_30off coupon still live in pricing.ts until
// JAR-4812 retires them in Stripe. So this guard forbids the offer on the PAGE,
// never in pricing.ts: a mention of the offer key in the data file is expected
// until that ticket lands.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = join(import.meta.dirname, '..');
const PAGE = 'src/app/pages/PricingPage.tsx';

// Each marker is present only when the offer is on the page, and absent from the
// regular catalogue. A hit on any one fails the run, naming what came back.
const OFFER_MARKERS = [
  [/jt_explore_annual_nov2026/, 'the November offer Price (jt_explore_annual_nov2026) is wired into the page again'],
  [/Ends\s+Nov/i, 'the offer end-date line ("Ends Nov 30") is back'],
  [/\bofferKey\b/, 'a cadence carries an offerKey again (the offer wiring)'],
  [/earlyAccess(?:PriceOf|SavingPercent)/, 'the offer-math helpers (earlyAccessPriceOf / earlyAccessSavingPercent) are used again'],
  [/\bStruck\b|Regular price/, 'a struck "regular" price is back on the page'],
  [/'first'|first \{periodOf/, 'the "first year" framing is back (a first-year price beside a renewal)'],
  [/\b58%/, 'the offer badge percentage (58%) is back — the badge must be derived, not typed'],
];

// Proof the guard is reading the real Annual card and not an empty or renamed
// file: the regular catalogue must still name the annual lookup key and the card.
// Keyed on behaviour, not on a helper name, so JAR-4286's refactor of this file
// does not trip it.
const PRESENT = [
  [/jt_explore_annual\b/, "the annual lookup key (jt_explore_annual) — the page changed shape or this guard is watching nothing"],
  [/Explore/, "the Explore card — the page changed shape or this guard is watching nothing"],
];

export function checkNoNovOffer(root = ROOT) {
  const page = readFileSync(join(root, PAGE), 'utf8');
  const problems = [];

  for (const [re, why] of OFFER_MARKERS) {
    if (re.test(page)) problems.push(`${PAGE}: ${why} (the November offer is retired, JAR-4810)`);
  }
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
