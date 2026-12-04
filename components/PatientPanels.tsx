"use client";
// Panels for looking after one patient, shared by the physician and parent views.
import { useEffect, useState } from "react";
import { DictateButton } from "@/components/Voice";
import { BookOpenCheck, Check, CheckCheck, Lock, MessageSquare, Save, Sparkles, Wand2 } from "lucide-react";
import { supabase } from "@/lib/supabase/client";
import { normValue, MEASURES } from "@/lib/quant";
import { Dumbbells, TrendChart } from "@/components/charts";
import Md from "@/components/Md";
import { TOPICS } from "@/lib/content";
import { expectedSeconds, READ_LABEL } from "@/lib/roles";
import type { Patient, PatientCtx } from "@/lib/patients";
import type { summarize } from "@/lib/patients";

type Sum = ReturnType<typeof summarize>;
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

export function Progress({ s }: { s: Sum }) {
  const latest = [...s.sessions].filter(x => MEASURES.some(m => x.self[m.id].n)).sort((a, b) => (b.start ?? "").localeCompare(a.start ?? ""))[0];
  return (<div className="card"><h2>Progress</h2>
    <div className="nums"><div><b>{s.x.sessions}</b><span>Conversations</span></div><div><b>{s.questionsAsked}</b><span>Questions asked</span></div><div><b>{s.x.accuracy.pct == null ? "n/a" : `${s.x.accuracy.pct}%`}</b><span>Quick checks right ({s.x.accuracy.k}/{s.x.accuracy.n})</span></div>
      <div><b>{s.x.retention.pct == null ? "n/a" : `${s.x.retention.pct}%`}</b><span>Remembered later ({s.x.retention.k}/{s.x.retention.n})</span></div><div><b>{s.x.turnsToUnderstand.mean ?? "n/a"}</b><span>Answers until it clicked</span></div><div><b>{s.checkins.length}</b><span>Check-ins</span></div></div>
    <div className="qgrid">{latest ? <div><h3>Latest conversation: start to end</h3><Dumbbells rows={MEASURES.map(m => ({ id: m.id, label: m.label, first: latest.self[m.id].first, last: latest.self[m.id].last, better: m.better }))} /></div> : <p className="muted">No check-ins yet.</p>}
      {s.x.sessions > 1 && <div><h3>Across conversations</h3><TrendChart xLabel="conversation" series={MEASURES.map(m => ({ id: m.id, label: m.label, points: s.x.change[m.id].bySession }))} /></div>}</div></div>);
}

export function Learned({ s }: { s: Sum }) {
  return (<div className="card"><h2>What they&apos;ve been learning</h2>
    {s.topics.length ? <div className="chips">{s.topics.map(t => <span key={t.id} className="chip">{t.title} <span className="muted">×{t.n}</span></span>)}</div> : <p className="muted">No topics yet.</p>}
    {s.missed.length > 0 && <><h3>Quick checks they missed</h3><div className="chips">{s.missed.map(t => <span key={t.id} className="chip warn">{t.title} <span className="muted">×{t.n}</span></span>)}</div></>}
    <p className="muted">{s.confusionMsgs} message{s.confusionMsgs === 1 ? "" : "s"} saying they were confused or asking for simpler words.</p></div>);
}

export function ContextEditor({ patientId, kind, mine, others, onSaved }: { patientId: string; kind: "physician" | "parent"; mine: PatientCtx | undefined; others: PatientCtx[]; onSaved?: () => void }) {
  const [dx, setDx] = useState(mine?.diagnosis ?? ""); const [body, setBody] = useState(mine?.body ?? ""); const [culture, setCulture] = useState(mine?.culture ?? ""); const [msg, setMsg] = useState<string | null>(null);
  const add = (set: (f: (v: string) => string) => void) => (t: string) => set(v => (v.trim() ? v.trimEnd() + " " : "") + t);
  const save = async () => { const sb = supabase(); const { data } = await sb!.auth.getUser(); if (!data.user) return;
    const { error } = await sb!.from("patient_context").upsert({ patient_id: patientId, author_id: data.user.id, kind, diagnosis: dx.trim() || null, body: body.trim(), culture: culture.trim() || null, updated_at: new Date().toISOString() }, { onConflict: "patient_id,author_id" });
    setMsg(error ? error.message : "Saved. The patient can read it, and their answers now use it."); onSaved?.(); };
  return (<div className="card"><h2>{kind === "physician" ? "Physician context" : "Parent context"}</h2>
    <p className="muted">Shown on the patient&apos;s profile, where they can read but not edit it. The chat uses it so explanations fit their situation. Don&apos;t include names, dates of birth or record numbers.</p>
    {others.map(o => <div key={o.author_id} className="ctxother"><b>{o.kind === "physician" ? "Physician" : "Parent"}</b>{o.diagnosis && <span> · {o.diagnosis}</span>}<p>{o.body}</p>{o.culture && <p className="muted"><b>Culture and background:</b> {o.culture}</p>}</div>)}
    {kind === "physician" && <><label htmlFor="dx">Diagnosis or procedure context</label><input id="dx" type="text" maxLength={300} value={dx} onChange={e => setDx(e.target.value)} placeholder="e.g. ALL, induction phase; LP with IT chemo planned Tuesday" /></>}
    <div className="lblrow"><label htmlFor={"cb-" + kind}>{kind === "physician" ? "Notes for explanations" : "What would help explanations for your child"}</label><DictateButton onText={add(setBody)} /></div>
    <textarea id={"cb-" + kind} className="big" maxLength={4000} value={body} onChange={e => setBody(e.target.value)} placeholder={kind === "physician" ? "What they've been told, what to emphasize, words to avoid, upcoming procedures…" : "How they like things explained, what worries them, what they've been told…"} />
    <div className="lblrow"><label htmlFor={"cu-" + kind}>Culture and background <span className="muted">(optional)</span></label><DictateButton onText={add(setCulture)} /></div>
    <textarea id={"cu-" + kind} rows={3} maxLength={1500} value={culture} onChange={e => setCulture(e.target.value)} placeholder={kind === "parent" ? "Anything about your family's culture, faith, language or traditions that should shape how things are explained: for example food or fasting practices, who makes decisions, words or topics to handle gently." : "Cultural, faith or language considerations relevant to explanations."} />
    <p className="muted">Onconnect only brings this up when it actually matters for an explanation, never just to mention it.</p>
    <div className="row"><button className="btn" onClick={save}><Save size={15} />Save</button>{msg && <span className="muted" role="status">{msg}</span>}</div></div>);
}

/** Private notes: only the physician who writes them can read them. Not shown to the patient, parents, the chat or research. */
export function PrivateNotes({ patientId }: { patientId: string }) {
  const [body, setBody] = useState(""); const [at, setAt] = useState<string | null>(null); const [msg, setMsg] = useState<string | null>(null); const [loaded, setLoaded] = useState(false);
  useEffect(() => { const sb = supabase(); if (!sb) return; sb.from("physician_notes").select("body,updated_at").eq("patient_id", patientId).maybeSingle().then(({ data }) => { if (data) { setBody(data.body); setAt(data.updated_at); } setLoaded(true); }); }, [patientId]);
  const save = async () => { const sb = supabase(); if (!sb) return; const now = new Date().toISOString();
    const { error } = await sb.from("physician_notes").upsert({ patient_id: patientId, body: body.trim(), updated_at: now }, { onConflict: "physician_id,patient_id" });
    setMsg(error ? error.message : "Saved privately."); if (!error) setAt(now); };
  return (<div className="card privnotes"><h2><Lock size={17} /> Private notes</h2><p className="muted">Only you can see these. They are never shown to the patient or parents, never used by the chat, and never included in research data.</p>
    <div className="lblrow"><label htmlFor={"pn-" + patientId}>Your notes</label><DictateButton onText={t => setBody(v => (v.trim() ? v.trimEnd() + " " : "") + t)} /></div>
    <textarea id={"pn-" + patientId} className="big" maxLength={8000} value={body} onChange={e => setBody(e.target.value)} disabled={!loaded} placeholder="Observations, follow-ups, things to remember for the next visit…" />
    <div className="row"><button className="btn" onClick={save} disabled={!loaded}><Save size={15} />Save notes</button>{at && <span className="muted">Last saved {new Date(at).toLocaleString()}</span>}{msg && <span className="muted" role="status">{msg}</span>}</div></div>);
}

export function Assignments({ p, canSend, onSent }: { p: Patient; canSend: boolean; onSent?: () => void }) {
  const [title, setTitle] = useState(""); const [body, setBody] = useState(""); const [topic, setTopic] = useState(""); const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<string | null>(null);
  const age = p.type === "adult" ? "adult" : (p.age as never);
  const draft = async () => { setBusy(true); setMsg(null);
    const r = await fetch("/api/physician", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ask: "assignment", patientId: p.id, age: p.age, type: p.type, topicId: topic || null, stats: {}, questions: p.msgs.filter(m => m.role === "user").map(m => m.content), context: p.context.map(c => `${c.diagnosis ?? ""} ${c.body}`).join(" ") }) });
    const j = await r.json().catch(() => ({})); setBusy(false); if (j.title) { setTitle(j.title); setBody(j.body); setMsg("Draft ready. Review and edit before sending."); } else setMsg(j.error ?? "Couldn't draft."); };
  const send = async () => { const sb = supabase(); const { data } = await sb!.auth.getUser(); if (!data.user) return;
    const { error } = await sb!.from("assignments").insert({ patient_id: p.id, author_id: data.user.id, title: title.trim(), body: body.trim(), topic_id: topic || null, words: body.trim().split(/\s+/).length });
    setMsg(error ? error.message : "Sent to their dashboard."); if (!error) { setTitle(""); setBody(""); onSent?.(); } };
  return (<div className="card"><h2><BookOpenCheck size={18} /> Readings on their dashboard</h2>
    {p.assignments.length ? <div className="wrap"><table><thead><tr><th>Reading</th><th>Sent</th><th>Status</th><th>Time reading</th><th>Scrolled</th><th>Said</th></tr></thead><tbody>
      {p.assignments.map(a => <tr key={a.id}><td>{a.title}</td><td>{new Date(a.created_at).toLocaleDateString()}</td><td><span className={"stbadge st-" + (a.status === "new" ? "new" : a.status === "opened" ? "open" : a.status === "skimmed" ? "skim" : "read")}>{READ_LABEL[a.status]}</span></td>
        <td>{a.active_seconds ? `${mmss(a.active_seconds)} of ~${mmss(expectedSeconds(a.words, age))}` : "–"}</td><td>{a.scroll_pct ? `${a.scroll_pct}%` : "–"}</td><td>{a.understood == null ? "–" : a.understood ? "Understands" : "Has questions"}</td></tr>)}</tbody></table></div> : <p className="muted">Nothing sent yet.</p>}
    <p className="muted">Reading time counts only while the page is visible and they are active. “Skimmed” means they reached the end in under 40% of the typical reading time for their age; listening to it read aloud counts as reading.</p>
    {canSend && <><h3>Send a reading</h3>
      <label htmlFor="at">Title</label><input id="at" type="text" maxLength={120} value={title} onChange={e => setTitle(e.target.value)} />
      <label htmlFor="atp">Topic (optional; links the explainer and helps the draft)</label><select id="atp" value={topic} onChange={e => setTopic(e.target.value)}><option value="">None</option>{TOPICS.map(t => <option key={t.id} value={t.id}>{t.title}</option>)}</select>
      <label htmlFor="ab">Text</label><textarea id="ab" className="big" maxLength={6000} value={body} onChange={e => setBody(e.target.value)} />
      <div className="row"><button className="btn alt" onClick={draft} disabled={busy}><Wand2 size={15} />{busy ? "Drafting…" : `Draft one for ${p.type === "adult" ? "an adult" : `ages ${p.age ?? "?"}`}`}</button><button className="btn" onClick={send} disabled={!title.trim() || !body.trim()}>Send to their dashboard</button></div>
      {msg && <p className="muted" role="status">{msg}</p>}</>}</div>);
}

export function Questions({ p, canAnswer, onAnswered }: { p: Patient; canAnswer: boolean; onAnswered?: () => void }) {
  const [txt, setTxt] = useState<Record<string, string>>({}); const [err, setErr] = useState<string | null>(null);
  const answer = async (id: string) => { const { error } = await supabase()!.rpc("answer_care_question", { p_id: id, p_answer: (txt[id] ?? "").trim() }); if (error) setErr(error.message); else onAnswered?.(); };
  const resolve = async (id: string) => { const { error } = await supabase()!.rpc("resolve_care_question", { p_id: id }); if (error) setErr(error.message); else onAnswered?.(); };
  return (<div className="card"><h2>Questions from {p.username ?? "the patient"}</h2>
    {!p.questions.length ? <p className="muted">No questions yet.</p> : p.questions.map(q => <div key={q.id} className="qa"><p className="q">{q.question} <span className="muted">· {new Date(q.created_at).toLocaleDateString()}</span></p>
      {q.answer ? <p className="a"><Check size={14} /> {q.answer}</p> : canAnswer ? <><textarea rows={2} value={txt[q.id] ?? ""} onChange={e => setTxt(t => ({ ...t, [q.id]: e.target.value }))} placeholder="Your answer (shows on their dashboard)" aria-label="Answer" />
        <div className="row"><button className="btn sm" disabled={!(txt[q.id] ?? "").trim()} onClick={() => answer(q.id)}>Send answer</button>
          <button className="btn alt sm" onClick={() => resolve(q.id)} title="For questions you talked about in person. The patient and parent see “Marked as resolved” with today's date."><CheckCheck size={13} />Mark as resolved</button></div></> : <p className="muted">Waiting for the physician.</p>}</div>)}
    {err && <p className="banner">{err}</p>}</div>);
}

export function Chats({ p, hiddenNote }: { p: Patient; hiddenNote: string }) {
  const [open, setOpen] = useState<string | null>(null);
  return (<div className="card"><h2>Conversations</h2>{p.convs.length ? <ul className="plain pconvs">{[...p.convs].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 15).map(cv => <li key={cv.id}>
    <button className="linkbtn" onClick={() => setOpen(o => (o === cv.id ? null : cv.id))}><MessageSquare size={14} />{cv.title || "Conversation"} <span className="muted">{new Date(cv.created_at).toLocaleDateString()}</span></button>
    {open === cv.id && <div className="pmsgs">{p.msgs.filter(m => m.conversation_id === cv.id).map(m => <div key={m.id} className={m.role}><b>{m.role === "user" ? (p.type === "adult" ? "Patient" : "Your child") : "Answer"}</b>{m.role === "user" ? <p>{m.content}</p> : <Md text={m.content} />}</div>)}</div>}</li>)}</ul> : <p className="muted">{hiddenNote}</p>}</div>);
}

/** The assistant review reads the patient's whole record that this physician may see: every conversation's report
 *  (start-to-finish change, accuracy, confusion), the check-in trajectory over time, quick checks and memory checks by
 *  topic, what each answer adapted to (signals, emotions noticed, reading level), questions sent to the care team, readings
 *  and whether they were read, and the context already on the profile. */
export function AiReview({ p, s }: { p: Patient; s: Sum }) {
  type Out = { summary: string; progress?: string; understanding?: { solid?: string[]; shaky?: string[] }; feelings?: string; needs?: string[]; concerns?: string[]; talkingPoints?: string[]; suggestedContext?: string; suggestedReadings?: { title: string; why: string; topicId: string | null }[] };
  const [out, setOut] = useState<Out | null>(null); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const run = async () => { setBusy(true); setErr(null);
    const r1 = (n: number | null | undefined) => (n == null ? null : Math.round(n * 10) / 10);
    const sessions = [...s.sessions].sort((a, b) => String(a.start).localeCompare(String(b.start))).slice(-20).map(x => ({ date: String(x.start ?? "").slice(0, 10), minutes: x.minutes, questions: x.questions, checkAccuracyPct: x.checkAccuracy, confusionPer10: r1(x.confusionPer10), clarifications: x.clarifications, retentionPct: x.retentionRate,
      selfReport: Object.fromEntries(MEASURES.map(m => [m.id, { start: x.self[m.id].first, end: x.self[m.id].last, change: x.self[m.id].change }])) }));
    const trajectory = [...s.checkins].sort((a, b) => a.ts.localeCompare(b.ts)).slice(-40).map(c => ({ date: c.ts.slice(0, 10), phase: c.phase, ...Object.fromEntries(MEASURES.map(m => [m.id, normValue(c, m.id)])) }));
    const byTopic: Record<string, { right: number; wrong: number }> = {}; for (const c of p.checks) { const t = byTopic[c.topic] ??= { right: 0, wrong: 0 }; if (c.correct) t.right++; else t.wrong++; }
    const memory = p.retention.filter(r => r.correct != null).map(r => ({ topic: r.topic, remembered: r.correct, afterMinutes: r.gap_minutes }));
    const adapted = p.msgs.filter(m => m.role === "assistant" && m.report).slice(-30).map(m => { const r = m.report as { topic?: string; signals?: { type?: string }[]; psych?: { type?: string; expressed?: boolean }; plan?: { level?: string }; adaptations?: string[] };
      return { date: m.created_at.slice(0, 10), topic: r.topic ?? null, signals: (r.signals ?? []).map(x => x.type).filter(Boolean), feeling: r.psych?.expressed ? r.psych.type : null, level: r.plan?.level ?? null }; });
    const record = { sessionsTotal: s.x.sessions, questionsAsked: s.questionsAsked, overall: { checkAccuracyPct: s.x.accuracy.pct, retentionPct: s.x.retention.pct, turnsToUnderstand: s.x.turnsToUnderstand.mean, latest: Object.fromEntries(MEASURES.map(m => [m.id, s.latest(m.id)])), meanChangeWithinConversation: Object.fromEntries(MEASURES.map(m => [m.id, s.x.change[m.id].mean])) },
      sessions, checkinTrajectory: trajectory, quickChecksByTopic: byTopic, memoryChecks: memory, topicsAsked: s.topics.slice(0, 10).map(t => `${t.title} (${t.n})`), confusionMessages: s.confusionMsgs, answerAdaptations: adapted,
      careTeamQuestions: p.questions.map(q => ({ question: q.question, date: q.created_at.slice(0, 10), status: q.answer ? "answered" : "waiting" })),
      readings: p.assignments.map(a => ({ title: a.title, status: a.status, secondsSpent: a.active_seconds, expectedSeconds: expectedSeconds(a.words, (p.type === "adult" ? "adult" : p.age) as Parameters<typeof expectedSeconds>[1]), scrolledPct: a.scroll_pct, understood: a.understood })) };
    const r = await fetch("/api/physician", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ patientId: p.id, age: p.age, type: p.type, stats: record, questions: p.msgs.filter(m => m.role === "user").map(m => m.content), context: p.context.map(c => `${c.kind === "parent" ? "Parent" : "Physician"}: ${c.diagnosis ?? ""} ${c.body}`).join(" | ") }) });
    const j = await r.json().catch(() => ({})); setBusy(false); if (j.summary) setOut(j); else setErr(j.error ?? "Couldn't summarize."); };
  const list = (t: string, xs?: string[]) => (xs?.length ? <><h3>{t}</h3><ul>{xs.map(c => <li key={c}>{c}</li>)}</ul></> : null);
  return (<div className="card aireview"><h2><Sparkles size={18} /> Assistant review</h2><p className="muted">A draft from the AI model, based on this patient&apos;s full record that you can see: every conversation report, check-ins over time, quick and memory checks, questions, readings and profile context. Check it against what you know; nothing is sent to the patient.</p>
    {!out ? <button className="btn alt" onClick={run} disabled={busy}>{busy ? "Reviewing the full record…" : "Review the full record and suggest next steps"}</button> : <div className="aiout">
      <p className="lead">{out.summary}</p>
      {out.progress && <><h3>Improvement over time</h3><p>{out.progress}</p></>}
      {(out.understanding?.solid?.length || out.understanding?.shaky?.length) ? <div className="aicols"><div>{list("Understands well", out.understanding?.solid)}</div><div>{list("Still unsure about", out.understanding?.shaky)}</div></div> : null}
      {out.feelings && <><h3>Worry and confidence</h3><p>{out.feelings}</p></>}
      {list("What they seem to need", out.needs)}{list("Worth a look", out.concerns)}{list("To talk about at the next visit", out.talkingPoints)}
      {out.suggestedContext && <><h3>Suggested profile context</h3><p className="muted">{out.suggestedContext}</p></>}
      {out.suggestedReadings?.length ? <><h3>Suggested readings</h3><ul>{out.suggestedReadings.map(r => <li key={r.title}><b>{r.title}</b> <span className="muted">{r.why}</span></li>)}</ul></> : null}
      <button className="btn alt sm" onClick={run} disabled={busy}>Run again</button></div>}{err && <p className="banner">{err}</p>}</div>);
}
