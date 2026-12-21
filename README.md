# 100y · The Hundred-Year Planner

A retirement planner that assumes you need money until you turn 100. Fill in a few
numbers and it tells you the corpus you need at retirement, how it runs down year by
year, and how a three-bucket strategy keeps you funded.

Everything runs in the browser: no backend, no database, no accounts, nothing saved
or sent anywhere. It is a static site, ready for GitHub Pages.

## The model

- **Plan until 100 by default.** Year of birth sets your age; retirement age sets
  when the drawdown starts, and the plan-until age (default 100) sets the horizon.
  You can also ask to leave a legacy amount unspent at the horizon, and optionally
  include a partner whose spending steps household costs up from their retirement
  age and who can extend the horizon.
- **Expenses.** Today's monthly expenses are inflated up to retirement, then year by
  year through retirement. Switching currency converts the amount at a rounded
  indicative rate - fine-tune the number afterwards.
- **Inflation that eases with age.** You choose the rate while active. It stays flat
  until a chosen age (70 by default), then eases linearly to a steady rate (3% by
  default) over a few years - the idea being that you travel and go out less as you
  get older.
- **Three buckets.**
  - Bucket 1 - soon money: debt funds, 6.5% default.
  - Bucket 2 - medium money: hybrid funds, 9% default.
  - Bucket 3 - long money: growth assets, 11% default.
- **The refill rule.** Each bucket starts at its target - 5 years of expenses by
  default. Whenever a bucket drops below 3 years it is refilled back to its target:
  bucket 1 from bucket 2, then bucket 3 if bucket 2 is short, and bucket 2 from
  bucket 3. All of these numbers are adjustable under "Bucket rules". Rates outside
  a sane range are clamped with a warning.
- **Saving up.** Enter savings today and a monthly amount (in today's money,
  rising with inflation, growing at the bucket 3 return) to see whether you are on
  track for the corpus, and the monthly amount that would close any gap.
- **Other income and one-offs.** Monthly income in retirement (pension, rent)
  between two ages offsets spending, and one-off expenses at chosen ages are funded
  from the buckets. From a chosen age, healthcare years can add extra inflation.
- **The required corpus** is the smallest starting amount that survives to the
  plan-until age with zero shortfall (and any legacy amount left), found by binary
  search over the full simulation.
- **Stress test.** The Stress test tab reruns the plan 200 times with zig-zag
  returns (seeded, so reruns agree) and reports how often the money lasts, plus the
  extra corpus the bucket strategy needs versus putting everything in growth assets.
- **Sharing.** The full plan is encoded in the URL in the address bar, so Copy
  share link works with no server. Remembering on-device is opt-in, scenarios can
  be snapshotted and compared, and the year-by-year table downloads as CSV or prints.

Returns are flat annual assumptions and expenses are annual. It is a planning
estimate, not financial advice.

## Run it locally

```sh
npm run serve        # python3 -m http.server 4173
# open http://localhost:4173
```

Or any static server. (ES modules need HTTP, so opening `index.html` directly from
disk won't work.)

## Tests

```sh
npm test             # node --test
```

The simulation engine (`assets/planner.js`) is pure and framework-free, so it is
tested directly in `tests/planner.test.mjs`.

## Deploy to GitHub Pages

A workflow is included at `.github/workflows/pages.yml`.

1. Push this repository to GitHub (branch `main`).
2. In the repo: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. That's it. Every push to `main` redeploys the site.

Prefer no Actions? Choose **Deploy from a branch → main → / (root)** instead - the
site is plain static files.

## Structure

```
index.html                  the whole UI
assets/styles.css           styling
assets/app.js               form wiring, dashboard, charts
assets/planner.js           simulation engine (pure, testable)
tests/planner.test.mjs      engine tests
.github/workflows/pages.yml  deploy to GitHub Pages
```
