"use client";
// Research simulation: set up a test profile (any age or account type, concerns, notes, care-team context), chat as that
// person, and see every research report for each answer. Nothing is saved to any account or shared with research data:
// requests carry no conversation id, so the server does not store them.
import { useState } from "react";
import { FlaskConical, RotateCcw, Send } from "lucide-react";
import { DEFAULT_PROFILE, type Profile, type Reply } from "@/lib/engine";
import { DEFAULT_MEMORY, type Memory } from "@/lib/memory";
import { LEVELS } from "@/lib/content";
import MessageReport from "@/components/MessageReport";
import Md from "@/components/Md";
import { AnswerDiagram, Citations, TeachBack } from "@/components/AnswerExtras";

type Turn = { q: string; r: Reply };
const ROLES: [Profile["role"], string][] = [["child", "Child or teen patient"], ["together", "Child with caregiver"], ["adult", "Adult patient"], ["caregiver", "Parent (informational)"], ["physician", "Physician (information retrieval)"]];
const PRESETS: { name: string; p: Partial<Profile>; care?: string }[] = [
  { name: "Anxious 6-year-old before an MRI", p: { role: "child", age: "6-8", concerns: ["I'm worried about pain or discomfort", "I don't know what will happen"], notes: "Scared of loud noises.", stage: "imaging", procedures: ["mri"] } },
  { name: "Teen who wants detail", p: { role: "child", age: "16-18", detail: "detailed", format: ["steps"], stage: "pre_procedure", procedures: ["biopsy"] }, care: "Bone biopsy planned next week under general anesthesia." },
  { name: "Adult, newly diagnosed, overwhelmed", p: { role: "adult", age: "16-18", concerns: ["I don't know what will happen", "I'm confused about medical words"], stage: "newly_diagnosed" } },
  { name: "Parent of a 4-year-old", p: { role: "caregiver", age: "3-5" } },
];

export default function Simulate() {
  const [p, setP] = useState<Profile>({ ...DEFAULT_PROFILE, updatedAt: new Date().toISOString() }); const [care, setCare] = useState(""); const [mode, setMode] = useState<"adaptive" | "baseline" | "age">("adaptive");
  const [turns, setTurns] = useState<Turn[]>([]); const [memory, setMemory] = useState<Memory>(DEFAULT_MEMORY); const [q, setQ] = useState(""); const [busy, setBusy] = useState(false); const [sel, setSel] = useState(0); const [err, setErr] = useState<string | null>(null);
  const reset = () => { setTurns([]); setMemory(DEFAULT_MEMORY); setSel(0); };
  const ask = async (text = q) => { if (!text.trim() || busy) return; setBusy(true); setErr(null);
    try { const r = await fetch("/api/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ question: text, profile: p, memory, mode, lastTopic: [...turns].reverse().find(t => t.r.topicId)?.r.topicId ?? null, history: turns.slice(-4).flatMap(t => [{ role: "user", text: t.q }, { role: "bot", text: t.r.text }]), careContext: care.trim() ? [{ kind: "physician", body: care.trim() }] : [] }) });
      if (!r.ok) throw new Error(r.status === 429 ? "Rate limited, wait a moment." : `HTTP ${r.status}`); const reply = (await r.json()) as Reply;
      setTurns(t => { setSel(t.length); return [...t, { q: text, r: reply }]; }); setMemory(reply.memory); setQ(""); } catch (e) { setErr(e instanceof Error ? e.message : "Failed"); }
    setBusy(false); };
  const cur = turns[sel];
  return (<><div className="eyebrow"><FlaskConical size={13} /> Research team</div><h1>Simulate a patient</h1>
    <p className="muted">Try the system as any kind of user and inspect how it adapts. Nothing here is saved to an account or counted in research data.</p>
    <div className="card"><h2>Test profile</h2><div className="chips">{PRESETS.map(x => <button key={x.name} className="chip" onClick={() => { setP({ ...DEFAULT_PROFILE, ...x.p, updatedAt: new Date().toISOString() }); setCare(x.care ?? ""); reset(); }}>{x.name}</button>)}</div>
      <div className="grid2"><div><label>Who</label><select value={p.role} onChange={e => setP({ ...p, role: e.target.value as Profile["role"] })}>{ROLES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
        <div><label>Age band</label><select value={p.age} onChange={e => setP({ ...p, age: e.target.value as Profile["age"] })}>{LEVELS.map(a => <option key={a} value={a}>{a}</option>)}</select></div>
        <div><label>Detail</label><select value={p.detail} onChange={e => setP({ ...p, detail: e.target.value as Profile["detail"] })}><option value="short">Short</option><option value="balanced">Balanced</option><option value="detailed">Detailed</option></select></div>
        <div><label>Condition (evaluation arm)</label><select value={mode} onChange={e => setMode(e.target.value as typeof mode)}><option value="adaptive">Full adaptive system</option><option value="age">Age profile only</option><option value="baseline">Non-adaptive baseline</option></select></div></div>
      <label htmlFor="snotes">Notes the user wrote about themselves</label><textarea id="snotes" rows={2} value={p.notes} onChange={e => setP({ ...p, notes: e.target.value })} />
      <label htmlFor="scare">Physician context on their profile</label><textarea id="scare" rows={2} value={care} onChange={e => setCare(e.target.value)} placeholder="e.g. Bone marrow biopsy Friday; prefers simple words" />
      <div className="row"><button className="btn alt sm" onClick={reset}><RotateCcw size={14} />Reset conversation and memory</button></div></div>
    <div className="simgrid"><div className="card"><h2>Conversation</h2>
      {turns.map((t, i) => <div key={i} className={"simturn" + (i === sel ? " on" : "")} onClick={() => setSel(i)}><p className="q"><b>User:</b> {t.q}</p><div className="a"><Md text={t.r.text} /></div>
        {i === sel && <><TeachBack reply={t.r} done={undefined} onAnswer={() => {}} /><AnswerDiagram reply={t.r} age={p.age} role={p.role} /><Citations reply={t.r} /></>}</div>)}
      <form className="row" onSubmit={e => { e.preventDefault(); ask(); }}><input type="text" value={q} onChange={e => setQ(e.target.value)} placeholder="Ask as this user…" aria-label="Question" /><button className="btn" disabled={busy || !q.trim()}><Send size={14} />{busy ? "Answering…" : "Ask"}</button></form>
      <div className="chips">{["What is an MRI?", "I don't get it", "I'm scared", "Can you explain it more simply?", "What does biopsy mean?"].map(s => <button key={s} className="chip" onClick={() => ask(s)} disabled={busy}>{s}</button>)}</div>
      {err && <p className="banner">{err}</p>}</div>
      <div className="card"><h2>Research report</h2>{!cur ? <p className="muted">Ask something to see the message report, adaptation trace and measurements.</p> : <>
        <MessageReport reply={cur.r} profile={p} question={cur.q} />
        <h3>Algorithm trace</h3><ol className="trace">{cur.r.trace?.map(t => <li key={t.n} className={t.status}><b>{t.n}. {t.name}</b>{t.component && <em>{t.component}</em>}<span>{t.result}</span></li>)}</ol></>}</div></div></>);
}
