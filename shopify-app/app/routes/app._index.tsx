import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useLoaderData, useNavigate } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import { PRODUCT_FIELDS, auditProduct, tone, verdict, type AuditProduct } from "../lib/audit";
import { getShop } from "../lib/policy.server";

const PAGE = 20;

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin } = await authenticate.admin(request);
  const url = new URL(request.url);
  const after = url.searchParams.get("after");
  const before = url.searchParams.get("before");

  const shop = await getShop(admin);
  const res = await admin.graphql(
    `#graphql
    ${PRODUCT_FIELDS}
    query AgentReadyProducts($first: Int, $last: Int, $after: String, $before: String) {
      products(first: $first, last: $last, after: $after, before: $before, sortKey: TITLE, query: "status:active") {
        nodes { ...AuditProduct }
        pageInfo { hasNextPage hasPreviousPage startCursor endCursor }
      }
      productsCount(query: "status:active") { count }
    }`,
    { variables: before ? { last: PAGE, before } : { first: PAGE, after } },
  );
  const { data } = await res.json();
  const nodes = data!.products!.nodes as AuditProduct[];

  const rows = nodes.map((p) => {
    const r = auditProduct(p, shop.policy);
    const missing = r.checks.filter((c) => c.status !== "y").sort((a, b) => b.weight - b.got - (a.weight - a.got));
    return { id: p.id.split("/").pop()!, title: p.title, score: r.score, missing: missing.slice(0, 2).map((c) => c.title) };
  });

  // How often each check fails on this page, for the summary
  const failing: Record<string, { title: string; n: number }> = {};
  for (const p of nodes) {
    for (const c of auditProduct(p, shop.policy).checks) {
      if (c.status === "y") continue;
      failing[c.key] ??= { title: c.title, n: 0 };
      failing[c.key].n++;
    }
  }

  return {
    rows,
    total: data!.productsCount?.count ?? rows.length,
    avg: rows.length ? Math.round(rows.reduce((a, r) => a + r.score, 0) / rows.length) : 0,
    failing: Object.values(failing).sort((a, b) => b.n - a.n),
    pageInfo: data!.products!.pageInfo,
    hasPolicy: !!shop.policy,
    embedUrl: `shopify://admin/themes/current/editor?context=apps&activateAppId=${process.env.SHOPIFY_API_KEY}/agent-ready-schema`,
  };
};

export default function Index() {
  const { rows, total, avg, failing, pageInfo, hasPolicy, embedUrl } = useLoaderData<typeof loader>();
  const navigate = useNavigate();

  return (
    <s-page heading="Agent-ready audit">
      <s-section heading="Set up once for the whole store">
        <s-paragraph>
          AI shopping agents (ChatGPT, Gemini, Perplexity and Shopify and Google UCP checkouts) read your product data, not
          your page design. Two store-wide steps cover shipping, returns, price and stock for every product.
        </s-paragraph>
        <s-stack direction="block" gap="small-200">
          <s-stack direction="inline" gap="small-200" alignItems="center">
            <s-badge tone={hasPolicy ? "success" : "warning"}>{hasPolicy ? "Done" : "To do"}</s-badge>
            <s-link href="/app/settings">1. Set your shipping and return terms</s-link>
          </s-stack>
          <s-stack direction="inline" gap="small-200" alignItems="center">
            <s-badge tone="info">Check</s-badge>
            <s-link href={embedUrl} target="_top">
              2. Turn on the Agent-ready schema app embed in your theme
            </s-link>
          </s-stack>
        </s-stack>
        <s-paragraph>
          The app embed adds complete Product structured data (variants, GTINs, stock, shipping, returns, ratings) to every
          product page. If your theme already outputs Product JSON-LD, remove it so agents see one version.
        </s-paragraph>
      </s-section>

      <s-section heading={`Products (${rows.length} of ${total} active)`}>
        {rows.length === 0 ? (
          <s-paragraph>No active products yet.</s-paragraph>
        ) : (
          <s-table
            paginate
            hasPreviousPage={pageInfo.hasPreviousPage}
            hasNextPage={pageInfo.hasNextPage}
            onPreviousPage={() => navigate(`/app?before=${encodeURIComponent(pageInfo.startCursor!)}`)}
            onNextPage={() => navigate(`/app?after=${encodeURIComponent(pageInfo.endCursor!)}`)}
          >
            <s-table-header-row>
              <s-table-header listSlot="primary">Product</s-table-header>
              <s-table-header format="numeric">Score</s-table-header>
              <s-table-header>Biggest gaps</s-table-header>
            </s-table-header-row>
            <s-table-body>
              {rows.map((r) => (
                <s-table-row key={r.id}>
                  <s-table-cell>
                    <s-link href={`/app/products/${r.id}`}>{r.title}</s-link>
                  </s-table-cell>
                  <s-table-cell>
                    <s-badge tone={tone(r.score)}>{`${r.score}`}</s-badge>
                  </s-table-cell>
                  <s-table-cell>{r.missing.length ? r.missing.join("; ") : "Nothing to fix"}</s-table-cell>
                </s-table-row>
              ))}
            </s-table-body>
          </s-table>
        )}
      </s-section>

      <s-section slot="aside" heading="This page">
        <s-heading>{`${avg}/100`}</s-heading>
        <s-paragraph>{verdict(avg)} on average.</s-paragraph>
        {failing.length > 0 && (
          <s-unordered-list>
            {failing.map((f) => (
              <s-list-item key={f.title}>{`${f.title}: ${f.n} of ${rows.length}`}</s-list-item>
            ))}
          </s-unordered-list>
        )}
      </s-section>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
