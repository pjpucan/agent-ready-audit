import { useEffect, useState } from "react";
import type { ActionFunctionArgs, HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useFetcher, useLoaderData } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import { DEFAULT_POLICY, type Policy } from "../lib/audit";
import { getShop, parsePolicy, savePolicy } from "../lib/policy.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin } = await authenticate.admin(request);
  const shop = await getShop(admin);
  return { policy: shop.policy ?? DEFAULT_POLICY, saved: !!shop.policy, currency: shop.currency };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin } = await authenticate.admin(request);
  const policy = parsePolicy(await request.formData());
  if (typeof policy === "string") return { ok: false, error: policy };
  const shop = await getShop(admin);
  const errors = await savePolicy(admin, shop.id, policy);
  return errors.length ? { ok: false, error: errors.map((e: { message: string }) => e.message).join(" ") } : { ok: true, error: "" };
};

export default function Settings() {
  const { policy, saved, currency } = useLoaderData<typeof loader>();
  const fetcher = useFetcher<typeof action>();
  const shopify = useAppBridge();
  const [p, setP] = useState<Policy>(policy);
  const set = <K extends keyof Policy>(k: K, v: Policy[K]) => setP((x) => ({ ...x, [k]: v }));

  useEffect(() => {
    if (fetcher.state === "idle" && fetcher.data) {
      shopify.toast.show(fetcher.data.ok ? "Saved" : fetcher.data.error, { isError: !fetcher.data.ok });
    }
  }, [fetcher.state, fetcher.data, shopify]);

  const save = () => fetcher.submit(Object.fromEntries(Object.entries(p).map(([k, v]) => [k, String(v)])), { method: "post" });

  return (
    <s-page heading="Shipping and returns">
      <s-button slot="primary-action" variant="primary" onClick={save} {...(fetcher.state !== "idle" ? { loading: true } : {})}>
        Save
      </s-button>

      <s-section heading="Shipping">
        <s-paragraph>
          Agents ask “will it arrive in time and what does it cost?” These values are added to every product as
          OfferShippingDetails. Use your main market and your standard rate.
        </s-paragraph>
        {!saved && <s-banner tone="warning">Not saved yet. Agents can’t see your shipping or return terms.</s-banner>}
        <s-stack direction="block" gap="base">
          <s-text-field label="Ships to (country code)" details="Two letters, such as US, GB or NL" value={p.country} onInput={(e) => set("country", e.currentTarget.value)} />
          <s-text-field label={`Shipping rate (${currency})`} details="0.00 for free shipping" value={p.shipRate} onInput={(e) => set("shipRate", e.currentTarget.value)} />
          <s-number-field label="Handling time, days (max)" min={0} max={30} value={String(p.handlingDays)} onInput={(e) => set("handlingDays", Number(e.currentTarget.value))} />
          <s-number-field label="Transit time, days (max)" min={0} max={60} value={String(p.transitDays)} onInput={(e) => set("transitDays", Number(e.currentTarget.value))} />
        </s-stack>
      </s-section>

      <s-section heading="Returns">
        <s-stack direction="block" gap="base">
          <s-number-field label="Return window, days" details="0 if you don’t accept returns" min={0} max={365} value={String(p.returnDays)} onInput={(e) => set("returnDays", Number(e.currentTarget.value))} />
          <s-select label="Return shipping" value={p.returnFees} onChange={(e) => set("returnFees", e.currentTarget.value as Policy["returnFees"])}>
            <s-option value="free">Free returns</s-option>
            <s-option value="customer">Customer pays return shipping</s-option>
          </s-select>
          <s-select label="Return method" value={p.returnMethod} onChange={(e) => set("returnMethod", e.currentTarget.value as Policy["returnMethod"])}>
            <s-option value="mail">By mail</s-option>
            <s-option value="store">In store</s-option>
            <s-option value="both">By mail or in store</s-option>
          </s-select>
        </s-stack>
      </s-section>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
