"use client";
// Every unanswered question from the physician's patients, oldest first.
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CheckCheck } from "lucide-react";
import { supabase } from "@/lib/supabase/client";
import { useAccount } from "@/lib/account";
import { formatId } from "@/lib/roles";
import type { CareQ } from "@/components/CareTeam";

export default function PhysicianQuestions() {
  const acct = useAccount(); const [qs, setQs] = useState<(CareQ & { who?: { username: string | null; public_id: string | null; age_band: string | null; account_type: string } })[] | null>(null); const [txt, setTxt] = useState<Record<string, string>>({}); const [err, setErr] = useState<string | null>(null);
  const load = useCallback(async () => { const sb = supabase(); if (!sb) return; const { data } = await sb.from("care_questions").select("*").is("answer", null).order("created_at").limit(300);
    const rows = (data ?? []) as CareQ[]; const ids = [...new Set(rows.map(r => r.patient_id))]; const { data: p } = ids.length ? await sb.from("profiles").select("user_id,username,public_id,age_band,account_type").in("user_id", ids) : { data: [] };
    setQs(rows.map(r => ({ ...r, who: ((p ?? []) as { user_id: string; username: string | null; public_id: string | null; age_band: string | null; account_type: string }[]).find(x => x.user_id === r.patient_id) }))); }, []);
  useEffect(() => { if (acct.physician) load(); }, [acct.physician, load]);
  if (!acct.physician) return <p>Approved physician accounts only.</p>;
  const resolve = async (id: string) => { const { error } = await supabase()!.rpc("resolve_care_question", { p_id: id }); if (error) setErr(error.message); else load(); };
  const answer = async (id: string) => { const { error } = await supabase()!.rpc("answer_care_question", { p_id: id, p_answer: (txt[id] ?? "").trim() }); if (error) setErr(error.message); else load(); };
  return (<><div className="eyebrow">Physician</div><h1>Patient questions</h1><p className="muted">Answers appear on the patient&apos;s dashboard. Keep the reading level in mind: the age is shown next to each question.</p>
    {qs === null ? <p className="muted">Loading…</p> : !qs.length ? <p className="muted">All caught up.</p> : qs.map(q => <div key={q.id} className="card qa">
      <div className="muted"><Link href={`/physician/${q.patient_id}`}>{q.who?.username ?? "patient"}</Link> · ID {formatId(q.who?.public_id)} · {q.who?.account_type === "adult" ? "adult" : `ages ${q.who?.age_band ?? "?"}`} · {new Date(q.created_at).toLocaleString()}</div>
      <p className="q">{q.question}</p><textarea rows={3} value={txt[q.id] ?? ""} onChange={e => setTxt(t => ({ ...t, [q.id]: e.target.value }))} aria-label="Answer" placeholder="Your answer" />
      <div className="row"><button className="btn sm" disabled={!(txt[q.id] ?? "").trim()} onClick={() => answer(q.id)}>Send answer</button>
        <button className="btn alt sm" onClick={() => resolve(q.id)} title="For questions you talked about in person. The patient and parent see “Marked as resolved” with today's date."><CheckCheck size={13} />Mark as resolved</button></div></div>)}{err && <p className="banner">{err}</p>}</>);
}
