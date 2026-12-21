# 100y · The Hundred-Year Planner

A retirement planner that assumes you need money until you turn 100. Fill in a few
numbers and it tells you the corpus you need at retirement, how it runs down year by
year, and how a three-bucket strategy keeps you funded.

Everything runs in the browser: no backend, no database, no accounts, nothing saved
or sent anywhere. It is a static site, ready for GitHub Pages.

## The model

- **Plan until 100.** Year of birth sets the horizon; retirement age sets when the
  drawdown starts.
- **Expenses.** Today's monthly expenses are inflated up to retirement, then year by
  year through retirement.
- **Inflation that eases with age.** You choose the rate while active. It stays flat
  until a chosen age (70 by default), then eases linearly to a steady rate (3% by
  default) over a few years - the idea being that you travel and go out less as you
  get older.
- **Three buckets.**
  - Bucket 1 - soon money: debt funds, 6.5% default.
  - Bucket 2 - medium money: hybrid funds, 9% default.
  - Bucket 3 - long money: growth assets, 11% default.
- **The refill rule.** Bucket 1 starts with 5 years of expenses. Whenever it drops
  below 3 years it is refilled to 5 years from bucket 2, and from bucket 3 if bucket 2
  is short. Bucket 2 is topped up from bucket 3 the same way. All of these numbers
  are adjustable under "Bucket rules".
- **The required corpus** is the smallest starting amount that survives to 100 with
  zero shortfall, found by binary search over the full simulation.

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
