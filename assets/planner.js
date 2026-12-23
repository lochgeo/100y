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
  birthYear: 1980,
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

  // Bucket strategy, in years of expenses. Each bucket's target is both
  // its starting amount at retirement and the level it is refilled back
  // to whenever it falls below refillBelowYears.
  bucket1TargetYears: 5,
  bucket2TargetYears: 5,
  refillBelowYears: 3,

  // Goals: plan until this age, and leave at least legacyAmount unspent
  // there. legacyAmount is entered in today's money and converted to
  // plan-end money internally.
  planUntilAge: PLAN_UNTIL_AGE,
  legacyAmount: 0,

  // Accumulation phase (today's money). Monthly saving is assumed to be
  // indexed with inflation (a constant real amount) and to grow at the
  // bucket 3 return before retirement.
  currentSavings: 0,
  monthlySavings: 0,

  // Other income in retirement (today's money, indexed with inflation)
  // between incomeStartAge and incomeEndAge.
  otherMonthlyIncome: 0,
  incomeStartAge: 65,
  incomeEndAge: 85,

  // One-off expenses: [{ age, amount }] with amount in today's money.
  lumpExpenses: Object.freeze([]),

  // Proxy for healthcare years: from healthcareStartAge, expenses inflate
  // healthcareExtraInflation points faster than the normal curve.
  healthcareExtraInflation: 0,
  healthcareStartAge: 80,

  // Optional partner: from partnerRetirementAge to partnerPlanUntilAge,
  // household spending is multiplied by (1 + partnerExpenseShare) and the
  // household plan runs to the later of the two plan-until ages.
  includePartner: false,
  partnerBirthYear: 1980,
  partnerRetirementAge: 50,
  partnerPlanUntilAge: PLAN_UNTIL_AGE,
  partnerExpenseShare: 0.5,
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
 * Inflation applied to expenses: the normal curve, plus the healthcare
 * proxy extra from healthcareStartAge onwards.
 */
export function expenseInflationAtAge(age, inputs = DEFAULT_INPUTS) {
  const extra = toFiniteNumber(inputs.healthcareExtraInflation, DEFAULT_INPUTS.healthcareExtraInflation);
  const start = toFiniteNumber(inputs.healthcareStartAge, DEFAULT_INPUTS.healthcareStartAge);
  return inflationAtAge(age, inputs) + (age >= start ? extra : 0);
}

/** Product of (1 + rate(age)) for age in [fromAge, toAge). */
function cumulativeFactor(fromAge, toAge, rateAtAge) {
  let factor = 1;
  for (let age = fromAge; age < toAge; age++) factor *= 1 + rateAtAge(age);
  return factor;
}

/**
 * Projected savings at retirement from today's savings plus a monthly
 * amount (in today's money, indexed with expense inflation each year),
 * grown at returnRate. Contributions are added during each year, and any
 * lump expenses dated before retirement are paid out of the balance.
 */
export function projectSavings({
  currentSavings = 0,
  monthlySavings = 0,
  currentAge = 0,
  retirementAge = 0,
  inflationInputs = DEFAULT_INPUTS,
  returnRate = DEFAULT_INPUTS.bucket3Return,
  lumpExpensesByAge = {},
} = {}) {
  const startAge = Math.max(0, Math.floor(currentAge));
  const endAge = Math.max(startAge, Math.floor(retirementAge));
  let balance = Math.max(0, toFiniteNumber(currentSavings, 0));
  const monthly = Math.max(0, toFiniteNumber(monthlySavings, 0));
  const growth = toFiniteNumber(returnRate, DEFAULT_INPUTS.bucket3Return);
  let factor = 1;
  for (let age = startAge; age < endAge; age++) {
    balance *= 1 + growth;
    balance += monthly * 12 * factor;
    const lump = Math.max(0, toFiniteNumber(lumpExpensesByAge[age], 0));
    if (lump > 0) balance = Math.max(0, balance - lump);
    factor *= 1 + expenseInflationAtAge(age, inflationInputs);
  }
  return balance;
}

/**
 * Smallest monthly saving (today's money, indexed with inflation) that
 * reaches targetCorpus at retirement. Infinity if already retired with a
 * shortfall that saving cannot close.
 */
export function requiredMonthlySavings({
  targetCorpus,
  currentSavings = 0,
  currentAge = 0,
  retirementAge = 0,
  inflationInputs = DEFAULT_INPUTS,
  returnRate = DEFAULT_INPUTS.bucket3Return,
  lumpExpensesByAge = {},
} = {}) {
  if (!Number.isFinite(targetCorpus)) return Infinity;
  const params = { currentSavings, currentAge, retirementAge, inflationInputs, returnRate, lumpExpensesByAge };
  if (projectSavings({ ...params, monthlySavings: 0 }) >= targetCorpus) return 0;
  if (Math.floor(retirementAge) <= Math.floor(currentAge)) return Infinity;

  let hi = 1000;
  let doublings = 0;
  while (projectSavings({ ...params, monthlySavings: hi }) < targetCorpus && doublings < 80) {
    hi *= 2;
    doublings += 1;
  }
  let lo = 0;
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    if (projectSavings({ ...params, monthlySavings: mid }) >= targetCorpus) hi = mid;
    else lo = mid;
  }
  return hi;
}

/** Deterministic seeded PRNG (mulberry32) so stress runs are reproducible. */
export function mulberry32(seed) {
  let state = Math.trunc(seed) >>> 0;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const index = (p / 100) * (sorted.length - 1);
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  if (lower === upper) return sorted[lower];
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (index - lower);
}

/**
 * Run the drawdown simulation for a given starting corpus at retirement.
 *
 * Each year: pay that year's expenses from bucket 1 (spilling into 2 and 3
 * if it is empty), grow what is left, then refill bucket 1 back to its
 * target (bucket1TargetYears) whenever it falls below refillBelowYears -
 * first from bucket 2, then from bucket 3. Bucket 2 is topped up back to
 * bucket2TargetYears from bucket 3 the same way.
 *
 * Optional config: legacyAmount (minimum final balance), other income
 * between incomeStartAge/incomeEndAge, lumpExpensesByAge, a partner expense
 * factor between partnerStartAge/partnerEndAge, and per-age return
 * overrides via returnsByAge (used by the Monte Carlo stress test).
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
    inflationInputs,
    legacyAmount = 0,
    otherIncomeAtRetirement = 0,
    incomeStartAge = Infinity,
    incomeEndAge = -Infinity,
    lumpExpensesByAge = {},
    partnerExpenseShare = 0,
    partnerStartAge = Infinity,
    partnerEndAge = -Infinity,
    returnsByAge = {},
  } = config;

  const startAge = Math.max(0, Math.floor(retirementAge));
  const endAge = Math.max(startAge, Math.floor(planUntilAge));
  const years = endAge - startAge;

  const series = [];
  if (years <= 0 || corpus <= 0) {
    return {
      series,
      survives: years <= 0 ? corpus >= Math.max(0, legacyAmount) : false,
      shortfall: 0,
      finalBalance: Math.max(0, corpus),
    };
  }

  const partnerFactorAt = (age) => (age >= partnerStartAge && age < partnerEndAge ? 1 + partnerExpenseShare : 1);
  const inflationSource = inflationInputs ?? DEFAULT_INPUTS;
  const healthcareExtraInflation = toFiniteNumber(
    inflationSource.healthcareExtraInflation,
    DEFAULT_INPUTS.healthcareExtraInflation,
  );
  const healthcareStartAge = toFiniteNumber(inflationSource.healthcareStartAge, DEFAULT_INPUTS.healthcareStartAge);

  let expense = Math.max(0, expenseAtRetirement);
  let income = Math.max(0, otherIncomeAtRetirement);
  const firstGrossExpense = expense * partnerFactorAt(startAge);
  let b1 = Math.min(corpus, bucket1TargetYears * firstGrossExpense);
  let rest = corpus - b1;
  let b2 = Math.min(rest, bucket2TargetYears * firstGrossExpense);
  let b3 = rest - b2;

  const initialBuckets = { bucket1: b1, bucket2: b2, bucket3: b3 };

  for (let i = 0; i < years; i++) {
    const age = startAge + i;
    const inflation = inflationAtAge(age, inflationInputs);
    const expenseInflation = inflation + (age >= healthcareStartAge ? healthcareExtraInflation : 0);
    const grossExpense = expense * partnerFactorAt(age);
    const lumpExpense = Math.max(0, lumpExpensesByAge[age] ?? 0);
    const incomeThisYear = age >= incomeStartAge && age < incomeEndAge ? income : 0;

    // 1. Pay this year's net expenses, bucket 1 first. Any income surplus
    // over spending is invested in bucket 3.
    let need = grossExpense + lumpExpense - incomeThisYear;
    if (need < 0) {
      b3 += -need;
      need = 0;
    }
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

    // 2. Let what is left grow for a year. Per-age return overrides
    // (Monte Carlo simulations, shock scenarios) take precedence.
    const yearReturns = returnsByAge[age] ?? {};
    b1 *= 1 + (yearReturns.bucket1 ?? bucket1Return);
    b2 *= 1 + (yearReturns.bucket2 ?? bucket2Return);
    b3 *= 1 + (yearReturns.bucket3 ?? bucket3Return);

    // 3. Refill. Targets are based on next year's gross regular expenses.
    const nextBaseExpense = expense * (1 + expenseInflation);
    const nextExpense = nextBaseExpense * partnerFactorAt(age + 1);
    const nextIncome = income * (1 + inflation);
    const refills = [];

    if (nextExpense > 0 && b1 < refillBelowYears * nextExpense) {
      let want = Math.max(0, bucket1TargetYears * nextExpense - b1);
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
      const want = Math.max(0, bucket2TargetYears * nextExpense - b2);
      const from3 = Math.min(b3, want);
      b3 -= from3;
      b2 += from3;
      if (from3 > 0) refills.push({ from: 'bucket3', to: 'bucket2', amount: from3 });
    }

    const total = b1 + b2 + b3;
    series.push({
      age,
      year: config.startYear != null ? config.startYear + i : null,
      inflation: expenseInflation,
      expense: grossExpense,
      lumpExpense,
      income: incomeThisYear,
      withdrawal: { bucket1: w1, bucket2: w2, bucket3: w3, shortfall },
      balances: { bucket1: b1, bucket2: b2, bucket3: b3, total },
      refills,
      coverage: {
        bucket1: nextExpense > 0 ? b1 / nextExpense : Infinity,
        bucket2: nextExpense > 0 ? b2 / nextExpense : Infinity,
        bucket3: nextExpense > 0 ? b3 / nextExpense : Infinity,
      },
    });

    expense = nextBaseExpense;
    income = nextIncome;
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
 * Smallest corpus at retirement that still covers expenses until
 * planUntilAge and leaves at least legacyAmount. Doubles the upper bound
 * until the plan survives, then bisects.
 */
export function requiredCorpus(config, { iterations = 90 } = {}) {
  const legacy = Math.max(0, toFiniteNumber(config.legacyAmount, 0));
  if (config.expenseAtRetirement <= 0 && legacy <= 0) return 0;

  const meetsTarget = (run) => run.survives && run.finalBalance >= legacy;

  let hi = Math.max(1000, config.expenseAtRetirement * 10, legacy);
  let hiRun = simulateDrawdown(hi, config);
  let doublings = 0;
  while (!meetsTarget(hiRun) && doublings < 60) {
    hi *= 2;
    hiRun = simulateDrawdown(hi, config);
    doublings += 1;
  }
  if (!meetsTarget(hiRun)) return Infinity;

  let lo = 0;
  for (let i = 0; i < iterations; i++) {
    const mid = (lo + hi) / 2;
    if (meetsTarget(simulateDrawdown(mid, config))) hi = mid;
    else lo = mid;
  }
  return hi;
}

/**
 * Monte Carlo stress test: run the drawdown many times with annual returns
 * drawn from a normal distribution around each bucket's assumed return
 * (seeded, so the same inputs always give the same result).
 * config must carry `corpus` - the starting amount to test.
 */
export function monteCarloPlan(config, { simulations = 200, seed = 42, volatilities = {} } = {}) {
  const count = clamp(Math.round(toFiniteNumber(simulations, 200)), 1, 1000);
  const vol = {
    bucket1: Math.max(0, toFiniteNumber(volatilities.bucket1, 0.02)),
    bucket2: Math.max(0, toFiniteNumber(volatilities.bucket2, 0.07)),
    bucket3: Math.max(0, toFiniteNumber(volatilities.bucket3, 0.16)),
  };
  const corpus = Math.max(0, toFiniteNumber(config.corpus, 0));
  const legacy = Math.max(0, toFiniteNumber(config.legacyAmount, 0));
  const rng = mulberry32(seed);

  const drawReturn = (mean, sd) => {
    let u = rng();
    while (u <= 0) u = rng();
    const z = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
    return clamp(mean + sd * z, -0.95, 2);
  };

  const startAge = Math.max(0, Math.floor(config.retirementAge));
  const endAge = Math.max(startAge, Math.floor(config.planUntilAge ?? PLAN_UNTIL_AGE));
  const years = endAge - startAge;
  const totalsByYear = Array.from({ length: years }, () => []);
  const finals = [];
  let successes = 0;

  for (let s = 0; s < count; s++) {
    const returnsByAge = {};
    for (let age = startAge; age < endAge; age++) {
      returnsByAge[age] = {
        bucket1: drawReturn(config.bucket1Return, vol.bucket1),
        bucket2: drawReturn(config.bucket2Return, vol.bucket2),
        bucket3: drawReturn(config.bucket3Return, vol.bucket3),
      };
    }
    const run = simulateDrawdown(corpus, { ...config, returnsByAge });
    if (run.survives && run.finalBalance >= legacy) successes += 1;
    finals.push(run.finalBalance);
    run.series.forEach((row, index) => totalsByYear[index].push(row.balances.total));
  }

  finals.sort((a, b) => a - b);
  const bands = totalsByYear.map((values, index) => {
    values.sort((a, b) => a - b);
    return {
      age: startAge + index,
      p10: percentile(values, 10),
      p50: percentile(values, 50),
      p90: percentile(values, 90),
    };
  });

  return {
    simulations: count,
    seed,
    volatilities: vol,
    successRate: count ? successes / count : 0,
    finalBalance: {
      p10: percentile(finals, 10),
      p50: percentile(finals, 50),
      p90: percentile(finals, 90),
    },
    bands,
  };
}

/**
 * Turn raw form inputs into a complete plan:
 * ages and dates, expenses at retirement, required corpus, the year-by-year
 * drawdown, and a few summary numbers for the dashboard.
 */
export function buildPlan(
  rawInputs = {},
  { currentYear = new Date().getFullYear(), withMonteCarlo = false, monteCarloSimulations = 200, monteCarloSeed = 42 } = {},
) {
  const inputs = { ...DEFAULT_INPUTS, ...rawInputs };
  const warnings = [];

  const birthYear = Math.round(toFiniteNumber(inputs.birthYear, DEFAULT_INPUTS.birthYear));
  const retirementAge = clamp(
    Math.round(toFiniteNumber(inputs.retirementAge, DEFAULT_INPUTS.retirementAge)),
    0,
    120,
  );
  const monthlyExpenses = Math.max(0, toFiniteNumber(inputs.monthlyExpenses, DEFAULT_INPUTS.monthlyExpenses));
  const requestedPlanUntilAge = clamp(
    Math.round(toFiniteNumber(inputs.planUntilAge, DEFAULT_INPUTS.planUntilAge)),
    0,
    120,
  );
  const legacyToday = Math.max(0, toFiniteNumber(inputs.legacyAmount, DEFAULT_INPUTS.legacyAmount));
  const includePartner = Boolean(inputs.includePartner);
  const partnerBirthYear = Math.round(toFiniteNumber(inputs.partnerBirthYear, DEFAULT_INPUTS.partnerBirthYear));
  const partnerRetirementAge = clamp(
    Math.round(toFiniteNumber(inputs.partnerRetirementAge, DEFAULT_INPUTS.partnerRetirementAge)),
    0,
    120,
  );
  const partnerPlanUntilAge = clamp(
    Math.round(toFiniteNumber(inputs.partnerPlanUntilAge, DEFAULT_INPUTS.partnerPlanUntilAge)),
    0,
    120,
  );
  const partnerExpenseShare = includePartner
    ? clamp(toFiniteNumber(inputs.partnerExpenseShare, DEFAULT_INPUTS.partnerExpenseShare), 0, 1)
    : 0;
  const currentAge = clamp(currentYear - birthYear, 0, 120);
  const partnerCurrentAge = clamp(currentYear - partnerBirthYear, 0, 120);

  // Partner ages are the partner's own ages; shift them onto your age axis
  // so the simulation (which counts your years) applies them at the right time.
  const partnerAgeOffset = currentAge - partnerCurrentAge;
  const partnerStartAge = partnerRetirementAge + partnerAgeOffset;
  const partnerEndAge = partnerPlanUntilAge + partnerAgeOffset;
  const planUntilAge = includePartner ? Math.max(requestedPlanUntilAge, partnerEndAge) : requestedPlanUntilAge;

  const yearsToRetirement = Math.max(0, retirementAge - currentAge);
  const retirementYear = currentYear + yearsToRetirement;
  const alreadyRetired = retirementAge <= currentAge;

  if (birthYear > currentYear) {
    warnings.push('Year of birth is in the future - ages are clamped.');
  }
  if (alreadyRetired) {
    warnings.push('You have already reached your planned retirement age, so the plan starts today.');
  }
  if (retirementAge >= planUntilAge) {
    warnings.push(`Retiring at ${planUntilAge} or later leaves nothing to draw down.`);
  }
  if (includePartner && partnerBirthYear > currentYear) {
    warnings.push('Partner year of birth is in the future - partner ages are clamped.');
  }

  // Clamp rates and taper fields to sane ranges (the UI sliders are
  // narrower still). These are hard safety bounds, not recommendations.
  let clampedAny = false;
  const clampRate = (value, min, max) => {
    const clamped = clamp(value, min, max);
    if (clamped !== value) clampedAny = true;
    return clamped;
  };

  const inflationInputs = {
    baseInflation: clampRate(toFiniteNumber(inputs.baseInflation, DEFAULT_INPUTS.baseInflation), -0.05, 0.5),
    steadyInflation: clampRate(toFiniteNumber(inputs.steadyInflation, DEFAULT_INPUTS.steadyInflation), -0.05, 0.5),
    taperStartAge: clampRate(toFiniteNumber(inputs.taperStartAge, DEFAULT_INPUTS.taperStartAge), 0, PLAN_UNTIL_AGE),
    taperYears: clampRate(toFiniteNumber(inputs.taperYears, DEFAULT_INPUTS.taperYears), 0, 60),
    healthcareExtraInflation: clampRate(toFiniteNumber(inputs.healthcareExtraInflation, DEFAULT_INPUTS.healthcareExtraInflation), 0, 0.2),
    healthcareStartAge: clampRate(toFiniteNumber(inputs.healthcareStartAge, DEFAULT_INPUTS.healthcareStartAge), 0, 120),
  };
  const bucket1Return = clampRate(toFiniteNumber(inputs.bucket1Return, DEFAULT_INPUTS.bucket1Return), -0.5, 0.5);
  const bucket2Return = clampRate(toFiniteNumber(inputs.bucket2Return, DEFAULT_INPUTS.bucket2Return), -0.5, 0.5);
  const bucket3Return = clampRate(toFiniteNumber(inputs.bucket3Return, DEFAULT_INPUTS.bucket3Return), -0.5, 0.5);

  // Legacy is entered in today's money; convert it to plan-end money so it
  // keeps its real value at the horizon.
  const legacyAtPlanEnd =
    legacyToday * cumulativeFactor(currentAge, planUntilAge, (age) => expenseInflationAtAge(age, inflationInputs));

  if (clampedAny) {
    warnings.push('Some inflation or return assumptions were outside a sane range and were clamped to fit.');
  }
  if (inflationInputs.steadyInflation > inflationInputs.baseInflation) {
    warnings.push('Inflation ends higher than it starts - the "settles down to" rate is above the active rate, so spending grows faster as you age.');
  }
  if (bucket1Return >= bucket2Return || bucket2Return >= bucket3Return) {
    warnings.push('Bucket returns are out of order - a safer bucket is assumed to earn at least as much as a longer-term one.');
  }

  const bucket1TargetYears = Math.max(0, toFiniteNumber(inputs.bucket1TargetYears, DEFAULT_INPUTS.bucket1TargetYears));
  const bucket2TargetYears = Math.max(0, toFiniteNumber(inputs.bucket2TargetYears, DEFAULT_INPUTS.bucket2TargetYears));
  const refillBelowYears = Math.max(0, toFiniteNumber(inputs.refillBelowYears, DEFAULT_INPUTS.refillBelowYears));
  if (refillBelowYears > bucket1TargetYears || refillBelowYears > bucket2TargetYears) {
    warnings.push('The refill threshold is above a bucket target, so that bucket will be topped up repeatedly without ever reaching the threshold.');
  }

  const otherMonthlyIncome = Math.max(0, toFiniteNumber(inputs.otherMonthlyIncome, DEFAULT_INPUTS.otherMonthlyIncome));
  const incomeStartAge = clamp(Math.round(toFiniteNumber(inputs.incomeStartAge, DEFAULT_INPUTS.incomeStartAge)), 0, 120);
  const incomeEndAge = clamp(Math.round(toFiniteNumber(inputs.incomeEndAge, DEFAULT_INPUTS.incomeEndAge)), 0, 120);
  if (otherMonthlyIncome > 0 && incomeEndAge <= incomeStartAge) {
    warnings.push('Other income ends at or before it starts, so it is ignored in this plan.');
  }
  const currentSavings = Math.max(0, toFiniteNumber(inputs.currentSavings, DEFAULT_INPUTS.currentSavings));
  const monthlySavings = Math.max(0, toFiniteNumber(inputs.monthlySavings, DEFAULT_INPUTS.monthlySavings));

  // Walk expenses from today to retirement, year by year, using the same
  // inflation curve as the drawdown. Keep the cumulative inflation factor
  // so today's-money figures deflate by the rates actually applied.
  let expenseAtRetirement = monthlyExpenses * 12;
  let inflationFactorToRetirement = 1;
  for (let age = currentAge; age < retirementAge; age++) {
    const rate = expenseInflationAtAge(age, inflationInputs);
    expenseAtRetirement *= 1 + rate;
    inflationFactorToRetirement *= 1 + rate;
  }

  const drawdownStartAge = Math.max(retirementAge, currentAge);
  const otherIncomeAtRetirement =
    otherMonthlyIncome * 12 * cumulativeFactor(currentAge, drawdownStartAge, (age) => inflationAtAge(age, inflationInputs));

  const lumpExpensesByAge = {};
  let pastLumpWarned = false;
  for (const lump of Array.isArray(inputs.lumpExpenses) ? inputs.lumpExpenses : []) {
    if (!lump || typeof lump !== 'object') continue;
    const amountToday = Math.max(0, toFiniteNumber(lump.amount, 0));
    const ageValue = toFiniteNumber(lump.age, NaN);
    if (!Number.isFinite(ageValue) || amountToday <= 0) continue;
    const requestedAge = clamp(Math.round(ageValue), 0, 120);
    if (requestedAge < currentAge && !pastLumpWarned) {
      warnings.push('A one-off expense is dated before your current age, so it is treated as happening now.');
      pastLumpWarned = true;
    }
    const age = Math.max(currentAge, requestedAge);
    const factor = age > currentAge ? cumulativeFactor(currentAge, age, (a) => expenseInflationAtAge(a, inflationInputs)) : 1;
    lumpExpensesByAge[age] = (lumpExpensesByAge[age] ?? 0) + amountToday * factor;
  }

  const config = {
    retirementAge: drawdownStartAge, // start now if already retired
    startYear: retirementYear,
    expenseAtRetirement,
    planUntilAge,
    legacyAmount: legacyAtPlanEnd,
    bucket1Return,
    bucket2Return,
    bucket3Return,
    bucket1TargetYears,
    bucket2TargetYears,
    refillBelowYears,
    inflationInputs,
    otherIncomeAtRetirement,
    incomeStartAge,
    incomeEndAge,
    lumpExpensesByAge,
    partnerExpenseShare,
    partnerStartAge,
    partnerEndAge,
  };

  const required = requiredCorpus(config);
  const run = Number.isFinite(required)
    ? simulateDrawdown(required, config)
    : { series: [], survives: false, shortfall: Infinity, finalBalance: 0, initialBuckets: { bucket1: 0, bucket2: 0, bucket3: 0 } };

  if (!Number.isFinite(required)) {
    warnings.push('No realistic corpus is enough with these assumptions - check the return assumptions.');
  }

  const projectedCorpusAtRetirement = projectSavings({
    currentSavings,
    monthlySavings,
    currentAge,
    retirementAge: config.retirementAge,
    inflationInputs,
    returnRate: bucket3Return,
    lumpExpensesByAge,
  });
  const accumulationGap = Number.isFinite(required) ? required - projectedCorpusAtRetirement : Infinity;
  const monthlySavingsNeeded = requiredMonthlySavings({
    targetCorpus: required,
    currentSavings,
    currentAge,
    retirementAge: config.retirementAge,
    inflationInputs,
    returnRate: bucket3Return,
    lumpExpensesByAge,
  });

  let stress = null;
  if (withMonteCarlo && Number.isFinite(required)) {
    const monteCarlo = monteCarloPlan(
      { ...config, corpus: required },
      { simulations: monteCarloSimulations, seed: monteCarloSeed },
    );
    const allGrowthCorpus = requiredCorpus({
      ...config,
      bucket1Return: bucket3Return,
      bucket2Return: bucket3Return,
      bucket1TargetYears: 0,
      bucket2TargetYears: 0,
    });
    stress = { ...monteCarlo, bucketCorpus: required, allGrowthCorpus };
  }

  const series = run.series;
  const totalExpenses = series.reduce((sum, row) => sum + row.expense + (row.lumpExpense ?? 0), 0);
  const refillCount = series.reduce((sum, row) => sum + row.refills.length, 0);
  const firstRefillAge = series.find((row) => row.refills.length > 0)?.age ?? null;
  const lastExpense = series.length ? series[series.length - 1].expense + (series[series.length - 1].lumpExpense ?? 0) : 0;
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
    planUntilAge,
    requestedPlanUntilAge,
    legacyAmount: legacyToday,
    legacyAtPlanEnd,
    includePartner,
    partnerCurrentAge,
    partnerRetirementAge,
    partnerPlanUntilAge,
    partnerExpenseShare,
    currentSavings,
    monthlySavings,
    projectedCorpusAtRetirement,
    accumulationGap,
    requiredMonthlySavings: monthlySavingsNeeded,
    simulationConfig: config,
    stress,
    inflationInputs,
    expenseNowAnnual: monthlyExpenses * 12,
    expenseAtRetirement,
    expenseAtRetirementMonthly: expenseAtRetirement / 12,
    requiredCorpus: required,
    todayMoneyEquivalent: required / inflationFactorToRetirement,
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
      yearsInRetirement: Math.max(0, planUntilAge - config.retirementAge),
    },
  };
}
