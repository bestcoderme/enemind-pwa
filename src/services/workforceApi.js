import { auth } from "../firebase";

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
const SUPABASE_PUBLISHABLE_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const FUNCTION_URL = `${SUPABASE_URL}/functions/v1/enemind-workforce`;

export async function workforceApi(action, payload = {}) {
  if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) {
    throw new Error("Missing Supabase URL or publishable key in your .env file.");
  }
  const currentUser = auth?.currentUser;
  if (!currentUser) throw new Error("Please sign in to access ENEMIND Workforce.");
  const token = await currentUser.getIdToken();
  let response;
  try {
    response = await fetch(FUNCTION_URL, {
      method: "POST",
      headers: {
        apikey: SUPABASE_PUBLISHABLE_KEY,
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ action, payload }),
    });
  } catch (error) {
    throw new Error(`Could not reach ENEMIND Workforce: ${error.message}`);
  }
  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error(`Workforce service returned an unreadable response (HTTP ${response.status}).`);
  }
  if (!response.ok || result?.ok !== true) {
    throw new Error(result?.error || `Workforce request failed (HTTP ${response.status}).`);
  }
  return result.data;
}

export async function workerInterviewApi(action, payload = {}) {
  const currentUser = auth?.currentUser;
  if (!currentUser) throw new Error("Please sign in to continue.");
  const token = await currentUser.getIdToken();
  let response;
  try {
    response = await fetch("/api/interview", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ action, ...payload }),
    });
  } catch (error) {
    throw new Error(`Could not reach the Python interview service: ${error.message}`);
  }
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result?.error || `Interview request failed (HTTP ${response.status}).`);
  return result;
}
