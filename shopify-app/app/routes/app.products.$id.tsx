import { useEffect, useState } from "react";
import type { ActionFunctionArgs, HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useFetcher, useLoaderData } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import { PRODUCT_FIELDS, auditProduct, images, tone, verdict, type AuditProduct } from "../lib/audit";
import { getShop } from "../lib/policy.server";

const gid = (id: string) => `gid://shopify/Product/${id.replace(/\D/g, "")}`;

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  const { admin } = await authenticate.admin(request);
  const shop = await getShop(admin);
  const res = await admin.graphql(
    `#graphql
    ${PRODUCT_FIELDS}
    query AgentReadyProduct($id: ID!) {
      product(id: $id) { ...AuditProduct }
    }`,
    { variables: { id: gid(params.id!) } },
  );
  const { data } = await res.json();
  const product = data?.product as AuditProduct | null;
  if (!product) throw new Response("Product not found", { status: 404 });
  return { product, result: auditProduct(product, shop.policy), hasPolicy: !!shop.policy };
};

type Errors = { field?: string[] | null; message: string }[];

export const action = async ({ request, params }: ActionFunctionArgs) => {
  const { admin } = await authenticate.admin(request);
  const form = await request.formData();
  const productId = gid(params.id!);
  const errors: string[] = [];
  const collect = (list: Errors | undefined | null) => list?.forEach((e) => errors.push(e.message));

  // Vendor and search description
  const product: Record<string, unknown> = { id: productId };
  if (form.has("vendor")) product.vendor = String(form.get("vendor")).trim();
  if (form.has("seo")) product.seo = { description: String(form.get("seo")).trim() };
  if (Object.keys(product).length > 1) {
    const r = await admin.graphql(
      `#graphql
      mutation AgentReadyProductUpdate($product: ProductUpdateInput!) {
        productUpdate(product: $product) { userErrors { field message } }
      }`,
      { variables: { product } },
    );
    collect((await r.json()).data?.productUpdate?.userErrors);
  }

  // Variant barcodes (GTIN)
  const variants = [...form.keys()]
    .filter((k) => k.startsWith("barcode:"))
    .map((k) => ({ id: k.slice(8), barcode: String(form.get(k)).replace(/\s/g, "") }));
  if (variants.length) {
    const r = await admin.graphql(
      `#graphql
      mutation AgentReadyBarcodes($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
        productVariantsBulkUpdate(productId: $productId, variants: $variants) { userErrors { field message } }
      }`,
      { variables: { productId, variants } },
    );
    collect((await r.json()).data?.productVariantsBulkUpdate?.userErrors);
  }

  // Image alt text
  const files = [...form.keys()]
    .filter((k) => k.startsWith("alt:"))
    .map((k) => ({ id: k.slice(4), alt: String(form.get(k)).trim().slice(0, 512) }));
  if (files.length) {
    const r = await admin.graphql(
      `#graphql
      mutation AgentReadyAlt($files: [FileUpdateInput!]!) {
        fileUpdate(files: $files) { userErrors { field message } }
      }`,
      { variables: { files } },
    );
    collect((await r.json()).data?.fileUpdate?.userErrors);
  }

  return { ok: errors.length === 0, errors };
};

export default function ProductAudit() {
  const { product, result, hasPolicy } = useLoaderData<typeof loader>();
  const fetcher = useFetcher<typeof action>();
  const shopify = useAppBridge();
  const imgs = images(product);

  // Current values from Shopify, keyed like the form fields. Only fields that differ are sent.
  const orig: Record<string, string> = {
    vendor: product.vendor,
    seo: product.seo.description ?? "",
    ...Object.fromEntries(product.variants.nodes.map((v) => [`barcode:${v.id}`, v.barcode ?? ""])),
    ...Object.fromEntries(imgs.map((m) => [`alt:${m.id}`, m.alt ?? ""])),
  };
  const [edits, setEdits] = useState<Record<string, string>>({});
  const set = (k: string, v: string) => setEdits((e) => ({ ...e, [k]: v }));
  const val = (k: string) => edits[k] ?? orig[k] ?? "";
  const changed = Object.entries(edits).filter(([k, v]) => v !== orig[k]);
  const busy = fetcher.state !== "idle";

  useEffect(() => {
    if (fetcher.state !== "idle" || !fetcher.data) return;
    if (fetcher.data.ok) shopify.toast.show("Saved");
    else shopify.toast.show(fetcher.data.errors.join(" "), { isError: true });
  }, [fetcher.state, fetcher.data, shopify]);

  const save = () => {
    const fd = new FormData();
    changed.forEach(([k, v]) => fd.append(k, v));
    fetcher.submit(fd, { method: "post" });
  };

  const fixes = result.checks.filter((c) => c.status !== "y").sort((a, b) => b.weight - b.got - (a.weight - a.got));
  const id = product.id.split("/").pop();

  return (
    <s-page heading={product.title}>
      <s-link slot="breadcrumb-actions" href="/app">
        Products
      </s-link>
      <s-button slot="primary-action" variant="primary" onClick={save} disabled={!changed.length} {...(busy ? { loading: true } : {})}>
        Save fixes
      </s-button>
      <s-button slot="secondary-actions" href={`shopify://admin/products/${id}`} target="_top">
        Edit in Shopify
      </s-button>

      <s-section heading="What an agent can answer">
        <s-stack direction="block" gap="small-200">
          {result.questions.map(([q, ok, a]) => (
            <s-stack key={q} direction="inline" gap="small-200" alignItems="center">
              <s-badge tone={ok ? "success" : "critical"}>{ok ? "Answers" : "Can't answer"}</s-badge>
              <s-text type="strong">{q}</s-text>
              <s-text color="subdued">{a}</s-text>
            </s-stack>
          ))}
        </s-stack>
      </s-section>

      <s-section heading="Fixes, biggest first">
        {fixes.length === 0 ? (
          <s-paragraph>Nothing to fix. This product gives agents everything they need.</s-paragraph>
        ) : (
          <s-stack direction="block" gap="base">
            {fixes.map((c) => (
              <s-box key={c.key} padding="base" borderWidth="base" borderRadius="base">
                <s-stack direction="block" gap="small-200">
                  <s-stack direction="inline" gap="small-200" alignItems="center">
                    <s-badge tone={c.status === "p" ? "warning" : "critical"}>{`+${c.weight - c.got}`}</s-badge>
                    <s-text type="strong">{c.title}</s-text>
                  </s-stack>
                  <s-paragraph>{c.detail}</s-paragraph>
                  {(c.key === "ship" || c.key === "ret") && !hasPolicy && <s-link href="/app/settings">Set shipping and return terms</s-link>}
                  {c.key === "desc" && <s-link href={`shopify://admin/products/${id}`} target="_top">Edit the description in Shopify</s-link>}
                </s-stack>
              </s-box>
            ))}
          </s-stack>
        )}
      </s-section>

      <s-section heading="Brand and search description">
        <s-stack direction="block" gap="base">
          <s-text-field label="Vendor (brand)" value={val("vendor")} onInput={(e) => set("vendor", e.currentTarget.value)} />
          <s-text-area
            label="Search engine description"
            details="Used as the meta description. 50 to 160 characters."
            value={val("seo")}
            onInput={(e) => set("seo", e.currentTarget.value)}
          />
        </s-stack>
      </s-section>

      <s-section heading="Barcodes (GTIN, UPC, EAN)">
        <s-stack direction="block" gap="base">
          {product.variants.nodes.map((v) => (
            <s-text-field
              key={v.id}
              label={v.title === "Default Title" ? "Barcode" : v.title}
              details={v.sku ? `SKU ${v.sku}` : undefined}
              value={val(`barcode:${v.id}`)}
              onInput={(e) => set(`barcode:${v.id}`, e.currentTarget.value)}
            />
          ))}
          {(product.variantsCount?.count ?? 0) > product.variants.nodes.length && (
            <s-paragraph>{`Showing the first ${product.variants.nodes.length} of ${product.variantsCount!.count} variants. Edit the rest in Shopify.`}</s-paragraph>
          )}
        </s-stack>
      </s-section>

      <s-section heading="Image alt text">
        {imgs.length === 0 ? (
          <s-paragraph>This product has no images.</s-paragraph>
        ) : (
          <s-stack direction="block" gap="base">
            {imgs.map((m, i) => (
              <s-stack key={m.id} direction="inline" gap="base" alignItems="center">
                {m.image && <s-thumbnail src={m.image.url} alt={m.alt || ""} size="small" />}
                <s-text-field label={`Image ${i + 1}`} value={val(`alt:${m.id}`)} onInput={(e) => set(`alt:${m.id}`, e.currentTarget.value)} />
              </s-stack>
            ))}
            <s-paragraph>Describe colour, material and what is shown, such as “Charcoal merino beanie with folded cuff”.</s-paragraph>
          </s-stack>
        )}
      </s-section>

      <s-section slot="aside" heading="Score">
        <s-heading>{`${result.score}/100`}</s-heading>
        <s-badge tone={tone(result.score)}>{verdict(result.score)}</s-badge>
      </s-section>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
