import type { AdminApiContext } from "@shopify/shopify-app-react-router/server";
import { DEFAULT_POLICY, type Policy } from "./audit";

// Shipping and return terms live in an app-owned shop metafield, so the theme app embed
// can read them in Liquid: shop.metafields["$app:agent_ready"].policy.value
const NS = "$app:agent_ready";
const KEY = "policy";

export async function getShop(admin: AdminApiContext) {
  const res = await admin.graphql(
    `#graphql
    query AgentReadyShop {
      shop {
        id
        myshopifyDomain
        currencyCode
        policy: metafield(namespace: "$app:agent_ready", key: "policy") { value }
      }
    }`,
  );
  const { data } = await res.json();
  const shop = data!.shop!;
  let policy: Policy | null = null;
  if (shop.policy?.value) {
    try {
      policy = { ...DEFAULT_POLICY, ...JSON.parse(shop.policy.value) };
    } catch {
      policy = null;
    }
  }
  return { id: shop.id, domain: shop.myshopifyDomain, currency: shop.currencyCode, policy };
}

export function parsePolicy(form: FormData): Policy | string {
  const int = (k: string, min: number, max: number) => {
    const n = Number(form.get(k));
    return Number.isInteger(n) && n >= min && n <= max ? n : NaN;
  };
  const country = String(form.get("country") || "").trim().toUpperCase();
  const shipRate = String(form.get("shipRate") || "").trim();
  const p: Policy = {
    country,
    shipRate,
    handlingDays: int("handlingDays", 0, 30),
    transitDays: int("transitDays", 0, 60),
    returnDays: int("returnDays", 0, 365),
    returnFees: form.get("returnFees") === "customer" ? "customer" : "free",
    returnMethod: (["mail", "store", "both"] as const).find((m) => m === form.get("returnMethod")) || "mail",
  };
  if (!/^[A-Z]{2}$/.test(p.country)) return "Use a two-letter country code, such as US or NL.";
  if (!/^\d+(\.\d{1,2})?$/.test(p.shipRate)) return "Enter the shipping rate as a number, such as 0.00 or 4.95.";
  if ([p.handlingDays, p.transitDays, p.returnDays].some(Number.isNaN)) return "Days must be whole numbers.";
  return p;
}

export async function savePolicy(admin: AdminApiContext, shopId: string, policy: Policy) {
  const res = await admin.graphql(
    `#graphql
    mutation AgentReadySavePolicy($metafields: [MetafieldsSetInput!]!) {
      metafieldsSet(metafields: $metafields) {
        userErrors { field message }
      }
    }`,
    { variables: { metafields: [{ ownerId: shopId, namespace: NS, key: KEY, type: "json", value: JSON.stringify(policy) }] } },
  );
  const { data } = await res.json();
  return data?.metafieldsSet?.userErrors ?? [];
}
