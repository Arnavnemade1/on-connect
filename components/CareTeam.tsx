"use client";
// The patient's side of the care team: which physicians are connected, reading they were sent (with whether it was read),
// questions sent to physicians and their answers. Everything is read through row level security as the patient.
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { BookOpenCheck, Check, MessageSquareReply, Send, Stethoscope } from "lucide-react";
import { supabase } from "@/lib/supabase/client";
import { useAccount } from "@/lib/account";
import { READ_LABEL } from "@/lib/roles";

export interface Assignment { id: string; patient_id: string; author_id: string; title: string; body: string; topic_id: string | null; words: number; created_at: string; opened_at: string | null; finished_at: string | null; active_seconds: number; scroll_pct: number; status: "new" | "opened" | "skimmed" | "read"; understood: boolean | null }
export interface CareQ { id: string; patient_id: string; physician_id: string | null; question: string; created_at: string; answer: string | null; answered_by: string | null; answered_at: string | null; seen_at: string | null; resolved_at?: string | null }

export function useCareTeam() {
  const acct = useAccount(); const sb = supabase();
  const [docs, setDocs] = useState<{ id: string; name: string }[]>([]); const [assign, setAssign] = useState<Assignment[]>([]); const [qs, setQs] = useState<CareQ[]>([]); const [loaded, setLoaded] = useState(false);
  const load = useCallback(async () => {
    if (!sb || !acct.user) { setLoaded(true); return; }
    const me = acct.user.id;
    const [l, a, q] = await Promise.all([sb.from("physician_links").select("physician_id").eq("patient_id", me), sb.from("assignments").select("*").eq("patient_id", me).order("created_at", { ascending: false }).limit(50), sb.from("care_questions").select("*").eq("patient_id", me).order("created_at", { ascending: false }).limit(100)]);
    const ids = ((l.data ?? []) as { physician_id: string }[]).map(x => x.physician_id);
    const { data: p } = ids.length ? await sb.from("profiles").select("user_id,username").in("user_id", ids) : { data: [] };
    setDocs(ids.map(id => ({ id, name: ((p ?? []) as { user_id: string; username: string | null }[]).find(x => x.user_id === id)?.username ?? "Your physician" })));
    setAssign((a.data ?? []) as Assignment[]); setQs((q.data ?? []) as CareQ[]); setLoaded(true);
  }, [sb, acct.user]);
  useEffect(() => { load(); }, [load]);
  return { docs, assign, qs, loaded, reload: load, signedIn: !!acct.user };
}

/** Send a question to the care team. Shown next to saved questions. */
export function SendToPhysician({ text, docs, onSent, small = true }: { text: string; docs: { id: string; name: string }[]; onSent?: () => void; small?: boolean }) {
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle"); const [to, setTo] = useState<string>("");
  if (!docs.length) return null;
  const send = async () => { const sb = supabase(); if (!sb) return; setState("sending"); const { error } = await sb.from("care_questions").insert({ question: text.slice(0, 600), physician_id: to || null }); setState(error ? "error" : "sent"); if (!error) onSent?.(); };
  if (state === "sent") return <span className="sent"><Check size={14} />Sent</span>;
  return (<span className="sendphys">{docs.length > 1 && <select aria-label="Send to" value={to} onChange={e => setTo(e.target.value)}><option value="">All my physicians</option>{docs.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select>}
    <button className={"btn alt" + (small ? " sm" : "")} onClick={send} disabled={state === "sending"}><Send size={13} />{docs.length === 1 ? `Send to ${docs[0].name}` : "Send"}</button>{state === "error" && <span className="muted">Couldn&apos;t send.</span>}</span>);
}

const STATUS_CLASS: Record<Assignment["status"], string> = { new: "st-new", opened: "st-open", skimmed: "st-skim", read: "st-read" };
export function CareTeamCard({ young = false }: { young?: boolean }) {
  const t = useCareTeam(); const sb = supabase();
  if (!t.signedIn || !t.loaded) return null;
  const answered = t.qs.filter(q => q.answer); const waiting = t.qs.filter(q => !q.answer);
  const markSeen = async (id: string) => { await sb?.from("care_questions").update({ seen_at: new Date().toISOString() }).eq("id", id); t.reload(); };
  return (<div className="card careteam"><div className="eyebrow"><Stethoscope size={13} /> {young ? "From your doctor" : "Your care team"}</div>
    {t.docs.length === 0 ? <p className="muted">No physician is connected yet. Share your ID (on the <Link href="/account">Account page</Link>) with your doctor so they can send you things to read and answer your questions.</p>
      : <p className="muted">Connected: {t.docs.map(d => d.name).join(", ")}</p>}
    {t.assign.length > 0 && <><h3>{young ? "Things to read" : "Assigned to you"}</h3><ul className="plain assigns">{t.assign.map(a => <li key={a.id}><BookOpenCheck size={16} /><span><Link href={`/assignments/${a.id}`}><b>{a.title}</b></Link><span className="muted"> · {new Date(a.created_at).toLocaleDateString()}</span></span>
      <span className={"stbadge " + STATUS_CLASS[a.status]}>{a.status === "new" ? (young ? "New!" : "New") : READ_LABEL[a.status].split(" (")[0]}</span></li>)}</ul></>}
    {answered.length > 0 && <><h3>Answers from your physician</h3>{answered.map(q => <div key={q.id} className={"qa" + (q.seen_at ? "" : " unseen")}><p className="q">{q.question}</p><p className="a"><MessageSquareReply size={14} /> {q.answer}</p>
      <div className="muted">{q.answered_at ? new Date(q.answered_at).toLocaleDateString() : ""}{!q.seen_at && <> · <button className="linkbtn" onClick={() => markSeen(q.id)}>Mark as read</button></>}</div></div>)}</>}
    {waiting.length > 0 && <p className="muted">{waiting.length} question{waiting.length > 1 ? "s" : ""} waiting for an answer.</p>}
    {t.docs.length > 0 && <p><Link href="/questions">{young ? "Ask your doctor something" : "Send a question to your physician"}</Link></p>}</div>);
}
