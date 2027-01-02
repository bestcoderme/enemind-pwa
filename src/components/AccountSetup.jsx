import { useMemo, useState } from "react";
import {
  ArrowRight, BookOpen, BriefcaseBusiness, Building2, Check,
  GraduationCap, Handshake, School, ShieldCheck, Sparkles, Users,
} from "lucide-react";
import "./AccountSetup.css";

const roleOptions = [
  { id: "parent_guardian", title: "Parent / Guardian", description: "Manage one or more children's learning profiles, follow progress and guide their learning journey.", icon: Users, group: "personal" },
  { id: "learner", title: "Learner", description: "Learn, practise, build projects, record achievements and explore future careers.", icon: GraduationCap, group: "personal" },
  { id: "worker", title: "Worker / Contributor", description: "Help build ENEMIND knowledge, contribute CBC resources, review content and support the network.", icon: BriefcaseBusiness, group: "personal" },
  { id: "educator", title: "Educator / Mentor", description: "Share professional knowledge, guide learners and contribute teaching expertise.", icon: School, group: "personal" },
  { id: "ambassador", title: "Ambassador / Partner", description: "Connect learners, families, educators and organisations with ENEMIND.", icon: Handshake, group: "personal" },
  { id: "organisation", title: "Organisation", description: "Create a workspace for a school, company, education provider or other organisation.", icon: Building2, group: "organisation" },
];

const organisationTypes = [
  ["school", "School / Learning institution"],
  ["company", "Company / Employer"],
  ["education_provider", "Education or training provider"],
  ["nonprofit", "NGO / Community organisation"],
  ["other", "Other organisation"],
];

export default function AccountSetup({ user, onContinue, initialRoles = [] }) {
  const [selected, setSelected] = useState(initialRoles);
  const [organisationType, setOrganisationType] = useState("");
  const [notice, setNotice] = useState("");
  const [showDetails, setShowDetails] = useState(false);

  const personalCount = useMemo(() => selected.filter((role) => role !== "organisation").length, [selected]);
  const toggleRole = (id) => {
    setNotice("");
    setSelected((current) => current.includes(id) ? current.filter((role) => role !== id) : [...current, id]);
    if (id === "organisation" && selected.includes(id)) setOrganisationType("");
  };

  const continueSetup = () => {
    if (!selected.length) {
      setNotice("Choose at least one account role to continue.");
      return;
    }
    if (selected.includes("organisation") && !organisationType) {
      setNotice("Choose the type of organisation you want to register.");
      return;
    }
    onContinue({ roles: selected, organisationType });
  };

  return (
    <main className="account-setup-page">
      <section className="account-setup-hero">
        <div className="account-setup-hero-copy">
          <span className="account-setup-kicker"><Sparkles size={15}/> ENEMIND ACCOUNT NETWORK</span>
          <h1>One account.<br/><span>Many ways to grow.</span></h1>
          <p>Choose how you want to participate in ENEMIND. You can activate more than one role and add other roles as your journey changes.</p>
          <div className="account-setup-trust"><ShieldCheck size={17}/> Your account roles belong to your personal ENEMIND identity.</div>
        </div>
        <div className="account-setup-hero-art" aria-hidden="true">
          <div className="account-setup-orbit orbit-one"/><div className="account-setup-orbit orbit-two"/>
          <div className="account-setup-logo"><BookOpen size={43}/><span>ENEMIND</span></div>
          <span className="orbit-label orbit-label-top">LEARN</span><span className="orbit-label orbit-label-right">CONTRIBUTE</span><span className="orbit-label orbit-label-bottom">CONNECT</span>
        </div>
      </section>

      <section className="account-setup-content">
        <div className="account-setup-section-heading">
          <div><span className="account-setup-step">STEP 01 · YOUR PARTICIPATION</span><h2>How will you use ENEMIND?</h2><p>Select every role that applies. You do not need to create separate accounts.</p></div>
          <div className="account-setup-count"><strong>{selected.length}</strong><span>roles selected</span></div>
        </div>

        <div className="account-role-grid">
          {roleOptions.map(({ id, title, description, icon: Icon, group }) => {
            const active = selected.includes(id);
            return <button type="button" key={id} className={`account-role-card ${active ? "selected" : ""} ${group === "organisation" ? "organisation-role" : ""}`} aria-pressed={active} onClick={() => toggleRole(id)}>
              <span className="account-role-icon"><Icon size={23}/></span><span className="account-role-check">{active ? <Check size={16}/> : "+"}</span>
              <strong>{title}</strong><span className="account-role-description">{description}</span>
              <span className="account-role-action">{active ? "Selected" : "Choose this role"}</span>
            </button>;
          })}
        </div>

        {selected.includes("organisation") && <div className="account-organisation-details">
          <div><span className="account-setup-step">ORGANISATION WORKSPACE</span><h3>What kind of organisation are you registering?</h3><p>One organisation workspace can later have multiple authorised staff members.</p></div>
          <div className="account-org-options">{organisationTypes.map(([value, label]) => <button type="button" key={value} className={organisationType === value ? "active" : ""} onClick={() => {setOrganisationType(value);setNotice("");}}>{organisationType === value && <Check size={15}/>} {label}</button>)}</div>
        </div>}

        <div className="account-setup-summary">
          <div className="account-summary-icon"><ShieldCheck size={22}/></div>
          <div><strong>One identity, separate workspaces</strong><p>{personalCount ? `You have selected ${personalCount} personal role${personalCount === 1 ? "" : "s"}.` : "Choose personal roles if you want to use ENEMIND as an individual."} Organisation workspaces remain separate and can be managed by authorised members.</p></div>
        </div>

        {notice && <p className="account-setup-notice" role="alert">{notice}</p>}
        <div className="account-setup-actions">
          <button type="button" className="account-setup-primary" onClick={continueSetup}>Continue <ArrowRight size={18}/></button>
          <button type="button" className="account-setup-secondary" onClick={() => setShowDetails((value) => !value)}>{showDetails ? "Hide account details" : "How roles work"}</button>
        </div>
        {showDetails && <div className="account-role-explainer"><strong>Role selection is flexible.</strong> A teacher can also be a parent and a worker. A learner can later activate an independent learner workspace. A parent can create child profiles without giving a young child separate login credentials. Organisation membership and permissions are managed separately from personal roles.</div>}
        <p className="account-setup-footnote">Signed in as {user?.email || user?.displayName || "your ENEMIND account"}. You can review your choices before role activation.</p>
      </section>
    </main>
  );
}
