import { useMemo, useState } from "react";
import { Plus, Trash2, Layers3, Send } from "lucide-react";

export default function AcademicProfileContribution({ universities, faculties, courses, onSubmit, busy, contributorRole = "student" }) {
  const [universityId,setUniversityId]=useState("");
  const [facultyId,setFacultyId]=useState("");
  const [courseId,setCourseId]=useState("");
  const [year,setYear]=useState("1");
  const [semester,setSemester]=useState("1");
  const [units,setUnits]=useState([{unit_code:"",unit_name:""}]);
  const course=useMemo(()=>courses.find(x=>x.id===courseId),[courses,courseId]);
  const availableUnits=course?.academic_units||[];
  const addUnit=(unit)=>setUnits(v=>[...v,{unit_code:unit?.unit_code||"",unit_name:unit?.name||""}]);
  const updateUnit=(index,key,value)=>setUnits(v=>v.map((x,i)=>i===index?{...x,[key]:value}:x));
  const removeUnit=index=>setUnits(v=>v.length===1?v:[...v.filter((_,i)=>i!==index)]);
  const submit=async e=>{
    e.preventDefault();
    const clean=units.map(x=>({unit_code:x.unit_code.trim(),unit_name:x.unit_name.trim()})).filter(x=>x.unit_code&&x.unit_name);
    if(!clean.length)return;
    const saved=await onSubmit({university_id:universityId,faculty_id:facultyId||null,course_id:courseId,year_of_study:Number(year),semester:Number(semester),units:clean});
    if(saved)setUnits([{unit_code:"",unit_name:""}]);
  };
  return <form className="campus-resource-form campus-academic-contribution" onSubmit={submit}>
    <div><span className="campus-eyebrow">ACADEMIC DATA CONTRIBUTION</span><h2>{contributorRole==="worker"?"Contribute your course knowledge":"Tell ENEMIND what you study"}</h2><p>Submit your academic details and all the units you take. ENEMIND checks existing records first and uses AI-assisted matching, when configured, to identify equivalent unit names and avoid duplicates.</p></div>
    <label>University / institution<select required value={universityId} onChange={e=>{setUniversityId(e.target.value);setFacultyId("");setCourseId("");}}><option value="">Choose institution</option>{universities.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
    <label>Faculty / school<select value={facultyId} onChange={e=>setFacultyId(e.target.value)}><option value="">Select faculty if known</option>{faculties.filter(x=>x.university_id===universityId).map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
    <label>Course / programme<select required value={courseId} onChange={e=>setCourseId(e.target.value)}><option value="">Choose your course</option>{courses.filter(x=>x.university_id===universityId).map(x=><option key={x.id} value={x.id}>{x.name}{x.course_code?" ("+x.course_code+")":""}</option>)}</select></label>
    <div className="campus-academic-year-grid"><label>Year of study<select value={year} onChange={e=>setYear(e.target.value)}>{Array.from({length:12},(_,i)=>String(i+1)).map(x=><option key={x} value={x}>Year {x}</option>)}</select></label><label>Semester<select value={semester} onChange={e=>setSemester(e.target.value)}>{[1,2,3,4].map(x=><option key={x} value={x}>Semester {x}</option>)}</select></label></div>
    <div className="campus-academic-units-heading"><div><strong>Units for this semester</strong><span>Add every unit you are taking. You can add as many as needed.</span></div>{course&&availableUnits.length>0&&<select aria-label="Add an existing catalogue unit" value="" onChange={e=>{const u=availableUnits.find(x=>x.id===e.target.value);if(u)addUnit(u);}}><option value="">Add existing unit…</option>{availableUnits.map(u=><option key={u.id} value={u.id}>{u.unit_code} — {u.name}</option>)}</select>}</div>
    {units.map((unit,index)=><div className="campus-academic-unit-row" key={index}><span className="campus-academic-unit-number">{index+1}</span><label>Unit code<input required value={unit.unit_code} onChange={e=>updateUnit(index,"unit_code",e.target.value)} placeholder="e.g. CSC 201"/></label><label>Unit name<input required value={unit.unit_name} onChange={e=>updateUnit(index,"unit_name",e.target.value)} placeholder="e.g. Data Structures"/></label><button type="button" className="campus-icon-button" aria-label="Remove unit" disabled={units.length===1} onClick={()=>removeUnit(index)}><Trash2 size={16}/></button></div>)}
    <button type="button" className="campus-secondary campus-add-unit" onClick={()=>addUnit()}><Plus size={16}/> Add another unit</button>
    <p className="campus-muted">ENEMIND uses these details to improve its academic catalogue. Your individual academic profile is not made public.</p>
    <button className="campus-primary" disabled={busy||!universityId||!courseId||!units.some(x=>x.unit_code.trim()&&x.unit_name.trim())}>{busy?"Submitting…":"Submit academic details"} <Send size={15}/></button>
  </form>;
}
