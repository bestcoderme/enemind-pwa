import { createClient } from "npm:@supabase/supabase-js@2.49.1";
import { createRemoteJWKSet, jwtVerify } from "npm:jose@5.9.6";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const FIREBASE_PROJECT_ID = Deno.env.get("FIREBASE_PROJECT_ID")!;

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || !FIREBASE_PROJECT_ID) {
  throw new Error("Missing required workforce service configuration.");
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const firebaseJwks = createRemoteJWKSet(
  new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"),
);
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
function response(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8" },
  });
}
function cleanText(value: unknown, field: string, max: number, required = false) {
  if (typeof value !== "string") {
    if (required) throw new HttpError(400, field + " is required.");
    return "";
  }
  const result = value.trim();
  if (required && !result) throw new HttpError(400, field + " is required.");
  if (result.length > max) throw new HttpError(400, field + " is too long.");
  return result;
}
async function verifyUser(request: Request) {
  const header = request.headers.get("Authorization") || "";
  const token = header.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) throw new HttpError(401, "Please sign in again.");
  try {
    const { payload } = await jwtVerify(token, firebaseJwks, {
      issuer: `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`,
      audience: FIREBASE_PROJECT_ID,
    });
    if (typeof payload.sub !== "string" || !payload.sub) throw new Error("Missing user ID");
    return {
      uid: payload.sub,
      email: typeof payload.email === "string" ? payload.email.toLowerCase() : "",
      name: typeof payload.name === "string" ? payload.name : "",
    };
  } catch {
    throw new HttpError(401, "Your sign-in session is invalid or expired. Sign in again.");
  }
}
async function getProfile(uid: string) {
  const { data, error } = await supabase.from("worker_profiles")
    .select("*").eq("firebase_uid", uid).maybeSingle();
  if (error) throw new HttpError(502, error.message);
  return data;
}
async function requireProfile(uid: string) {
  const profile = await getProfile(uid);
  if (!profile) throw new HttpError(409, "Complete your worker profile to continue.");
  if (profile.account_status !== "active") throw new HttpError(403, "Your worker account is currently suspended.");
  return profile;
}
async function createProfile(user: {uid:string; email:string; name:string}, payload: Record<string, unknown>) {
  const existing = await getProfile(user.uid);
  if (existing) return existing;
  const full_name = cleanText(payload.full_name || user.name, "Full name", 140, true);
  const phone = cleanText(payload.phone, "WhatsApp/mobile number", 40, true);
  const country = cleanText(payload.country, "Country", 100, true);
  if (!user.email) throw new HttpError(400, "Your signed-in account must have an email address.");
  for (let attempt = 0; attempt < 4; attempt++) {
    const work_id = "ENM-W" + crypto.randomUUID().replaceAll("-", "").slice(0, 9).toUpperCase();
    const { data, error } = await supabase.from("worker_profiles").insert({
      firebase_uid: user.uid, work_id, full_name, email: user.email, phone, country,
      account_status: "active",
    }).select("*").single();
    if (!error) return data;
    if (error.code === "23505") {
      const byUid = await getProfile(user.uid);
      if (byUid) return byUid;
      continue;
    }
    throw new HttpError(502, error.message);
  }
  throw new HttpError(503, "We could not generate your Work ID. Please try again.");
}
async function dashboard(uid: string) {
  const profile = await requireProfile(uid);
  const [enrollmentsResult, applicationsResult, submissionsResult, paymentsResult] = await Promise.all([
    supabase.from("worker_enrollments").select("id,level,status,payment_currency,payment_amount,worker_levels(name)")
      .eq("worker_id", profile.id).order("level", { ascending: true }),
    supabase.from("work_applications")
      .select("id,task_id,status,cover_note,applied_at,reviewed_at,work_tasks(id,title,work_type,pay_amount,currency,deadline,required_level)")
      .eq("worker_id", profile.id).order("applied_at", { ascending: false }),
    supabase.from("work_submissions")
      .select("id,application_id,status,submission_text,attachment_url,admin_feedback,submitted_at,reviewed_at,work_applications(work_tasks(title))")
      .eq("worker_id", profile.id).order("submitted_at", { ascending: false }),
    supabase.from("worker_payments")
      .select("id,purpose,amount,currency,status,created_at,verified_at")
      .eq("worker_id", profile.id).order("created_at", { ascending: false }),
  ]);
  for (const result of [enrollmentsResult, applicationsResult, submissionsResult, paymentsResult]) {
    if (result.error) throw new HttpError(502, result.error.message);
  }
  const enrollments = enrollmentsResult.data ?? [];
  const qualifiedLevels = enrollments.filter((item:any) => item.status === "qualified").map((item:any) => item.level);
  const highestQualifiedLevel = qualifiedLevels.length ? Math.max(...qualifiedLevels) : 0;
  const tasksResult = highestQualifiedLevel
    ? await supabase.from("work_tasks").select("id,title,work_type,description,instructions,deliverable,pay_amount,currency,estimated_minutes,deadline,required_level,worker_slots,created_at")
        .eq("status", "published").lte("required_level", highestQualifiedLevel).order("created_at", { ascending: false })
    : { data: [], error: null };
  if (tasksResult.error) throw new HttpError(502, tasksResult.error.message);
  return {
    profile,
    enrollments,
    highestQualifiedLevel,
    tasks: tasksResult.data ?? [],
    applications: applicationsResult.data ?? [],
    submissions: submissionsResult.data ?? [],
    payments: paymentsResult.data ?? [],
  };
}

async function verifyAndActivatePayment(reference: string) {
  const secret = Deno.env.get("PAYSTACK_SECRET_KEY");
  if (!secret) throw new HttpError(503, "Paystack is not configured on the server.");
  const { data: payment, error: paymentError } = await supabase.from("worker_payments")
    .select("id,worker_id,enrollment_id,amount,currency,status").eq("provider_reference", reference).maybeSingle();
  if (paymentError) throw new HttpError(502, paymentError.message);
  if (!payment) throw new HttpError(404, "Payment reference was not found.");
  if (payment.status === "successful") {
    const { error: activationError } = await supabase.from("worker_enrollments")
      .update({ status: "active", updated_at: new Date().toISOString() })
      .eq("id", payment.enrollment_id).eq("worker_id", payment.worker_id).eq("status", "pending_payment");
    if (activationError) throw new HttpError(502, activationError.message);
    return { status: "successful", already_verified: true };
  }
  const verifyResponse = await fetch("https://api.paystack.co/transaction/verify/" + encodeURIComponent(reference), {
    headers: { Authorization: "Bearer " + secret },
  });
  const verifyResult = await verifyResponse.json();
  if (!verifyResponse.ok || verifyResult?.status !== true) throw new HttpError(502, "Paystack could not verify this payment.");
  const transaction = verifyResult.data;
  const expectedAmount = Math.round(Number(payment.amount) * 100);
  if (transaction.status !== "success" || Number(transaction.amount) !== expectedAmount ||
      String(transaction.currency).toUpperCase() !== payment.currency) {
    if (["failed", "abandoned", "reversed"].includes(String(transaction.status))) {
      await supabase.from("worker_payments").update({ status: transaction.status === "reversed" ? "reversed" : "failed" })
        .eq("id", payment.id).eq("status", "pending");
    }
    throw new HttpError(409, "Payment is not successful or its amount/currency does not match. Your level has not been activated.");
  }
  const { error: updatePaymentError } = await supabase.from("worker_payments")
    .update({ status: "successful", verified_at: new Date().toISOString() }).eq("id", payment.id).neq("status", "successful");
  if (updatePaymentError) throw new HttpError(502, updatePaymentError.message);
  const { error: enrollmentError } = await supabase.from("worker_enrollments")
    .update({ status: "active", updated_at: new Date().toISOString() })
    .eq("id", payment.enrollment_id).eq("worker_id", payment.worker_id).eq("status", "pending_payment");
  if (enrollmentError) throw new HttpError(502, enrollmentError.message);
  return { status: "successful", activated: true };
}
async function verifyPaystackWebhook(request: Request, rawBody: string) {
  const header = request.headers.get("Paystack-Signature");
  const legacy = request.headers.get("x-paystack-signature");
  const secret = header ? (Deno.env.get("PAYSTACK_WEBHOOK_SECRET") || Deno.env.get("PAYSTACK_SECRET_KEY")) : Deno.env.get("PAYSTACK_SECRET_KEY");
  if (!secret) throw new HttpError(503, "Webhook signing secret is not configured.");
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-512" }, false, ["sign"]);
  const toHex = (bytes: Uint8Array) => Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
  const matches = async (message: string, signature: string) => {
    const digest = toHex(new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(message))));
    if (digest.length !== signature.length) return false;
    let diff = 0; for (let i = 0; i < digest.length; i++) diff |= digest.charCodeAt(i) ^ signature.toLowerCase().charCodeAt(i);
    return diff === 0;
  };
  if (header) {
    const parts = header.split(",");
    const timestamp = parts.find((part) => part.trim().startsWith("t="))?.trim().slice(2);
    const signatures = parts.filter((part) => part.trim().startsWith("v1=")).map((part) => part.trim().slice(3).split(":").pop() || "");
    const time = Number(timestamp);
    if (!Number.isFinite(time) || Math.abs(Date.now() / 1000 - time) > 300) return false;
    for (const signature of signatures) if (await matches(timestamp + "." + rawBody, signature)) return true;
    return false;
  }
  if (legacy) return await matches(rawBody, legacy);
  return false;
}

async function handle(action: string, payload: Record<string, unknown>, user: {uid:string; email:string; name:string}, request: Request) {
  if (action.startsWith("admin.") && user.email !== "joicebarasa7@gmail.com") throw new HttpError(403, "Admin access is required.");
  if (action === "admin.interview.review") {
    const sessionId = cleanText(payload.session_id, "Interview session", 80, true);
    const decision = cleanText(payload.decision, "Interview decision", 30, true);
    const feedback = cleanText(payload.feedback, "Feedback", 3000);
    if (!["approved", "needs_follow_up", "not_approved"].includes(decision)) throw new HttpError(400, "Choose a valid interview decision.");
    if (decision !== "approved" && !feedback) throw new HttpError(400, "Add feedback for this decision.");
    const { data: session, error: sessionError } = await supabase.from("worker_interview_sessions")
      .select("id,worker_id,enrollment_id,status").eq("id", sessionId).eq("status", "submitted").maybeSingle();
    if (sessionError) throw new HttpError(502, sessionError.message);
    if (!session) throw new HttpError(404, "Submitted interview was not found.");
    const { data, error } = await supabase.from("worker_interview_sessions").update({
      status: "reviewed", admin_decision: decision, admin_feedback: feedback || null,
      reviewed_by: user.email, reviewed_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    }).eq("id", sessionId).eq("status", "submitted").select().single();
    if (error) throw new HttpError(502, error.message);
    const enrollmentStatus = decision === "approved" ? "qualified" : decision === "not_approved" ? "not_qualified" : "assessment_pending";
    const { error: enrollmentError } = await supabase.from("worker_enrollments")
      .update({ status: enrollmentStatus, updated_at: new Date().toISOString() })
      .eq("id", session.enrollment_id).eq("worker_id", session.worker_id);
    if (enrollmentError) throw new HttpError(502, enrollmentError.message);
    return data;
  }
  if (action === "admin.dashboard") {
    const [workers, applications, submissions, payments, interviews] = await Promise.all([
      supabase.from("worker_profiles").select("id,work_id,full_name,email,phone,country,account_status,created_at").order("created_at",{ascending:false}).limit(500),
      supabase.from("work_applications").select("id,status,cover_note,applied_at,reviewed_at,worker_profiles(work_id,full_name,email,country),work_tasks(title,work_type,pay_amount,currency,required_level)").order("applied_at",{ascending:false}).limit(500),
      supabase.from("work_submissions").select("id,status,submission_text,attachment_url,admin_feedback,submitted_at,reviewed_at,worker_profiles(work_id,full_name,email),work_applications(work_tasks(title,pay_amount,currency))").order("submitted_at",{ascending:false}).limit(500),
      supabase.from("worker_payments").select("id,purpose,amount,currency,status,provider_reference,created_at,worker_profiles(work_id,full_name,email)").order("created_at",{ascending:false}).limit(500),
      supabase.from("worker_interview_sessions").select("id,level,status,total_score,started_at,completed_at,admin_decision,admin_feedback,worker_profiles(work_id,full_name,email,country),worker_interview_answers(question_index,question,answer,score,rubric_feedback)").order("created_at",{ascending:false}).limit(500),
    ]);
    for (const result of [workers,applications,submissions,payments,interviews]) if (result.error) throw new HttpError(502,result.error.message);
    return {workers:workers.data??[],applications:applications.data??[],submissions:submissions.data??[],payments:payments.data??[],interviews:interviews.data??[]};
  }
  if (action === "admin.application.review") {
    const id = cleanText(payload.application_id,"Application",80,true);
    const status = cleanText(payload.status,"Decision",20,true);
    if (!["selected","rejected"].includes(status)) throw new HttpError(400,"Choose selected or rejected.");
    const {data,error}=await supabase.from("work_applications").update({status,reviewed_at:new Date().toISOString()}).eq("id",id).eq("status","applied").select().single();
    if(error) throw new HttpError(502,error.message);
    return data;
  }
  if (action === "admin.submission.review") {
    const id=cleanText(payload.submission_id,"Submission",80,true);
    const status=cleanText(payload.status,"Decision",30,true);
    const feedback=cleanText(payload.feedback,"Feedback",3000);
    if(!["approved","revision_requested","rejected"].includes(status)) throw new HttpError(400,"Choose a valid submission decision.");
    if(status==="revision_requested"&&!feedback) throw new HttpError(400,"Add feedback explaining the requested correction.");
    const {data,error}=await supabase.from("work_submissions").update({status,admin_feedback:feedback||null,reviewed_at:new Date().toISOString()}).eq("id",id).eq("status","submitted").select().single();
    if(error) throw new HttpError(502,error.message);
    return data;
  }

  if (action === "levels.list") {
    const { data, error } = await supabase.from("worker_levels")
      .select("level,name,fee_kes,fee_usd,is_available").eq("is_available", true).order("level");
    if (error) throw new HttpError(502, error.message);
    return data ?? [];
  }

  if (action === "profile.get") return await getProfile(user.uid);
  if (action === "profile.create") return await createProfile(user, payload);
  if (action === "dashboard.get") return await dashboard(user.uid);


  const profile = await requireProfile(user.uid);
  if (action === "enrollment.initialize") {
    const level = Number(payload.level);
    if (!Number.isInteger(level) || level < 1) throw new HttpError(400, "Choose a valid worker level.");
    const { data: levelRow, error: levelError } = await supabase.from("worker_levels")
      .select("level,name,fee_kes,fee_usd,is_available").eq("level", level).maybeSingle();
    if (levelError) throw new HttpError(502, levelError.message);
    if (!levelRow || !levelRow.is_available) throw new HttpError(404, "This worker level is not available.");
    const isKenya = String(profile.country).trim().toLowerCase() === "kenya";
    const currency = isKenya ? "KES" : "USD";
    const amount = Number(isKenya ? levelRow.fee_kes : levelRow.fee_usd);
    if (!Number.isFinite(amount) || amount <= 0) throw new HttpError(409, "The fee for this level has not been configured yet.");
    const { data: existing, error: existingError } = await supabase.from("worker_enrollments")
      .select("id,status").eq("worker_id", profile.id).eq("level", level).maybeSingle();
    if (existingError) throw new HttpError(502, existingError.message);
    if (existing && ["active", "training", "assessment_pending", "qualified"].includes(existing.status)) {
      return { already_active: true, status: existing.status };
    }
    let enrollmentId = existing?.id;
    if (existing) {
      const { error } = await supabase.from("worker_enrollments").update({
        status: "pending_payment", payment_currency: currency, payment_amount: amount, updated_at: new Date().toISOString(),
      }).eq("id", existing.id);
      if (error) throw new HttpError(502, error.message);
    } else {
      const { data, error } = await supabase.from("worker_enrollments").insert({
        worker_id: profile.id, level, status: "pending_payment", payment_currency: currency, payment_amount: amount,
      }).select("id").single();
      if (error) throw new HttpError(502, error.message);
      enrollmentId = data.id;
    }
    const reference = "ENM" + crypto.randomUUID().replaceAll("-", "").toUpperCase();
    const { error: paymentInsertError } = await supabase.from("worker_payments").insert({
      worker_id: profile.id, enrollment_id: enrollmentId, purpose: "level_fee",
      provider: "paystack", provider_reference: reference, amount, currency, status: "pending",
    });
    if (paymentInsertError) throw new HttpError(502, paymentInsertError.message);
    const secret = Deno.env.get("PAYSTACK_SECRET_KEY");
    if (!secret) throw new HttpError(503, "Paystack is not configured. Ask ENEMIND support to complete payment setup.");
    const origin = request.headers.get("origin") || Deno.env.get("APP_BASE_URL") || "https://enemindcompany.co.ke";
    const checkout = await fetch("https://api.paystack.co/transaction/initialize", {
      method: "POST",
      headers: { Authorization: "Bearer " + secret, "Content-Type": "application/json" },
      body: JSON.stringify({
        email: profile.email, amount: Math.round(amount * 100), currency, reference,
        callback_url: origin.replace(/\/$/, "") + "/?workforce_payment=1",
        metadata: { worker_id: profile.id, enrollment_id: enrollmentId, level, work_id: profile.work_id },
      }),
    });
    const checkoutResult = await checkout.json();
    if (!checkout.ok || checkoutResult?.status !== true || !checkoutResult?.data?.authorization_url) {
      await supabase.from("worker_payments").update({ status: "failed" }).eq("provider_reference", reference);
      throw new HttpError(502, checkoutResult?.message || "Paystack could not start checkout.");
    }
    return { authorization_url: checkoutResult.data.authorization_url, reference, amount, currency, level, name: levelRow.name };
  }
  if (action === "payment.verify") {
    const reference = cleanText(payload.reference, "Payment reference", 100, true);
    const { data: payment, error } = await supabase.from("worker_payments").select("worker_id")
      .eq("provider_reference", reference).maybeSingle();
    if (error) throw new HttpError(502, error.message);
    if (!payment || payment.worker_id !== profile.id) throw new HttpError(404, "This payment reference does not belong to your account.");
    return await verifyAndActivatePayment(reference);
  }

  if (action === "applications.apply") {
    const taskId = cleanText(payload.task_id, "Task", 80, true);
    const coverNote = cleanText(payload.cover_note, "Application note", 1500);
    const { data: task, error: taskError } = await supabase.from("work_tasks")
      .select("id,status,required_level").eq("id", taskId).maybeSingle();
    if (taskError) throw new HttpError(502, taskError.message);
    if (!task || task.status !== "published") throw new HttpError(404, "This work opportunity is no longer available.");
    const { data: qualified, error: levelError } = await supabase.from("worker_enrollments")
      .select("id").eq("worker_id", profile.id).eq("status", "qualified").gte("level", task.required_level).limit(1);
    if (levelError) throw new HttpError(502, levelError.message);
    if (!qualified?.length) throw new HttpError(403, "You must qualify for the required worker level before applying.");
    const { data: existing, error: existingError } = await supabase.from("work_applications")
      .select("id,status").eq("worker_id", profile.id).eq("task_id", taskId).maybeSingle();
    if (existingError) throw new HttpError(502, existingError.message);
    if (existing && existing.status !== "withdrawn") throw new HttpError(409, "You have already applied for this assignment.");
    if (existing) {
      const { data, error } = await supabase.from("work_applications")
        .update({ status: "applied", cover_note: coverNote, applied_at: new Date().toISOString(), reviewed_at: null })
        .eq("id", existing.id).select().single();
      if (error) throw new HttpError(502, error.message);
      return data;
    }
    const { data, error } = await supabase.from("work_applications")
      .insert({ task_id: taskId, worker_id: profile.id, cover_note: coverNote })
      .select().single();
    if (error) throw new HttpError(502, error.message);
    return data;
  }
  if (action === "applications.withdraw") {
    const id = cleanText(payload.application_id, "Application", 80, true);
    const { data, error } = await supabase.from("work_applications")
      .update({ status: "withdrawn" }).eq("id", id).eq("worker_id", profile.id).eq("status", "applied").select().maybeSingle();
    if (error) throw new HttpError(502, error.message);
    if (!data) throw new HttpError(409, "Only applications awaiting review can be withdrawn.");
    return data;
  }
  if (action === "submissions.create") {
    const applicationId = cleanText(payload.application_id, "Assignment", 80, true);
    const submissionText = cleanText(payload.submission_text, "Submission notes", 10000);
    const attachmentUrl = cleanText(payload.attachment_url, "Attachment link", 2000);
    if (!submissionText && !attachmentUrl) throw new HttpError(400, "Add submission notes or an attachment link.");
    const { data: application, error: appError } = await supabase.from("work_applications")
      .select("id,status").eq("id", applicationId).eq("worker_id", profile.id).maybeSingle();
    if (appError) throw new HttpError(502, appError.message);
    if (!application || application.status !== "selected") throw new HttpError(403, "Only selected assignments can be submitted.");
    const { data: existing, error: existingError } = await supabase.from("work_submissions")
      .select("id,status").eq("application_id", applicationId).maybeSingle();
    if (existingError) throw new HttpError(502, existingError.message);
    if (existing && existing.status !== "revision_requested") throw new HttpError(409, "A submission already exists for this assignment.");
    if (existing) {
      const { data, error } = await supabase.from("work_submissions")
        .update({ submission_text: submissionText, attachment_url: attachmentUrl, status: "submitted", admin_feedback: null, submitted_at: new Date().toISOString(), reviewed_at: null })
        .eq("id", existing.id).select().single();
      if (error) throw new HttpError(502, error.message);
      return data;
    }
    const { data, error } = await supabase.from("work_submissions")
      .insert({ application_id: applicationId, worker_id: profile.id, submission_text: submissionText, attachment_url: attachmentUrl })
      .select().single();
    if (error) throw new HttpError(502, error.message);
    return data;
  }
  throw new HttpError(400, "Unknown workforce action.");
}

Deno.serve(async (request: Request) => {
  if (request.method === "POST" && new URL(request.url).pathname.endsWith("/webhook")) {
    try {
      const rawBody = await request.text();
      if (!await verifyPaystackWebhook(request, rawBody)) return new Response("Invalid signature", { status: 401 });
      const event = JSON.parse(rawBody);
      if (event?.event === "charge.success" && event?.data?.reference) {
        await verifyAndActivatePayment(String(event.data.reference));
      }
      return new Response("ok", { status: 200 });
    } catch (error) {
      console.error("Paystack webhook error:", error);
      return new Response("Webhook processing failed", { status: 500 });
    }
  }
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return response(405, { ok: false, error: "Method not allowed." });
  try {
    const user = await verifyUser(request);
    const body = await request.json();
    const action = typeof body.action === "string" ? body.action : "";
    const payload = body.payload && typeof body.payload === "object" ? body.payload : {};
    const data = await handle(action, payload, user, request);
    return response(200, { ok: true, data });
  } catch (error) {
    const status = error instanceof HttpError ? error.status : 500;
    const message = error instanceof Error ? error.message : "Unexpected workforce error.";
    if (status === 500) console.error("ENEMIND workforce function error:", error);
    return response(status, { ok: false, error: message });
  }
});
