import { auth } from "../firebase";

const SUPABASE_URL=import.meta.env.VITE_SUPABASE_URL;
const SUPABASE_KEY=import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

export async function companyApi(action,payload={},apiKey=null){
 if(!SUPABASE_URL||!SUPABASE_KEY)throw new Error("Supabase is not configured for this deployment.");
 const token=apiKey|| (auth?.currentUser?await auth.currentUser.getIdToken():null);
 if(!token)throw new Error("Sign in or provide a company API key.");
 const response=await fetch(`${SUPABASE_URL}/functions/v1/company-network`,{
  method:"POST",
  headers:{apikey:SUPABASE_KEY,Authorization:`Bearer ${token}`,"Content-Type":"application/json"},
  body:JSON.stringify({action,payload})
 });
 const result=await response.json().catch(()=>({}));
 if(!response.ok||result?.success!==true)throw new Error(result?.error||`Company API request failed (HTTP ${response.status}).`);
 return result.data;
}
