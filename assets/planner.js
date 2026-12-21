/**
 * The Hundred-Year Planner - simulation engine.
 *
 * Pure functions only: no DOM, no storage, no network.
 * This module runs unchanged in the browser and in Node (tests).
 *
 * Everything is in nominal money. Inputs are decimals (0.06 = 6%).
 */

export const PLAN_UNTIL_AGE = 100;

export const DEFAULT_INPUTS = Object.freeze({
  birthYear: 1983,
  retirementAge: 50,
  monthlyExpenses: 100000,

  // Inflation: stays at baseInflation until taperStartAge, then eases
  // linearly to steadyInflation over taperYears.
  baseInflation: 0.06,
  steadyInflation: 0.03,
  taperStartAge: 70,
  taperYears: 10,

  // Annual returns per bucket.
  bucket1Return: 0.065, // debt funds, money you need soon
  bucket2Return: 0.09,  // hybrid, medium term
  bucket3Return: 0.11,  // growth, long term

  // Bucket strategy, in years of expenses.
  bucket1TargetYears: 5,
  bucket2TargetYears: 5,
  refillBelowYears: 3,
  refillToYears: 5,
});

const EPSILON = 1e-6;

function clamp(n, min, max) {
  return Math.min(max, Math.max(min, n));
}

function toFiniteNumber(value, fallback) {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * Inflation for a given age. Flat at baseInflation until taperStartAge,
 * then a straight line down to steadyInflation over taperYears.
 */
export function inflationAtAge(age, inputs = DEFAULT_INPUTS) {
  const base = toFiniteNumber(inputs.baseInflation, DEFAULT_INPUTS.baseInflation);
  const steady = toFiniteNumber(inputs.steadyInflation, DEFAULT_INPUTS.steadyInflation);
  const start = toFiniteNumber(inputs.taperStartAge, DEFAULT_INPUTS.taperStartAge);
  const years = toFiniteNumber(inputs.taperYears, DEFAULT_INPUTS.taperYears);

  if (age <= start) return base;
  if (years <= 0) return steady;
  const t = clamp((age - start) / years, 0, 1);
  return base + (steady - base) * t;
}

/**
 * Run the drawdown simulation for a given starting corpus at retirement.
 *
 * Each year: pay that year's expenses from bucket 1 (spilling into 2 and 3
 * if it is empty), grow what is left, then refill bucket 1 to its target
 * whenever it falls below the threshold - first from bucket 2, then from
 * bucket 3. Bucket 2 is topped up from bucket 3 the same way.
 */
export function simulateDrawdown(corpus, config) {
  const {
    retirementAge,
    expenseAtRetirement,
    planUntilAge = PLAN_UNTIL_AGE,
    bucket1Return,
    bucket2Return,
    bucket3Return,
    bucket1TargetYears,
    bucket2TargetYears,
    refillBelowYears,
    refillToYears,
    inflationInputs,
  } = config;

  const startAge = Math.max(0, Math.floor(retirementAge));
  const endAge = Math.max(startAge, Math.floor(planUntilAge));
  const years = endAge - startAge;

  const series = [];
  if (years <= 0 || corpus <= 0) {
    return {
      series,
      survives: corpus >= 0 && years <= 0,
      shortfall: 0,
      finalBalance: Math.max(0, corpus),
    };
  }

  let expense = Math.max(0, expenseAtRetirement);
  let b1 = Math.min(corpus, bucket1TargetYears * expense);
  let rest = corpus - b1;
  let b2 = Math.min(rest, bucket2TargetYears * expense);
  let b3 = rest - b2;

  const initialBuckets = { bucket1: b1, bucket2: b2, bucket3: b3 };

  for (let i = 0; i < years; i++) {
    const age = startAge + i;
    const inflation = inflationAtAge(age, inflationInputs);

    // 1. Pay this year's expenses, bucket 1 first.
    let need = expense;
    const w1 = Math.min(b1, need);
    b1 -= w1;
    need -= w1;
    const w2 = Math.min(b2, need);
    b2 -= w2;
    need -= w2;
    const w3 = Math.min(b3, need);
    b3 -= w3;
    need -= w3;
    const shortfall = need;

    // 2. Let what is left grow for a year.
    b1 *= 1 + bucket1Return;
    b2 *= 1 + bucket2Return;
    b3 *= 1 + bucket3Return;

    // 3. Refill. Targets are based on next year's (inflated) expenses.
    const nextExpense = expense * (1 + inflation);
    const refills = [];

    if (nextExpense > 0 && b1 < refillBelowYears * nextExpense) {
      let want = Math.max(0, refillToYears * nextExpense - b1);
      const from2 = Math.min(b2, want);
      b2 -= from2;
      b1 += from2;
      want -= from2;
      if (from2 > 0) refills.push({ from: 'bucket2', to: 'bucket1', amount: from2 });

      const from3 = Math.min(b3, want);
      b3 -= from3;
      b1 += from3;
      if (from3 > 0) refills.push({ from: 'bucket3', to: 'bucket1', amount: from3 });
    }

    if (nextExpense > 0 && b2 < refillBelowYears * nextExpense) {
      const want = Math.max(0, refillToYears * nextExpense - b2);
      const from3 = Math.min(b3, want);
      b3 -= from3;
      b2 += from3;
      if (from3 > 0) refills.push({ from: 'bucket3', to: 'bucket2', amount: from3 });
    }

    const total = b1 + b2 + b3;
    series.push({
      age,
      year: config.startYear != null ? config.startYear + i : null,
      inflation,
      expense,
      withdrawal: { bucket1: w1, bucket2: w2, bucket3: w3, shortfall },
      balances: { bucket1: b1, bucket2: b2, bucket3: b3, total },
      refills,
      coverage: {
        bucket1: nextExpense > 0 ? b1 / nextExpense : Infinity,
        bucket2: nextExpense > 0 ? b2 / nextExpense : Infinity,
        bucket3: nextExpense > 0 ? b3 / nextExpense : Infinity,
      },
    });

    expense = nextExpense;
  }

  const shortfall = series.reduce((sum, row) => sum + row.withdrawal.shortfall, 0);

  return {
    series,
    survives: shortfall < EPSILON,
    shortfall,
    finalBalance: b1 + b2 + b3,
    initialBuckets,
  };
}

/**
 * Smallest corpus at retirement that still covers expenses until planUntilAge.
 * Doubles the upper bound until the plan survives, then bisects.
 */
export function requiredCorpus(config, { iterations = 90 } = {}) {
  if (config.expenseAtRetirement <= 0) return 0;

  let hi = Math.max(1000, config.expenseAtRetirement * 10);
  let hiRun = simulateDrawdown(hi, config);
  let doublings = 0;
  while (!hiRun.survives && doublings < 60) {
    hi *= 2;
    hiRun = simulateDrawdown(hi, config);
    doublings += 1;
  }
  if (!hiRun.survives) return Infinity;

  let lo = 0;
  for (let i = 0; i < iterations; i++) {
    const mid = (lo + hi) / 2;
    if (simulateDrawdown(mid, config).survives) hi = mid;
    else lo = mid;
  }
  return hi;
}

/**
 * Turn raw form inputs into a complete plan:
 * ages and dates, expenses at retirement, required corpus, the year-by-year
 * drawdown, and a few summary numbers for the dashboard.
 */
export function buildPlan(rawInputs = {}, { currentYear = new Date().getFullYear() } = {}) {
  const inputs = { ...DEFAULT_INPUTS, ...rawInputs };
  const warnings = [];

  const birthYear = Math.round(toFiniteNumber(inputs.birthYear, DEFAULT_INPUTS.birthYear));
  const retirementAge = clamp(
    Math.round(toFiniteNumber(inputs.retirementAge, DEFAULT_INPUTS.retirementAge)),
    0,
    PLAN_UNTIL_AGE,
  );
  const monthlyExpenses = Math.max(0, toFiniteNumber(inputs.monthlyExpenses, DEFAULT_INPUTS.monthlyExpenses));

  const currentAge = clamp(currentYear - birthYear, 0, 120);
  const yearsToRetirement = Math.max(0, retirementAge - currentAge);
  const retirementYear = currentYear + yearsToRetirement;
  const alreadyRetired = retirementAge <= currentAge;

  if (birthYear > currentYear) {
    warnings.push('Year of birth is in the future - ages are clamped.');
  }
  if (alreadyRetired) {
    warnings.push('You have already reached your planned retirement age, so the plan starts today.');
  }
  if (retirementAge >= PLAN_UNTIL_AGE) {
    warnings.push('Retiring at 100 or later leaves nothing to draw down.');
  }

  const inflationInputs = {
    baseInflation: toFiniteNumber(inputs.baseInflation, DEFAULT_INPUTS.baseInflation),
    steadyInflation: toFiniteNumber(inputs.steadyInflation, DEFAULT_INPUTS.steadyInflation),
    taperStartAge: toFiniteNumber(inputs.taperStartAge, DEFAULT_INPUTS.taperStartAge),
    taperYears: toFiniteNumber(inputs.taperYears, DEFAULT_INPUTS.taperYears),
  };

  // Walk expenses from today to retirement, year by year, using the same
  // inflation curve as the drawdown.
  let expenseAtRetirement = monthlyExpenses * 12;
  for (let age = currentAge; age < retirementAge; age++) {
    expenseAtRetirement *= 1 + inflationAtAge(age, inflationInputs);
  }

  const config = {
    retirementAge: Math.max(retirementAge, currentAge), // start now if already retired
    startYear: retirementYear,
    expenseAtRetirement,
    planUntilAge: PLAN_UNTIL_AGE,
    bucket1Return: toFiniteNumber(inputs.bucket1Return, DEFAULT_INPUTS.bucket1Return),
    bucket2Return: toFiniteNumber(inputs.bucket2Return, DEFAULT_INPUTS.bucket2Return),
    bucket3Return: toFiniteNumber(inputs.bucket3Return, DEFAULT_INPUTS.bucket3Return),
    bucket1TargetYears: Math.max(0, toFiniteNumber(inputs.bucket1TargetYears, DEFAULT_INPUTS.bucket1TargetYears)),
    bucket2TargetYears: Math.max(0, toFiniteNumber(inputs.bucket2TargetYears, DEFAULT_INPUTS.bucket2TargetYears)),
    refillBelowYears: Math.max(0, toFiniteNumber(inputs.refillBelowYears, DEFAULT_INPUTS.refillBelowYears)),
    refillToYears: Math.max(0, toFiniteNumber(inputs.refillToYears, DEFAULT_INPUTS.refillToYears)),
    inflationInputs,
  };

  const required = requiredCorpus(config);
  const run = Number.isFinite(required)
    ? simulateDrawdown(required, config)
    : { series: [], survives: false, shortfall: Infinity, finalBalance: 0, initialBuckets: { bucket1: 0, bucket2: 0, bucket3: 0 } };

  if (!Number.isFinite(required)) {
    warnings.push('No realistic corpus is enough with these assumptions - check the return assumptions.');
  }

  const series = run.series;
  const totalExpenses = series.reduce((sum, row) => sum + row.expense, 0);
  const refillCount = series.reduce((sum, row) => sum + row.refills.length, 0);
  const firstRefillAge = series.find((row) => row.refills.length > 0)?.age ?? null;
  const lastExpense = series.length ? series[series.length - 1].expense : 0;
  const peakMonthlyExpense = lastExpense / 12;

  return {
    inputs,
    warnings,
    currentYear,
    birthYear,
    currentAge,
    retirementAge,
    retirementYear,
    yearsToRetirement,
    alreadyRetired,
    planUntilAge: PLAN_UNTIL_AGE,
    inflationInputs,
    expenseNowAnnual: monthlyExpenses * 12,
    expenseAtRetirement,
    expenseAtRetirementMonthly: expenseAtRetirement / 12,
    requiredCorpus: required,
    todayMoneyEquivalent: required / (1 + inflationInputs.baseInflation) ** Math.max(0, yearsToRetirement),
    initialBuckets: run.initialBuckets,
    series,
    summary: {
      survives: run.survives,
      finalBalance: run.finalBalance,
      totalExpenses,
      refillCount,
      firstRefillAge,
      lastExpense,
      peakMonthlyExpense,
      yearsInRetirement: Math.max(0, PLAN_UNTIL_AGE - config.retirementAge),
    },
  };
}
