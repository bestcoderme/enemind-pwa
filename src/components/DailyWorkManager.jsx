import { useEffect, useMemo, useState } from "react";
import { adminApi } from "../services/adminApi";
import { Plus, RefreshCw, Search, Pencil, X, ClipboardList, CalendarClock } from "lucide-react";

const EMPTY = { title:"", work_type:"Google Sheets", description:"", instructions:"", deliverable:"", pay_amount:"0", currency:"KES", estimated_minutes:"", deadline:"", required_level:"1", worker_slots:"", status:"draft" };
const TYPES = ["Google Sheets","Data Entry","Data Cleaning","Research","Python","Other"];
const STATUSES = ["draft","published","paused","closed"];

export default function DailyWorkManager() {
  const [tasks,setTasks] = useState([]);
  const [loading,setLoading] = useState(true);
  const [saving,setSaving] = useState(false);
  const [error,setError] = useState("");
  const [notice,setNotice] = useState("");
  const [search,setSearch] = useState("");
  const [editing,setEditing] = useState(null);
  const [showForm,setShowForm] = useState(false);
  const [form,setForm] = useState(EMPTY);

  async function load() {
    setLoading(true); setError("");
    try { const result = await adminApi("tasks.list"); setTasks(result.tasks || []); }
    catch (e) { setError(e.message || "Could not load daily work."); }
    finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);

  function startNew() { setEditing(null); setForm(EMPTY); setError(""); setNotice(""); setShowForm(true); }
  function startEdit(task) {
    setEditing(task.id);
    setShowForm(true);
    setForm({ title:task.title, work_type:task.work_type, description:task.description, instructions:task.instructions || "", deliverable:task.deliverable || "", pay_amount:String(task.pay_amount ?? 0), currency:task.currency || "KES", estimated_minutes:task.estimated_minutes ? String(task.estimated_minutes) : "", deadline:task.deadline ? new Date(task.deadline).toISOString().slice(0,16) : "", required_level:String(task.required_level || 1), worker_slots:task.worker_slots ? String(task.worker_slots) : "", status:task.status });
    setError(""); setNotice("");
  }
  function field(name,value) { setForm(old => ({...old,[name]:value})); }

  async function save(event) {
    event.preventDefault(); setSaving(true); setError(""); setNotice("");
    try {
      await adminApi("tasks.save", { payload:{ ...form, id:editing || undefined, pay_amount:Number(form.pay_amount), estimated_minutes:form.estimated_minutes ? Number(form.estimated_minutes) : null, deadline:form.deadline ? new Date(form.deadline).toISOString() : null, required_level:Number(form.required_level), worker_slots:form.worker_slots ? Number(form.worker_slots) : null } });
      setNotice(editing ? "Work opportunity updated." : "Work opportunity created.");
      setEditing(null); setForm(EMPTY); setShowForm(false); await load();
    } catch(e) { setError(e.message || "Could not save work opportunity."); }
    finally { setSaving(false); }
  }

  async function changeStatus(task,status) {
    setError(""); setNotice("");
    try { await adminApi("tasks.status",{payload:{id:task.id,status}}); setNotice("Task status updated."); await load(); }
    catch(e) { setError(e.message || "Could not update task status."); }
  }

  const filtered = useMemo(() => tasks.filter(t => [t.title,t.work_type,t.description,t.status].join(" ").toLowerCase().includes(search.toLowerCase())),[tasks,search]);
  const counts = { all:tasks.length, published:tasks.filter(t=>t.status==="published").length, draft:tasks.filter(t=>t.status==="draft").length, closed:tasks.filter(t=>t.status==="closed").length };

  return <section className="daily-work-manager">
    <style>{`
      .daily-work-manager{margin:0 auto 34px;padding:22px;background:#fff;border:1px solid #e5eaf0;border-radius:16px;color:#17243a}
      .dwm-head{display:flex;justify-content:space-between;align-items:center;gap:14px;flex-wrap:wrap;margin-bottom:18px}
      .dwm-head h2{font-size:22px;margin:0 0 5px}.dwm-head p{margin:0;color:#697789;font-size:13px}
      .dwm-actions{display:flex;gap:8px;flex-wrap:wrap}.dwm-btn{display:inline-flex;align-items:center;justify-content:center;gap:7px;border:1px solid #d7e0e9;background:#fff;border-radius:9px;padding:10px 13px;font-weight:700;color:#17375d;cursor:pointer}.dwm-btn.primary{background:#123b67;color:white;border-color:#123b67}.dwm-btn:disabled{opacity:.55;cursor:wait}
      .dwm-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin:16px 0}.dwm-stat{padding:13px;border:1px solid #e8edf2;border-radius:11px}.dwm-stat span{display:block;color:#718096;font-size:12px}.dwm-stat strong{font-size:23px}
      .dwm-search{display:flex;gap:8px;align-items:center;border:1px solid #dce3eb;border-radius:9px;padding:0 12px;height:42px;max-width:420px;margin:14px 0}.dwm-search input{border:0;outline:0;width:100%}
      .dwm-form{background:#f7f9fc;border:1px solid #e4eaf1;border-radius:12px;padding:18px;margin:18px 0}.dwm-form h3{margin:0 0 14px}.dwm-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.dwm-field{display:flex;flex-direction:column;gap:6px}.dwm-field.full{grid-column:1/-1}.dwm-field label{font-size:12px;font-weight:700;color:#40536b}.dwm-field input,.dwm-field select,.dwm-field textarea{width:100%;padding:11px;border:1px solid #d7e0e9;border-radius:8px;background:white;color:#17243a;font:inherit;font-size:14px}.dwm-field textarea{min-height:85px;resize:vertical}.dwm-form-actions{display:flex;gap:9px;margin-top:14px;flex-wrap:wrap}
      .dwm-task{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:14px;padding:16px 0;border-top:1px solid #edf0f4;align-items:center}.dwm-task h3{font-size:15px;margin:0 0 5px}.dwm-task p{font-size:13px;color:#657387;margin:0 0 7px;line-height:1.5}.dwm-meta{display:flex;gap:8px;flex-wrap:wrap;color:#637287;font-size:11px}.dwm-pill{border-radius:20px;padding:5px 9px;background:#edf2f7;text-transform:capitalize;font-weight:700}.dwm-pill.published{background:#e5f5eb;color:#167344}.dwm-pill.draft{background:#fff3d8;color:#936000}.dwm-row-actions{display:flex;gap:7px;align-items:center;flex-wrap:wrap;justify-content:flex-end}.dwm-row-actions select{border:1px solid #d8e0e8;border-radius:8px;padding:8px;background:#fff}.dwm-message{padding:10px 12px;border-radius:8px;margin:10px 0;font-size:13px;background:#edf6ff;color:#174a75}.dwm-message.error{background:#fff0f0;color:#a12626}
      @media(max-width:650px){.dwm-stats{grid-template-columns:repeat(2,minmax(0,1fr))}.dwm-grid{grid-template-columns:1fr}.dwm-field.full{grid-column:auto}.dwm-task{grid-template-columns:1fr}.dwm-row-actions{justify-content:flex-start}}
    `}</style>
    <div className="dwm-head"><div><span className="admin-eyebrow">OPERATIONS</span><h2>Daily work management</h2><p>Create and publish tasks for workers across ENEMIND departments.</p></div><div className="dwm-actions"><button className="dwm-btn" onClick={load} disabled={loading}><RefreshCw size={15}/> Refresh</button><button className="dwm-btn primary" onClick={startNew}><Plus size={16}/> Add daily work</button></div></div>
    <div className="dwm-stats"><div className="dwm-stat"><span>Total opportunities</span><strong>{counts.all}</strong></div><div className="dwm-stat"><span>Published</span><strong>{counts.published}</strong></div><div className="dwm-stat"><span>Drafts</span><strong>{counts.draft}</strong></div><div className="dwm-stat"><span>Closed</span><strong>{counts.closed}</strong></div></div>
    {error && <div className="dwm-message error">{error}</div>}{notice && <div className="dwm-message">{notice}</div>}
    {showForm && <form className="dwm-form" onSubmit={save}>
      <h3>{editing ? "Edit work opportunity" : "Create a work opportunity"}</h3>
      <div className="dwm-grid">
        <div className="dwm-field full"><label>Work title *</label><input required maxLength="180" value={form.title} onChange={e=>field("title",e.target.value)} placeholder="e.g. Clean and format a Google Sheets dataset"/></div>
        <div className="dwm-field"><label>Work category *</label><select value={form.work_type} onChange={e=>field("work_type",e.target.value)}>{TYPES.map(x=><option key={x}>{x}</option>)}</select></div>
        <div className="dwm-field"><label>Payment amount</label><input type="number" min="0" step="0.01" value={form.pay_amount} onChange={e=>field("pay_amount",e.target.value)}/></div>
        <div className="dwm-field"><label>Currency</label><select value={form.currency} onChange={e=>field("currency",e.target.value)}><option>KES</option><option>USD</option></select></div>
        <div className="dwm-field"><label>Minimum worker level</label><select value={form.required_level} onChange={e=>field("required_level",e.target.value)}>{[1,2,3,4,5,6].map(level=><option key={level} value={level}>Level {level}</option>)}</select></div>
        <div className="dwm-field"><label>Available worker slots (optional)</label><input type="number" min="1" step="1" value={form.worker_slots} onChange={e=>field("worker_slots",e.target.value)} placeholder="No limit"/></div>
        <div className="dwm-field"><label>Estimated time (minutes)</label><input type="number" min="1" value={form.estimated_minutes} onChange={e=>field("estimated_minutes",e.target.value)} placeholder="Optional"/></div>
        <div className="dwm-field"><label>Deadline</label><input type="datetime-local" value={form.deadline} onChange={e=>field("deadline",e.target.value)}/></div>
        <div className="dwm-field"><label>Publication status</label><select value={form.status} onChange={e=>field("status",e.target.value)}>{STATUSES.map(x=><option key={x} value={x}>{x[0].toUpperCase()+x.slice(1)}</option>)}</select></div>
        <div className="dwm-field full"><label>Description *</label><textarea required maxLength="5000" value={form.description} onChange={e=>field("description",e.target.value)} placeholder="Explain the work and what needs to be done."/></div>
        <div className="dwm-field full"><label>Detailed instructions</label><textarea value={form.instructions} onChange={e=>field("instructions",e.target.value)} placeholder="Steps, access details and quality requirements."/></div>
        <div className="dwm-field full"><label>Expected deliverable</label><input value={form.deliverable} onChange={e=>field("deliverable",e.target.value)} placeholder="e.g. Completed Google Sheet link and short completion note"/></div>
      </div>
      <div className="dwm-form-actions"><button className="dwm-btn primary" disabled={saving}>{saving ? "Saving..." : editing ? "Save changes" : "Create opportunity"}</button><button type="button" className="dwm-btn" onClick={()=>{setShowForm(false);setEditing(null);setForm(EMPTY);}}><X size={15}/> Cancel</button></div>
    </form>}
    <div className="dwm-search"><Search size={17}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search daily work..."/></div>
    {loading ? <p>Loading work opportunities...</p> : filtered.length ? filtered.map(task=><article className="dwm-task" key={task.id}><div><h3>{task.title}</h3><p>{task.description}</p><div className="dwm-meta"><span className="dwm-pill">{task.work_type}</span><span className={`dwm-pill ${task.status}`}>{task.status}</span><span>{task.currency} {Number(task.pay_amount).toLocaleString()}</span><span>Level {task.required_level || 1}+</span>{task.worker_slots && <span>{task.worker_slots} slots</span>}{task.deadline && <span><CalendarClock size={12} style={{display:"inline",verticalAlign:"-2px"}}/> {new Date(task.deadline).toLocaleString()}</span>}</div></div><div className="dwm-row-actions"><button className="dwm-btn" onClick={()=>startEdit(task)}><Pencil size={14}/> Edit</button><select aria-label={`Status for ${task.title}`} value={task.status} onChange={e=>changeStatus(task,e.target.value)}>{STATUSES.map(x=><option key={x} value={x}>{x}</option>)}</select></div></article>) : <p>No work opportunities found. Add the first daily task above.</p>}
    <div className="dwm-meta" style={{marginTop:14}}><ClipboardList size={14}/> Only published tasks are intended to appear in worker listings. Admin changes are protected by Firebase token verification.</div>
  </section>;
}
