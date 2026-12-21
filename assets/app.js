import { DEFAULT_INPUTS, buildPlan } from './planner.js';

/* ============================================================
   Formatting
   ============================================================ */

const CURRENCIES = {
  INR: { symbol: '₹', locale: 'en-IN', units: [['Cr', 1e7], ['L', 1e5], ['k', 1e3]] },
  USD: { symbol: '$', locale: 'en-US', units: [['M', 1e6], ['k', 1e3]] },
  EUR: { symbol: '€', locale: 'de-DE', units: [['M', 1e6], ['k', 1e3]] },
  GBP: { symbol: '£', locale: 'en-GB', units: [['M', 1e6], ['k', 1e3]] },
};

let currencyCode = 'INR';

function currency() {
  return CURRENCIES[currencyCode] ?? CURRENCIES.INR;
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
  refillToYears: $('refillToYears'),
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
};

const currentYear = new Date().getFullYear();
let currentPlan = null;
let activePanel = 'panel-balances';
const charts = new Map();

/* ============================================================
   Form
   ============================================================ */

function num(el) {
  return el.valueAsNumber;
}

function readInputs() {
  currencyCode = els.currency.value;
  return {
    birthYear: num(els.birthYear),
    retirementAge: num(els.retirementAge),
    monthlyExpenses: num(els.monthlyExpenses),
    baseInflation: num(els.baseInflation) / 100,
    steadyInflation: num(els.steadyInflation) / 100,
    taperStartAge: num(els.taperStartAge),
    taperYears: num(els.taperYears),
    bucket1Return: num(els.bucket1Return) / 100,
    bucket2Return: num(els.bucket2Return) / 100,
    bucket3Return: num(els.bucket3Return) / 100,
    bucket1TargetYears: num(els.bucket1TargetYears),
    bucket2TargetYears: num(els.bucket2TargetYears),
    refillBelowYears: num(els.refillBelowYears),
    refillToYears: num(els.refillToYears),
  };
}

/* ============================================================
   Rendering
   ============================================================ */

function render() {
  const inputs = readInputs();
  const plan = buildPlan(inputs, { currentYear });
  currentPlan = plan;

  els.baseInflationValue.textContent = formatPercent(plan.inflationInputs.baseInflation);
  els.steadyInflationValue.textContent = formatPercent(plan.inflationInputs.steadyInflation);
  els.bucket1ReturnValue.textContent = formatPercent(safeNum(inputs.bucket1Return, DEFAULT_INPUTS.bucket1Return));
  els.bucket2ReturnValue.textContent = formatPercent(safeNum(inputs.bucket2Return, DEFAULT_INPUTS.bucket2Return));
  els.bucket3ReturnValue.textContent = formatPercent(safeNum(inputs.bucket3Return, DEFAULT_INPUTS.bucket3Return));

  els.birthYearSummary.textContent = `${plan.birthYear} · age ${plan.currentAge}`;
  const { taperStartAge, taperYears, steadyInflation } = plan.inflationInputs;
  els.inflationSummary.textContent =
    taperYears > 0
      ? `flat till ${taperStartAge} · ${formatPercent(steadyInflation)} by ${taperStartAge + taperYears}`
      : `${formatPercent(steadyInflation)} after ${taperStartAge}`;

  renderWarnings(plan);
  renderHero(plan);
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

  const chips = [];
  if (finite && plan.summary.survives) chips.push(chip('Money lasts to 100'));
  else chips.push(chip('Does not last to 100', true));
  if (plan.series.length) {
    chips.push(chip(`${plan.summary.refillCount} bucket refills`));
    chips.push(chip(`Last year's spend: ${formatMoney(plan.summary.lastExpense, { compact: true })}`));
  }
  els.heroChips.innerHTML = chips.join('');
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
    ? `Every year from age ${rows[0].age} to 100 · refills marked ↻`
    : 'No retirement years to show';

  if (!rows.length) {
    els.planTableBody.innerHTML = '<tr><td colspan="8" class="empty-cell">Nothing to draw down - you retire at 100 or later.</td></tr>';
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
        ${moneyCell(row.expense)}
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
}

function chartSeries(plan) {
  return { series: plan.series, labels: plan.series.map((row) => String(row.age)) };
}

function renderBalancesChart(plan) {
  const { series, labels } = chartSeries(plan);

  // 1. Bucket balances.
  upsertChart('chartBalances', {
    type: 'line',
    data: {
      labels,
      datasets: [
        balanceDataset('Bucket 1 · debt', series.map((row) => row.balances.bucket1), PALETTE.b1),
        balanceDataset('Bucket 2 · hybrid', series.map((row) => row.balances.bucket2), PALETTE.b2),
        balanceDataset('Bucket 3 · growth', series.map((row) => row.balances.bucket3), PALETTE.b3),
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
              return `Total ${formatMoney(row.balances.total, { compact: true })} · B1 covers ${cover}`;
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
          data: series.map((row) => row.expense),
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

function boot() {
  if (hasCharts) setupChartDefaults();
  else showChartFallbacks();

  initTabs();
  els.form.addEventListener('input', render);
  els.form.addEventListener('change', render);
  els.resetBtn.addEventListener('click', () => {
    els.form.reset();
    render();
  });

  render();
}

boot();
