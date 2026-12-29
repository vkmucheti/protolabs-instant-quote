# Instant quote: CNC-machined parts

A small instant-quote feature. A customer picks a material, enters a part's size and a quantity,
and sees the price for every lead time side by side, updating as they type. Selecting a lead time
shows its line-by-line breakdown.

- **`backend/`**: Python 3.12+ / FastAPI service that owns the catalogue and every pricing rule.
- **`frontend/`**: Angular 22 single-page app (standalone components, signals, typed reactive forms).

## Quick start

You need **Python 3.12+** and **Node.js 22.22+ or 24.15+** (with npm), as Angular 22 requires.

### 1. API (port 8000)

```bash
cd backend
python -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\activate
pip install -e ".[dev]"
uvicorn app.main:app --reload --port 8000
```

Interactive API docs: <http://localhost:8000/docs>.

### 2. Front end (port 4200)

In a second terminal:

```bash
cd frontend
npm ci
npm start                          # ng serve, proxies /api to localhost:8000
```

Open <http://localhost:4200>. Try the worked example: Aluminium 6061, 50 × 40 × 20 mm,
quantity 25. Standard comes to **$338.00 ($13.52 per part)**.

### Production build

```bash
cd frontend && npm run build       # output in frontend/dist/frontend/browser
```

The app calls the API on the same origin under `/api`, so in production serve both behind one
host (or a reverse proxy that routes `/api` to the FastAPI service).

## Tests

```bash
# API: unit tests for the pricing rules plus HTTP contract tests
cd backend
pytest                             # 80 tests
pytest --cov=app                   # with coverage (97%)
ruff check . && ruff format --check .

# Front end: Vitest (jsdom) via the Angular CLI
cd frontend
npm run test:ci                    # 40 tests, single run
npm run test:coverage              # with coverage (about 97% of statements)
npm run format:check
```

A GitHub Actions workflow (`.github/workflows/ci.yml`) runs all of the above on every push.

## API

| Method | Path             | Purpose                                                        |
| ------ | ---------------- | -------------------------------------------------------------- |
| GET    | `/api/catalogue` | Materials, lead times, discount tiers and size limits.        |
| POST   | `/api/quotes`    | Prices a part for every lead time. Nothing is stored.         |
| GET    | `/api/health`    | Liveness check.                                                |

**Request**

```json
{ "material": "aluminium-6061", "quantity": 25, "dimensionsMm": { "length": 50, "width": 40, "height": 20 } }
```

**Response** (shortened: one of the three options shown)

```json
{
  "currency": "USD",
  "material": { "code": "aluminium-6061", "name": "Aluminium 6061", "costPerCm3": "0.12" },
  "quantity": 25,
  "volumeCm3": "40",
  "materialCostPerPart": "4.80",
  "machiningCostPerPart": "8.00",
  "perPartCost": "12.80",
  "discountPercent": "10",
  "options": [
    {
      "leadTime": { "code": "standard", "name": "Standard", "multiplier": "1.0", "deliveryBusinessDays": 5 },
      "lineItems": [
        { "code": "parts", "label": "Parts (25 × 12.80)", "amount": "320.00" },
        { "code": "quantity_discount", "label": "Quantity discount (10%)", "amount": "-32.00" },
        { "code": "setup_fee", "label": "Setup fee", "amount": "50.00" }
      ],
      "total": "338.00",
      "unitPrice": "13.52",
      "deliveryDate": "2027-01-11"
    }
  ],
  "priceBreak": null
}
```

**Errors** all share one shape. Validation problems return **422** and name the field with a
dotted path that matches the request body, so the front end can show each one against its input:

```json
{
  "error": {
    "code": "validation_error",
    "message": "The request has 1 problem.",
    "fields": [
      {
        "field": "dimensionsMm.height",
        "message": "Height can be at most 150 mm (the largest part we machine is 400 × 400 × 150 mm)."
      }
    ]
  }
}
```

Unknown routes (404) and unexpected failures (500) use the same envelope with an empty `fields`.

## Project structure

```
backend/
  app/
    data/catalogue.json   the pricing catalogue: edit this to change prices
    catalogue.py          loads and validates the catalogue (Pydantic, Decimal)
    pricing.py            pure pricing rules: no FastAPI, no I/O
    schemas.py            API request/response models (the contract, camelCase)
    errors.py             maps every failure to the one error shape
    api.py                thin routes
    main.py               app factory
  tests/                  test_pricing.py, test_api.py, test_catalogue.py
frontend/src/app/
  quote/
    quote.models.ts       API types
    quote-api.service.ts  HTTP calls and error normalisation
    live-quote.ts         form values -> quote states (debounce, cancellation)
    quote-form.ts         typed form, input validators, error messages
    quote-url.ts          configuration <-> query string
    quote-page/           the one stateful (container) component
    lead-time-options/    presentational: options side by side, selectable
    price-breakdown/      presentational: line items for the selected option
    price-break-nudge/    presentational: "Order 10 and pay …"
```

## Approach and design decisions

### Pricing lives in one place

`pricing.py` is a set of pure functions over the catalogue: given a part spec and an order date it
returns a `Quote`. It knows nothing about HTTP, which keeps the tests fast and direct, and the
routes in `api.py` stay a few lines long. The front end does **no** price arithmetic: it sends the
configuration and displays what comes back. That means one implementation of the rules, and the
price on screen can never disagree with the price the API would charge.

### Money

- Every amount is a Python `Decimal`. The catalogue JSON stores rates and fees as strings
  (`"0.12"`), so they never pass through a float.
- Amounts are rounded to whole cents with **ROUND_HALF_UP** (the rule customers expect; bankers'
  rounding would turn $0.005 into $0.00). A test pins this down.
- Rounding happens once per line, at the point an amount is shown to the customer:
  1. material cost per part = volume × cost per cm³, rounded;
  2. per-part cost = material + machining;
  3. parts = per-part cost × quantity (exact);
  4. quantity discount = parts × rate, rounded;
  5. lead-time adjustment = subtotal × (multiplier − 1), rounded;
  6. **total = the sum of the rounded lines**, so the breakdown always adds up to the total (a
     test checks this for every material across a range of sizes and quantities);
  7. unit price = total ÷ quantity, rounded. It is informational: the total is what's charged.
- The API sends money as **strings** (`"338.00"`), so no client has to parse money as a float.

### Validation: two layers, no duplicated business rules

1. **Shape** (Pydantic schemas): required fields, numbers greater than 0, whole-number quantity,
   at most 2 decimal places, no unknown fields.
2. **Catalogue rules** (`pricing.validate_against_catalogue`): material exists, part fits the
   machine. All problems are reported together.

The front end repeats only the shape checks, for instant feedback while typing. Rules that depend
on the catalogue (maximum size, which materials exist) are **only** in the API; when they fail,
the API's field error is shown under the right input. Changing the catalogue therefore never
requires a front-end change.

### Live repricing UX (`live-quote.ts`)

```
form values ─► valid? ─► distinct ─► switchMap( loading now ─► wait 300 ms ─► POST /api/quotes )
```

- **No request per keystroke**: each change waits 300 ms; typing "125" sends one request.
- **Out-of-order safe**: `switchMap` cancels both the pending timer and the in-flight HTTP request
  when the configuration changes, so a slow reply for old values can never overwrite a newer
  price. There is a marble test for exactly this, and a component test that checks the old
  request is cancelled.
- **The price always matches the form**: the state flips to `loading` immediately on change. The
  previous price stays visible but dimmed, unclickable and marked "Updating price…", so the layout
  doesn't jump while it is clearly not the current price.
- **Errors**: API field errors appear against their inputs and disappear as soon as that field is
  edited. Errors that belong to no field (network down, 500) show a banner with "Try again".
  If the catalogue can't load, the form says so and offers a retry.

### Front-end structure

One container component (`QuotePage`) owns the form, the API calls and the state, exposed as
signals. The three child components are presentational: inputs in, events out, no services. The
state is a small discriminated union (`idle | loading | success | error`) so the template can't
show a price and an error for the same request at once.

### Bonus features

- **Price-break nudge**: when the quantity is within 25% of the next discount tier, the API returns
  a `priceBreak` and the page shows "Order 10 and pay $11.52 per part (save 10%)" with a button
  that applies it.
- **Survives a refresh**: the configuration and selected lead time live in the query string
  (`?material=pom&qty=25&l=50&w=40&h=20&lead=economy`), so refreshing or sharing the link restores
  the same price with no backend storage.
- **Phone layout**: the form and results stack below 720 px, and the lead time cards wrap.

## Assumptions

Where the brief is silent, this is what I decided:

1. **The lead-time multiplier applies to the whole order, setup fee included.** The worked example
   applies "Standard ×1.0" on the line after the setup fee, which reads as order-level.
2. **Size limits are per axis as written** (length ≤ 400, width ≤ 400, height ≤ 150 mm). A part
   that would fit if turned on its side is still rejected; see trade-offs.
3. **Delivery days are business days** (Monday to Friday) counted from today's date in UTC, with
   no public holidays. The API returns the date; the front end only formats it.
4. **Dimensions** may have up to 2 decimal places (0.01 mm). **Quantity** is a whole number from 1
   to 100,000; the upper bound is only a guard against absurd input.
5. **Quantity tiers** are defined by their minimum quantity only; each tier runs up to the next
   one, so tiers can't have gaps or overlaps.
6. **Price-break nudge**: "pay X per part" is the per-part cost after the new discount, before the
   setup fee and lead time. That is how the brief's own example arrives at 11.52. "Save" is the
   per-part saving compared with the current quantity (so 10% → 20% shows as 11%).
7. **Defaults**: the first material in the catalogue, quantity 1 and the Standard lead time.
8. **Volume** is the exact bounding-box volume; mm³ ÷ 1000 never needs rounding.

## Trade-offs I'm aware of

- **Line-item labels are built by the API** in English ("Parts (25 × 12.80)"). Simple and keeps
  the front end free of pricing knowledge, but i18n would need codes plus parameters instead.
- **The catalogue is read once per process** (cached). Edit `catalogue.json` and restart the API;
  set `CATALOGUE_PATH` to use another file.
- **Too-large parts cost a round trip** before the error appears, because I chose not to copy the
  size limit into the front end.
- **A stale price stays on screen (dimmed) while repricing** rather than disappearing. It keeps the
  layout steady; the trade-off is relying on clear styling to show it isn't current.
- **No part rotation**: the size check is literal per axis; real machining would consider
  orientation.
- **Front-end tests run in jsdom**, not a real browser. They cover behaviour (debounce,
  cancellation, field errors, URL restore) but not visual layout.

## What I'd do with more time

- End-to-end tests in a real browser (Playwright) against both services.
- Generate the TypeScript API types from the FastAPI OpenAPI schema so the contract can't drift.
- A `docker compose up` for one-command local runs.
- Holiday-aware delivery dates and a cut-off time for "today".
- Consider part orientation when checking the size limit.
- An accessibility pass with a screen reader, and visual polish.
