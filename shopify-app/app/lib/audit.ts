// Agent-readiness scoring for Shopify products, read from the Admin API.
// Same checks and weights as the standalone audit (src/index.html in the repo root),
// minus price and stock, which Shopify always has in its catalog.

export type Policy = {
  country: string; // ISO 3166-1 alpha-2, e.g. US
  shipRate: string; // flat rate in shop currency, "0.00" for free shipping
  handlingDays: number;
  transitDays: number;
  returnDays: number; // 0 means no returns
  returnFees: "free" | "customer";
  returnMethod: "mail" | "store" | "both";
};

export const DEFAULT_POLICY: Policy = {
  country: "US",
  shipRate: "0.00",
  handlingDays: 1,
  transitDays: 5,
  returnDays: 30,
  returnFees: "free",
  returnMethod: "mail",
};

export type AuditProduct = {
  id: string;
  title: string;
  handle: string;
  vendor: string;
  description: string;
  onlineStoreUrl: string | null;
  seo: { description: string | null };
  options: { name: string; optionValues: { name: string }[] }[];
  variantsCount: { count: number } | null;
  variants: {
    nodes: { id: string; title: string; sku: string | null; barcode: string | null }[];
  };
  media: { nodes: ({ id: string; alt: string | null; image: { url: string } | null } | Record<string, never>)[] };
  rating: { value: string } | null;
};

export type Status = "y" | "p" | "n";
export type Check = {
  key: string;
  cat: "Product data" | "Offer" | "Trust";
  weight: number;
  status: Status;
  got: number;
  title: string;
  detail: string;
};

export type Result = { score: number; checks: Check[]; questions: [string, boolean, string][] };

// Shared GraphQL selection for one product
export const PRODUCT_FIELDS = `#graphql
  fragment AuditProduct on Product {
    id
    title
    handle
    vendor
    description(truncateAt: 2000)
    onlineStoreUrl
    seo { description }
    options { name optionValues { name } }
    variantsCount { count }
    variants(first: 30) { nodes { id title sku barcode } }
    media(first: 10) { nodes { ... on MediaImage { id alt image { url } } } }
    rating: metafield(namespace: "reviews", key: "rating") { value }
  }
`;

export const images = (p: AuditProduct) =>
  p.media.nodes.filter((m): m is { id: string; alt: string | null; image: { url: string } | null } => "id" in m);

const goodAlt = (alt: string | null, title: string) => {
  const a = (alt || "").trim();
  return a.length > 3 && a.toLowerCase() !== title.trim().toLowerCase();
};

export function auditProduct(p: AuditProduct, policy: Policy | null): Result {
  const desc = (p.description || "").trim();
  const vars = p.variants.nodes;
  const withBarcode = vars.filter((v) => v.barcode && v.barcode.trim()).length;
  const withSku = vars.filter((v) => v.sku && v.sku.trim()).length;
  const realOptions = p.options.filter((o) => o.optionValues.length > 1 || o.name !== "Title");
  const singleDefault = vars.length === 1 && vars[0].title === "Default Title";
  const imgs = images(p);
  const altOk = imgs.filter((i) => goodAlt(i.alt, p.title)).length;
  const seoDesc = (p.seo.description || "").trim();
  let rating: { value?: string; scale_max?: string } | null = null;
  try {
    rating = p.rating ? JSON.parse(p.rating.value) : null;
  } catch {
    rating = null;
  }

  type Raw = Omit<Check, "status" | "got"> & { ok: boolean; part?: boolean };
  const raw: Raw[] = [];
  const add = (c: Raw) => raw.push(c);

  add({ key: "desc", cat: "Product data", weight: 8, ok: desc.length >= 150, part: desc.length >= 40,
    title: "Write a factual description of 150+ characters",
    detail: `The description is ${desc.length} characters. Agents compare specs, so list materials, dimensions, fit and care, not just a tagline.` });
  add({ key: "brand", cat: "Product data", weight: 5, ok: !!p.vendor.trim(),
    title: "Name the brand (vendor)",
    detail: "Set the product's vendor so agents can match requests that name the brand." });
  add({ key: "id", cat: "Product data", weight: 9, ok: vars.length > 0 && withBarcode === vars.length, part: withBarcode > 0 || withSku > 0,
    title: "Add barcodes (GTIN) to every variant",
    detail: `${withBarcode} of ${vars.length} variants have a barcode. Without a GTIN, agents can't confirm this is the exact item a shopper asked for or compare it across stores.` });
  add({ key: "attr", cat: "Product data", weight: 7, ok: singleDefault || realOptions.length > 0,
    title: "Expose variant options",
    detail: "Name the options (Size, Colour, Length) so agents can pick the right variant." });
  add({ key: "ship", cat: "Offer", weight: 10, ok: !!policy,
    title: "Publish shipping cost and delivery time",
    detail: "Set your shipping terms in Settings and turn on the Agent-ready schema app embed, so every product carries OfferShippingDetails." });
  add({ key: "ret", cat: "Offer", weight: 9, ok: !!policy,
    title: "Publish the return policy",
    detail: "Set your return window in Settings and turn on the app embed, so every product carries MerchantReturnPolicy." });
  add({ key: "rev", cat: "Trust", weight: 8, ok: !!rating?.value,
    title: "Expose ratings and reviews",
    detail: "No reviews.rating metafield was found. Most reviews apps (Judge.me, Okendo, Yotpo, Shopify Product Reviews) can write it; turn that on so the app embed adds aggregateRating." });
  add({ key: "img", cat: "Trust", weight: 5, ok: imgs.length > 0 && altOk / imgs.length >= 0.8, part: altOk > 0,
    title: "Describe images with alt text",
    detail: imgs.length
      ? `${altOk} of ${imgs.length} images have alt text that says more than the product name. Multimodal agents read it to understand colour and style.`
      : "The product has no images." });
  add({ key: "seo", cat: "Trust", weight: 6, ok: seoDesc.length >= 50, part: seoDesc.length > 0,
    title: "Write a search description",
    detail: "The SEO description becomes the meta description agents use to summarise the page. Aim for 50 to 160 characters." });

  let got = 0;
  let tot = 0;
  const checks: Check[] = raw.map((c) => {
    const status: Status = c.ok ? "y" : c.part ? "p" : "n";
    const g = c.ok ? c.weight : c.part ? Math.round(c.weight / 2) : 0;
    got += g;
    tot += c.weight;
    return { key: c.key, cat: c.cat, weight: c.weight, title: c.title, detail: c.detail, status, got: g };
  });

  const questions: [string, boolean, string][] = [
    ["What is it?", desc.length >= 40, `${p.title}${p.vendor ? ` by ${p.vendor}` : ""}`],
    ["How much is it? Is it in stock?", true, "From the Shopify catalog and the app embed"],
    ["Which variant fits me?", singleDefault || realOptions.length > 0,
      singleDefault ? "Single variant" : realOptions.map((o) => o.name).join(", ") || "No options named"],
    ["Will it arrive in time?", !!policy, policy ? `Ships to ${policy.country} in ${policy.handlingDays + policy.transitDays} days or less` : "No shipping terms set"],
    ["Can I return it?", !!policy, policy ? (policy.returnDays ? `${policy.returnDays}-day returns` : "No returns") : "No return policy set"],
    ["Is it any good?", !!rating?.value, rating?.value ? `${rating.value} of ${rating.scale_max || 5} stars` : "No rating data"],
    ["Is it the exact item I want?", withBarcode === vars.length && vars.length > 0,
      withBarcode ? `${withBarcode} of ${vars.length} variants have a GTIN` : withSku ? "Only store SKUs" : "No identifiers"],
  ];

  return { score: Math.round((got / tot) * 100), checks, questions };
}

export const verdict = (score: number) =>
  score >= 85 ? "Agent-ready" : score >= 60 ? "Partly ready" : score >= 30 ? "Mostly invisible" : "Not readable yet";

export const tone = (score: number): "success" | "warning" | "critical" =>
  score >= 85 ? "success" : score >= 60 ? "warning" : "critical";
