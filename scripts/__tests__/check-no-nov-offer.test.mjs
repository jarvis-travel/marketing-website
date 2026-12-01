#!/usr/bin/env node
// Contract test for the retired-offer guard (JAR-4810). An unexecuted guard
// certifies nothing (the pricing-CTA guard sat un-run for months), and a guard
// whose cases all pass against the broken version proves nothing either — so
// this both passes the regular catalogue and fails on every artifact the guard
// claims to catch, including the shapes that got past its first draft (a struck
// `<s>` price, plain "first year" prose, a non-November end date, the offer moved
// into a component of its own).
//
// Each case writes a throwaway repo skeleton and runs the guard against it via
// its CLI — the same entry point CI uses. The last case runs the guard against
// this repository, so the real pricing page is pinned too.
import { mkdtempSync, writeFileSync, rmSync, mkdirSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// fileURLToPath, not URL.pathname: a checkout path with a space in it is
// percent-encoded by `pathname`, execFileSync then fails ENOENT, and its status
// of 1 is exactly what every "must fail" case below asserts — six negative cases
// would pass without the guard ever running.
const GUARD = fileURLToPath(new URL('../check-no-nov-offer.mjs', import.meta.url));
const REPO = fileURLToPath(new URL('../../', import.meta.url));

let passed = 0;
let failed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failed++;
    console.error(`  ✗ ${name}\n      ${e.message}`);
  }
}

// A regular Annual card: both cadences wired to their own lookup keys, prices
// read from the runtime feed, a derived badge, and a Join CTA carrying the
// selected key. Holds none of the offer artifacts, so the guard must pass it.
const REGULAR = `import { useEffect, useMemo, useState } from 'react';
import { parsePricesFeed, formatMoney as money, savingPercent as savingPct } from '../data/pricesFeed';
import { PRICES, type PriceLookupKey } from '../data/pricing';
import { appJoinUrl } from '../data/appLink';

const ANNUAL: PriceLookupKey = 'jt_explore_annual';
const MONTHLY: PriceLookupKey = 'jt_explore_monthly';
const ALLOWED_KEYS: Set<string> = new Set(Object.keys(PRICES));

const CADENCES = [
  { key: 'annual', label: 'Annual', lookupKey: ANNUAL, best: true },
  { key: 'monthly', label: 'Monthly', lookupKey: MONTHLY },
];

export function PricingPage() {
  const [feed, setFeed] = useState(null);
  useEffect(() => {
    fetch('/prices.json', { credentials: 'omit' }).then((r) => r.json()).then(setFeed);
  }, []);
  const byKey = useMemo(() => new Map((feed?.plans ?? []).map((p) => [p.lookupKey, p])), [feed]);
  const annual = byKey.get(ANNUAL);
  const monthly = byKey.get(MONTHLY);
  const badgePct = annual ? savingPct(annual.amountCents, monthly?.amountCents) : null;
  const [cadenceKey] = useState('annual');
  const cadence = CADENCES.find((c) => c.key === cadenceKey) ?? CADENCES[0];
  return (
    <div>
      <h2>Explore</h2>
      {CADENCES.map((option) => (
        <button key={option.key}>
          {option.label} Save {badgePct}% {option.lookupKey}
        </button>
      ))}
      <a href={appJoinUrl(cadence.lookupKey)}>Start planning</a>
    </div>
  );
}`;

// Run the guard against a fixture whose PricingPage.tsx is `page`, plus any
// extra files given as { '<repo-relative path>': contents }. Returns the exit
// code so a case can assert pass (0) or fail (non-zero).
function run({ page, files = {}, cwd }) {
  if (cwd) {
    try {
      execFileSync('node', [GUARD], { cwd, stdio: 'pipe' });
      return 0;
    } catch (e) {
      return e.status ?? 1;
    }
  }
  const dir = mkdtempSync(join(tmpdir(), 'nov-offer-'));
  try {
    mkdirSync(join(dir, 'src/app/pages'), { recursive: true });
    writeFileSync(join(dir, 'src/app/pages/PricingPage.tsx'), page);
    for (const [rel, body] of Object.entries(files)) {
      mkdirSync(join(dir, rel, '..'), { recursive: true });
      writeFileSync(join(dir, rel), body);
    }
    try {
      execFileSync('node', [GUARD], { cwd: dir, stdio: 'pipe' });
      return 0;
    } catch (e) {
      return e.status ?? 1;
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const inject = (marker) => REGULAR.replace('    </div>', `      ${marker}\n    </div>`);

test('passes the regular catalogue', () => {
  const code = run({ page: REGULAR });
  if (code !== 0) throw new Error(`expected pass (0), got ${code}`);
});

test('passes this repository — the real pricing page is pinned', () => {
  const code = run({ cwd: REPO });
  if (code !== 0) throw new Error(`expected pass (0) on the repo, got ${code}`);
});

// Every offer artifact, injected one at a time into the otherwise-regular page.
for (const [name, marker] of [
  ['the November offer Price key', `{priceOf('jt_explore_annual_nov2026')}`],
  ['the offer data constants', `{EARLY_ACCESS_LOOKUP_KEY}`],
  ['the offer-math helper', `{earlyAccessPriceOf('jt_explore_annual')}`],
  ['a cadence offerKey', `{cadence.offerKey}`],
  ['the "Ends Nov 30" end date', '<p>Ends Nov 30.</p>'],
  ['a non-November end date', '<p>Ends December 1.</p>'],
  ['the renewal sentence', '<p>Then $59.99 per year until you cancel.</p>'],
  ['"first year" prose', '<p>First year $29, then $59.</p>'],
  ['a typed 58% badge', '<span>Save 58% less</span>'],
  ['a struck <s> price', `<s>{priceOf('jt_explore_annual')}</s>`],
  ['a line-through utility', '<span className="line-through">$99</span>'],
  ["the struck price's screen-reader label", '<span className="sr-only">Regular price </span>'],
]) {
  test(`fails when ${name} reappears`, () => {
    const code = run({ page: inject(marker) });
    if (code === 0) throw new Error('expected failure, guard passed');
  });
}

test('passes an explanatory comment that names the retired offer', () => {
  const page = REGULAR.replace(
    'export function PricingPage() {',
    `// The retired offer: never strike jt_explore_annual_nov2026 here again.
/* Regular price, then "Ends Nov 30" — removed 2026-12-01 (JAR-4810). */
export function PricingPage() {`,
  );
  const code = run({ page });
  if (code !== 0) throw new Error(`expected pass (0), got ${code} — comments must not fail the guard`);
});

test('fails when the offer moves into a component of its own', () => {
  const code = run({
    page: REGULAR,
    files: {
      'src/app/components/NovOffer.tsx': `export function NovOffer() {\n  return <p><s>$99</s> $29.99 first year. Ends Nov 30.</p>;\n}`,
    },
  });
  if (code === 0) throw new Error('expected failure on an offer component, guard passed');
});

test('fails a page that no longer shows the Annual card (not vacuous)', () => {
  const code = run({ page: `export function PricingPage() { return <div />; }` });
  if (code === 0) throw new Error('expected failure on a gutted page, guard passed');
});

test('fails a page whose annual cadence sells the monthly price', () => {
  const page = REGULAR.replace(`{ key: 'annual', label: 'Annual', lookupKey: ANNUAL`, `{ key: 'annual', label: 'Annual', lookupKey: MONTHLY`);
  const code = run({ page });
  if (code === 0) throw new Error('expected failure on a mis-wired annual cadence, guard passed');
});

test('fails a page whose badge is typed rather than derived', () => {
  const page = REGULAR.replace(
    'const badgePct = annual ? savingPct(annual.amountCents, monthly?.amountCents) : null;',
    'const badgePct = 31;',
  );
  const code = run({ page });
  if (code === 0) throw new Error('expected failure on a typed badge, guard passed');
});

test('fails a repo with nothing to scan (not vacuous)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'nov-offer-empty-'));
  try {
    mkdirSync(join(dir, 'src/app/pages'), { recursive: true });
    writeFileSync(join(dir, 'src/app/pages/PricingPage.tsx'), REGULAR);
    // No components tree at all: the sweep still finds the page, so this must
    // pass; the zero-file refusal is covered by aiming the guard at an empty
    // workspace, which has no page to read either.
    if (run({ cwd: dir }) !== 0) throw new Error('expected pass with no components tree');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  const empty = mkdtempSync(join(tmpdir(), 'nov-offer-bare-'));
  try {
    if (run({ cwd: empty }) === 0) throw new Error('expected failure with no source at all, guard passed');
  } finally {
    rmSync(empty, { recursive: true, force: true });
  }
});

test('refuses (non-zero) when the page it watches is missing', () => {
  // A rename or a move must not read as "nothing to report", and the exit status
  // must not be a pass: the guard names the absent page instead of dying on a
  // raw ENOENT or, worse, returning an empty problem list.
  const dir = mkdtempSync(join(tmpdir(), 'nov-offer-moved-'));
  try {
    mkdirSync(join(dir, 'src/app/pages'), { recursive: true });
    if (run({ cwd: dir }) === 0) throw new Error('expected failure with no pricing page, guard passed');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('fails when invoked through a symlink (a green check that read no file)', () => {
  // `import.meta.url` is the resolved realpath; comparing it to a URL built from
  // argv[1] matched nothing through a symlink, so the guard dispatched no check
  // and exited 0 on a page carrying the whole retired offer.
  const dir = mkdtempSync(join(tmpdir(), 'nov-offer-link-'));
  try {
    mkdirSync(join(dir, 'src/app/pages'), { recursive: true });
    writeFileSync(join(dir, 'src/app/pages/PricingPage.tsx'), inject('<p>Ends Nov 30.</p>'));
    const link = join(dir, 'guard-link.mjs');
    symlinkSync(GUARD, link);
    let code = 0;
    try {
      execFileSync('node', [link], { cwd: dir, stdio: 'pipe' });
    } catch (e) {
      code = e.status ?? 1;
    }
    if (code === 0) throw new Error('expected failure through a symlink, guard passed');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
