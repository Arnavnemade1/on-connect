"use client";
// One patient, for their physician: progress, what they're learning, signals, an assistant review, context on their profile,
// readings with read tracking, their questions, and their conversations.
import { use, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowLeft } from "lucide-react";
import { useAccount } from "@/lib/account";
import { flags, loadPatients, summarize, type Patient } from "@/lib/patients";
import { formatId } from "@/lib/roles";
import { AiReview, Assignments, Chats, ContextEditor, Learned, Progress, Questions } from "@/components/PatientPanels";

export default function PatientPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params); const acct = useAccount(); const [p, setP] = useState<Patient | null | undefined>(undefined);
  const load = useCallback(async () => { const [x] = await loadPatients([id]); setP(x && x.publicId ? x : null); }, [id]);
  useEffect(() => { if (acct.physician) load(); }, [acct.physician, load]);
  const s = useMemo(() => (p ? summarize(p) : null), [p]); const f = useMemo(() => (p && s ? flags(p, s) : []), [p, s]);
  if (!acct.loaded) return null;
  if (!acct.physician) return <p>Approved physician accounts only. <Link href="/account">Account</Link></p>;
  if (p === undefined) return <p className="muted">Loading…</p>;
  if (p === null || !s) return <><h1>Patient not found</h1><p>You can only see patients who accepted your request. <Link href="/physician">Back to my patients</Link></p></>;
  return (<><Link href="/physician" className="muted"><ArrowLeft size={14} /> My patients</Link>
    <div className="eyebrow">{p.type === "adult" ? "Adult patient" : `Patient, ages ${p.age ?? "?"}`} · ID {formatId(p.publicId)}</div><h1>{p.username ?? "Patient"}</h1>
    {f.length > 0 && <div className="card"><h2>Signals</h2><ul className="plain flags big">{f.map(x => <li key={x.text} className={x.level}>{x.level === "high" && <AlertTriangle size={14} />}{x.text}</li>)}</ul><p className="muted">Simple rules over the patient&apos;s check-ins and activity, not a clinical assessment.</p></div>}
    <Progress s={s} />
    <div className="dashgrid"><Learned s={s} /><AiReview p={p} s={s} /></div>
    <ContextEditor patientId={p.id} kind="physician" mine={p.context.find(c => c.author_id === acct.user?.id)} others={p.context.filter(c => c.author_id !== acct.user?.id)} onSaved={load} />
    <Assignments p={p} canSend onSent={load} />
    <Questions p={p} canAnswer onAnswered={load} />
    <Chats p={p} hiddenNote="No saved conversations yet." /></>);
}
