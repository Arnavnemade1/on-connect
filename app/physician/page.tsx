"use client";
// Physician home: linked patients (children and adults) with the signals worth a look, bulk add by ID, and bulk readings.
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, CircleHelp, Clock, Send, Users } from "lucide-react";
import { supabase } from "@/lib/supabase/client";
import { useAccount } from "@/lib/account";
import { AddById, Outgoing, PendingLinks } from "@/components/Links";
import { flags, loadPatients, summarize, type Patient } from "@/lib/patients";
import { formatId } from "@/lib/roles";
import { TOPICS } from "@/lib/content";

const ago = (t: string | null) => { if (!t) return "never"; const d = (Date.now() - +new Date(t)) / 864e5; return d < 1 ? "today" : d < 2 ? "yesterday" : `${Math.round(d)} days ago`; };
export default function PhysicianHome() {
  const acct = useAccount(); const [pts, setPts] = useState<Patient[] | null>(null); const [tick, setTick] = useState(0); const [sel, setSel] = useState<string[]>([]); const [filter, setFilter] = useState("");
  const [bulk, setBulk] = useState({ title: "", body: "", topic: "" }); const [msg, setMsg] = useState<string | null>(null);
  const load = useCallback(async () => { const sb = supabase(); if (!sb || !acct.user) return; const { data } = await sb.from("physician_links").select("patient_id").eq("physician_id", acct.user.id); setPts(await loadPatients(((data ?? []) as { patient_id: string }[]).map(x => x.patient_id))); }, [acct.user]);
  useEffect(() => { if (acct.physician) load(); }, [acct.physician, load, tick]);
  const rows = useMemo(() => (pts ?? []).map(p => { const s = summarize(p); return { p, s, f: flags(p, s) }; }).sort((a, b) => b.f.filter(x => x.level === "high").length - a.f.filter(x => x.level === "high").length || b.f.length - a.f.length), [pts]);
  if (!acct.loaded) return null;
  if (!acct.signedIn) return <><h1>Physician sign-in</h1><p><Link href="/account">Sign in or create a physician account</Link>.</p></>;
  if (!acct.physician) return <><div className="eyebrow">Physician</div><h1>Setting up your physician account</h1><div className="callout"><Clock size={15} /> Your account is being set up. Sign out and back in to load the physician tools.</div><p><Link href="/chat">Open the information chat</Link></p></>;
  const shown = rows.filter(r => !filter || (r.p.username ?? "").includes(filter.toLowerCase()) || (r.p.publicId ?? "").includes(filter.replace(/\D/g, "")));
  const openQs = rows.reduce((n, r) => n + r.p.questions.filter(q => !q.answer).length, 0);
  const sendBulk = async () => { const sb = supabase(); if (!sb || !acct.user || !sel.length || !bulk.title.trim() || !bulk.body.trim()) return; const words = bulk.body.trim().split(/\s+/).length;
    const { error } = await sb.from("assignments").insert(sel.map(id => ({ patient_id: id, author_id: acct.user!.id, title: bulk.title.trim(), body: bulk.body.trim(), topic_id: bulk.topic || null, words })));
    setMsg(error ? error.message : `Sent to ${sel.length} patient${sel.length > 1 ? "s" : ""}.`); if (!error) { setBulk({ title: "", body: "", topic: "" }); setSel([]); setTick(t => t + 1); } };
  return (<><div className="eyebrow">Physician</div><h1>My patients</h1>
    <p className="muted">Your physician ID is <b>{formatId(acct.publicId)}</b>. Patients can enter it to ask you to connect; you accept below.</p>
    <PendingLinks key={tick} />
    <div className="kpi"><div><b>{rows.length}</b><span>Patients</span></div><div><b>{rows.filter(r => r.f.some(f => f.level === "high")).length}</b><span>Need attention</span></div><div><b>{openQs}</b><span>Unanswered questions</span></div><div><b>{rows.reduce((n, r) => n + r.p.assignments.filter(a => a.status === "skimmed").length, 0)}</b><span>Readings skimmed</span></div></div>
    {openQs > 0 && <p><Link href="/physician/questions"><CircleHelp size={14} /> Answer {openQs} question{openQs > 1 ? "s" : ""}</Link></p>}
    <div className="card"><h2>Add patients</h2><AddById kind="physician" onDone={() => setTick(t => t + 1)} /><Outgoing refresh={tick} /></div>
    <div className="card"><div className="row" style={{ marginTop: 0, justifyContent: "space-between" }}><h2 style={{ margin: 0 }}><Users size={18} /> Patients</h2><input type="search" placeholder="Filter by username or ID" value={filter} onChange={e => setFilter(e.target.value)} style={{ maxWidth: 240 }} /></div>
      {pts === null ? <p className="muted">Loading…</p> : !rows.length ? <p className="muted">No patients yet. Add them by ID above; each patient (or their parent) accepts the request.</p> :
      <div className="wrap"><table className="ptable"><thead><tr><th><input type="checkbox" aria-label="Select all" checked={sel.length === shown.length && shown.length > 0} onChange={e => setSel(e.target.checked ? shown.map(r => r.p.id) : [])} /></th><th>Patient</th><th>Age</th><th>Last active</th><th>Worry</th><th>Confusion</th><th>Checks right</th><th>Remembered</th><th>Signals</th></tr></thead>
        <tbody>{shown.map(({ p, s, f }) => <tr key={p.id}><td><input type="checkbox" aria-label={`Select ${p.username}`} checked={sel.includes(p.id)} onChange={e => setSel(x => e.target.checked ? [...x, p.id] : x.filter(y => y !== p.id))} /></td>
          <td><Link href={`/physician/${p.id}`}><b>{p.username ?? "patient"}</b></Link><div className="muted">ID {formatId(p.publicId)}</div></td><td>{p.type === "adult" ? "Adult" : p.age ?? "–"}</td><td>{ago(s.lastActive)}</td>
          <td>{s.latest("worry") ?? "–"}</td><td>{s.latest("confusion") ?? "–"}</td><td>{s.x.accuracy.pct == null ? "–" : `${s.x.accuracy.pct}%`}</td><td>{s.x.retention.pct == null ? "–" : `${s.x.retention.pct}%`}</td>
          <td>{f.length ? <ul className="plain flags">{f.slice(0, 3).map(x => <li key={x.text} className={x.level}>{x.level === "high" && <AlertTriangle size={12} />}{x.text}</li>)}</ul> : <span className="muted">none</span>}</td></tr>)}</tbody></table></div>}</div>
    {sel.length > 0 && <div className="card"><h2><Send size={17} /> Send a reading to {sel.length} selected patient{sel.length > 1 ? "s" : ""}</h2>
      <label htmlFor="bt">Title</label><input id="bt" type="text" maxLength={120} value={bulk.title} onChange={e => setBulk({ ...bulk, title: e.target.value })} />
      <label htmlFor="btopic">Link to an explainer (optional)</label><select id="btopic" value={bulk.topic} onChange={e => setBulk({ ...bulk, topic: e.target.value })}><option value="">None</option>{TOPICS.map(t => <option key={t.id} value={t.id}>{t.title}</option>)}</select>
      <label htmlFor="bb">Text</label><textarea id="bb" className="big" maxLength={6000} value={bulk.body} onChange={e => setBulk({ ...bulk, body: e.target.value })} placeholder="What you want them to read before the visit…" />
      <div className="row"><button className="btn" onClick={sendBulk} disabled={!bulk.title.trim() || !bulk.body.trim()}>Send to dashboards</button></div>{msg && <p role="status">{msg}</p>}
      <p className="muted">For age-specific wording, open a patient and use “Draft a reading”. You will see whether each patient opened, read or skimmed it.</p></div>}
  </>);
}
