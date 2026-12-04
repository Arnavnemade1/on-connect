"use client";
// Parent dashboard: how each child is doing and improving, what they've learned, readings from their physician and whether
// they read them, questions and answers, and chats where allowed. What a parent can read is enforced by the database (row
// level security): under 13 chats are visible; 13 and older only if the teen shares them. Parents add children by ID (the
// child accepts), create a child's account here (linked straight away), or use a 6-digit pairing code.
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Link2, Plus, Stethoscope } from "lucide-react";
import { supabase } from "@/lib/supabase/client";
import { useSync } from "@/components/SyncProvider";
import { useAccount, refreshAccount } from "@/lib/account";
import { AddById, AddPhysician, Outgoing, PendingLinks } from "@/components/Links";
import { flags, loadPatients, summarize, type Patient } from "@/lib/patients";
import { Assignments, Chats, ContextEditor, Learned, Progress, Questions } from "@/components/PatientPanels";
import { formatId, usernameOk } from "@/lib/roles";
import { LEVELS } from "@/lib/content";

const teenBand = (a: string | null) => a === "13-15" || a === "16-18";

function ChildCard({ c, me, docs, onChange }: { c: Patient; me: string; docs: string[]; onChange: () => void }) {
  const s = useMemo(() => summarize(c), [c]); const f = useMemo(() => flags(c, s), [c, s]); const [tab, setTab] = useState<"progress" | "readings" | "questions" | "chats" | "context">("progress");
  return (<div className="childcard"><div className="cchead"><div><div className="eyebrow">Your child{c.age ? ` · ages ${c.age.replace("-", "–")}` : ""} · ID {formatId(c.publicId)}</div><h2>{c.username ?? "Child"}</h2></div>
    {docs.length > 0 && <span className="muted"><Stethoscope size={14} /> {docs.join(", ")}</span>}</div>
    {f.length > 0 && <ul className="plain flags">{f.map(x => <li key={x.text} className={x.level}>{x.text}</li>)}</ul>}
    <div className="tabs" role="tablist">{([["progress", "How they're doing"], ["readings", `From their doctor (${c.assignments.length})`], ["questions", `Questions (${c.questions.length})`], ["chats", "Chats"], ["context", "Add context"]] as const).map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{l}</button>)}</div>
    {tab === "progress" && <><Progress s={s} /><Learned s={s} /></>}
    {tab === "readings" && <Assignments p={c} canSend={false} />}
    {tab === "questions" && <Questions p={c} canAnswer={false} />}
    {tab === "chats" && <Chats p={c} hiddenNote={teenBand(c.age) ? "Their chats are private unless they turn on sharing. Teens choose whether to share chats; you can still see how they're doing." : "No saved conversations yet."} />}
    {tab === "context" && <AddPhysician patientId={c.id} forChild={c.username ?? "your child"} onDone={onChange} />}
    {tab === "context" && <ContextEditor patientId={c.id} kind="parent" mine={c.context.find(x => x.author_id === me)} others={c.context.filter(x => x.author_id !== me)} onSaved={onChange} />}
  </div>);
}

function CreateChild({ onDone }: { onDone: () => void }) {
  const [u, setU] = useState(""); const [pw, setPw] = useState(""); const [age, setAge] = useState("6-8"); const [msg, setMsg] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const go = async () => { setBusy(true); setMsg(null); const { data, error } = await supabase()!.rpc("create_child_account", { p_username: u.trim().toLowerCase(), p_password: pw, p_age: age }); setBusy(false);
    if (error) { setMsg(error.message); return; } setMsg(`Created ${u}. Their ID is ${formatId((data as { public_id: string }).public_id)}. They sign in with this username and password.`); setU(""); setPw(""); onDone(); };
  return (<div><h3><Plus size={16} /> Create an account for your child</h3><p className="muted">It is connected to you straight away. When they first sign in they&apos;re told that you can see their chats (under 13) or their progress (13+).</p>
    <div className="kidrow"><input type="text" aria-label="Child's username" placeholder="username" value={u} onChange={e => setU(e.target.value.toLowerCase())} /><input type="password" aria-label="Child's password" placeholder="password (8+)" value={pw} onChange={e => setPw(e.target.value)} />
      <select aria-label="Age" value={age} onChange={e => setAge(e.target.value)}>{LEVELS.map(a => <option key={a} value={a}>Ages {a}</option>)}</select><button className="btn" disabled={busy || !usernameOk(u) || pw.length < 8} onClick={go}>Create</button></div>{msg && <p role="status">{msg}</p>}</div>);
}

export default function ParentPage() {
  const { user, configured, ready } = useSync(); const acct = useAccount(); const sb = supabase();
  const [kids, setKids] = useState<Patient[] | null>(null); const [docs, setDocs] = useState<Record<string, string[]>>({}); const [tick, setTick] = useState(0);
  const [code, setCode] = useState(""); const [msg, setMsg] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    if (!sb || !user) return;
    const { data: links } = await sb.from("family_links").select("child_id").eq("parent_id", user.id);
    const ids = ((links ?? []) as { child_id: string }[]).map(l => l.child_id); const pts = await loadPatients(ids); setKids(pts);
    const { data: pl } = ids.length ? await sb.from("physician_links").select("physician_id,patient_id").in("patient_id", ids) : { data: [] };
    const pids = [...new Set(((pl ?? []) as { physician_id: string }[]).map(x => x.physician_id))]; const { data: names } = pids.length ? await sb.from("profiles").select("user_id,username").in("user_id", pids) : { data: [] };
    const nm = (id: string) => ((names ?? []) as { user_id: string; username: string | null }[]).find(x => x.user_id === id)?.username ?? "physician";
    setDocs(Object.fromEntries(ids.map(id => [id, ((pl ?? []) as { physician_id: string; patient_id: string }[]).filter(x => x.patient_id === id).map(x => nm(x.physician_id))])));
  }, [sb, user]);
  useEffect(() => { load(); }, [load, tick]);
  const redeem = async () => {
    if (!sb) return; setBusy(true); setMsg(null);
    const { data, error } = await sb.rpc("redeem_pair_code", { p_code: code.replace(/\D/g, "") });
    setBusy(false); if (error) { setMsg(/too many/i.test(error.message) ? "Too many tries. Please wait an hour and ask for a new code." : "Something went wrong. Please try again."); return; }
    if (!data) { setMsg("That code didn't work. Codes work once and expire after 15 minutes, so ask for a new one."); return; }
    setCode(""); setMsg("Paired."); refreshAccount(); setTick(t => t + 1);
  };
  if (!ready) return null;
  const isParent = acct.accountType === "parent" || acct.mode === "parent";
  return (<><div className="eyebrow">Family</div><h1>Parent dashboard</h1>
    <p>See how your child is doing and improving, what they&apos;ve learned, and anything their doctor sent. Under 13, you can also read their chats. Teens 13 and older decide whether to share their chats, following standard adolescent-confidentiality practice.</p>
    {!configured ? <div className="callout">Accounts are not set up on this copy of the app.</div> : !user ? <div className="callout">Create or sign in to a parent account on the <Link href="/account?new=1">Account page</Link>.</div> : <>
      <PendingLinks />
      {kids === null ? <p className="muted">Loading…</p> : kids.length === 0 ? <div className="card"><p>No children connected yet. Add them below.</p></div> : kids.map(c => <ChildCard key={c.id} c={c} me={user.id} docs={docs[c.id] ?? []} onChange={() => setTick(t => t + 1)} />)}
      <div className="card"><h2>Add a child</h2>
        {isParent && <><AddById kind="parent" onDone={() => setTick(t => t + 1)} /><Outgoing refresh={tick} /><hr /><CreateChild onDone={() => setTick(t => t + 1)} /><hr /></>}
        <details><summary><b>Or use a 6-digit pairing code</b></summary><p className="muted">On your child&apos;s account, open Account and tap “Get a pairing code”.</p>
          <div className="row"><input type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={7} value={code} onChange={e => setCode(e.target.value)} placeholder="123 456" aria-label="Pairing code" style={{ maxWidth: 180, fontSize: "1.25rem", letterSpacing: ".12em" }} />
            <button className="btn" onClick={redeem} disabled={busy || code.replace(/\D/g, "").length !== 6}><Link2 size={15} />Pair</button></div>{msg && <p className="muted" role="status">{msg}</p>}</details></div>
      <div className="card"><h2>Your own questions</h2><p>Ask questions written for parents and caregivers: clear, sourced information without quizzes. <Link href="/chat">Open chat</Link></p></div></>}
  </>);
}
