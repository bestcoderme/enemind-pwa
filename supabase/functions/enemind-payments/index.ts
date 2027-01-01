import { createClient } from "npm:@supabase/supabase-js@2.49.1";
import { createRemoteJWKSet, jwtVerify } from "npm:jose@5.9.6";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const FIREBASE_PROJECT_ID = Deno.env.get("FIREBASE_PROJECT_ID")!;
const PAYSTACK_SECRET_KEY = Deno.env.get("PAYSTACK_SECRET_KEY") || "";
const PAYSTACK_WEBHOOK_SIGNING_SECRET = Deno.env.get("PAYSTACK_WEBHOOK_SIGNING_SECRET") || "";
const APP_URL = (Deno.env.get("APP_BASE_URL") || "https://enemindcompany.co.ke").replace(/\/$/, "");
if (!SUPABASE_URL || !SERVICE_KEY || !FIREBASE_PROJECT_ID) throw new Error("Missing Supabase or Firebase configuration.");

const db = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const jwks = createRemoteJWKSet(new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"));
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin" };
class ApiError extends Error { status: number; constructor(status: number, message: string) { super(message); this.status = status; } }
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const clean = (v: unknown, max = 180) => typeof v === "string" ? v.trim().slice(0, max) : "";

async function userFrom(req: Request) {
  const token = req.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) throw new ApiError(401, "Sign in to continue.");
  try {
    const { payload } = await jwtVerify(token, jwks, { issuer: `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`, audience: FIREBASE_PROJECT_ID });
    if (typeof payload.sub !== "string" || !payload.sub) throw new Error("Missing uid");
    return { uid: payload.sub, email: typeof payload.email === "string" ? payload.email : "", name: typeof payload.name === "string" ? payload.name : "" };
  } catch { throw new ApiError(401, "Your sign-in session has expired. Sign in again."); }
}

async function paystackRequest(path: string, init: RequestInit = {}) {
  if (!PAYSTACK_SECRET_KEY) throw new ApiError(503, "Paystack is not configured yet. Payment setup is pending.");
  const response = await fetch("https://api.paystack.co" + path, {
    ...init,
    headers: { Authorization: "Bearer " + PAYSTACK_SECRET_KEY, "Content-Type": "application/json", ...(init.headers || {}) },
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result?.status !== true) throw new ApiError(502, result?.message || "Paystack request failed.");
  return result.data;
}

async function applyVerifiedPayment(payment: any, verified: any) {
  if (Number(verified.amount) !== Math.round(Number(payment.amount) * 100) || String(verified.currency).toUpperCase() !== String(payment.currency).toUpperCase()) {
    throw new ApiError(409, "The verified Paystack amount or currency does not match this order.");
  }
  const transactionStatus = String(verified.status || "").toLowerCase();
  const nextStatus = transactionStatus === "success" ? "completed" : ["failed", "abandoned", "reversed"].includes(transactionStatus) ? transactionStatus : "pending";
  const wasCompleted = payment.status === "completed";
  const { error } = await db.from("enemind_payments").update({
    status: nextStatus,
    paystack_transaction_id: verified.id == null ? null : String(verified.id),
    paystack_channel: clean(verified.channel, 80) || null,
    verified_at: nextStatus === "completed" ? (payment.verified_at || new Date().toISOString()) : null,
    updated_at: new Date().toISOString(),
    metadata: { ...(payment.metadata || {}), gateway_status: transactionStatus, gateway_message: clean(verified.gateway_response, 200), paid_at: verified.paid_at || null },
  }).eq("id", payment.id);
  if (error) throw new ApiError(502, error.message);

  if (nextStatus === "completed" && !wasCompleted) {
    const meta = payment.metadata || {};
    if (payment.purpose === "library_worker_membership" && payment.worker_id) {
      const { error: membershipError } = await db.from("library_worker_memberships").upsert({
        worker_id: payment.worker_id, fee_amount: 550, currency: "KES", status: "active", payment_id: payment.id, started_at: new Date().toISOString(), expires_at: null,
      }, { onConflict: "worker_id" });
      if (membershipError) throw new ApiError(502, membershipError.message);
    }
    if (payment.purpose === "attachment_student_annual" || payment.purpose === "attachment_lecturer_annual") {
      const { error: subError } = await db.from("attachment_subscriptions").update({
        status: "active", started_at: new Date().toISOString(), expires_at: new Date(Date.now() + 365 * 86400000).toISOString(),
      }).eq("id", meta.subscription_id).eq("firebase_uid", payment.firebase_uid);
      if (subError) throw new ApiError(502, subError.message);
    }
  }
  return { status: nextStatus, purpose: payment.purpose, amount: payment.amount, currency: payment.currency, reference: payment.merchant_reference };
}

async function createOrder(user: { uid: string; email: string; name: string }, payload: Record<string, unknown>) {
  const purpose = clean(payload.purpose, 60);
  let amount = 0;
  let description = "";
  let workerId: string | null = null;
  let metadata: Record<string, unknown> = {};
  let subscriptionId: string | null = null;
  let customerEmail = user.email;
  let customerName = user.name;

  if (purpose === "library_worker_membership") {
    const { data: profile, error } = await db.from("worker_profiles").select("id,full_name,email,phone").eq("firebase_uid", user.uid).maybeSingle();
    if (error) throw new ApiError(502, error.message);
    if (!profile) throw new ApiError(409, "Create your Enemind worker profile before purchasing library worker membership.");
    const { data: existing } = await db.from("library_worker_memberships").select("status").eq("worker_id", profile.id).maybeSingle();
    if (existing?.status === "active") throw new ApiError(409, "Your library worker membership is already active.");
    workerId = profile.id;
    amount = 550;
    description = "ENEMIND Library Worker Membership";
    customerEmail = customerEmail || profile.email || "";
    customerName = customerName || profile.full_name || "";
    metadata = { worker_id: profile.id, full_name: profile.full_name };
  } else if (purpose === "attachment_student_annual" || purpose === "attachment_lecturer_annual") {
    const subscriberType = purpose === "attachment_student_annual" ? "student" : "lecturer";
    amount = subscriberType === "student" ? 500 : 1000;
    description = subscriberType === "student" ? "ENEMIND Student Attachment Annual Access" : "ENEMIND Lecturer Attachment Annual Access";
    const { data: sub, error } = await db.from("attachment_subscriptions").insert({
      firebase_uid: user.uid, subscriber_type: subscriberType, amount, currency: "KES", status: "pending_payment",
    }).select("id").single();
    if (error) throw new ApiError(502, error.message);
    subscriptionId = sub.id;
    metadata = { subscription_id: sub.id, subscriber_type: subscriberType };
  } else if (purpose === "library_purchase") {
    const productId = clean(payload.product_id, 80);
    if (!productId) throw new ApiError(400, "Choose a library item to purchase.");
    const { data: product, error } = await db.from("products").select("id,title,price,currency,status").eq("id", productId).eq("status", "published").maybeSingle();
    if (error) throw new ApiError(502, error.message);
    if (!product) throw new ApiError(404, "This library item is not available for purchase.");
    if (String(product.currency || "KES").toUpperCase() !== "KES") throw new ApiError(400, "This Paystack checkout currently supports KES-priced products only.");
    amount = Number(product.price);
    description = ("ENEMIND: " + product.title).slice(0, 95);
    metadata = { product_id: product.id, product_title: product.title };
  } else {
    throw new ApiError(400, "Unsupported payment purpose.");
  }
  if (!customerEmail) throw new ApiError(400, "Add an email address to your Enemind account before paying.");
  if (!Number.isFinite(amount) || amount <= 0) throw new ApiError(400, "The payment amount is invalid.");

  const merchantReference = "ENM-" + crypto.randomUUID().replaceAll("-", "").slice(0, 24).toUpperCase();
  const { data: payment, error: paymentError } = await db.from("enemind_payments").insert({
    firebase_uid: user.uid, worker_id: workerId, purpose, amount, currency: "KES", merchant_reference: merchantReference,
    status: "pending", description, metadata,
  }).select("*").single();
  if (paymentError) throw new ApiError(502, paymentError.message);

  try {
    const initialized = await paystackRequest("/transaction/initialize", {
      method: "POST",
      body: JSON.stringify({
        email: customerEmail,
        amount: String(Math.round(amount * 100)),
        currency: "KES",
        reference: merchantReference,
        callback_url: APP_URL + "/?payment=paystack&reference=" + encodeURIComponent(merchantReference),
        metadata: { custom_fields: [{ display_name: "Enemind service", variable_name: "enemind_service", value: purpose }, { display_name: "Account name", variable_name: "account_name", value: customerName || "Enemind customer" }] },
      }),
    });
    const { error: updateError } = await db.from("enemind_payments").update({ updated_at: new Date().toISOString(), metadata: { ...metadata, paystack_access_code: initialized.access_code } }).eq("id", payment.id);
    if (updateError) throw new ApiError(502, updateError.message);
    return { redirect_url: initialized.authorization_url, reference: merchantReference, amount, currency: "KES", purpose };
  } catch (error) {
    await db.from("enemind_payments").update({ status: "failed", updated_at: new Date().toISOString() }).eq("id", payment.id);
    throw error;
  }
}

async function verifyByReference(uid: string, reference: string) {
  const { data: payment, error } = await db.from("enemind_payments").select("*").eq("merchant_reference", reference).eq("firebase_uid", uid).maybeSingle();
  if (error) throw new ApiError(502, error.message);
  if (!payment) throw new ApiError(404, "Payment reference not found.");
  const verified = await paystackRequest("/transaction/verify/" + encodeURIComponent(reference));
  if (String(verified.reference) !== reference) throw new ApiError(409, "Paystack returned a different transaction reference.");
  return await applyVerifiedPayment(payment, verified);
}

async function hmacHex(secret: string, message: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-512" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return Array.from(new Uint8Array(signature)).map(b => b.toString(16).padStart(2, "0")).join("");
}
function constantTimeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
async function validWebhook(req: Request, rawBody: string) {
  const modern = req.headers.get("paystack-signature");
  if (modern && PAYSTACK_WEBHOOK_SIGNING_SECRET) {
    const parts = modern.split(",").map(x => x.trim());
    const timestamp = parts.find(x => x.startsWith("t="))?.slice(2) || "";
    const signatures = parts.filter(x => x.startsWith("v1=")).map(x => x.slice(3).split(":").at(-1) || "");
    const time = Number(timestamp);
    if (!Number.isFinite(time) || Math.abs(Date.now() / 1000 - time) > 300) return false;
    const expected = await hmacHex(PAYSTACK_WEBHOOK_SIGNING_SECRET, timestamp + "." + rawBody);
    return signatures.some(sig => /^[a-f0-9]{128}$/.test(sig) && constantTimeEqual(sig, expected));
  }
  const legacy = req.headers.get("x-paystack-signature") || "";
  if (legacy && PAYSTACK_SECRET_KEY) {
    const expected = await hmacHex(PAYSTACK_SECRET_KEY, rawBody);
    return /^[a-f0-9]{128}$/.test(legacy) && constantTimeEqual(legacy, expected);
  }
  return false;
}

async function processWebhook(req: Request) {
  const rawBody = await req.text();
  if (!await validWebhook(req, rawBody)) return json(401, { ok: false, error: "Invalid Paystack webhook signature." });
  let event: any;
  try { event = JSON.parse(rawBody); } catch { return json(400, { ok: false, error: "Invalid webhook JSON." }); }
  if (event.event !== "charge.success") return json(200, { ok: true, ignored: true });
  const reference = clean(event.data?.reference, 80);
  if (!reference) return json(400, { ok: false, error: "Missing transaction reference." });
  const { data: payment, error } = await db.from("enemind_payments").select("*").eq("merchant_reference", reference).maybeSingle();
  if (error) return json(500, { ok: false, error: "Could not load payment record." });
  if (!payment) return json(200, { ok: true, ignored: true });
  try {
    const verified = await paystackRequest("/transaction/verify/" + encodeURIComponent(reference));
    if (String(verified.reference) !== reference) throw new ApiError(409, "Transaction reference mismatch.");
    await applyVerifiedPayment(payment, verified);
    return json(200, { ok: true });
  } catch (error) {
    console.error("ENEMIND Paystack webhook processing failed", error);
    return json(500, { ok: false, error: "Payment verification is temporarily unavailable." });
  }
}

Deno.serve(async (req: Request) => {
  const url = new URL(req.url);
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (url.pathname.endsWith("/webhook") && req.method === "POST") return await processWebhook(req);
  if (req.method !== "POST") return json(405, { ok: false, error: "Method not allowed." });
  try {
    const user = await userFrom(req);
    const body = await req.json().catch(() => ({}));
    const action = clean(body.action, 40);
    if (action === "initialize") return json(200, { ok: true, data: await createOrder(user, body.payload || {}) });
    if (action === "verify") {
      const reference = clean(body.payload?.reference, 80);
      if (!reference) throw new ApiError(400, "Payment reference is required.");
      return json(200, { ok: true, data: await verifyByReference(user.uid, reference) });
    }
    throw new ApiError(400, "Unknown payment action.");
  } catch (error) {
    const status = error instanceof ApiError ? error.status : 500;
    if (status === 500) console.error("ENEMIND Paystack error", error);
    return json(status, { ok: false, error: error instanceof Error ? error.message : "Payment failed." });
  }
});
