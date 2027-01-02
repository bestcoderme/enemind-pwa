import { createClient } from "npm:@supabase/supabase-js@2.49.1";
import { createRemoteJWKSet, jwtVerify } from "npm:jose@5.9.6";

const SUPABASE_URL=Deno.env.get("SUPABASE_URL")||"";
const SERVICE=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"";
const PROJECT=Deno.env.get("FIREBASE_PROJECT_ID")||"";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Max-Age":"86400","Vary":"Origin"};
class ApiError extends Error{status:number;constructor(status:number,message:string){super(message);this.status=status;}}
const reply=(status:number,body:unknown)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
const str=(v:unknown,max=3000)=>typeof v==="string"?v.trim().slice(0,max):"";
const db=createClient(SUPABASE_URL,SERVICE,{auth:{persistSession:false,autoRefreshToken:false}});
const jwks=createRemoteJWKSet(new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"));

async function firebaseUser(req:Request){
 const token=req.headers.get("Authorization")?.match(/^Bearer\\s+(.+)$/i)?.[1];
 if(!token)throw new ApiError(401,"Sign in with your ENEMIND account.");
 try{const {payload}=await jwtVerify(token,jwks,{issuer:`https://securetoken.google.com/${PROJECT}`,audience:PROJECT});if(typeof payload.sub!=="string")throw new Error("uid");return {uid:payload.sub,email:typeof payload.email==="string"?payload.email:""};}catch{throw new ApiError(401,"Your session has expired. Sign in again.");}
}
async function sha256(value:string){const bytes=new TextEncoder().encode(value);const digest=await crypto.subtle.digest("SHA-256",bytes);return [...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,"0")).join("");}
async function access(req:Request){
 const bearer=req.headers.get("Authorization")?.match(/^Bearer\\s+(.+)$/i)?.[1]||"";
 if(bearer.startsWith("enm_")){
  const hash=await sha256(bearer);
  const {data:key,error}=await db.from("company_api_keys").select("id,company_id,scopes,status,expires_at").eq("key_hash",hash).maybeSingle();
  if(error)throw new ApiError(502,error.message);
  if(!key||key.status!=="active"||(key.expires_at&&new Date(key.expires_at).getTime()<Date.now()))throw new ApiError(401,"Invalid or expired company API key.");
  await db.from("company_api_keys").update({last_used_at:new Date().toISOString()}).eq("id",key.id);
  return {companyId:key.company_id,role:"api",scopes:key.scopes||[],uid:null,email:""};
 }
 const identity=await firebaseUser(req);
 const {data:member,error}=await db.from("company_members").select("company_id,role,status").eq("firebase_uid",identity.uid).eq("status","active").limit(1).maybeSingle();
 if(error)throw new ApiError(502,error.message);
 if(!member)throw new ApiError(403,"This account is not a member of a company workspace. Register your company first.");
 return {companyId:member.company_id,role:member.role,scopes:["profile:read","profile:write","members:read","keys:manage","opportunities:write","opportunities:read","ads:write","ads:read","analytics:read"],uid:identity.uid,email:identity.email};
}
function requireScope(ctx:any,scope:string){if(!ctx.scopes.includes(scope))throw new ApiError(403,"This API key does not have the required scope: "+scope);}
function requireRole(ctx:any,roles:string[]){if(!roles.includes(ctx.role))throw new ApiError(403,"Your company role cannot perform this action.");}
async function handle(req:Request,p:any){
 const action=str(p.action,80);
 if(action==="company.register"){
  const identity=await firebaseUser(req);
  const legalName=str(p.legal_name,180),displayName=str(p.display_name||p.legal_name,180),email=str(p.contact_email||identity.email,180).toLowerCase();
  if(!legalName||!displayName||!email)throw new ApiError(400,"Provide the legal name, display name and contact email.");
  const {data:existing,error:existingError}=await db.from("company_members").select("company_id").eq("firebase_uid",identity.uid).eq("status","active").limit(1).maybeSingle();
  if(existingError)throw new ApiError(502,existingError.message);if(existing)throw new ApiError(409,"This account already manages or belongs to a company.");
  const {data:company,error}=await db.from("company_profiles").insert({legal_name:legalName,display_name:displayName,organisation_type:str(p.organisation_type,40)||"company",registration_number:str(p.registration_number,100)||null,country:str(p.country,80)||"Kenya",county:str(p.county,100)||null,website_url:str(p.website_url,500)||null,contact_email:email,contact_phone:str(p.contact_phone,60)||null,description:str(p.description,3000)||null,created_by_uid:identity.uid}).select("id,legal_name,display_name,verification_status,account_status,created_at").single();
  if(error)throw new ApiError(502,error.message);
  const {error:memberError}=await db.from("company_members").insert({company_id:company.id,firebase_uid:identity.uid,email:identity.email||email,full_name:str(p.contact_name,160)||null,role:"owner"});
  if(memberError){await db.from("company_profiles").delete().eq("id",company.id);throw new ApiError(502,memberError.message);}
  return {company,role:"owner",message:"Company workspace created. Verification is pending; listings and advertising cannot publish until checks are complete."};
 }
 const ctx=await access(req);
 const {data:company,error:companyError}=await db.from("company_profiles").select("id,legal_name,display_name,organisation_type,registration_number,country,county,website_url,contact_email,contact_phone,description,logo_url,verification_status,account_status,created_at").eq("id",ctx.companyId).maybeSingle();
 if(companyError)throw new ApiError(502,companyError.message);if(!company||company.account_status!=="active")throw new ApiError(403,"Company account is unavailable.");
 if(action==="company.profile.get"){requireScope(ctx,"profile:read");return {company,role:ctx.role};}
 if(action==="company.profile.update"){
  requireScope(ctx,"profile:write");requireRole(ctx,["owner","admin"]);
  const allowed:any={display_name:str(p.display_name,180),website_url:str(p.website_url,500),contact_email:str(p.contact_email,180).toLowerCase(),contact_phone:str(p.contact_phone,60),county:str(p.county,100),description:str(p.description,3000)};
  const patch=Object.fromEntries(Object.entries(allowed).filter(([k,v])=>p[k]!==undefined&&v!==""));
  const {data,error}=await db.from("company_profiles").update({...patch,updated_at:new Date().toISOString()}).eq("id",ctx.companyId).select("id,display_name,website_url,contact_email,contact_phone,county,description,verification_status").single();
  if(error)throw new ApiError(502,error.message);return data;
 }
 if(action==="company.api_key.create"){
  requireScope(ctx,"keys:manage");requireRole(ctx,["owner","admin"]);
  const label=str(p.label,100);if(!label)throw new ApiError(400,"Name this integration key.");
  const allowed=["profile:read","profile:write","opportunities:write","opportunities:read","ads:write","ads:read","analytics:read"];
  const scopes=Array.isArray(p.scopes)?[...new Set(p.scopes.filter((x:any)=>allowed.includes(x)))]:["profile:read","opportunities:write","ads:write","analytics:read"];
  if(!scopes.length)throw new ApiError(400,"Select at least one supported scope.");
  const raw="enm_"+crypto.randomUUID().replaceAll("-","")+crypto.randomUUID().replaceAll("-","");
  const {data,error}=await db.from("company_api_keys").insert({company_id:ctx.companyId,label,key_prefix:raw.slice(0,12),key_hash:await sha256(raw),scopes,expires_at:p.expires_at?new Date(p.expires_at).toISOString():null,created_by_uid:ctx.uid||"company-admin"}).select("id,label,key_prefix,scopes,expires_at,created_at").single();
  if(error)throw new ApiError(502,error.message);return {...data,api_key:raw,warning:"Copy this key now. It cannot be retrieved again."};
 }
 if(action==="company.api_key.revoke"){
  requireScope(ctx,"keys:manage");requireRole(ctx,["owner","admin"]);
  const id=str(p.key_id,80);const {data,error}=await db.from("company_api_keys").update({status:"revoked"}).eq("id",id).eq("company_id",ctx.companyId).select("id,status").maybeSingle();
  if(error)throw new ApiError(502,error.message);if(!data)throw new ApiError(404,"API key not found.");return data;
 }
 if(action==="company.opportunity.create"){
  requireScope(ctx,"opportunities:write");
  const title=str(p.title,180),description=str(p.description,12000),type=str(p.opportunity_type,40)||"job";
  if(!title||!description||!["job","attachment","internship","industrial_attachment","volunteer","scholarship","event","other"].includes(type))throw new ApiError(400,"Provide a title, description and valid opportunity type.");
  const {data,error}=await db.from("company_opportunities").insert({company_id:ctx.companyId,title,description,opportunity_type:type,location:str(p.location,180)||null,work_mode:["onsite","remote","hybrid"].includes(p.work_mode)?p.work_mode:"onsite",application_url:str(p.application_url,1000)||null,application_email:str(p.application_email,180)||null,application_deadline:p.application_deadline||null,compensation_text:str(p.compensation_text,300)||null,status:"pending_review"}).select("id,title,opportunity_type,status,created_at").single();
  if(error)throw new ApiError(502,error.message);return {...data,message:"Submitted for ENEMIND review. The company cannot self-publish listings."};
 }
 if(action==="company.opportunity.list"){
  requireScope(ctx,"opportunities:read");
  const {data,error}=await db.from("company_opportunities").select("id,title,opportunity_type,location,work_mode,application_deadline,status,created_at").eq("company_id",ctx.companyId).order("created_at",{ascending:false}).limit(100);
  if(error)throw new ApiError(502,error.message);return data||[];
 }
 if(action==="company.ad.create"){
  requireScope(ctx,"ads:write");
  const title=str(p.title,180),body=str(p.body,5000),url=str(p.destination_url,1000);
  if(!title||!body)throw new ApiError(400,"Provide an advertisement title and body.");
  if(url&&!/^https:\/\//i.test(url))throw new ApiError(400,"Advertisement destination must use HTTPS.");
  const placement=["platform","jobs","campus","resources"].includes(p.placement)?p.placement:"platform";
  const {data,error}=await db.from("company_advertisements").insert({company_id:ctx.companyId,title,body,destination_url:url||null,media_url:str(p.media_url,1000)||null,placement,audience:p.audience&&typeof p.audience==="object"&&!Array.isArray(p.audience)?p.audience:{},budget_amount:Number.isFinite(Number(p.budget_amount))&&p.budget_amount!==null?Number(p.budget_amount):null,currency:str(p.currency,8)||"KES",starts_at:p.starts_at||null,ends_at:p.ends_at||null,status:"pending_review"}).select("id,title,placement,status,budget_amount,currency,starts_at,ends_at,created_at").single();
  if(error)throw new ApiError(502,error.message);return {...data,message:"Campaign submitted for policy and destination review. Delivery begins only after approval and any required payment."};
 }
 if(action==="company.ad.list"){
  requireScope(ctx,"ads:read");
  const {data,error}=await db.from("company_advertisements").select("id,title,placement,status,budget_amount,currency,starts_at,ends_at,impressions,clicks,created_at").eq("company_id",ctx.companyId).order("created_at",{ascending:false}).limit(100);
  if(error)throw new ApiError(502,error.message);return data||[];
 }
 if(action==="company.analytics.summary"){
  requireScope(ctx,"analytics:read");
  const [ads,opps]=await Promise.all([db.from("company_advertisements").select("status,impressions,clicks").eq("company_id",ctx.companyId),db.from("company_opportunities").select("status").eq("company_id",ctx.companyId)]);
  if(ads.error)throw new ApiError(502,ads.error.message);if(opps.error)throw new ApiError(502,opps.error.message);
  return {advertisements:{campaigns:ads.data?.length||0,impressions:(ads.data||[]).reduce((n:any,x:any)=>n+Number(x.impressions||0),0),clicks:(ads.data||[]).reduce((n:any,x:any)=>n+Number(x.clicks||0),0)},opportunities:{total:opps.data?.length||0,published:(opps.data||[]).filter((x:any)=>x.status==="published").length,pending:(opps.data||[]).filter((x:any)=>x.status==="pending_review").length}};
 }
 throw new ApiError(404,"Unknown company network action.");
}
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{status:200,headers:{...cors,"Content-Type":"text/plain"}});
 if(req.method!=="POST")return reply(405,{error:"Use POST."});
 try{
  if(!SUPABASE_URL||!SERVICE||!PROJECT)throw new ApiError(503,"Company Network service configuration is incomplete.");
  const body=await req.json();const payload=body?.payload&&typeof body.payload==="object"&&!Array.isArray(body.payload)?body.payload:body;const result=await handle(req,{...payload,action:str(body?.action||payload?.action,80)});
  return reply(200,{success:true,data:result});
 }catch(error){const e=error instanceof ApiError?error:new ApiError(500,error instanceof Error?error.message:"Unexpected company service error.");if(e.status>=500)console.error("Company Network API error",e.message);return reply(e.status,{success:false,error:e.message});}
});
