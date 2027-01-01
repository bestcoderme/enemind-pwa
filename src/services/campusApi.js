import { auth } from "../firebase";

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

async function callFunction(name, action, payload = {}) {
  if (!SUPABASE_URL || !SUPABASE_KEY) throw new Error("Supabase is not configured for this deployment.");
  if (!auth?.currentUser) throw new Error("Sign in to continue.");
  const token = await auth.currentUser.getIdToken();
  let response;
  try {
    response = await fetch(`${SUPABASE_URL}/functions/v1/${name}`, {
      method: "POST",
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ action, payload }),
    });
  } catch (error) {
    if (error instanceof TypeError) {
      throw new Error("ENEMIND could not connect to the campus service. Check your internet connection and refresh. If the problem continues, the service connection needs investigation.");
    }
    throw error;
  }
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result?.ok !== true) throw new Error(result?.error || `Request failed (HTTP ${response.status}).`);
  return result.data;
}

export const campusApi = (action, payload = {}) => callFunction("enemind-campus", action, payload);
export const paystackApi = (action, payload = {}) => callFunction("enemind-payments", action, payload);
