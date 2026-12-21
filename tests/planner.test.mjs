import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_INPUTS,
  PLAN_UNTIL_AGE,
  buildPlan,
  expenseInflationAtAge,
  inflationAtAge,
  monteCarloPlan,
  projectSavings,
  requiredCorpus,
  simulateDrawdown,
} from '../assets/planner.js';

const CURRENT_YEAR = 2026;

function plan(overrides = {}) {
  return buildPlan({ ...DEFAULT_INPUTS, ...overrides }, { currentYear: CURRENT_YEAR });
}

test('inflation stays flat, then tapers down to the steady rate', () => {
  const inputs = { baseInflation: 0.06, steadyInflation: 0.03, taperStartAge: 70, taperYears: 10 };
  assert.equal(inflationAtAge(60, inputs), 0.06);
  assert.equal(inflationAtAge(70, inputs), 0.06);
  assert.ok(Math.abs(inflationAtAge(75, inputs) - 0.045) < 1e-12);
  assert.equal(inflationAtAge(80, inputs), 0.03);
  assert.equal(inflationAtAge(95, inputs), 0.03);
});

test('ages and retirement year come from the birth year', () => {
  const p = plan();
  assert.equal(p.currentAge, 46);
  assert.equal(p.yearsToRetirement, 4);
  assert.equal(p.retirementYear, 2030);
});

test('expenses at retirement are today\'s expenses inflated year by year', () => {
  const p = plan();
  const expected = 100000 * 12 * 1.06 ** 4;
  assert.ok(Math.abs(p.expenseAtRetirement - expected) < 1);
});

test('the drawdown runs from retirement to age 100', () => {
  const p = plan();
  assert.equal(p.series.length, PLAN_UNTIL_AGE - 50);
  assert.equal(p.series[0].age, 50);
  assert.equal(p.series.at(-1).age, 99);
});

test('the required corpus survives, and a little less does not', () => {
  const p = plan();
  assert.ok(p.requiredCorpus > 0);
  assert.ok(p.summary.survives);
  assert.ok(p.summary.finalBalance < p.expenseAtRetirement, 'should end near zero');

  const config = {
    retirementAge: 50,
    expenseAtRetirement: p.expenseAtRetirement,
    bucket1Return: 0.065,
    bucket2Return: 0.09,
    bucket3Return: 0.11,
    bucket1TargetYears: 5,
    bucket2TargetYears: 5,
    refillBelowYears: 3,
    inflationInputs: p.inflationInputs,
  };
  assert.equal(simulateDrawdown(p.requiredCorpus * 0.9, config).survives, false);
  assert.equal(simulateDrawdown(p.requiredCorpus * 1.1, config).survives, true);
});

test('required corpus is minimal within a tight tolerance', () => {
  const p = plan();
  const config = {
    retirementAge: 50,
    expenseAtRetirement: p.expenseAtRetirement,
    bucket1Return: 0.065,
    bucket2Return: 0.09,
    bucket3Return: 0.11,
    bucket1TargetYears: 5,
    bucket2TargetYears: 5,
    refillBelowYears: 3,
    inflationInputs: p.inflationInputs,
  };
  const again = requiredCorpus(config);
  assert.ok(Math.abs(again - p.requiredCorpus) / p.requiredCorpus < 1e-6);
});

test('the buckets start at 5 years of expenses each, with the rest in bucket 3', () => {
  const p = plan();
  const fiveYears = 5 * p.expenseAtRetirement;
  assert.ok(Math.abs(p.initialBuckets.bucket1 - fiveYears) < 1);
  assert.ok(Math.abs(p.initialBuckets.bucket2 - fiveYears) < 1);
  assert.ok(p.initialBuckets.bucket3 > 0);
  const total = p.initialBuckets.bucket1 + p.initialBuckets.bucket2 + p.initialBuckets.bucket3;
  assert.ok(Math.abs(total - p.requiredCorpus) < 1);
});

test('bucket 1 gets replenished during the plan', () => {
  const p = plan();
  assert.ok(p.summary.refillCount > 0);
  assert.ok(p.summary.firstRefillAge >= 50 && p.summary.firstRefillAge < 100);
});

test('balances never go negative and withdrawals cover expenses', () => {
  const p = plan();
  for (const row of p.series) {
    assert.ok(row.balances.bucket1 >= 0 && row.balances.bucket2 >= 0 && row.balances.bucket3 >= 0);
    const paid = row.withdrawal.bucket1 + row.withdrawal.bucket2 + row.withdrawal.bucket3;
    assert.ok(Math.abs(paid + row.withdrawal.shortfall - row.expense) < 1e-6);
  }
});

test('already retired: the plan starts today at the current age', () => {
  const p = plan({ retirementAge: 40 });
  assert.equal(p.yearsToRetirement, 0);
  assert.equal(p.retirementYear, CURRENT_YEAR);
  assert.equal(p.series[0].age, p.currentAge);
  assert.equal(p.alreadyRetired, true);
  assert.ok(Math.abs(p.expenseAtRetirement - 100000 * 12) < 1);
});

test('no expenses: nothing needed', () => {
  const p = plan({ monthlyExpenses: 0 });
  assert.equal(p.requiredCorpus, 0);
  assert.equal(p.expenseAtRetirement, 0);
});

test('higher inflation needs a bigger corpus', () => {
  const low = plan({ baseInflation: 0.03, steadyInflation: 0.02 });
  const high = plan({ baseInflation: 0.07, steadyInflation: 0.04 });
  assert.ok(high.requiredCorpus > low.requiredCorpus);
});

test('longer retirement needs more, retiring at 100 needs nothing', () => {
  const retireAt60 = plan({ retirementAge: 60 });
  const retireAt70 = plan({ retirementAge: 70 });
  assert.ok(retireAt70.requiredCorpus > retireAt60.requiredCorpus);

  const retireAt100 = plan({ retirementAge: 100 });
  assert.equal(retireAt100.series.length, 0);
});

test('today\'s-money equivalent deflates by the actual tapered inflation', () => {
  // Taper starts at 45, before retirement at 50, so the rates applied
  // between now (46) and retirement are below the 6% base rate.
  const p = plan({ taperStartAge: 45, taperYears: 10 });
  let factor = 1;
  for (let age = p.currentAge; age < p.retirementAge; age++) {
    factor *= 1 + inflationAtAge(age, p.inflationInputs);
  }
  assert.ok(Math.abs(p.todayMoneyEquivalent - p.requiredCorpus / factor) < 1);
  const flatBase = p.requiredCorpus / 1.06 ** p.yearsToRetirement;
  assert.ok(Math.abs(p.todayMoneyEquivalent - flatBase) / flatBase > 0.001, 'must differ from flat-base deflation');
});

test('bucket targets are the refill targets for both buckets', () => {
  const config = {
    retirementAge: 50,
    expenseAtRetirement: 100,
    bucket1Return: 0,
    bucket2Return: 0,
    bucket3Return: 0,
    bucket1TargetYears: 2,
    bucket2TargetYears: 4,
    refillBelowYears: 1,
    inflationInputs: { baseInflation: 0, steadyInflation: 0, taperStartAge: 70, taperYears: 10 },
  };
  const run = simulateDrawdown(100000, config);
  assert.equal(run.survives, true);

  const b1Refill = run.series.find((row) => row.refills.some((r) => r.to === 'bucket1'));
  assert.ok(b1Refill, 'bucket 1 should be refilled');
  assert.equal(b1Refill.balances.bucket1, 2 * 100);

  const b2Refill = run.series.find((row) => row.refills.some((r) => r.to === 'bucket2'));
  assert.ok(b2Refill, 'bucket 2 should be refilled from bucket 3');
  assert.equal(b2Refill.balances.bucket2, 4 * 100);
});

test('out-of-range rates are clamped, inconsistent rules warn', () => {
  const clamped = plan({ baseInflation: 2, bucket3Return: 5 });
  assert.equal(clamped.inflationInputs.baseInflation, 0.5);
  assert.ok(clamped.warnings.some((w) => w.includes('clamped')), `expected clamp warning, got: ${clamped.warnings}`);

  const odd = plan({
    baseInflation: 0.03,
    steadyInflation: 0.08,
    bucket1Return: 0.11,
    refillBelowYears: 6,
  });
  assert.ok(odd.warnings.some((w) => w.includes('ends higher')), `expected steady>base warning, got: ${odd.warnings}`);
  assert.ok(odd.warnings.some((w) => w.includes('out of order')), `expected bucket-order warning, got: ${odd.warnings}`);
  assert.ok(odd.warnings.some((w) => w.includes('refill threshold')), `expected refill-threshold warning, got: ${odd.warnings}`);
});

test('plan-until age shortens the drawdown and reduces the corpus', () => {
  const to90 = plan({ planUntilAge: 90 });
  assert.equal(to90.planUntilAge, 90);
  assert.equal(to90.series.length, 90 - 50);
  assert.equal(to90.series.at(-1).age, 89);
  assert.ok(to90.requiredCorpus < plan().requiredCorpus);
});

test('legacy amount is entered in today\'s money and left unspent at the plan end', () => {
  const legacyToday = 10_000_000;
  const p = plan({ legacyAmount: legacyToday });
  assert.equal(p.legacyAmount, legacyToday);
  assert.ok(p.legacyAtPlanEnd > legacyToday, 'plan-end equivalent is inflated');
  assert.ok(p.summary.finalBalance >= p.legacyAtPlanEnd - 1e-6);
  assert.ok(p.summary.finalBalance < p.legacyAtPlanEnd + p.expenseAtRetirement);
  assert.ok(p.requiredCorpus > plan().requiredCorpus);
});

test('healthcare proxy raises late-life inflation and the corpus', () => {
  const inputs = { baseInflation: 0.06, steadyInflation: 0.03, taperStartAge: 70, taperYears: 10, healthcareExtraInflation: 0.03, healthcareStartAge: 80 };
  assert.ok(Math.abs(expenseInflationAtAge(80, inputs) - (0.03 + 0.03)) < 1e-12);
  assert.ok(Math.abs(expenseInflationAtAge(79, inputs) - inflationAtAge(79, inputs)) < 1e-12);
  const withHealth = plan({ healthcareExtraInflation: 0.03, healthcareStartAge: 80 });
  assert.ok(withHealth.requiredCorpus > plan().requiredCorpus);
});

test('other income offsets expenses during its window', () => {
  const withIncome = plan({ otherMonthlyIncome: 20000, incomeStartAge: 50, incomeEndAge: 100 });
  const expectedAnnual = 20000 * 12 * 1.06 ** 4;
  assert.ok(Math.abs(withIncome.series[0].income - expectedAnnual) < 1);
  assert.ok(withIncome.requiredCorpus < plan().requiredCorpus);
});

test('one-off expenses are inflated to their age and funded', () => {
  const withLump = plan({ lumpExpenses: [{ age: 60, amount: 500000 }] });
  const row60 = withLump.series.find((row) => row.age === 60);
  assert.ok(Math.abs(row60.lumpExpense - 500000 * 1.06 ** 14) < 500);
  assert.ok(withLump.requiredCorpus > plan().requiredCorpus);
});

test('partner ages are shifted onto your age axis', () => {
  const withPartner = plan({
    includePartner: true,
    partnerBirthYear: 1982, // two years younger
    partnerRetirementAge: 55, // = your age 57
    partnerPlanUntilAge: 105, // = your age 107
    partnerExpenseShare: 0.5,
  });
  assert.equal(withPartner.currentAge, 46);
  assert.equal(withPartner.partnerCurrentAge, 44);
  assert.equal(withPartner.planUntilAge, 107);
  assert.equal(withPartner.series.at(-1).age, 106);

  const at54 = withPartner.series.find((row) => row.age === 54);
  const at55 = withPartner.series.find((row) => row.age === 55);
  const at56 = withPartner.series.find((row) => row.age === 56);
  const at57 = withPartner.series.find((row) => row.age === 57);
  // Partner share starts when *they* retire (your age 57), not at 55.
  assert.ok(Math.abs(at55.expense / at54.expense - 1.06) < 1e-9);
  assert.ok(Math.abs(at57.expense / at56.expense - 1.06 * 1.5) < 1e-9);
});

test('one-off expenses before retirement reduce projected savings', () => {
  const base = plan({ currentSavings: 5_000_000, monthlySavings: 50000 });
  const withLump = plan({
    currentSavings: 5_000_000,
    monthlySavings: 50000,
    lumpExpenses: [{ age: 47, amount: 2_000_000 }],
  });
  assert.ok(withLump.projectedCorpusAtRetirement < base.projectedCorpusAtRetirement);
  assert.ok(withLump.requiredMonthlySavings > base.requiredMonthlySavings);
  // A pre-retirement one-off shifts savings, not the corpus needed at retirement.
  assert.equal(Math.round(withLump.requiredCorpus), Math.round(base.requiredCorpus));
});

test('savings projection and required monthly saving close the gap', () => {
  const base = plan();
  assert.equal(base.projectedCorpusAtRetirement, 0);
  assert.ok(base.requiredMonthlySavings > 0);

  const funded = plan({ monthlySavings: base.requiredMonthlySavings });
  assert.ok(funded.projectedCorpusAtRetirement >= funded.requiredCorpus - 1);
  assert.ok(funded.accumulationGap <= 1);

  const direct = projectSavings({
    currentSavings: 1000,
    monthlySavings: 0,
    currentAge: 43,
    retirementAge: 43,
    inflationInputs: base.inflationInputs,
    returnRate: 0.1,
  });
  assert.equal(direct, 1000);
});

test('Monte Carlo is seeded-reproducible with ordered bands', () => {
  const base = plan();
  const config = { ...base.simulationConfig, corpus: base.requiredCorpus };
  const first = monteCarloPlan(config, { simulations: 40, seed: 7 });
  const second = monteCarloPlan(config, { simulations: 40, seed: 7 });
  assert.deepEqual(first, second);
  assert.ok(first.successRate >= 0 && first.successRate <= 1);
  assert.equal(first.bands.length, 50);
  for (const band of first.bands) {
    assert.ok(band.p10 <= band.p50 && band.p50 <= band.p90);
  }

  const withStress = buildPlan({ ...DEFAULT_INPUTS }, { currentYear: CURRENT_YEAR, withMonteCarlo: true, monteCarloSimulations: 20 });
  assert.ok(withStress.stress.allGrowthCorpus < withStress.stress.bucketCorpus, 'all-growth needs less in a flat-return world');
});
