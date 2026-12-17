# Agent-ready audit

Scores a product page on any ecommerce site (Shopify, WooCommerce, BigCommerce, Magento, Wix, Squarespace, headless or custom) for AI shopping agents (ChatGPT, Gemini, Perplexity and Shopify/Google UCP checkouts). Enter a product URL and you get:

- a readiness score out of 100 across product data, offer and trust,
- the questions an agent asks (price, stock, variant, shipping, returns, reviews, exact item) marked as answered or not,
- what shoppers can see on the page that is missing from the structured data (reviews, shipping and returns text, bundle pricing, stock),
- a ranked fix list and a fix for the detected platform: a Shopify Liquid snippet, a WooCommerce `woocommerce_structured_data_product` filter, or pre-filled JSON-LD for any other site.

It also accepts pasted page HTML or a Shopify `/products/<handle>.json`.

## How it works

A single Cloudflare Worker (`src/worker.js`):

- `GET /` serves the UI (`src/index.html`), which parses and scores pages in the browser.
- `GET /api/fetch?url=<product url>` fetches the page HTML from any public site, plus Shopify's `/products/<handle>.json` for `/products/` paths. Only HTML responses are returned, capped at 3 MB. Private, local and IP-address hosts, non-standard ports and URLs with credentials are refused, and every redirect hop is re-checked.
- `GET /api/health` tells the UI that URL mode is available.

## Run and deploy

```sh
npm i -g wrangler
wrangler dev       # http://localhost:8787
wrangler deploy    # deploys to your Cloudflare account (free plan is fine)
```

`src/index.html` also works on its own as a static page (paste mode only).

## Shopify app

`shopify-app/` is the Shopify app version: it runs inside the Shopify admin, reads products through the Admin API, edits barcodes, alt text, vendor and SEO descriptions in place, and adds the agent-ready JSON-LD through a theme app embed. See [shopify-app/README.md](shopify-app/README.md).
