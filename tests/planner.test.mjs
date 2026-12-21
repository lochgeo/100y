import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_INPUTS,
  PLAN_UNTIL_AGE,
  buildPlan,
  inflationAtAge,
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
  assert.equal(p.currentAge, 43);
  assert.equal(p.yearsToRetirement, 7);
  assert.equal(p.retirementYear, 2033);
});

test('expenses at retirement are today\'s expenses inflated year by year', () => {
  const p = plan();
  const expected = 100000 * 12 * 1.06 ** 7;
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
    refillToYears: 5,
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
    refillToYears: 5,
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
