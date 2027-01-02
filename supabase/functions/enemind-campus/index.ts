import { createClient } from "npm:@supabase/supabase-js@2.49.1";
import { createRemoteJWKSet, jwtVerify } from "npm:jose@5.9.6";
const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const PROJECT = Deno.env.get("FIREBASE_PROJECT_ID") || "";
let db: ReturnType<typeof createClient>;
function initializeService() {
 if (!SUPABASE_URL || !SERVICE || !PROJECT) throw new ApiError(503, "Campus service configuration is incomplete. Check Supabase function secrets.");
 db = createClient(SUPABASE_URL, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } });
}
const jwks = createRemoteJWKSet(new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"));
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, x-supabase-api-version, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Max-Age": "86400", "Vary": "Origin" };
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
 if(error)throw new ApiError(502,error.message);if(!profile)return {profile:null,membership:null,courses:[],applications:[],my_resources:[],review_queue:[],directory_slots:[]};
 const [membership,slots,apps,own,directorySlots]=await Promise.all([
  db.from("library_worker_memberships").select("status,started_at,expires_at,fee_amount,currency").eq("worker_id",profile.id).maybeSingle(),
  db.from("course_worker_slots").select("course_id,slot_number,status,academic_courses(id,name,course_code,university_id,universities(name,campus_name))").eq("worker_id",profile.id).eq("status","active"),
  db.from("course_worker_applications").select("id,status,created_at,academic_courses(name,course_code)").eq("worker_id",profile.id).order("created_at",{ascending:false}),
  db.from("library_resources").select("id,title,resource_type,status,quality_score,created_at,academic_courses(name),academic_units(unit_code,name)").eq("submitted_by",profile.id).order("created_at",{ascending:false}).limit(30),
  db.from("university_directory_worker_slots").select("university_id,slot_number,status,universities(name)").eq("worker_id",profile.id).neq("status","inactive")
 ]);
 for(const x of [membership,slots,apps,own,directorySlots])if(x.error)throw new ApiError(502,x.error.message);
 const courseIds=(slots.data||[]).map((x:any)=>x.course_id);
 let queue:any[]=[];
 if(courseIds.length){const {data,error:qerr}=await db.from("library_resources").select("id,title,resource_type,status,created_at,submitted_by_uid,academic_courses(name),academic_units(unit_code,name)").in("course_id",courseIds).in("status",["submitted","under_review","revision_requested"]).neq("submitted_by_uid",uid).order("created_at",{ascending:true}).limit(50);if(qerr)throw new ApiError(502,qerr.message);queue=data||[];}
 return {profile,membership:membership.data,courses:slots.data||[],applications:apps.data||[],my_resources:own.data||[],review_queue:queue,directory_slots:directorySlots.data||[]};
}
async function handle(uid:string,action:string,p:any){
 if(action==="dashboard")return await dashboard(uid);
 if(action==="student.signal.record"){
  const allowed=["institution_selected","course_selected","unit_searched","library_search","directory_request_submitted","resource_contributed"];
  const eventType=str(p.event_type,40);
  if(!allowed.includes(eventType))throw new ApiError(400,"Unsupported student activity signal.");
  const universityId=str(p.university_id,80)||null,courseId=str(p.course_id,80)||null,unitCode=str(p.unit_code,80)||null;
  if(universityId){const {data,error}=await db.from("universities").select("id").eq("id",universityId).maybeSingle();if(error)throw new ApiError(502,error.message);if(!data)throw new ApiError(400,"Unknown institution.");}
  if(courseId){const {data,error}=await db.from("academic_courses").select("id,university_id").eq("id",courseId).maybeSingle();if(error)throw new ApiError(502,error.message);if(!data||(universityId&&data.university_id!==universityId))throw new ApiError(400,"Course does not match the selected institution.");}
  const raw=p.metadata&&typeof p.metadata==="object"&&!Array.isArray(p.metadata)?p.metadata:{};
  const metadata:Record<string,string|number|boolean|null>={};
  for(const key of ["query_length","result_count","source","record_type"])if(["string","number","boolean"].includes(typeof raw[key]))metadata[key]=typeof raw[key]==="string"?str(raw[key],80):raw[key];
  const {error}=await db.from("student_data_signals").insert({firebase_uid:uid,event_type:eventType,university_id:universityId,course_id:courseId,unit_code:unitCode,metadata});
  if(error)throw new ApiError(502,error.message);
  return {recorded:true};
 }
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
 if(action==="directory.submissions.create"){
  const universityId=str(p.university_id,80),entityType=str(p.entity_type,30),operation=str(p.operation||"create",20);
  const proposed=p.proposed_data&&typeof p.proposed_data==="object"&&!Array.isArray(p.proposed_data)?p.proposed_data:null;
  const rationale=str(p.rationale,2000),campusId=str(p.campus_id,80)||null,courseId=str(p.course_id,80)||null;
  if(!universityId||!["campus","faculty","department","course","unit"].includes(entityType)||operation!=="create"||!proposed||rationale.length<10)throw new ApiError(400,"Provide an institution, valid record type, proposal details and a rationale of at least 10 characters.");
  const {data:university,error:uerr}=await db.from("universities").select("id").eq("id",universityId).eq("status","active").maybeSingle();
  if(uerr)throw new ApiError(502,uerr.message);if(!university)throw new ApiError(404,"Institution not found.");
  const required:Record<string,string[]>={campus:["name"],faculty:["name"],department:["name","faculty_id"],course:["name"],unit:["name","unit_code","course_id"]};
  for(const key of required[entityType])if(typeof proposed[key]!=="string"||!String(proposed[key]).trim())throw new ApiError(400,"Missing required proposal field: "+key);
  if(entityType==="unit"&&!courseId)throw new ApiError(400,"Select the course this unit belongs to.");
  if(entityType==="department"&&!str(proposed.faculty_id,80))throw new ApiError(400,"Select the faculty this department belongs to.");
  if(campusId){const {data:c,error}=await db.from("university_campuses").select("id").eq("id",campusId).eq("university_id",universityId).maybeSingle();if(error)throw new ApiError(502,error.message);if(!c)throw new ApiError(400,"Campus does not belong to this institution.");}
  if(courseId){const {data:c,error}=await db.from("academic_courses").select("id").eq("id",courseId).eq("university_id",universityId).maybeSingle();if(error)throw new ApiError(502,error.message);if(!c)throw new ApiError(400,"Course does not belong to this institution.");}
  if(entityType==="department"){const {data:x,error}=await db.from("university_faculties").select("id,university_id").eq("id",str(proposed.faculty_id,80)).maybeSingle();if(error)throw new ApiError(502,error.message);if(!x||x.university_id!==universityId)throw new ApiError(400,"Choose a faculty belonging to this institution.");}
  if(entityType==="faculty" && campusId){const {data:x,error}=await db.from("university_campuses").select("id,university_id").eq("id",campusId).maybeSingle();if(error)throw new ApiError(502,error.message);if(!x||x.university_id!==universityId)throw new ApiError(400,"Choose a campus belonging to this institution.");}
  if(entityType==="course" && str(proposed.faculty_id,80)){const {data:x,error}=await db.from("university_faculties").select("id,university_id").eq("id",str(proposed.faculty_id,80)).maybeSingle();if(error)throw new ApiError(502,error.message);if(!x||x.university_id!==universityId)throw new ApiError(400,"Choose a faculty belonging to this institution.");}
  const {data,error}=await db.from("academic_directory_submissions").insert({university_id:universityId,campus_id:campusId,course_id:courseId,submitted_by:null,submitted_by_uid:uid,entity_type:entityType,operation,proposed_data:proposed,rationale,status:"pending_peer_review"}).select("id,status,created_at").single();
  if(error)throw new ApiError(502,error.message);return data;
 }
 if(action==="directory.submissions.resubmit"){
  const id=str(p.submission_id,80),universityId=str(p.university_id,80),entityType=str(p.entity_type,30);
  const proposed=p.proposed_data&&typeof p.proposed_data==="object"&&!Array.isArray(p.proposed_data)?p.proposed_data:null;
  const rationale=str(p.rationale,2000),courseId=str(p.course_id,80)||null,campusId=str(p.campus_id,80)||null;
  if(!id||!universityId||!["campus","faculty","department","course","unit"].includes(entityType)||!proposed||rationale.length<10)throw new ApiError(400,"Complete the corrected record details and source information.");
  const {data:item,error:ie}=await db.from("academic_directory_submissions").select("id,submitted_by_uid,status,university_id").eq("id",id).maybeSingle();
  if(ie)throw new ApiError(502,ie.message);if(!item||item.submitted_by_uid!==uid)throw new ApiError(404,"Your directory request was not found.");
  if(item.status!=="revision_requested"||item.university_id!==universityId)throw new ApiError(409,"This request is not awaiting your correction.");
  const required:Record<string,string[]>={campus:["name"],faculty:["name"],department:["name","faculty_id"],course:["name"],unit:["name","unit_code","course_id"]};
  for(const key of required[entityType])if(typeof proposed[key]!=="string"||!String(proposed[key]).trim())throw new ApiError(400,"Missing required proposal field: "+key);
  if(entityType==="unit"&&!courseId)throw new ApiError(400,"Select the course this unit belongs to.");
  if(entityType==="department"){const {data:x,error}=await db.from("university_faculties").select("id,university_id").eq("id",str(proposed.faculty_id,80)).maybeSingle();if(error)throw new ApiError(502,error.message);if(!x||x.university_id!==universityId)throw new ApiError(400,"Choose a faculty belonging to this institution.");}
  if(campusId){const {data:x,error}=await db.from("university_campuses").select("id,university_id").eq("id",campusId).maybeSingle();if(error)throw new ApiError(502,error.message);if(!x||x.university_id!==universityId)throw new ApiError(400,"Choose a campus belonging to this institution.");}
  if(entityType==="course" && str(proposed.faculty_id,80)){const {data:x,error}=await db.from("university_faculties").select("id,university_id").eq("id",str(proposed.faculty_id,80)).maybeSingle();if(error)throw new ApiError(502,error.message);if(!x||x.university_id!==universityId)throw new ApiError(400,"Choose a faculty belonging to this institution.");}
  if(courseId){const {data:x,error}=await db.from("academic_courses").select("id,university_id").eq("id",courseId).maybeSingle();if(error)throw new ApiError(502,error.message);if(!x||x.university_id!==universityId)throw new ApiError(400,"Choose a course belonging to this institution.");}
  const {data,error}=await db.from("academic_directory_submissions").update({entity_type:entityType,campus_id:campusId,course_id:courseId,proposed_data:proposed,rationale,status:"pending_peer_review",peer_reviewed_by:null,peer_reviewed_at:null,peer_feedback:null,published_entity_id:null,updated_at:new Date().toISOString()}).eq("id",id).eq("submitted_by_uid",uid).eq("status","revision_requested").select("id,status,updated_at").single();
  if(error)throw new ApiError(502,error.message);return data;
 }
 if(action==="directory.submissions.list"&&p.own_only===true){
  const {data,error}=await db.from("academic_directory_submissions").select("id,university_id,campus_id,course_id,entity_type,operation,proposed_data,rationale,status,peer_feedback,published_entity_id,created_at,updated_at").eq("submitted_by_uid",uid).order("created_at",{ascending:false}).limit(100);
  if(error)throw new ApiError(502,error.message);return data||[];
 }
 if(action==="academic.profile.contribute"){
  const universityId=str(p.university_id,80),facultyId=str(p.faculty_id,80)||null,courseId=str(p.course_id,80);
  const year=Number(p.year_of_study),semester=Number(p.semester);
  const incoming=Array.isArray(p.units)?p.units.slice(0,60):[];
  if(!universityId||!courseId||!Number.isInteger(year)||year<1||year>12||!Number.isInteger(semester)||semester<1||semester>4||!incoming.length)throw new ApiError(400,"Choose your institution, course, year, semester and at least one unit.");
  const {data:course,error:courseError}=await db.from("academic_courses").select("id,university_id,faculty_id").eq("id",courseId).eq("status","active").maybeSingle();
  if(courseError)throw new ApiError(502,courseError.message);if(!course||course.university_id!==universityId)throw new ApiError(400,"The selected course does not belong to this institution.");
  if(facultyId){const {data:faculty,error:facultyError}=await db.from("university_faculties").select("id,university_id").eq("id",facultyId).maybeSingle();if(facultyError)throw new ApiError(502,facultyError.message);if(!faculty||faculty.university_id!==universityId)throw new ApiError(400,"The selected faculty does not belong to this institution.");if(course.faculty_id&&course.faculty_id!==facultyId)throw new ApiError(400,"The selected faculty does not match the selected course.");}
  const {data:worker,error:workerError}=await db.from("worker_profiles").select("id").eq("firebase_uid",uid).maybeSingle();
  if(workerError)throw new ApiError(502,workerError.message);
  const role=worker?"worker":"student";
  const clean=incoming.map((u:any)=>({unit_code:str(u?.unit_code,80),unit_name:str(u?.unit_name,180)})).filter((u:any)=>u.unit_code&&u.unit_name);
  const unique=new Map<string,{unit_code:string;unit_name:string}>();
  for(const unit of clean){const key=unit.unit_code.toUpperCase().replace(/[^A-Z0-9]/g,"");if(!unique.has(key))unique.set(key,unit);}
  const units=[...unique.values()];
  if(!units.length)throw new ApiError(400,"Enter a unit code and unit name for at least one unit.");
  const {data:existingUnits,error:unitsError}=await db.from("academic_units").select("id,unit_code,name").eq("course_id",courseId).eq("status","active").limit(1000);
  if(unitsError)throw new ApiError(502,unitsError.message);
  const normalize=(v:string)=>v.toLowerCase().normalize("NFKD").replace(/\p{M}/gu,"").replace(/[^a-z0-9]/g,"");
  const pendingResult=await db.from("academic_directory_submissions").select("id,proposed_data").eq("course_id",courseId).eq("entity_type","unit").eq("status","pending_peer_review").limit(500);
  if(pendingResult.error)throw new ApiError(502,pendingResult.error.message);
  const pending=pendingResult.data||[];
  const exactMatches=new Map<number,{id:string;method:string;proposalId:string|null}>();
  const unmatched:number[]=[];
  units.forEach((unit,index)=>{
   const codeKey=normalize(unit.unit_code),nameKey=normalize(unit.unit_name);
   const byCode=(existingUnits||[]).find((x:any)=>normalize(x.unit_code||"")===codeKey);
   const byName=(existingUnits||[]).find((x:any)=>normalize(x.name||"")===nameKey);
   if(byCode)exactMatches.set(index,{id:byCode.id,method:"exact_code",proposalId:null});
   else if(byName)exactMatches.set(index,{id:byName.id,method:"exact_name",proposalId:null});
   else{
    const duplicate=pending.find((x:any)=>normalize(x.proposed_data?.unit_code||"")===codeKey||normalize(x.proposed_data?.name||"")===nameKey);
    if(duplicate)exactMatches.set(index,{id:"",method:"pending_duplicate",proposalId:duplicate.id});
    else unmatched.push(index);
   }
  });
  let llmMatches=new Map<number,{candidate_id:string;candidate_type:"existing"|"pending";confidence:number;reason:string}>();
  let llmAvailable=false;
  const openaiKey=Deno.env.get("OPENAI_API_KEY")||"";
  const candidates=[
   ...(existingUnits||[]).map((x:any)=>({id:x.id,type:"existing",code:x.unit_code||"",name:x.name||""})),
   ...pending.map((x:any)=>({id:x.id,type:"pending",code:x.proposed_data?.unit_code||"",name:x.proposed_data?.name||""}))
  ].slice(0,250);
  if(openaiKey&&unmatched.length&&candidates.length){
   try{
    const response=await fetch("https://api.openai.com/v1/chat/completions",{method:"POST",headers:{"Authorization":"Bearer "+openaiKey,"Content-Type":"application/json"},body:JSON.stringify({model:"gpt-4o-mini",temperature:0,response_format:{type:"json_object"},messages:[
     {role:"system",content:"You are a conservative university academic catalogue deduplication assistant. Compare units only within the same university and course. A match must represent the same unit, not merely a related subject. Abbreviations, punctuation, spelling variations and expanded titles may be equivalent. Different unit codes are not automatically different, but use strong evidence. If uncertain, return no match. Return JSON only: {matches:[{input_index:number,candidate_id:string,candidate_type:'existing'|'pending',confidence:number,reason:string}]}. Only return confidence >= 0.92."},
     {role:"user",content:JSON.stringify({university_id:universityId,course_id:courseId,incoming:unmatched.map(index=>({input_index:index,code:units[index].unit_code,name:units[index].unit_name})),candidates})}
    ]})});
    if(response.ok){
     llmAvailable=true;
     const body=await response.json();const content=body.choices?.[0]?.message?.content||"{}";const parsed=JSON.parse(content);
     for(const item of Array.isArray(parsed.matches)?parsed.matches:[]){
      const index=Number(item.input_index),confidence=Number(item.confidence);
      if(unmatched.includes(index)&&confidence>=0.92&&candidates.some((c:any)=>c.id===item.candidate_id&&c.type===item.candidate_type)){
       llmMatches.set(index,{candidate_id:item.candidate_id,candidate_type:item.candidate_type,confidence,reason:str(item.reason,500)});
      }
     }
    }else console.error("Academic LLM matching unavailable",response.status);
   }catch(error){console.error("Academic LLM matching failed; continuing with safe exact matching",error);}
  }
  const {data:observation,error:observationError}=await db.from("academic_profile_observations").insert({firebase_uid:uid,contributor_role:role,university_id:universityId,faculty_id:facultyId||course.faculty_id||null,course_id:courseId,year_of_study:year,semester}).select("id").single();
  if(observationError)throw new ApiError(502,observationError.message);
  const unitResults=[];
  for(let index=0;index<units.length;index++){
   const unit=units[index];const exact=exactMatches.get(index);const semantic=llmMatches.get(index);
   let matchedId=exact?.id||null,matchStatus=exact?.method==="exact_code"||exact?.method==="exact_name"?"matched":"needs_review";
   let proposalId=exact?.proposalId||null;
   let matchMethod=exact?.method||"new_proposal";
   if(!exact&&semantic){
    matchMethod=semantic.candidate_type==="existing"?"llm_semantic":"pending_duplicate";
    if(semantic.candidate_type==="existing"){matchedId=semantic.candidate_id;matchStatus="matched";}
    else proposalId=semantic.candidate_id;
   }
   if(!exact&&!semantic){
    const {data:proposal,error:proposalError}=await db.from("academic_directory_submissions").insert({university_id:universityId,course_id:courseId,submitted_by:worker?.id||null,submitted_by_uid:uid,entity_type:"unit",operation:"create",proposed_data:{name:unit.unit_name,unit_code:unit.unit_code,course_id:courseId,year_of_study:year,semester},rationale:"Submitted through the academic profile by a "+role+". Check for equivalent unit codes or names before publishing; this record requires course-worker verification.",status:"pending_peer_review"}).select("id").single();
    if(proposalError)throw new ApiError(502,proposalError.message);proposalId=proposal.id;matchMethod="new_proposal";
   }
   const {error:unitInsertError}=await db.from("academic_unit_observations").insert({observation_id:observation.id,unit_code:unit.unit_code,unit_name:unit.unit_name,matched_unit_id:matchedId,match_status:matchStatus,match_method:matchMethod,match_confidence:semantic?.confidence??(exact?1:null),match_reason:semantic?.reason||(exact?"Exact unit code/name match":"No sufficiently confident catalogue match; new proposal created or linked to a pending proposal.")});
   if(unitInsertError)throw new ApiError(502,unitInsertError.message);
   unitResults.push({unit_code:unit.unit_code,status:matchStatus,match_method:matchMethod,proposal_id:proposalId,matched_unit_id:matchedId});
  }
  return {observation_id:observation.id,contributor_role:role,units_received:units.length,matched:unitResults.filter(x=>x.status==="matched").length,proposed:unitResults.filter(x=>x.status==="needs_review").length,llm_enabled:llmAvailable,llm_matches:unitResults.filter(x=>x.match_method==="llm_semantic"||x.match_method==="pending_duplicate").length,units:unitResults};
 }
 const profile=await profileFor(uid);
 if(action==="directory.worker.apply"){
  await activeMembership(profile.id);
  const universityId=str(p.university_id,80);if(!universityId)throw new ApiError(400,"Choose a university or institution.");
  const {data:university,error:ue}=await db.from("universities").select("id").eq("id",universityId).eq("status","active").maybeSingle();
  if(ue)throw new ApiError(502,ue.message);if(!university)throw new ApiError(404,"Institution not found.");
  const {data:existing,error:ee}=await db.from("university_directory_worker_slots").select("*").eq("university_id",universityId).eq("worker_id",profile.id).maybeSingle();
  if(ee)throw new ApiError(502,ee.message);
  if(existing&&existing.status!=="inactive")return existing;
  if(existing&&existing.status==="inactive"){
   for(let slot=1;slot<=5;slot++){
    const {data:reactivated,error:reactivateError}=await db.from("university_directory_worker_slots").update({slot_number:slot,status:"active",applied_at:new Date().toISOString(),assigned_at:new Date().toISOString(),updated_at:new Date().toISOString()}).eq("id",existing.id).eq("status","inactive").select().single();
    if(!reactivateError)return reactivated;
    if(reactivateError.code!=="23505")throw new ApiError(502,reactivateError.message);
   }
   const {data:waitlisted,error:waitlistError}=await db.from("university_directory_worker_slots").update({slot_number:null,status:"waitlisted",applied_at:new Date().toISOString(),assigned_at:null,updated_at:new Date().toISOString()}).eq("id",existing.id).eq("status","inactive").select().single();
   if(waitlistError)throw new ApiError(502,waitlistError.message);return waitlisted;
  }
  for(let slot=1;slot<=5;slot++){
   const {data:assigned,error}=await db.from("university_directory_worker_slots").insert({university_id:universityId,worker_id:profile.id,slot_number:slot,status:"active",assigned_at:new Date().toISOString()}).select().single();
   if(!error)return assigned;
   if(error.code!=="23505")throw new ApiError(502,error.message);
  }
  const {data:waitlisted,error}=await db.from("university_directory_worker_slots").insert({university_id:universityId,worker_id:profile.id,status:"waitlisted"}).select().single();
  if(error)throw new ApiError(502,error.message);return waitlisted;
 }
 if(action==="directory.worker.leave"){
  const universityId=str(p.university_id,80);
  if(!universityId)throw new ApiError(400,"Choose the institution directory team to leave.");
  const {data:slot,error:slotError}=await db.from("university_directory_worker_slots").select("id,status,slot_number").eq("university_id",universityId).eq("worker_id",profile.id).maybeSingle();
  if(slotError)throw new ApiError(502,slotError.message);
  if(!slot||slot.status==="inactive")return {status:"inactive",released_slot:null,replacement_promoted:false};
  const {error:updateError}=await db.from("university_directory_worker_slots").update({status:"inactive",slot_number:null,updated_at:new Date().toISOString()}).eq("id",slot.id);
  if(updateError)throw new ApiError(502,updateError.message);
  let replacementPromoted=false;
  if(slot.status==="active"&&slot.slot_number){
   const {data:replacement,error:replacementError}=await db.from("university_directory_worker_slots").select("id").eq("university_id",universityId).eq("slot_number",slot.slot_number).eq("status","active").maybeSingle();
   if(replacementError)throw new ApiError(502,replacementError.message);
   replacementPromoted=!!replacement;
  }
  return {status:"inactive",released_slot:slot.slot_number,replacement_promoted:replacementPromoted};
 }
 if(action==="worker.apply"){
  await activeMembership(profile.id);
  const courseId=str(p.course_id,80);if(!courseId)throw new ApiError(400,"Choose a course.");
  const {data:course,error:courseError}=await db.from("academic_courses").select("id").eq("id",courseId).eq("status","active").maybeSingle();
  if(courseError)throw new ApiError(502,courseError.message);if(!course)throw new ApiError(404,"This course is not available.");
  const {data:existingSlot,error:slotLookupError}=await db.from("course_worker_slots").select("id,slot_number,status").eq("course_id",courseId).eq("worker_id",profile.id).maybeSingle();
  if(slotLookupError)throw new ApiError(502,slotLookupError.message);
  if(existingSlot?.status==="active")return {status:"approved",slot_number:existingSlot.slot_number};
  const {data:application,error:appError}=await db.from("course_worker_applications").upsert({course_id:courseId,worker_id:profile.id,status:"pending",motivation:str(p.motivation,2000),created_at:new Date().toISOString()},{onConflict:"course_id,worker_id"}).select().single();
  if(appError)throw new ApiError(502,appError.message);
  if(existingSlot?.status==="inactive"){
   for(let slot=1;slot<=5;slot++){
    const {data:reactivated,error:reactivateError}=await db.from("course_worker_slots").update({slot_number:slot,status:"active",assigned_at:new Date().toISOString()}).eq("id",existingSlot.id).eq("status","inactive").select().maybeSingle();
    if(!reactivateError&&reactivated){const {data:approved,error:approveError}=await db.from("course_worker_applications").update({status:"approved",reviewed_at:new Date().toISOString()}).eq("id",application.id).select().single();if(approveError)throw new ApiError(502,approveError.message);return {...approved,slot_number:slot};}
    if(reactivateError&&reactivateError.code!=="23505")throw new ApiError(502,reactivateError.message);
    if(!reactivated&&!reactivateError)throw new ApiError(409,"Your previous course-worker slot changed. Refresh and apply again.");
   }
   const {data:waitlisted,error:waitError}=await db.from("course_worker_applications").update({status:"waitlisted"}).eq("id",application.id).select().single();
   if(waitError)throw new ApiError(502,waitError.message);return waitlisted;
  }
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

 if(action==="directory.submissions.list"){
  const [{data:directorySlots,error:dsErr},{data:courseSlots,error:csErr}]=await Promise.all([
   db.from("university_directory_worker_slots").select("university_id").eq("worker_id",profile.id).eq("status","active"),
   db.from("course_worker_slots").select("course_id,academic_courses!inner(university_id)").eq("worker_id",profile.id).eq("status","active")
  ]);
  if(dsErr)throw new ApiError(502,dsErr.message);if(csErr)throw new ApiError(502,csErr.message);
  const directoryIds=[...new Set((directorySlots||[]).map((x:any)=>x.university_id))];
  const courseIds=[...new Set((courseSlots||[]).map((x:any)=>x.course_id))];
  if(!directoryIds.length&&!courseIds.length)return [];
  const status=str(p.status||"pending_peer_review",50);
  const selectFields="id,university_id,campus_id,course_id,submitted_by,submitted_by_uid,entity_type,operation,proposed_data,rationale,status,peer_feedback,published_entity_id,created_at,updated_at";
  const queries:any[]=[];
  if(directoryIds.length)queries.push(db.from("academic_directory_submissions").select(selectFields).eq("status",status).in("university_id",directoryIds).order("created_at",{ascending:false}).limit(200));
  if(courseIds.length)queries.push(db.from("academic_directory_submissions").select(selectFields).eq("status",status).in("course_id",courseIds).eq("entity_type","unit").order("created_at",{ascending:false}).limit(200));
  const results=await Promise.all(queries);
  for(const result of results)if(result.error)throw new ApiError(502,result.error.message);
  const combined=results.flatMap((result:any)=>result.data||[]);
  return [...new Map(combined.map((item:any)=>[item.id,item])).values()];
 }
 if(action==="directory.submissions.peer_review"){
  await activeMembership(profile.id);
  const id=str(p.submission_id,80),decision=str(p.decision,30),feedback=str(p.feedback,2000);
  if(!id||!["advance","request_changes","reject"].includes(decision)||feedback.length<10)throw new ApiError(400,"Choose a decision and provide review feedback of at least 10 characters.");
  const scores=[Number(p.accuracy_score),Number(p.evidence_score),Number(p.completeness_score)];
  if(scores.some(n=>!Number.isInteger(n)||n<1||n>5))throw new ApiError(400,"Score accuracy, evidence and completeness from 1 to 5.");
  const {data:item,error:ierr}=await db.from("academic_directory_submissions").select("*").eq("id",id).maybeSingle();
  if(ierr)throw new ApiError(502,ierr.message);if(!item)throw new ApiError(404,"Proposal not found.");
  if(item.submitted_by===profile.id||item.submitted_by_uid===uid)throw new ApiError(403,"You cannot review your own proposal.");
  if(item.status!=="pending_peer_review")throw new ApiError(409,"This proposal is not awaiting peer review.");
  if(item.entity_type==="unit"){
   const {data:slot,error:serr}=await db.from("course_worker_slots").select("id").eq("worker_id",profile.id).eq("course_id",item.course_id).eq("status","active").maybeSingle();
   if(serr)throw new ApiError(502,serr.message);if(!slot)throw new ApiError(403,"Only one of the five active workers assigned to this course can verify its units.");
  }else{
   const {data:slot,error:serr}=await db.from("university_directory_worker_slots").select("id").eq("worker_id",profile.id).eq("university_id",item.university_id).eq("status","active").maybeSingle();
   if(serr)throw new ApiError(502,serr.message);if(!slot)throw new ApiError(403,"Only one of the five active institution directory workers can verify this record.");
  }
  const {error:rerr}=await db.from("academic_directory_reviews").insert({submission_id:id,reviewer_id:profile.id,decision,accuracy_score:scores[0],evidence_score:scores[1],completeness_score:scores[2],feedback});
  if(rerr)throw new ApiError(rerr.code==="23505"?409:502,rerr.code==="23505"?"You have already reviewed this proposal.":rerr.message);
  let publishedId:string|null=null;
  let publishedType:string|null=null;
  try{
  if(decision==="advance"){
   const d=item.proposed_data||{};
   if(item.entity_type==="campus"){
    const {data:dupe,error:de}=await db.from("university_campuses").select("id").eq("university_id",item.university_id).ilike("name",str(d.name,180)).maybeSingle();if(de)throw new ApiError(502,de.message);if(dupe)throw new ApiError(409,"This campus already exists in the catalogue.");
    const {data,error}=await db.from("university_campuses").insert({university_id:item.university_id,name:str(d.name,180),campus_type:str(d.campus_type,30)||"branch",city:str(d.city,100)||null,county:str(d.county,100)||null}).select("id").single();if(error)throw new ApiError(502,error.message);publishedId=data.id;publishedType="campus";
   }else if(item.entity_type==="faculty"){
    if(item.campus_id){const {data:campus,error:ce}=await db.from("university_campuses").select("id,university_id").eq("id",item.campus_id).maybeSingle();if(ce)throw new ApiError(502,ce.message);if(!campus||campus.university_id!==item.university_id)throw new ApiError(400,"The selected campus does not belong to this institution.");}
    const {data:dupe,error:de}=await db.from("university_faculties").select("id").eq("university_id",item.university_id).ilike("name",str(d.name,180)).maybeSingle();if(de)throw new ApiError(502,de.message);if(dupe)throw new ApiError(409,"This faculty already exists in the catalogue.");
    const {data,error}=await db.from("university_faculties").insert({university_id:item.university_id,campus_id:item.campus_id,name:str(d.name,180)}).select("id").single();if(error)throw new ApiError(502,error.message);publishedId=data.id;publishedType="faculty";
   }else if(item.entity_type==="department"){
    const facultyId=str(d.faculty_id,80);const {data:faculty,error:fe}=await db.from("university_faculties").select("id,university_id").eq("id",facultyId).maybeSingle();if(fe)throw new ApiError(502,fe.message);if(!faculty||faculty.university_id!==item.university_id)throw new ApiError(400,"The selected faculty does not belong to this institution.");
    const {data:dupe,error:de}=await db.from("university_departments").select("id").eq("faculty_id",facultyId).ilike("name",str(d.name,180)).maybeSingle();if(de)throw new ApiError(502,de.message);if(dupe)throw new ApiError(409,"This department already exists in the catalogue.");
    const {data,error}=await db.from("university_departments").insert({faculty_id:facultyId,name:str(d.name,180)}).select("id").single();if(error)throw new ApiError(502,error.message);publishedId=data.id;publishedType="department";
   }else if(item.entity_type==="course"){
    const departmentId=str(d.department_id,80)||null;
    if(item.campus_id){const {data:campus,error:ce}=await db.from("university_campuses").select("id,university_id").eq("id",item.campus_id).maybeSingle();if(ce)throw new ApiError(502,ce.message);if(!campus||campus.university_id!==item.university_id)throw new ApiError(400,"The selected campus does not belong to this institution.");}
    const facultyId=str(d.faculty_id,80)||null;
    if(facultyId){const {data:faculty,error:fe}=await db.from("university_faculties").select("id,university_id").eq("id",facultyId).maybeSingle();if(fe)throw new ApiError(502,fe.message);if(!faculty||faculty.university_id!==item.university_id)throw new ApiError(400,"The selected faculty does not belong to this institution.");}
    if(departmentId){const {data:dep,error:de}=await db.from("university_departments").select("id,university_faculties!inner(university_id)").eq("id",departmentId).maybeSingle();if(de)throw new ApiError(502,de.message);if(!dep||dep.university_faculties?.university_id!==item.university_id)throw new ApiError(400,"The selected department does not belong to this institution.");}
    const {data:dupe,error:de}=await db.from("academic_courses").select("id").eq("university_id",item.university_id).ilike("name",str(d.name,180)).maybeSingle();if(de)throw new ApiError(502,de.message);if(dupe)throw new ApiError(409,"This course already exists in the catalogue.");
    const {data,error}=await db.from("academic_courses").insert({university_id:item.university_id,campus_id:item.campus_id,faculty_id:str(d.faculty_id,80)||null,department_id:departmentId,course_code:str(d.course_code,80)||null,name:str(d.name,180),award_level:str(d.award_level,80)||null,duration_years:d.duration_years||null}).select("id").single();if(error)throw new ApiError(502,error.message);publishedId=data.id;publishedType="course";
   }else if(item.entity_type==="unit"){
    const courseId=str(item.course_id,80);const {data:course,error:ce}=await db.from("academic_courses").select("id,university_id").eq("id",courseId).maybeSingle();if(ce)throw new ApiError(502,ce.message);if(!course||course.university_id!==item.university_id)throw new ApiError(400,"The selected course does not belong to this institution.");
    const {data:dupe,error:de}=await db.from("academic_units").select("id").eq("course_id",courseId).ilike("unit_code",str(d.unit_code,80)).maybeSingle();if(de)throw new ApiError(502,de.message);if(dupe)throw new ApiError(409,"This unit code already exists in the course.");
    const {data,error}=await db.from("academic_units").insert({course_id:courseId,unit_code:str(d.unit_code,80),name:str(d.name,180),year_of_study:d.year_of_study||null,semester:d.semester||null,description:str(d.description,1500)||null}).select("id").single();if(error)throw new ApiError(502,error.message);publishedId=data.id;publishedType="unit";
   }
  }
  const status=decision==="advance"?"approved":decision==="request_changes"?"revision_requested":"rejected";
  const {data,error}=await db.from("academic_directory_submissions").update({status,peer_reviewed_by:profile.id,peer_reviewed_at:new Date().toISOString(),peer_feedback:feedback,published_entity_id:publishedId,updated_at:new Date().toISOString()}).eq("id",id).eq("status","pending_peer_review").select().single();
  if(error)throw new ApiError(502,error.message);return data;
  }catch(error){
   if(publishedId && publishedType){
    let cleanupError:any=null;
    if(publishedType==="campus"){const result=await db.from("university_campuses").delete().eq("id",publishedId);cleanupError=result.error;}
    else if(publishedType==="faculty"){const result=await db.from("university_faculties").delete().eq("id",publishedId);cleanupError=result.error;}
    else if(publishedType==="department"){const result=await db.from("university_departments").delete().eq("id",publishedId);cleanupError=result.error;}
    else if(publishedType==="course"){const result=await db.from("academic_courses").delete().eq("id",publishedId);cleanupError=result.error;}
    else if(publishedType==="unit"){const result=await db.from("academic_units").delete().eq("id",publishedId);cleanupError=result.error;}
    if(cleanupError)console.error("Directory publication rollback failed",cleanupError);
   }
   const {error:rollbackError}=await db.from("academic_directory_reviews").delete().eq("submission_id",id).eq("reviewer_id",profile.id);
   if(rollbackError)console.error("Directory review rollback failed",rollbackError);
   throw error;
  }
 }

 throw new ApiError(400,"Unknown Enemind campus action.");
}
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{status:200,headers:{...cors,"Content-Type":"text/plain"}});
 if(req.method!=="POST")return reply(405,{ok:false,error:"Method not allowed."});
 try{initializeService();const u=await user(req);const body=await req.json();const data=await handle(u.uid,str(body.action,60),body.payload||{});return reply(200,{ok:true,data});}
 catch(e){const status=e instanceof ApiError?e.status:500;if(status===500)console.error("ENEMIND campus service error",e);return reply(status,{ok:false,error:e instanceof Error?e.message:"Unexpected campus service error."});}
});
