import { DEFAULT_INPUTS, buildPlan } from './planner.js';

/* ============================================================
   Formatting
   ============================================================ */

// toInr: rounded indicative ₹ per unit (Dec 2026), used only when
// switching currency so the amount converts instead of just relabelling.
const CURRENCIES = {
  INR: { symbol: '₹', locale: 'en-IN', units: [['Cr', 1e7], ['L', 1e5], ['k', 1e3]], toInr: 1 },
  USD: { symbol: '$', locale: 'en-US', units: [['M', 1e6], ['k', 1e3]], toInr: 92 },
  EUR: { symbol: '€', locale: 'de-DE', units: [['M', 1e6], ['k', 1e3]], toInr: 99 },
  GBP: { symbol: '£', locale: 'en-GB', units: [['M', 1e6], ['k', 1e3]], toInr: 121 },
};

let currencyCode = 'INR';
let previousCurrencyCode = 'INR';
let invalidFieldLabels = [];

// Country presets in engine units (rates as decimals). Loading one
// replaces the whole form, including currency and monthly expenses.
const PRESETS = {
  india: { currency: 'INR', monthlyExpenses: 100000, baseInflation: 0.06, steadyInflation: 0.03, bucket1Return: 0.065, bucket2Return: 0.09, bucket3Return: 0.11 },
  'united-states': { currency: 'USD', monthlyExpenses: 6000, baseInflation: 0.026, steadyInflation: 0.02, bucket1Return: 0.045, bucket2Return: 0.07, bucket3Return: 0.095 },
  eurozone: { currency: 'EUR', monthlyExpenses: 3500, baseInflation: 0.022, steadyInflation: 0.018, bucket1Return: 0.035, bucket2Return: 0.06, bucket3Return: 0.085 },
  'united-kingdom': { currency: 'GBP', monthlyExpenses: 3500, baseInflation: 0.03, steadyInflation: 0.02, bucket1Return: 0.04, bucket2Return: 0.065, bucket3Return: 0.09 },
};

function currency() {
  return CURRENCIES[currencyCode] ?? CURRENCIES.INR;
}

function currencyRate(code) {
  return CURRENCIES[code]?.toInr ?? 1;
}

function trimZeros(text) {
  return text.replace(/\.0+$/, '').replace(/(\.\d*[1-9])0+$/, '$1');
}

function formatMoney(value, { compact = false } = {}) {
  if (!Number.isFinite(value)) return '–';
  const { symbol, locale, units } = currency();
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);

  if (compact) {
    for (const [suffix, size] of units) {
      if (abs >= size) {
        const scaled = abs / size;
        const digits = scaled >= 100 ? 0 : scaled >= 10 ? 1 : 2;
        return `${sign}${symbol}${trimZeros(scaled.toFixed(digits))} ${suffix}`;
      }
    }
  }

  return sign + symbol + new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(abs);
}

function formatPercent(rate, digits = 1) {
  if (!Number.isFinite(rate)) return '–';
  const factor = 10 ** digits;
  return `${Math.round(rate * 100 * factor) / factor}%`;
}

function safeNum(value, fallback) {
  return Number.isFinite(value) ? value : fallback;
}

/* ============================================================
   Elements and state
   ============================================================ */

const $ = (id) => document.getElementById(id);

const els = {
  form: $('plannerForm'),
  birthYear: $('birthYear'),
  retirementAge: $('retirementAge'),
  retirementHint: $('retirementHint'),
  birthYearSummary: $('birthYearSummary'),
  inflationSummary: $('inflationSummary'),
  monthlyExpenses: $('monthlyExpenses'),
  currency: $('currency'),
  baseInflation: $('baseInflation'),
  baseInflationValue: $('baseInflationValue'),
  steadyInflation: $('steadyInflation'),
  steadyInflationValue: $('steadyInflationValue'),
  taperStartAge: $('taperStartAge'),
  taperYears: $('taperYears'),
  inflationHint: $('inflationHint'),
  bucket1Return: $('bucket1Return'),
  bucket1ReturnValue: $('bucket1ReturnValue'),
  bucket2Return: $('bucket2Return'),
  bucket2ReturnValue: $('bucket2ReturnValue'),
  bucket3Return: $('bucket3Return'),
  bucket3ReturnValue: $('bucket3ReturnValue'),
  bucket1TargetYears: $('bucket1TargetYears'),
  bucket2TargetYears: $('bucket2TargetYears'),
  refillBelowYears: $('refillBelowYears'),
  resetBtn: $('resetBtn'),
  warnings: $('warnings'),
  heroCorpus: $('heroCorpus'),
  heroCorpusFull: $('heroCorpusFull'),
  heroSub: $('heroSub'),
  heroChips: $('heroChips'),
  statMonthly: $('statMonthly'),
  statMonthlyNote: $('statMonthlyNote'),
  statTotal: $('statTotal'),
  statTotalNote: $('statTotalNote'),
  statBucket1: $('statBucket1'),
  statBucket1Note: $('statBucket1Note'),
  statRefill: $('statRefill'),
  statRefillNote: $('statRefillNote'),
  tableSub: $('tableSub'),
  planTableBody: $('planTableBody'),
  presetSelect: $('presetSelect'),
  planUntilAge: $('planUntilAge'),
  legacyAmount: $('legacyAmount'),
  partnerSummary: $('partnerSummary'),
  includePartner: $('includePartner'),
  partnerBirthYear: $('partnerBirthYear'),
  partnerRetirementAge: $('partnerRetirementAge'),
  partnerPlanUntilAge: $('partnerPlanUntilAge'),
  partnerExpenseShare: $('partnerExpenseShare'),
  currentSavings: $('currentSavings'),
  monthlySavings: $('monthlySavings'),
  otherMonthlyIncome: $('otherMonthlyIncome'),
  incomeStartAge: $('incomeStartAge'),
  incomeEndAge: $('incomeEndAge'),
  lumpList: $('lumpList'),
  addLumpBtn: $('addLumpBtn'),
  healthcareStartAge: $('healthcareStartAge'),
  healthcareExtraInflation: $('healthcareExtraInflation'),
  rememberPlan: $('rememberPlan'),
  savingsBanner: $('savingsBanner'),
  savingsText: $('savingsText'),
  copyLinkBtn: $('copyLinkBtn'),
  downloadCsvBtn: $('downloadCsvBtn'),
  saveScenarioBtn: $('saveScenarioBtn'),
  printBtn: $('printBtn'),
  scenarioCard: $('scenarioCard'),
  scenarioList: $('scenarioList'),
  runStressBtn: $('runStressBtn'),
  stressStatus: $('stressStatus'),
  stressResults: $('stressResults'),
  stressSummary: $('stressSummary'),
  stressCompare: $('stressCompare'),
  realTerms: $('realTerms'),
  summaryYou: $('summaryYou'),
  summaryMoney: $('summaryMoney'),
  summaryAssumptions: $('summaryAssumptions'),
  incomeSummary: $('incomeSummary'),
  mobileCorpus: $('mobileCorpus'),
  mobileCorpusNote: $('mobileCorpusNote'),
};

const currentYear = new Date().getFullYear();
let currentPlan = null;
let activePanel = 'panel-balances';
let stressPlan = null;
let stressSignature = null;
const scenarios = [];
let nextScenarioNumber = 1;
const charts = new Map();

/* ============================================================
   Form
   ============================================================ */

function num(el, fallback, label) {
  const value = el.valueAsNumber;
  const min = el.min === '' ? -Infinity : Number(el.min);
  const max = el.max === '' ? Infinity : Number(el.max);
  const valid = Number.isFinite(value) && value >= min && value <= max;
  el.setAttribute('aria-invalid', String(!valid));
  if (!valid) invalidFieldLabels.push(label);
  return Number.isFinite(value) ? value : fallback;
}

function convertMonthlyExpensesForCurrency(nextCode) {
  els.monthlyExpenses.step = nextCode === 'INR' ? '1000' : '100';
  if (nextCode === previousCurrencyCode) return;
  const amount = els.monthlyExpenses.valueAsNumber;
  if (Number.isFinite(amount)) {
    const converted = Math.round((amount * currencyRate(previousCurrencyCode)) / currencyRate(nextCode));
    els.monthlyExpenses.value = String(converted);
  }
  previousCurrencyCode = nextCode;
}

function createLumpRow(lump = {}) {
  const row = document.createElement('div');
  row.className = 'lump-row';

  const age = document.createElement('input');
  age.type = 'number';
  age.className = 'lump-age';
  age.min = '0';
  age.max = '120';
  age.step = '1';
  age.inputMode = 'numeric';
  age.placeholder = 'Age';
  age.setAttribute('aria-label', 'One-off expense age');
  if (lump.age != null) age.value = String(lump.age);

  const amount = document.createElement('input');
  amount.type = 'number';
  amount.className = 'lump-amount';
  amount.min = '0';
  amount.step = '1000';
  amount.inputMode = 'numeric';
  amount.placeholder = 'Amount today';
  amount.setAttribute('aria-label', 'One-off expense amount in today\'s money');
  if (lump.amount != null) amount.value = String(lump.amount);

  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'ghost-button lump-remove';
  remove.textContent = '×';
  remove.setAttribute('aria-label', 'Remove one-off expense');
  remove.addEventListener('click', () => {
    row.remove();
    clearHash();
    render();
  });

  row.append(age, amount, remove);
  return row;
}

function readLumps() {
  return [...els.lumpList.querySelectorAll('.lump-row')]
    .map((row) => ({
      age: row.querySelector('.lump-age').valueAsNumber,
      amount: row.querySelector('.lump-amount').valueAsNumber,
    }))
    .filter((lump) => Number.isFinite(lump.age) && Number.isFinite(lump.amount) && lump.amount > 0);
}

function applyLumps(list) {
  els.lumpList.replaceChildren(...(Array.isArray(list) ? list : []).map((lump) => createLumpRow(lump)));
}

function readInputs() {
  currencyCode = els.currency.value;
  convertMonthlyExpensesForCurrency(currencyCode);
  invalidFieldLabels = [];
  return {
    birthYear: num(els.birthYear, DEFAULT_INPUTS.birthYear, 'year of birth'),
    retirementAge: num(els.retirementAge, DEFAULT_INPUTS.retirementAge, 'retirement age'),
    monthlyExpenses: num(els.monthlyExpenses, 0, 'monthly expenses'),
    baseInflation: num(els.baseInflation, DEFAULT_INPUTS.baseInflation * 100, 'active inflation') / 100,
    steadyInflation: num(els.steadyInflation, DEFAULT_INPUTS.steadyInflation * 100, 'settled inflation') / 100,
    taperStartAge: num(els.taperStartAge, DEFAULT_INPUTS.taperStartAge, 'easing-from age'),
    taperYears: num(els.taperYears, DEFAULT_INPUTS.taperYears, 'easing years'),
    bucket1Return: num(els.bucket1Return, DEFAULT_INPUTS.bucket1Return * 100, 'bucket 1 return') / 100,
    bucket2Return: num(els.bucket2Return, DEFAULT_INPUTS.bucket2Return * 100, 'bucket 2 return') / 100,
    bucket3Return: num(els.bucket3Return, DEFAULT_INPUTS.bucket3Return * 100, 'bucket 3 return') / 100,
    bucket1TargetYears: num(els.bucket1TargetYears, DEFAULT_INPUTS.bucket1TargetYears, 'bucket 1 target'),
    bucket2TargetYears: num(els.bucket2TargetYears, DEFAULT_INPUTS.bucket2TargetYears, 'bucket 2 target'),
    refillBelowYears: num(els.refillBelowYears, DEFAULT_INPUTS.refillBelowYears, 'refill threshold'),
    planUntilAge: num(els.planUntilAge, DEFAULT_INPUTS.planUntilAge, 'plan-until age'),
    legacyAmount: num(els.legacyAmount, DEFAULT_INPUTS.legacyAmount, 'amount to leave'),
    includePartner: els.includePartner.checked,
    partnerBirthYear: num(els.partnerBirthYear, DEFAULT_INPUTS.partnerBirthYear, 'partner year of birth'),
    partnerRetirementAge: num(els.partnerRetirementAge, DEFAULT_INPUTS.partnerRetirementAge, 'partner retirement age'),
    partnerPlanUntilAge: num(els.partnerPlanUntilAge, DEFAULT_INPUTS.partnerPlanUntilAge, 'partner plan-until age'),
    partnerExpenseShare: num(els.partnerExpenseShare, DEFAULT_INPUTS.partnerExpenseShare * 100, 'partner spending share') / 100,
    currentSavings: num(els.currentSavings, DEFAULT_INPUTS.currentSavings, 'savings today'),
    monthlySavings: num(els.monthlySavings, DEFAULT_INPUTS.monthlySavings, 'monthly saving'),
    otherMonthlyIncome: num(els.otherMonthlyIncome, DEFAULT_INPUTS.otherMonthlyIncome, 'other monthly income'),
    incomeStartAge: num(els.incomeStartAge, DEFAULT_INPUTS.incomeStartAge, 'income start age'),
    incomeEndAge: num(els.incomeEndAge, DEFAULT_INPUTS.incomeEndAge, 'income end age'),
    lumpExpenses: readLumps(),
    healthcareExtraInflation: num(els.healthcareExtraInflation, DEFAULT_INPUTS.healthcareExtraInflation * 100, 'healthcare extra inflation') / 100,
    healthcareStartAge: num(els.healthcareStartAge, DEFAULT_INPUTS.healthcareStartAge, 'healthcare start age'),
  };
}

/* ============================================================
   Rendering
   ============================================================ */

function render() {
  const inputs = readInputs();
  const plan = buildPlan(inputs, { currentYear });
  currentPlan = plan;

  persistStateIfEnabled(inputs);
  if (stressPlan && stressSignature !== signatureOf(inputs)) {
    stressPlan = null;
    stressSignature = null;
    renderStressPrompt('Inputs changed since the last stress run — run it again for fresh numbers.');
  }

  els.baseInflationValue.textContent = formatPercent(plan.inflationInputs.baseInflation);
  els.steadyInflationValue.textContent = formatPercent(plan.inflationInputs.steadyInflation);
  els.bucket1ReturnValue.textContent = formatPercent(safeNum(inputs.bucket1Return, DEFAULT_INPUTS.bucket1Return));
  els.bucket2ReturnValue.textContent = formatPercent(safeNum(inputs.bucket2Return, DEFAULT_INPUTS.bucket2Return));
  els.bucket3ReturnValue.textContent = formatPercent(safeNum(inputs.bucket3Return, DEFAULT_INPUTS.bucket3Return));

  els.birthYearSummary.textContent = `${plan.birthYear} · age ${plan.currentAge}`;
  els.partnerSummary.textContent = plan.includePartner
    ? `age ${plan.partnerCurrentAge} · to ${plan.partnerPlanUntilAge}`
    : 'not included';
  renderStepSummaries(plan, inputs);
  const { taperStartAge, taperYears, steadyInflation } = plan.inflationInputs;
  els.inflationSummary.textContent =
    taperYears > 0
      ? `flat till ${taperStartAge} · ${formatPercent(steadyInflation)} by ${taperStartAge + taperYears}`
      : `${formatPercent(steadyInflation)} after ${taperStartAge}`;

  renderWarnings(plan);
  renderHero(plan);
  renderSavings(plan);
  renderStats(plan);
  renderHints(plan);
  renderCharts(plan);
  renderTable(plan);
}

function renderWarnings(plan) {
  const warnings = [...plan.warnings];
  if (!Number.isFinite(plan.requiredCorpus)) {
    warnings.push('No realistic corpus covers this plan with these assumptions.');
  }
  if (invalidFieldLabels.length) {
    warnings.push(`Please fix the highlighted fields (${invalidFieldLabels.join(', ')}) - empty expenses count as 0 and other empty fields use their default.`);
  }
  els.warnings.hidden = warnings.length === 0;
  els.warnings.innerHTML = warnings.map((w) => `<div class="warning">${w}</div>`).join('');
}

function chip(text, warn = false) {
  return `<span class="chip${warn ? ' warn' : ''}">${text}</span>`;
}

function renderHero(plan) {
  const finite = Number.isFinite(plan.requiredCorpus);
  els.heroCorpus.textContent = finite ? formatMoney(plan.requiredCorpus, { compact: true }) : 'Not reachable';
  els.heroCorpusFull.textContent = finite ? formatMoney(plan.requiredCorpus) : '';

  const where = plan.alreadyRetired
    ? `starting today, at ${plan.currentAge}`
    : `at age ${plan.retirementAge}, in ${plan.retirementYear}`;
  els.heroSub.textContent = finite
    ? `${where} · about ${formatMoney(plan.todayMoneyEquivalent)} in today's money`
    : `${where} · try gentler assumptions`;

  els.mobileCorpus.textContent = finite ? formatMoney(plan.requiredCorpus, { compact: true }) : 'Not reachable';
  els.mobileCorpusNote.textContent = finite
    ? `at ${plan.retirementAge} · ${formatMoney(plan.todayMoneyEquivalent, { compact: true })} today`
    : 'try gentler assumptions';

  const chips = [];
  if (finite && plan.summary.survives) chips.push(chip(`Money lasts to ${plan.planUntilAge}`));
  else chips.push(chip(`Does not last to ${plan.planUntilAge}`, true));
  if (plan.legacyAmount > 0) chips.push(chip(`Leaves ${formatMoney(plan.legacyAtPlanEnd, { compact: true })} at ${plan.planUntilAge}`));
  if (plan.series.length) {
    chips.push(chip(`${plan.summary.refillCount} bucket refills`));
    chips.push(chip(`Last year's spend: ${formatMoney(plan.summary.lastExpense, { compact: true })}`));
  }
  els.heroChips.innerHTML = chips.join('');
}

function renderStepSummaries(plan, inputs) {
  const fmt = (value) => formatMoney(value, { compact: true });

  els.summaryYou.textContent =
    `Retire ${plan.retirementAge} · until ${plan.planUntilAge} · ` +
    `${plan.includePartner ? `partner age ${plan.partnerCurrentAge}` : 'no partner'}` +
    `${plan.legacyAmount > 0 ? ` · leave ${fmt(plan.legacyAmount)}` : ''}`;

  const moneyParts = [`Spend ${fmt(inputs.monthlyExpenses)}/mo`];
  if (inputs.monthlySavings > 0) moneyParts.push(`saving ${fmt(inputs.monthlySavings)}/mo`);
  if (inputs.otherMonthlyIncome > 0) moneyParts.push(`income ${fmt(inputs.otherMonthlyIncome)}/mo`);
  if (inputs.lumpExpenses?.length) moneyParts.push(`${inputs.lumpExpenses.length} one-off${inputs.lumpExpenses.length === 1 ? '' : 's'}`);
  els.summaryMoney.textContent = moneyParts.join(' · ');

  els.summaryAssumptions.textContent =
    `Inflation ${formatPercent(plan.inflationInputs.baseInflation)} · buckets ` +
    `${formatPercent(inputs.bucket1Return)} / ${formatPercent(inputs.bucket2Return)} / ${formatPercent(inputs.bucket3Return)}`;

  const incomeParts = [];
  if (inputs.otherMonthlyIncome > 0) incomeParts.push(`${fmt(inputs.otherMonthlyIncome)}/mo, ${inputs.incomeStartAge}–${inputs.incomeEndAge}`);
  if (inputs.lumpExpenses?.length) incomeParts.push(`${inputs.lumpExpenses.length} one-off${inputs.lumpExpenses.length === 1 ? '' : 's'}`);
  els.incomeSummary.textContent = incomeParts.length ? incomeParts.join(' · ') : 'none';
}

function renderSavings(plan) {
  const used = plan.currentSavings > 0 || plan.monthlySavings > 0;
  els.savingsBanner.hidden = !used;
  if (!used) return;

  const fmt = (value) => formatMoney(value, { compact: true });
  els.savingsBanner.classList.toggle('is-short', !(plan.accumulationGap <= 0));

  if (!Number.isFinite(plan.requiredCorpus)) {
    els.savingsText.textContent = 'No reachable corpus with these assumptions, so a savings target cannot be calculated.';
  } else if (plan.alreadyRetired) {
    els.savingsText.textContent = plan.accumulationGap <= 0
      ? `Savings today (${fmt(plan.currentSavings)}) cover the ${fmt(plan.requiredCorpus)} needed today.`
      : `You need ${fmt(plan.requiredCorpus)} today and have ${fmt(plan.currentSavings)} saved — a shortfall of ${fmt(plan.accumulationGap)} to top up.`;
  } else if (plan.accumulationGap <= 0) {
    els.savingsText.textContent = `On track: projected ${fmt(plan.projectedCorpusAtRetirement)} at retirement (age ${plan.retirementAge}) against ${fmt(plan.requiredCorpus)} needed — a cushion of ${fmt(-plan.accumulationGap)}.`;
  } else if (!Number.isFinite(plan.requiredMonthlySavings)) {
    els.savingsText.textContent = `Projected ${fmt(plan.projectedCorpusAtRetirement)} at retirement against ${fmt(plan.requiredCorpus)} needed — short by ${fmt(plan.accumulationGap)}.`;
  } else {
    els.savingsText.textContent = `Projected ${fmt(plan.projectedCorpusAtRetirement)} at retirement against ${fmt(plan.requiredCorpus)} needed — short by ${fmt(plan.accumulationGap)}. Saving ${fmt(plan.requiredMonthlySavings)}/month in today's money (rising with inflation) closes the gap.`;
  }
}

function renderStats(plan) {
  const startAge = plan.series[0]?.age ?? plan.retirementAge;

  els.statMonthly.textContent = formatMoney(plan.expenseAtRetirementMonthly, { compact: true });
  els.statMonthlyNote.textContent = `today: ${formatMoney(plan.expenseNowAnnual / 12, { compact: true })}/month`;

  els.statTotal.textContent = formatMoney(plan.summary.totalExpenses, { compact: true });
  els.statTotalNote.textContent = plan.series.length
    ? `over ${plan.summary.yearsInRetirement} years of retirement`
    : 'no retirement years';

  els.statBucket1.textContent = formatMoney(plan.initialBuckets.bucket1, { compact: true });
  const b1Years = safeNum(plan.inputs.bucket1TargetYears, DEFAULT_INPUTS.bucket1TargetYears);
  els.statBucket1Note.textContent = `${b1Years} years of spending at ${startAge}`;

  if (plan.summary.firstRefillAge != null) {
    els.statRefill.textContent = `age ${plan.summary.firstRefillAge}`;
    els.statRefillNote.textContent = `${plan.summary.refillCount} refills in total`;
  } else {
    els.statRefill.textContent = 'none';
    els.statRefillNote.textContent = 'bucket 1 never dipped below the line';
  }
}

function renderHints(plan) {
  els.retirementHint.textContent = plan.alreadyRetired
    ? `Already retired - the plan starts today at ${plan.currentAge}.`
    : `Retires in ${plan.retirementYear} · ${plan.yearsToRetirement} year${plan.yearsToRetirement === 1 ? '' : 's'} from now.`;

  const { baseInflation, steadyInflation, taperStartAge, taperYears } = plan.inflationInputs;
  els.inflationHint.textContent =
    taperYears > 0
      ? `${formatPercent(baseInflation)} while active, flat until ${taperStartAge}, then easing to ${formatPercent(steadyInflation)} by ${taperStartAge + taperYears}. Spending usually slows as you get older.`
      : `${formatPercent(baseInflation)} until ${taperStartAge}, then ${formatPercent(steadyInflation)} for good.`;
}

function moneyCell(value) {
  return `<td title="${formatMoney(value)}">${formatMoney(value, { compact: true })}</td>`;
}

function renderTable(plan) {
  const rows = plan.series;
  els.tableSub.textContent = rows.length
    ? `Every year from age ${rows[0].age} to ${plan.planUntilAge} · refills marked ↻`
    : 'No retirement years to show';

  if (!rows.length) {
    els.planTableBody.innerHTML = `<tr><td colspan="10" class="empty-cell">Nothing to draw down - you retire at ${plan.planUntilAge} or later.</td></tr>`;
    return;
  }

  els.planTableBody.innerHTML = rows
    .map((row) => {
      const refillTitle = row.refills
        .map((r) => `${r.from.replace('bucket', 'B')} → ${r.to.replace('bucket', 'B')}: ${formatMoney(r.amount)}`)
        .join(' · ');
      const marker = row.refills.length ? `<span class="refill-mark" title="${refillTitle}">↻</span>` : '';
      return `<tr class="${row.age % 10 === 0 ? 'decade' : ''}">
        <td class="age">${row.age}${marker}</td>
        <td>${row.year}</td>
        <td>${formatPercent(row.inflation)}</td>
        ${moneyCell(row.expense + (row.lumpExpense ?? 0))}
        ${moneyCell(row.lumpExpense ?? 0)}
        ${moneyCell(row.income ?? 0)}
        ${moneyCell(row.balances.bucket1)}
        ${moneyCell(row.balances.bucket2)}
        ${moneyCell(row.balances.bucket3)}
        ${moneyCell(row.balances.total)}
      </tr>`;
    })
    .join('');
}

/* ============================================================
   Charts
   ============================================================ */

const hasCharts = typeof window !== 'undefined' && typeof window.Chart !== 'undefined';

const PALETTE = {
  b1: '#2f7d63',
  b2: '#c08a2e',
  b3: '#b2542c',
  ink: '#182720',
};

const LEGEND = {
  position: 'bottom',
  labels: { boxWidth: 6, boxHeight: 6, padding: 16, color: '#68756d' },
};

const TOOLTIP = {
  backgroundColor: '#182720',
  titleFont: { family: "'Fraunces', Georgia, serif", size: 13, weight: '500' },
  bodyFont: { family: "'Inter', system-ui, sans-serif", size: 12 },
  padding: 11,
  cornerRadius: 9,
  boxWidth: 7,
  boxHeight: 7,
  usePointStyle: true,
};

function alpha(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

function setupChartDefaults() {
  const Chart = window.Chart;
  Chart.defaults.font.family = "'Inter', system-ui, sans-serif";
  Chart.defaults.font.size = 11;
  Chart.defaults.color = '#68756d';
  Chart.defaults.borderColor = 'rgba(24, 39, 32, 0.08)';
}

function ageAxis() {
  return {
    grid: { display: false },
    border: { display: false },
    ticks: {
      autoSkip: false,
      maxRotation: 0,
      callback(value, index) {
        const row = currentPlan?.series[index];
        return row && row.age % 10 === 0 ? String(row.age) : '';
      },
    },
  };
}

function moneyAxis({ stacked = false } = {}) {
  return {
    stacked,
    beginAtZero: true,
    border: { display: false },
    grid: { color: 'rgba(24, 39, 32, 0.07)' },
    ticks: { maxTicksLimit: 5, callback: (value) => formatMoney(Number(value), { compact: true }) },
  };
}

function rowTitle(items) {
  const row = currentPlan?.series[items[0].dataIndex];
  return row ? `Age ${row.age} · ${row.year}` : '';
}

function balanceDataset(label, data, color) {
  return {
    label,
    data,
    borderColor: color,
    backgroundColor: alpha(color, 0.2),
    borderWidth: 1.5,
    pointRadius: 0,
    tension: 0.25,
    fill: true,
    stack: 'buckets',
  };
}

function upsertChart(id, config) {
  const existing = charts.get(id);
  if (existing) {
    existing.resize();
    existing.data.labels = config.data.labels;
    config.data.datasets.forEach((dataset, index) => {
      const target = existing.data.datasets[index];
      if (target) target.data = dataset.data;
    });
    existing.update('none');
    return;
  }
  charts.set(id, new window.Chart(document.getElementById(id), config));
}

function renderCharts(plan) {
  if (!hasCharts) return;
  if (activePanel === 'panel-balances') renderBalancesChart(plan);
  else if (activePanel === 'panel-spending') renderSpendingChart(plan);
  else if (activePanel === 'panel-withdrawals') renderWithdrawalsChart(plan);
  else if (activePanel === 'panel-stress' && stressPlan) renderStressChart(stressPlan);
}

function chartSeries(plan) {
  return { series: plan.series, labels: plan.series.map((row) => String(row.age)) };
}

function renderBalancesChart(plan) {
  const { series, labels } = chartSeries(plan);
  const realTerms = els.realTerms.checked;

  // Optionally deflate balances to retirement-year money: each year's
  // balance is divided by the inflation compounded since retirement.
  let factor = 1;
  const balances = series.map((row) => {
    const deflated = {
      bucket1: row.balances.bucket1 / factor,
      bucket2: row.balances.bucket2 / factor,
      bucket3: row.balances.bucket3 / factor,
      total: row.balances.total / factor,
    };
    factor *= 1 + row.inflation;
    return realTerms ? deflated : row.balances;
  });

  // 1. Bucket balances.
  upsertChart('chartBalances', {
    type: 'line',
    data: {
      labels,
      datasets: [
        balanceDataset('Bucket 1 · debt', balances.map((row) => row.bucket1), PALETTE.b1),
        balanceDataset('Bucket 2 · hybrid', balances.map((row) => row.bucket2), PALETTE.b2),
        balanceDataset('Bucket 3 · growth', balances.map((row) => row.bucket3), PALETTE.b3),
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      scales: { x: ageAxis(), y: moneyAxis({ stacked: true }) },
      plugins: {
        legend: LEGEND,
        tooltip: {
          ...TOOLTIP,
          callbacks: {
            title: rowTitle,
            label: (item) => `${item.dataset.label}: ${formatMoney(item.parsed.y, { compact: true })}`,
            footer: (items) => {
              const row = currentPlan?.series[items[0].dataIndex];
              if (!row) return '';
              const cover = Number.isFinite(row.coverage.bucket1) ? `${row.coverage.bucket1.toFixed(1)} yrs` : '∞';
              return `Total ${formatMoney(balances[items[0].dataIndex]?.total ?? row.balances.total, { compact: true })} · B1 covers ${cover}`;
            },
          },
        },
      },
    },
  });
}

function renderSpendingChart(plan) {
  const { series, labels } = chartSeries(plan);

  // 2. Spending vs inflation.
  upsertChart('chartExpenses', {
    type: 'bar',
    data: {
      labels,
      datasets: [
        {
          type: 'bar',
          label: 'Annual spending',
          data: series.map((row) => row.expense + (row.lumpExpense ?? 0)),
          backgroundColor: alpha(PALETTE.ink, 0.14),
          borderColor: alpha(PALETTE.ink, 0.3),
          borderWidth: 1,
          borderRadius: 3,
          barPercentage: 0.82,
          yAxisID: 'y',
          order: 2,
        },
        {
          type: 'line',
          label: 'Inflation',
          data: series.map((row) => row.inflation * 100),
          borderColor: PALETTE.b3,
          backgroundColor: PALETTE.b3,
          borderWidth: 2,
          pointRadius: 0,
          tension: 0.3,
          yAxisID: 'y1',
          order: 1,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      scales: {
        x: ageAxis(),
        y: moneyAxis(),
        y1: {
          position: 'right',
          beginAtZero: true,
          suggestedMax: 8,
          border: { display: false },
          grid: { display: false },
          ticks: { maxTicksLimit: 5, callback: (value) => `${value}%` },
        },
      },
      plugins: {
        legend: LEGEND,
        tooltip: {
          ...TOOLTIP,
          callbacks: {
            title: rowTitle,
            label: (item) =>
              item.datasetIndex === 1
                ? `Inflation: ${item.parsed.y.toFixed(1)}%`
                : `Spending: ${formatMoney(item.parsed.y)}`,
          },
        },
      },
    },
  });
}

function renderWithdrawalsChart(plan) {
  const { series, labels } = chartSeries(plan);

  // 3. Which bucket pays.
  upsertChart('chartWithdrawals', {
    type: 'bar',
    data: {
      labels,
      datasets: [
        { label: 'Bucket 1 · debt', data: series.map((row) => row.withdrawal.bucket1), backgroundColor: PALETTE.b1, stack: 'w', borderRadius: 2, barPercentage: 0.85 },
        { label: 'Bucket 2 · hybrid', data: series.map((row) => row.withdrawal.bucket2), backgroundColor: PALETTE.b2, stack: 'w', borderRadius: 2, barPercentage: 0.85 },
        { label: 'Bucket 3 · growth', data: series.map((row) => row.withdrawal.bucket3), backgroundColor: PALETTE.b3, stack: 'w', borderRadius: 2, barPercentage: 0.85 },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      scales: { x: { ...ageAxis(), stacked: true }, y: moneyAxis({ stacked: true }) },
      plugins: {
        legend: LEGEND,
        tooltip: {
          ...TOOLTIP,
          callbacks: {
            title: rowTitle,
            label: (item) => `From ${item.dataset.label}: ${formatMoney(item.parsed.y, { compact: true })}`,
            footer: (items) =>
              `Total: ${formatMoney(items.reduce((sum, item) => sum + item.parsed.y, 0), { compact: true })}`,
          },
        },
      },
    },
  });
}

const STRESS_PROMPT = 'Runs the current plan 200 times with yearly volatility of 2% / 7% / 16% on buckets 1 / 2 / 3, and reports how often the money still lasts.';

function renderStressPrompt(message) {
  els.stressResults.hidden = true;
  els.stressStatus.hidden = false;
  els.stressStatus.textContent = message ?? STRESS_PROMPT;
}

function renderStressChart(plan) {
  if (!hasCharts || !plan.stress) return;
  const { bands } = plan.stress;
  const labels = bands.map((band) => String(band.age));

  upsertChart('chartStress', {
    type: 'line',
    data: {
      labels,
      datasets: [
        {
          label: '90th percentile',
          data: bands.map((band) => band.p90),
          borderColor: alpha(PALETTE.b3, 0.55),
          backgroundColor: alpha(PALETTE.b3, 0.12),
          borderWidth: 1.5,
          pointRadius: 0,
          tension: 0.25,
          fill: true,
        },
        {
          label: 'Median',
          data: bands.map((band) => band.p50),
          borderColor: PALETTE.b3,
          backgroundColor: PALETTE.b3,
          borderWidth: 2,
          pointRadius: 0,
          tension: 0.25,
          fill: false,
        },
        {
          label: '10th percentile',
          data: bands.map((band) => band.p10),
          borderColor: PALETTE.ink,
          backgroundColor: PALETTE.ink,
          borderWidth: 1.5,
          borderDash: [6, 4],
          pointRadius: 0,
          tension: 0.25,
          fill: false,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      scales: {
        x: {
          grid: { display: false },
          border: { display: false },
          ticks: {
            autoSkip: false,
            maxRotation: 0,
            callback: (value, index) => {
              const band = bands[index];
              return band && band.age % 10 === 0 ? String(band.age) : '';
            },
          },
        },
        y: moneyAxis(),
      },
      plugins: {
        legend: LEGEND,
        tooltip: {
          ...TOOLTIP,
          callbacks: {
            title: (items) => {
              const band = bands[items[0].dataIndex];
              return band ? `Age ${band.age}` : '';
            },
            label: (item) => `${item.dataset.label}: ${formatMoney(item.parsed.y, { compact: true })}`,
          },
        },
      },
    },
  });
}

function renderStressResult(plan) {
  if (!plan.stress) {
    renderStressPrompt('No reachable corpus to stress-test with these assumptions.');
    return;
  }
  const { stress } = plan;
  els.stressStatus.hidden = true;
  els.stressResults.hidden = false;
  els.stressSummary.textContent =
    `${Math.round(stress.successRate * 100)}% of ${stress.simulations} simulations lasted to ${plan.planUntilAge} ` +
    `(median final balance ${formatMoney(stress.finalBalance.p50, { compact: true })}, ` +
    `10th percentile ${formatMoney(stress.finalBalance.p10, { compact: true })}). ` +
    'The flat-return plan assumes the middle case every year.';

  if (Number.isFinite(stress.allGrowthCorpus) && stress.allGrowthCorpus > 0) {
    const extra = Math.round(((stress.bucketCorpus - stress.allGrowthCorpus) / stress.allGrowthCorpus) * 100);
    els.stressCompare.textContent =
      `Cost of bucket safety: the bucket plan needs ${formatMoney(stress.bucketCorpus, { compact: true })} at retirement, ` +
      `versus ${formatMoney(stress.allGrowthCorpus, { compact: true })} if everything grew at the bucket 3 return — ` +
      `${extra}% more in a flat-return world, in exchange for spending from safer buckets in bad early years.`;
  } else {
    els.stressCompare.textContent = '';
  }
  renderStressChart(plan);
}

function runStressTest() {
  const inputs = readInputs();
  stressSignature = signatureOf(inputs);
  stressPlan = buildPlan(inputs, { currentYear, withMonteCarlo: true });
  renderStressResult(stressPlan);
}

function showChartFallbacks() {
  document.querySelectorAll('.chart-wrap').forEach((wrap) => {
    const note = document.createElement('div');
    note.className = 'chart-fallback';
    note.textContent = 'Charts need Chart.js, which could not load - every number above still works offline.';
    wrap.appendChild(note);
  });
}

/* ============================================================
   Tabs
   ============================================================ */

const tabButtons = [...document.querySelectorAll('[role="tab"]')];
const tabList = document.querySelector('[role="tablist"]');

function selectTab(panelId, { focus = false } = {}) {
  activePanel = panelId;
  for (const tab of tabButtons) {
    const selected = tab.dataset.panel === panelId;
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
    document.getElementById(tab.dataset.panel).hidden = !selected;
    if (selected && focus) tab.focus();
  }
  if (currentPlan) renderCharts(currentPlan);
}

function initTabs() {
  tabList.addEventListener('click', (event) => {
    const tab = event.target.closest('[role="tab"]');
    if (tab) selectTab(tab.dataset.panel);
  });

  tabList.addEventListener('keydown', (event) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    const index = tabButtons.indexOf(document.activeElement);
    if (index === -1) return;
    event.preventDefault();
    let next;
    if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = tabButtons.length - 1;
    else next = (index + (event.key === 'ArrowRight' ? 1 : -1) + tabButtons.length) % tabButtons.length;
    selectTab(tabButtons[next].dataset.panel, { focus: true });
  });
}

/* ============================================================
   Boot
   ============================================================ */

/* Share-link state: the whole plan encoded in the URL hash. Nothing is
   sent anywhere — the link only works if the user copies and shares it. */
const STORAGE_FLAG_KEY = '100y:remember-plan';
const STORAGE_INPUTS_KEY = '100y:plan-inputs';

function stateFromInputs(inputs) {
  return { ...inputs, currency: currencyCode };
}

function encodeState(inputs) {
  const bytes = new TextEncoder().encode(JSON.stringify(inputs));
  let binary = '';
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

function decodeState(text) {
  try {
    const base64 = text.replaceAll('-', '+').replaceAll('_', '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
    const parsed = JSON.parse(new TextDecoder().decode(bytes));
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function writeHashState(inputs) {
  try {
    history.replaceState(null, '', `#p=${encodeState(stateFromInputs(inputs))}`);
  } catch {
    /* Hash state is a nicety (e.g. unavailable on some file:// setups). */
  }
}

function clearHash() {
  if (!window.location.hash) return;
  try {
    history.replaceState(null, '', window.location.pathname + window.location.search);
  } catch {
    /* Ignore - the hash is only a sharing nicety. */
  }
}

function stateFromHash() {
  return window.location.hash.startsWith('#p=') ? decodeState(window.location.hash.slice(3)) : null;
}

function loadStoredState() {
  try {
    if (localStorage.getItem(STORAGE_FLAG_KEY) !== '1') return null;
    const raw = localStorage.getItem(STORAGE_INPUTS_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function persistStateIfEnabled(inputs) {
  try {
    if (els.rememberPlan.checked) {
      localStorage.setItem(STORAGE_FLAG_KEY, '1');
      localStorage.setItem(STORAGE_INPUTS_KEY, JSON.stringify(stateFromInputs(inputs)));
    } else {
      localStorage.removeItem(STORAGE_FLAG_KEY);
      localStorage.removeItem(STORAGE_INPUTS_KEY);
    }
  } catch {
    /* Storage can be unavailable (private mode); the plan still works. */
  }
}

function signatureOf(inputs) {
  return JSON.stringify(stateFromInputs(inputs));
}

/* Single source of truth for defaults: DEFAULT_INPUTS in the engine.
   HTML value attributes are only a no-JS first paint; boot, Reset,
   presets, share links and remembered plans all go through here so
   they can never drift apart. */
function applyInputsToForm(data = {}) {
  const pct = (rate) => String(Math.round(rate * 1000) / 10);
  const setNum = (el, value) => {
    if (value != null && Number.isFinite(Number(value))) el.value = String(value);
  };
  const setPct = (el, rate) => {
    if (rate != null && Number.isFinite(Number(rate))) el.value = pct(Number(rate));
  };

  els.birthYear.max = String(currentYear);
  setNum(els.birthYear, data.birthYear);
  setNum(els.retirementAge, data.retirementAge);
  setNum(els.planUntilAge, data.planUntilAge);
  setNum(els.legacyAmount, data.legacyAmount);
  setNum(els.monthlyExpenses, data.monthlyExpenses);
  setNum(els.currentSavings, data.currentSavings);
  setNum(els.monthlySavings, data.monthlySavings);
  setNum(els.otherMonthlyIncome, data.otherMonthlyIncome);
  setNum(els.incomeStartAge, data.incomeStartAge);
  setNum(els.incomeEndAge, data.incomeEndAge);
  setNum(els.taperStartAge, data.taperStartAge);
  setNum(els.taperYears, data.taperYears);
  setNum(els.healthcareStartAge, data.healthcareStartAge);
  setNum(els.bucket1TargetYears, data.bucket1TargetYears);
  setNum(els.bucket2TargetYears, data.bucket2TargetYears);
  setNum(els.refillBelowYears, data.refillBelowYears);
  setNum(els.partnerBirthYear, data.partnerBirthYear);
  setNum(els.partnerRetirementAge, data.partnerRetirementAge);
  setNum(els.partnerPlanUntilAge, data.partnerPlanUntilAge);
  setPct(els.baseInflation, data.baseInflation);
  setPct(els.steadyInflation, data.steadyInflation);
  setPct(els.bucket1Return, data.bucket1Return);
  setPct(els.bucket2Return, data.bucket2Return);
  setPct(els.bucket3Return, data.bucket3Return);
  setPct(els.healthcareExtraInflation, data.healthcareExtraInflation);
  setPct(els.partnerExpenseShare, data.partnerExpenseShare);

  if (typeof data.includePartner === 'boolean') els.includePartner.checked = data.includePartner;

  const code = CURRENCIES[data.currency] ? data.currency : 'INR';
  els.currency.value = code;
  currencyCode = code;
  previousCurrencyCode = code;
  els.monthlyExpenses.step = code === 'INR' ? '1000' : '100';

  if ('lumpExpenses' in data) applyLumps(data.lumpExpenses);
}

function applyDefaultsToForm() {
  els.presetSelect.value = 'custom';
  els.rememberPlan.checked = false;
  applyInputsToForm({ ...DEFAULT_INPUTS, currency: 'INR' });
}

/* ============================================================
   Actions: share link, CSV, scenarios, print, presets
   ============================================================ */

function downloadCsv() {
  if (!currentPlan?.series.length) return;
  const cell = (value) => `"${String(value).replaceAll('"', '""')}"`;
  const header = ['Age', 'Year', 'Inflation %', 'Spend', 'One-off', 'Income', 'From bucket 1', 'From bucket 2', 'From bucket 3', 'Shortfall', 'Bucket 1', 'Bucket 2', 'Bucket 3', 'Total', 'Refills'];
  const lines = currentPlan.series.map((row) => [
    row.age,
    row.year ?? '',
    (row.inflation * 100).toFixed(2),
    row.expense.toFixed(0),
    (row.lumpExpense ?? 0).toFixed(0),
    (row.income ?? 0).toFixed(0),
    row.withdrawal.bucket1.toFixed(0),
    row.withdrawal.bucket2.toFixed(0),
    row.withdrawal.bucket3.toFixed(0),
    row.withdrawal.shortfall.toFixed(0),
    row.balances.bucket1.toFixed(0),
    row.balances.bucket2.toFixed(0),
    row.balances.bucket3.toFixed(0),
    row.balances.total.toFixed(0),
    row.refills.map((r) => `${r.from}->${r.to}:${r.amount.toFixed(0)}`).join(' '),
  ].map(cell).join(','));
  const blob = new Blob([[header.map(cell).join(','), ...lines].join('\n')], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = '100y-plan.csv';
  link.click();
  URL.revokeObjectURL(url);
}

function renderScenarios() {
  els.scenarioCard.hidden = scenarios.length === 0;
  els.scenarioList.innerHTML = scenarios
    .map((scenario, index) => `
      <div class="scenario-row">
        <strong>${scenario.label}</strong>
        <span>Needed: ${formatMoney(scenario.requiredCorpus, { compact: true })}</span>
        <span>Monthly at retirement: ${formatMoney(scenario.monthlyAtRetirement, { compact: true })}</span>
        <span>Projected savings: ${formatMoney(scenario.projected, { compact: true })}</span>
        <button type="button" class="ghost-button" data-remove-scenario="${index}">Remove</button>
      </div>`)
    .join('');
}

function applyPreset(key) {
  if (!PRESETS[key]) return;
  applyInputsToForm({ ...DEFAULT_INPUTS, ...PRESETS[key] });
  render();
}

function selectStep(stepId) {
  for (const toggle of document.querySelectorAll('.step-toggle')) {
    const active = toggle.dataset.step === stepId;
    toggle.setAttribute('aria-expanded', String(active));
    const edit = toggle.querySelector('.step-edit');
    if (edit) edit.textContent = active ? 'Open' : 'Edit';
    const body = document.getElementById(`${toggle.dataset.step}-body`);
    if (body) body.hidden = !active;
  }
}

function initSteps() {
  for (const el of document.querySelectorAll('.step-toggle')) {
    el.addEventListener('click', () => selectStep(el.dataset.step));
  }
}

function boot() {
  if (hasCharts) setupChartDefaults();
  else showChartFallbacks();

  applyDefaultsToForm();
  const stored = loadStoredState();
  if (stored) {
    els.rememberPlan.checked = true;
    applyInputsToForm(stored);
  }
  const fromHash = stateFromHash();
  if (fromHash) applyInputsToForm(fromHash);

  initTabs();
  initSteps();
  els.rememberPlan.addEventListener('change', render);
  els.form.addEventListener('input', (event) => {
    if (event.target !== els.presetSelect) els.presetSelect.value = 'custom';
    clearHash();
    render();
  });
  els.form.addEventListener('change', () => {
    clearHash();
    render();
  });
  els.resetBtn.addEventListener('click', () => {
    clearHash();
    applyDefaultsToForm();
    render();
  });

  els.presetSelect.addEventListener('change', () => {
    clearHash();
    applyPreset(els.presetSelect.value);
  });

  els.addLumpBtn.addEventListener('click', () => {
    const row = createLumpRow();
    els.lumpList.append(row);
    row.querySelector('.lump-age').focus();
  });

  els.realTerms.addEventListener('change', () => {
    if (currentPlan) renderCharts(currentPlan);
  });

  els.copyLinkBtn.addEventListener('click', async () => {
    const original = els.copyLinkBtn.textContent;
    // Only put the plan in the URL when the user actually wants a share link.
    writeHashState(readInputs());
    try {
      await navigator.clipboard.writeText(window.location.href);
      els.copyLinkBtn.textContent = 'Link copied';
    } catch {
      els.copyLinkBtn.textContent = 'Link is in the address bar';
    }
    setTimeout(() => {
      els.copyLinkBtn.textContent = original;
    }, 1800);
  });

  els.downloadCsvBtn.addEventListener('click', downloadCsv);

  els.saveScenarioBtn.addEventListener('click', () => {
    if (!currentPlan) return;
    scenarios.push({
      label: `Scenario ${nextScenarioNumber}`,
      requiredCorpus: currentPlan.requiredCorpus,
      monthlyAtRetirement: currentPlan.expenseAtRetirementMonthly,
      projected: currentPlan.projectedCorpusAtRetirement,
    });
    nextScenarioNumber += 1;
    renderScenarios();
  });

  els.scenarioList.addEventListener('click', (event) => {
    const button = event.target.closest('[data-remove-scenario]');
    if (!button) return;
    scenarios.splice(Number(button.dataset.removeScenario), 1);
    renderScenarios();
  });

  els.printBtn.addEventListener('click', () => window.print());
  els.runStressBtn.addEventListener('click', runStressTest);

  render();
}

boot();
