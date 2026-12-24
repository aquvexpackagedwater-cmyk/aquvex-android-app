// AQUVEX WhatsApp order sender — Supabase Edge Function
// Keep WhatsApp access token in Supabase Secrets, NEVER in the Android app.
// Required secrets:
//   WHATSAPP_ACCESS_TOKEN
//   WHATSAPP_PHONE_NUMBER_ID
//   WHATSAPP_TEMPLATE_NAME (Meta-approved template; default aquvex_order_confirmation)
//   WHATSAPP_TEMPLATE_LANGUAGE (default en)

import { serve } from "https://deno.land/std@0.224.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "POST required" }, 405);

  const token = Deno.env.get("WHATSAPP_ACCESS_TOKEN");
  const phoneNumberId = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID");
  const templateName = Deno.env.get("WHATSAPP_TEMPLATE_NAME") ?? "aquvex_order_confirmation";
  const language = Deno.env.get("WHATSAPP_TEMPLATE_LANGUAGE") ?? "en";
  if (!token || !phoneNumberId) {
    return json({ error: "WhatsApp Cloud API secrets are not configured in Supabase." }, 503);
  }

  let order;
  try { order = await req.json(); } catch { return json({ error: "Invalid JSON" }, 400); }

  const customerName = String(order.customerName ?? "").trim();
  let phone = String(order.phone ?? "").replace(/\D/g, "");
  const product = String(order.product ?? "").trim();
  const quantity = Number(order.quantity);
  const amount = Number(order.amount);
  const payment = String(order.payment ?? "").trim();

  if (!customerName || !phone || !product || !Number.isSafeInteger(quantity) || quantity < 1 || !Number.isFinite(amount) || amount < 0) {
    return json({ error: "Missing or invalid order/customer fields." }, 400);
  }
  if (phone.length === 10) phone = "91" + phone;
  if (phone.length < 11 || phone.length > 15) return json({ error: "Customer phone must include country code." }, 400);

  // Meta requires an approved template for business-initiated messages.
  // Template body must have 5 placeholders: customer, product, quantity, amount, payment.
  const payload = {
    messaging_product: "whatsapp",
    to: phone,
    type: "template",
    template: {
      name: templateName,
      language: { code: language },
      components: [{
        type: "body",
        parameters: [
          { type: "text", text: customerName },
          { type: "text", text: product },
          { type: "text", text: String(quantity) },
          { type: "text", text: "₹" + amount.toFixed(2) },
          { type: "text", text: payment || "Pending" },
        ],
      }],
    },
  };

  const response = await fetch(`https://graph.facebook.com/v21.0/${phoneNumberId}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) return json({ error: "WhatsApp API rejected the message.", details: result }, response.status);
  return json({ success: true, messageId: result.messages?.[0]?.id ?? null });
});

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
