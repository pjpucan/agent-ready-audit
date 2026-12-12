# Agent-ready audit

Scores a product page for AI shopping agents (ChatGPT, Gemini, Perplexity and Shopify/Google UCP checkouts). Enter a product URL and you get:

- a readiness score out of 100 across product data, offer and trust,
- the questions an agent asks (price, stock, variant, shipping, returns, reviews, exact item) marked as answered or not,
- what shoppers can see on the page that is missing from the structured data (reviews, shipping and returns text, bundle pricing, stock),
- a ranked fix list and a Shopify Liquid snippet (`ProductGroup` JSON-LD with shipping and returns) to fix it.

It also accepts pasted page HTML or a Shopify `/products/<handle>.json`.

## How it works

A single Cloudflare Worker (`src/worker.js`):

- `GET /` serves the UI (`src/index.html`), which parses and scores pages in the browser.
- `GET /api/fetch?url=<product url>` fetches the page HTML and Shopify's `/products/<handle>.json`. Only `/products/` URLs on public hostnames are allowed, capped at 3 MB each, so it can't act as an open proxy.
- `GET /api/health` tells the UI that URL mode is available.

## Run and deploy

```sh
npm i -g wrangler
wrangler dev       # http://localhost:8787
wrangler deploy    # deploys to your Cloudflare account (free plan is fine)
```

`src/index.html` also works on its own as a static page (paste mode only).
