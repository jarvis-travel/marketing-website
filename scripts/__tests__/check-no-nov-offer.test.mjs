#!/usr/bin/env node
// Contract test for the retired-offer guard (JAR-4810). An unexecuted guard
// certifies nothing (the pricing-CTA guard sat un-run for months), so this
// proves the guard both passes the regular catalogue and fails on every
// offer artifact it claims to catch.
//
// Each case writes a throwaway PricingPage.tsx and runs the guard against it via
// its CLI — the same entry point CI uses.
import { mkdtempSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';

const GUARD = new URL('../check-no-nov-offer.mjs', import.meta.url).pathname;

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

// A regular Annual card: names the annual key and the Explore card, carries a
// derived badge, and holds none of the offer artifacts. The guard must pass it.
const REGULAR = `import { priceOf } from '../data/pricing';
export function PricingPage() {
  return (
    <div>
      <h2>Explore</h2>
      <button>Annual <span>Save {BADGE_PCT}%</span> {priceOf('jt_explore_annual')}/year</button>
      <button>Monthly {priceOf('jt_explore_monthly')}/month</button>
    </div>
  );
}`;

// Run the guard against a fixture whose PricingPage.tsx is `page`. Returns the
// exit code so a case can assert pass (0) or fail (non-zero).
function run(page) {
  const dir = mkdtempSync(join(tmpdir(), 'nov-offer-'));
  try {
    mkdirSync(join(dir, 'src/app/pages'), { recursive: true });
    writeFileSync(join(dir, 'src/app/pages/PricingPage.tsx'), page);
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

test('passes the regular catalogue', () => {
  const code = run(REGULAR);
  if (code !== 0) throw new Error(`expected pass (0), got ${code}`);
});

// Every offer artifact, injected one at a time into the otherwise-regular page.
for (const [name, marker] of [
  ['the November offer Price key', `{priceOf('jt_explore_annual_nov2026')}`],
  ['the "Ends Nov 30" end date', `<p>Ends Nov 30.</p>`],
  ['a cadence offerKey', `const k = cadence.offerKey;`],
  ['the offer-math helper', `const o = earlyAccessPriceOf('jt_explore_annual');`],
  ['a struck price', `<Struck>{priceOf('jt_explore_annual')}</Struck>`],
  ['a typed 58% badge', `<span>Save 58% less</span>`],
]) {
  test(`fails when ${name} reappears`, () => {
    const code = run(REGULAR.replace('</div>', `      ${marker}\n    </div>`));
    if (code === 0) throw new Error('expected failure, guard passed');
  });
}

test('fails a page that no longer shows the Annual card (not vacuous)', () => {
  const code = run(`export function PricingPage() { return <div />; }`);
  if (code === 0) throw new Error('expected failure on a gutted page, guard passed');
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
