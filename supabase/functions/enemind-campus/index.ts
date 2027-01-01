import { createClient } from "npm:@supabase/supabase-js@2.49.1";
import { createRemoteJWKSet, jwtVerify } from "npm:jose@5.9.6";
const URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const PROJECT = Deno.env.get("FIREBASE_PROJECT_ID")!;
if (!URL || !SERVICE || !PROJECT) throw new Error("Missing Supabase or Firebase configuration.");
const db = createClient(URL, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } });
const jwks = createRemoteJWKSet(new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"));
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin" };
class ApiError extends Error { status:number; constructor(status:number,message:string){super(message);this.status=status;} }
const reply=(status:number,body:unknown)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
const str=(v:unknown,max=4000)=>typeof v==="string"?v.trim().slice(0,max):"";
async function user(req:Request){
 const token=req.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1]; if(!token) throw new ApiError(401,"Sign in to continue.");
 try{const {payload}=await jwtVerify(token,jwks,{issuer:`https://securetoken.google.com/${PROJECT}`,audience:PROJECT});if(typeof payload.sub!=="string"||!payload.sub)throw new Error("uid");return {uid:payload.sub,email:typeof payload.email==="string"?payload.email:""};}catch{throw new ApiError(401,"Your session has expired. Sign in again.");}
}
async function profileFor(uid:string){
 const {data,error}=await db.from("worker_profiles").select("*").eq("firebase_uid",uid).maybeSingle();
 if(error)throw new ApiError(502,error.message);if(!data)throw new ApiError(409,"Create your Enemind worker profile first.");if(data.account_status!=="active")throw new ApiError(403,"Your worker profile is inactive.");return data;
}
async function activeMembership(workerId:string){
 const {data,error}=await db.from("library_worker_memberships").select("*").eq("worker_id",workerId).eq("status","active").maybeSingle();
 if(error)throw new ApiError(502,error.message);if(!data)throw new ApiError(403,"Activate your KSh 550 Library Worker membership to use worker tools.");return data;
}
async function assignedCourse(workerId:string,courseId:string){
 const {data,error}=await db.from("course_worker_slots").select("id").eq("worker_id",workerId).eq("course_id",courseId).eq("status","active").maybeSingle();
 if(error)throw new ApiError(502,error.message);if(!data)throw new ApiError(403,"You are not one of the five active workers assigned to this course.");
}
async function dashboard(uid:string){
 const {data:profile,error}=await db.from("worker_profiles").select("id,work_id,full_name,email,phone,country").eq("firebase_uid",uid).maybeSingle();
 if(error)throw new ApiError(502,error.message);if(!profile)return {profile:null,membership:null,courses:[],applications:[],my_resources:[],review_queue:[]};
 const [membership,slots,apps,own]=await Promise.all([
  db.from("library_worker_memberships").select("status,started_at,expires_at,fee_amount,currency").eq("worker_id",profile.id).maybeSingle(),
  db.from("course_worker_slots").select("course_id,slot_number,status,academic_courses(id,name,course_code,university_id,universities(name,campus_name))").eq("worker_id",profile.id).eq("status","active"),
  db.from("course_worker_applications").select("id,status,created_at,academic_courses(name,course_code)").eq("worker_id",profile.id).order("created_at",{ascending:false}),
  db.from("library_resources").select("id,title,resource_type,status,quality_score,created_at,academic_courses(name),academic_units(unit_code,name)").eq("submitted_by",profile.id).order("created_at",{ascending:false}).limit(30)
 ]);
 for(const x of [membership,slots,apps,own])if(x.error)throw new ApiError(502,x.error.message);
 const courseIds=(slots.data||[]).map((x:any)=>x.course_id);
 let queue:any[]=[];
 if(courseIds.length){const {data,error:qerr}=await db.from("library_resources").select("id,title,resource_type,status,created_at,submitted_by_uid,academic_courses(name),academic_units(unit_code,name)").in("course_id",courseIds).in("status",["submitted","under_review","revision_requested"]).neq("submitted_by_uid",uid).order("created_at",{ascending:true}).limit(50);if(qerr)throw new ApiError(502,qerr.message);queue=data||[];}
 return {profile,membership:membership.data,courses:slots.data||[],applications:apps.data||[],my_resources:own.data||[],review_queue:queue};
}
async function handle(uid:string,action:string,p:any){
 if(action==="dashboard")return await dashboard(uid);
 if(action==="universities.list"){
  const {data,error}=await db.from("universities").select("id,name,campus_name,website,institution_type,recognition_year").eq("country","Kenya").eq("status","active").order("institution_type").order("name");
  if(error)throw new ApiError(502,error.message);return data||[];
 }
 if(action==="campuses.list"){
  let q=db.from("university_campuses").select("id,university_id,name,campus_type,city,county").eq("status","active").order("name");
  if(p.university_id)q=q.eq("university_id",str(p.university_id,80));
  const {data,error}=await q.limit(1000);if(error)throw new ApiError(502,error.message);return data||[];
 }
 if(action==="faculties.list"){
  let q=db.from("university_faculties").select("id,university_id,campus_id,name").order("name");
  if(p.university_id)q=q.eq("university_id",str(p.university_id,80));
  if(p.campus_id)q=q.eq("campus_id",str(p.campus_id,80));
  const {data,error}=await q.limit(2000);if(error)throw new ApiError(502,error.message);return data||[];
 }
 if(action==="departments.list"){
  let q=db.from("university_departments").select("id,faculty_id,name").order("name");
  if(p.faculty_id)q=q.eq("faculty_id",str(p.faculty_id,80));
  const {data,error}=await q.limit(3000);if(error)throw new ApiError(502,error.message);return data||[];
 }
 if(action==="units.list"){
  let q=db.from("academic_units").select("id,course_id,unit_code,name,year_of_study,semester,description").eq("status","active").order("year_of_study").order("semester").order("unit_code");
  if(p.course_id)q=q.eq("course_id",str(p.course_id,80));
  const {data,error}=await q.limit(10000);if(error)throw new ApiError(502,error.message);return data||[];
 }
 if(action==="courses.list"){
  let q=db.from("academic_courses").select("id,name,course_code,award_level,duration_years,university_id,campus_id,faculty_id,department_id,universities(name,campus_name),university_campuses(name),university_faculties(name),university_departments(name),academic_units(id,unit_code,name,year_of_study,semester)").eq("status","active").order("name");
  if(p.university_id)q=q.eq("university_id",str(p.university_id,80));
  if(p.campus_id)q=q.eq("campus_id",str(p.campus_id,80));
  if(p.faculty_id)q=q.eq("faculty_id",str(p.faculty_id,80));
  if(p.department_id)q=q.eq("department_id",str(p.department_id,80));
  const {data,error}=await q.limit(1000);if(error)throw new ApiError(502,error.message);return data||[];
 }
 if(action==="library.search"){
  const term=str(p.query,120);let query=db.from("library_resources").select("id,title,description,resource_type,academic_year,quality_score,created_at,academic_courses(name,course_code,universities(name)),academic_units(unit_code,name)").eq("status","approved").order("quality_score",{ascending:false}).limit(100);
  if(p.course_id)query=query.eq("course_id",str(p.course_id,80));
  if(term)query=query.or(`title.ilike.%${term.replace(/[,%()]/g," ")}%,description.ilike.%${term.replace(/[,%()]/g," ")}%,content_text.ilike.%${term.replace(/[,%()]/g," ")}%`);
  const {data,error}=await query;if(error)throw new ApiError(502,error.message);return data||[];
 }
 const profile=await profileFor(uid);
 if(action==="worker.apply"){
  await activeMembership(profile.id);
  const courseId=str(p.course_id,80);if(!courseId)throw new ApiError(400,"Choose a course.");
  const {data:course,error:courseError}=await db.from("academic_courses").select("id").eq("id",courseId).eq("status","active").maybeSingle();
  if(courseError)throw new ApiError(502,courseError.message);if(!course)throw new ApiError(404,"This course is not available.");
  const {data:existingSlot,error:slotLookupError}=await db.from("course_worker_slots").select("slot_number").eq("course_id",courseId).eq("worker_id",profile.id).maybeSingle();
  if(slotLookupError)throw new ApiError(502,slotLookupError.message);
  if(existingSlot)return {status:"approved",slot_number:existingSlot.slot_number};
  const {data:application,error:appError}=await db.from("course_worker_applications").upsert({course_id:courseId,worker_id:profile.id,status:"pending",motivation:str(p.motivation,2000)},{onConflict:"course_id,worker_id"}).select().single();
  if(appError)throw new ApiError(502,appError.message);
  for(let slot=1;slot<=5;slot++){
   const {error:assignError}=await db.from("course_worker_slots").insert({course_id:courseId,worker_id:profile.id,slot_number:slot,status:"active"});
   if(!assignError){const {data:approved,error:approveError}=await db.from("course_worker_applications").update({status:"approved",reviewed_at:new Date().toISOString()}).eq("id",application.id).select().single();if(approveError)throw new ApiError(502,approveError.message);return {...approved,slot_number:slot};}
   if(assignError.code!=="23505")throw new ApiError(502,assignError.message);
  }
  const {data:waitlisted,error:waitError}=await db.from("course_worker_applications").update({status:"waitlisted"}).eq("id",application.id).select().single();
  if(waitError)throw new ApiError(502,waitError.message);return waitlisted;
 }
 if(action==="library.submit"){
  await activeMembership(profile.id);
  const courseId=str(p.course_id,80);await assignedCourse(profile.id,courseId);
  const title=str(p.title,180),type=str(p.resource_type,40),textContent=str(p.content_text,30000),externalUrl=str(p.external_url,1500),source=str(p.source_description,1000),permission=str(p.permission_basis,500);
  if(!title||!type)throw new ApiError(400,"A title and resource type are required.");
  if(!["unit_outline","lecture_notes","past_paper","revision_material","practical_manual","reading_list","course_update","other"].includes(type))throw new ApiError(400,"Choose a valid resource type.");
  if(!textContent&&!externalUrl)throw new ApiError(400,"Add resource content or a source link.");
  if(!permission)throw new ApiError(400,"Explain why this material may lawfully be shared (for example, your original notes or permission from the rights holder).");
  const unitId=str(p.unit_id,80)||null;
  const {data:courseRecord,error:courseRecordError}=await db.from("academic_courses").select("id,university_id").eq("id",courseId).single();
  if(courseRecordError)throw new ApiError(502,courseRecordError.message);
  if(unitId){const {data:unit,error:unitError}=await db.from("academic_units").select("id").eq("id",unitId).eq("course_id",courseId).maybeSingle();if(unitError)throw new ApiError(502,unitError.message);if(!unit)throw new ApiError(400,"Choose a unit belonging to the selected course.");}
  const {data,error}=await db.from("library_resources").insert({university_id:courseRecord.university_id,course_id:courseId,unit_id:unitId,resource_type:type,title,description:str(p.description,1500),academic_year:str(p.academic_year,30),content_text:textContent||null,external_url:externalUrl||null,source_description:source||null,permission_basis:permission,submitted_by:profile.id,submitted_by_uid:uid,status:"submitted"}).select("id,title,status,created_at").single();
  if(error)throw new ApiError(502,error.message);return data;
 }
 if(action==="library.review"){
  await activeMembership(profile.id);
  const resourceId=str(p.resource_id,80);const decision=str(p.decision,30);
  if(!["approve","request_changes","reject"].includes(decision))throw new ApiError(400,"Choose a review decision.");
  const {data:resource,error:rerr}=await db.from("library_resources").select("id,course_id,submitted_by,submitted_by_uid,status").eq("id",resourceId).maybeSingle();
  if(rerr)throw new ApiError(502,rerr.message);if(!resource)throw new ApiError(404,"Resource not found.");
  if(resource.submitted_by_uid===uid||resource.submitted_by===profile.id)throw new ApiError(403,"You cannot review your own contribution.");
  await assignedCourse(profile.id,resource.course_id);
  const scores=["accuracy_score","completeness_score","relevance_score","formatting_score","originality_score"].map(k=>Number(p[k]));
  if(scores.some(n=>!Number.isInteger(n)||n<1||n>5))throw new ApiError(400,"All five quality scores must be between 1 and 5.");
  const feedback=str(p.feedback,3000);
  if(decision!=="approve"&&!feedback)throw new ApiError(400,"Add feedback explaining the requested changes or rejection.");
  const {error:reviewError}=await db.from("library_resource_reviews").insert({resource_id:resourceId,reviewer_id:profile.id,decision,accuracy_score:scores[0],completeness_score:scores[1],relevance_score:scores[2],formatting_score:scores[3],originality_score:scores[4],feedback});
  if(reviewError)throw new ApiError(reviewError.code==="23505"?409:502,reviewError.code==="23505"?"You have already reviewed this resource.":reviewError.message);
  const quality=Math.round(scores.reduce((a,b)=>a+b,0)/25*100);
  const nextStatus=decision==="approve"?"approved":decision==="request_changes"?"revision_requested":"rejected";
  const {data,error}=await db.from("library_resources").update({status:nextStatus,quality_score:quality,approved_by:decision==="approve"?profile.id:null,approved_at:decision==="approve"?new Date().toISOString():null,updated_at:new Date().toISOString()}).eq("id",resourceId).select("id,status,quality_score").single();
  if(error)throw new ApiError(502,error.message);return data;
 }
 throw new ApiError(400,"Unknown Enemind campus action.");
}
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return reply(405,{ok:false,error:"Method not allowed."});
 try{const u=await user(req);const body=await req.json();const data=await handle(u.uid,str(body.action,60),body.payload||{});return reply(200,{ok:true,data});}
 catch(e){const status=e instanceof ApiError?e.status:500;if(status===500)console.error("ENEMIND campus service error",e);return reply(status,{ok:false,error:e instanceof Error?e.message:"Unexpected campus service error."});}
});
