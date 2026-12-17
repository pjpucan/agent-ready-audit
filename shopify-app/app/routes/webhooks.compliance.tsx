import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import db from "../db.server";

// customers/data_request, customers/redact and shop/redact.
// The app stores no customer data, and shop data (sessions) is removed on app/uninstalled,
// so verifying the HMAC and answering 200 is all that's needed.
export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, topic } = await authenticate.webhook(request);
  console.log(`Received ${topic} compliance webhook for ${shop}`);
  if (topic === "SHOP_REDACT") await db.session.deleteMany({ where: { shop } });
  return new Response(null, { status: 200 });
};
