# Agent-ready audit for Shopify

The Shopify app version of the agent-ready audit. Installed in a store's admin, it reads products through the Admin API instead of scraping pages, scores every product for AI shopping agents (ChatGPT, Gemini, Perplexity, Shopify and Google UCP checkouts), and fixes what it can in place.

## What it does

- **Products** (`app/routes/app._index.tsx`): every active product with its score and biggest gaps, 20 per page, plus how often each check fails.
- **Product page** (`app/routes/app.products.$id.tsx`): the questions an agent asks, answered or not, a ranked fix list, and editors for the fixes the app can make directly: vendor, search description, variant barcodes (GTIN) and image alt text.
- **Shipping and returns** (`app/routes/app.settings.tsx`): the store's shipping rate, delivery time and return policy, saved to an app-owned shop metafield (`$app:agent_ready.policy`).
- **Agent-ready schema app embed** (`extensions/agent-ready-schema`): a theme app extension that adds complete `ProductGroup` JSON-LD to product pages: variants with GTIN and options, price, stock, shipping and returns from the settings, and ratings from the standard `reviews.rating` metafields. Merchants turn it on in the theme editor; no theme code edits.

Scoring lives in `app/lib/audit.ts` and uses the same checks and weights as the standalone audit in the repo root, minus price and stock, which Shopify always has.

## Stack

Shopify's official app template: React Router 7 (the successor to Remix), Polaris web components, App Bridge, Admin GraphQL API `2026-10`, Prisma for session storage (SQLite locally; use Postgres or MySQL in production).

Scopes: `read_products`, `write_products` (vendor, SEO, barcodes), `write_files` (image alt text).

## Run it

Needs Node 22.12+, the [Shopify CLI](https://shopify.dev/docs/apps/tools/cli) and a Shopify Partner account with a dev store.

```sh
cd shopify-app
npm install
shopify app config link   # creates the app in your Partner account and fills client_id
shopify app dev           # tunnels, installs on your dev store, serves the theme extension
```

Then in the dev store: open the app, set Shipping and returns, and turn on the app embed (the link on the home page opens the theme editor with it selected).

## Deploy

`shopify app deploy` pushes the app config and the theme extension. The web app runs anywhere Node runs (Fly.io, Render, Railway, or the included `Dockerfile`); set `SHOPIFY_API_KEY`, `SHOPIFY_API_SECRET`, `SHOPIFY_APP_URL`, `SCOPES` and a production `DATABASE_URL`.

## Next steps

- Scan the whole catalog with a bulk operation and store scores, instead of 20 products per page.
- AI-written alt text and descriptions as a paid tier (Shopify App Pricing).
- Store-level checks: detect whether the app embed is on, and whether the theme still outputs its own Product JSON-LD.
