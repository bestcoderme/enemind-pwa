import { createClient } from "npm:@supabase/supabase-js@2.49.1";
import { createRemoteJWKSet, jwtVerify } from "npm:jose@5.9.6";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const FIREBASE_PROJECT_ID = Deno.env.get("FIREBASE_PROJECT_ID")!;
const PESAPAL_KEY = Deno.env.get("PESAPAL_CONSUMER_KEY") || "";
const PESAPAL_SECRET = Deno.env.get("PESAPAL_CONSUMER_SECRET") || "";
const PESAPAL_IPN_ID = Deno.env.get("PESAPAL_IPN_ID") || "";
const PESAPAL_BASE = (Deno.env.get("PESAPAL_BASE_URL") || "https://cybqa.pesapal.com/pesapalv3").replace(/\/$/, "");
const APP_URL = (Deno.env.get("APP_BASE_URL") || "https://enemindcompany.co.ke").replace(/\/$/, "");

if (!SUPABASE_URL || !SERVICE_KEY || !FIREBASE_PROJECT_ID) throw new Error("Missing Supabase or Firebase configuration.");

const db = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const jwks = createRemoteJWKSet(new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"));
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Vary": "Origin" };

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

async function pesapalToken() {
  if (!PESAPAL_KEY || !PESAPAL_SECRET || !PESAPAL_IPN_ID) throw new ApiError(503, "Pesapal is not fully configured. Payment setup is pending.");
  const response = await fetch(PESAPAL_BASE + "/api/Auth/RequestToken", { method: "POST", headers: { Accept: "application/json", "Content-Type": "application/json" }, body: JSON.stringify({ consumer_key: PESAPAL_KEY, consumer_secret: PESAPAL_SECRET }) });
  const result = await response.json();
  if (!response.ok || result?.status !== "200" || !result?.token) throw new ApiError(502, result?.message || "Pesapal authentication failed.");
  return result.token as string;
}

async function fetchPesapalStatus(trackingId: string) {
  const token = await pesapalToken();
  const url = new URL(PESAPAL_BASE + "/api/Transactions/GetTransactionStatus");
  url.searchParams.set("orderTrackingId", trackingId);
  const response = await fetch(url, { headers: { Accept: "application/json", Authorization: "Bearer " + token } });
  const result = await response.json();
  if (!response.ok || result?.status !== "200") throw new ApiError(502, result?.error?.message || "Could not verify the Pesapal transaction.");
  return result;
}

async function applyVerifiedPayment(payment: any, status: any) {
  const statusCode = Number(status.status_code);
  if (Number(status.amount) !== Number(payment.amount) || String(status.currency).toUpperCase() !== String(payment.currency).toUpperCase()) {
    throw new ApiError(409, "The verified Pesapal amount or currency does not match this order.");
  }
  const nextStatus = statusCode === 1 ? "completed" : statusCode === 2 ? "failed" : statusCode === 3 ? "reversed" : "pending";
  const { error } = await db.from("enemind_payments").update({
    status: nextStatus,
    pesapal_payment_method: clean(status.payment_method, 80) || null,
    verified_at: statusCode === 1 ? new Date().toISOString() : null,
    updated_at: new Date().toISOString(),
    metadata: { ...(payment.metadata || {}), confirmation_code: clean(status.confirmation_code, 100), payment_status_description: clean(status.payment_status_description, 80) },
  }).eq("id", payment.id);
  if (error) throw new ApiError(502, error.message);
  if (nextStatus === "completed") {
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

  if (purpose === "library_worker_membership") {
    const { data: profile, error } = await db.from("worker_profiles").select("id,full_name,email,phone").eq("firebase_uid", user.uid).maybeSingle();
    if (error) throw new ApiError(502, error.message);
    if (!profile) throw new ApiError(409, "Create your Enemind worker profile before purchasing library worker membership.");
    const { data: existing } = await db.from("library_worker_memberships").select("status").eq("worker_id", profile.id).maybeSingle();
    if (existing?.status === "active") throw new ApiError(409, "Your library worker membership is already active.");
    workerId = profile.id;
    amount = 550;
    description = "ENEMIND Library Worker Membership";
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
    if (String(product.currency || "KES").toUpperCase() !== "KES") throw new ApiError(400, "Only KES products are currently supported by this checkout.");
    amount = Number(product.price);
    description = ("ENEMIND: " + product.title).slice(0, 95);
    metadata = { product_id: product.id, product_title: product.title };
  } else {
    throw new ApiError(400, "Unsupported payment purpose.");
  }
  if (!user.email) throw new ApiError(400, "Your account needs an email address for Pesapal checkout.");

  const merchantReference = "ENM-" + crypto.randomUUID().replaceAll("-", "").slice(0, 24).toUpperCase();
  const { data: payment, error: paymentError } = await db.from("enemind_payments").insert({
    firebase_uid: user.uid, worker_id: workerId, purpose, amount, currency: "KES", merchant_reference: merchantReference,
    status: "pending", description, metadata,
  }).select("*").single();
  if (paymentError) throw new ApiError(502, paymentError.message);

  const token = await pesapalToken();
  const nameParts = (user.name || "ENEMIND Customer").trim().split(/\s+/);
  const orderResponse = await fetch(PESAPAL_BASE + "/api/Transactions/SubmitOrderRequest", {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json", Authorization: "Bearer " + token },
    body: JSON.stringify({
      id: merchantReference, currency: "KES", amount, description,
      callback_url: APP_URL + "/?payment=pesapal&reference=" + encodeURIComponent(merchantReference),
      cancellation_url: APP_URL + "/?payment=cancelled&reference=" + encodeURIComponent(merchantReference),
      notification_id: PESAPAL_IPN_ID,
      billing_address: { email_address: user.email, phone_number: clean(payload.phone, 40), country_code: "KE", first_name: nameParts[0] || "ENEMIND", last_name: nameParts.slice(1).join(" ") || "User" },
    }),
  });
  const order = await orderResponse.json();
  if (!orderResponse.ok || order?.status !== "200" || !order?.order_tracking_id || !order?.redirect_url) {
    await db.from("enemind_payments").update({ status: "failed", updated_at: new Date().toISOString() }).eq("id", payment.id);
    throw new ApiError(502, order?.error?.message || "Pesapal could not create the checkout.");
  }
  const { error: updateError } = await db.from("enemind_payments").update({ pesapal_tracking_id: order.order_tracking_id, updated_at: new Date().toISOString() }).eq("id", payment.id);
  if (updateError) throw new ApiError(502, updateError.message);
  return { redirect_url: order.redirect_url, reference: merchantReference, amount, currency: "KES", purpose };
}

async function verifyByReference(uid: string, reference: string) {
  const { data: payment, error } = await db.from("enemind_payments").select("*").eq("merchant_reference", reference).eq("firebase_uid", uid).maybeSingle();
  if (error) throw new ApiError(502, error.message);
  if (!payment) throw new ApiError(404, "Payment reference not found.");
  if (!payment.pesapal_tracking_id) return { status: payment.status, reference };
  const verified = await fetchPesapalStatus(payment.pesapal_tracking_id);
  return await applyVerifiedPayment(payment, verified);
}

async function processIpn(url: URL) {
  const trackingId = url.searchParams.get("OrderTrackingId") || "";
  const merchantReference = url.searchParams.get("OrderMerchantReference") || "";
  const notificationType = url.searchParams.get("OrderNotificationType") || "IPNCHANGE";
  if (!trackingId || !merchantReference) return json(400, { orderNotificationType: notificationType, orderTrackingId: trackingId, orderMerchantReference: merchantReference, status: 500 });
  const { data: payment, error } = await db.from("enemind_payments").select("*").eq("merchant_reference", merchantReference).eq("pesapal_tracking_id", trackingId).maybeSingle();
  if (error || !payment) return json(404, { orderNotificationType: notificationType, orderTrackingId: trackingId, orderMerchantReference: merchantReference, status: 500 });
  try {
    const verified = await fetchPesapalStatus(trackingId);
    await applyVerifiedPayment(payment, verified);
    return json(200, { orderNotificationType: notificationType, orderTrackingId: trackingId, orderMerchantReference: merchantReference, status: 200 });
  } catch (error) {
    console.error("Pesapal IPN processing failed", error);
    return json(500, { orderNotificationType: notificationType, orderTrackingId: trackingId, orderMerchantReference: merchantReference, status: 500 });
  }
}

Deno.serve(async (req: Request) => {
  const url = new URL(req.url);
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (url.pathname.endsWith("/ipn") && (req.method === "GET" || req.method === "POST")) {
    if (req.method === "POST") {
      const body = await req.json().catch(() => ({}));
      for (const key of ["OrderTrackingId","OrderMerchantReference","OrderNotificationType"]) {
        if (body[key]) url.searchParams.set(key, String(body[key]));
      }
    }
    return await processIpn(url);
  }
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
    if (status === 500) console.error("ENEMIND Pesapal error", error);
    return json(status, { ok: false, error: error instanceof Error ? error.message : "Payment failed." });
  }
});
