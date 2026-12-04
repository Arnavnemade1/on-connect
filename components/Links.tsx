"use client";
// Links between patients and the people who help them. Parents and physicians add patients by ID; each request has to be
// accepted by the patient (or, for a physician and a child, by a linked parent). The patient is told exactly what the
// other person will be able to see before accepting. All of this is enforced by the database (see accounts_v2 migration).
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Bell, Check, Stethoscope, UserPlus, Users, X } from "lucide-react";
import { supabase } from "@/lib/supabase/client";
import { useAccount } from "@/lib/account";
import { formatId, parseIds } from "@/lib/roles";

interface Req { id: string; from_id: string; patient_id: string; kind: "parent" | "physician" | "by_patient"; status: string; created_at: string }
/** Requests this person has to answer. A "by_patient" request is a patient asking a physician (from_id is the physician). */
const toAnswer = (rs: Req[], me: string) => rs.filter(r => (r.kind === "by_patient" ? r.from_id === me : r.from_id !== me));
interface Who { user_id: string; username: string | null; public_id: string | null; account_type: string; age_band: string | null }
const young = (age: string | null | undefined) => age === "3-5" || age === "6-8" || age === "9-12";

/** What accepting means, in words a patient of this age understands. */
export function seeText(kind: "parent" | "physician", age: string | null | undefined, adult: boolean) {
  if (kind === "physician") return adult ? "They will be able to see your profile, your conversations, check-ins and quiz results, and can send you reading and answer your questions." : "Your doctor will be able to see your chats, how you're feeling, and your quiz answers. They can send you things to read and answer your questions.";
  if (young(age)) return "Your parent will be able to see your chats and how you're doing.";
  return "They will see your check-ins, quiz results and what you've learned. They will not see your chats unless you turn on chat sharing.";
}

async function names(ids: string[]): Promise<Record<string, Who>> {
  const sb = supabase(); if (!sb || !ids.length) return {};
  const { data } = await sb.from("profiles").select("user_id,username,public_id,account_type,age_band").in("user_id", [...new Set(ids)]);
  return Object.fromEntries(((data ?? []) as Who[]).map(w => [w.user_id, w]));
}
const label = (w: Who | undefined, kind: "parent" | "physician") => (w?.username ? `${w.username}` : kind === "parent" ? "A parent account" : "A physician account") + (w?.public_id ? ` (ID ${formatId(w.public_id)})` : "");

/** Requests waiting for this person to answer, plus "your parent set up this account" notices. Shown on the dashboard and account page. */
export function PendingLinks({ compact = false }: { compact?: boolean }) {
  const acct = useAccount(); const sb = supabase();
  const [reqs, setReqs] = useState<Req[]>([]); const [who, setWho] = useState<Record<string, Who>>({}); const [made, setMade] = useState<{ parent_id: string }[]>([]); const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<string | null>(null);
  const load = useCallback(async () => {
    if (!sb || !acct.user) return;
    const [r, f] = await Promise.all([sb.from("link_requests").select("*").eq("status", "pending").neq("from_id", acct.user.id), sb.from("family_links").select("parent_id,child_seen_at").eq("child_id", acct.user.id).is("child_seen_at", null)]);
    const rs = toAnswer((r.data ?? []) as Req[], acct.user.id); const fs = (f.data ?? []) as { parent_id: string }[];
    setReqs(rs); setMade(fs); setWho(await names([...rs.map(x => x.from_id), ...rs.map(x => x.patient_id), ...fs.map(x => x.parent_id)]));
  }, [sb, acct.user]);
  useEffect(() => { load(); }, [load]);
  if (!acct.user || (!reqs.length && !made.length)) return msg ? <p className="muted" role="status">{msg}</p> : null;
  const answer = async (r: Req, ok: boolean) => { if (!sb) return; setBusy(true); const { error } = await sb.rpc("answer_link", { p_req: r.id, p_accept: ok }); setBusy(false); setMsg(error ? "That didn't work. Please try again." : ok ? "Connected." : "Declined."); load(); };
  const seen = async (parent: string) => { if (!sb || !acct.user) return; await sb.from("family_links").update({ child_seen_at: new Date().toISOString() }).eq("parent_id", parent).eq("child_id", acct.user.id); load(); };
  const adult = acct.mode === "adult"; const age = acct.row?.age_band;
  return (<div className={"card linkreqs" + (compact ? " compact" : "")} role="region" aria-label="Connection requests"><div className="eyebrow"><Bell size={13} /> Needs your answer</div>
    {made.map(m => <div key={m.parent_id} className="lreq"><Users size={18} /><div><b>{label(who[m.parent_id], "parent")} set up your account.</b><p>{seeText("parent", age, adult)}</p></div><button className="btn sm" onClick={() => seen(m.parent_id)}>OK, got it</button></div>)}
    {reqs.filter(r => r.kind === "by_patient").map(r => <div key={r.id} className="lreq"><UserPlus size={18} /><div>
      <b>{who[r.patient_id]?.username ?? "A patient"}{who[r.patient_id]?.public_id ? ` (ID ${formatId(who[r.patient_id].public_id)})` : ""} asked you to be their physician.</b>
      <p>If you accept, you can see their progress, check-ins, questions and conversations, add context and send readings. Accept only if they are your patient.</p></div>
      <div className="row"><button className="btn sm" disabled={busy} onClick={() => answer(r, true)}><Check size={14} />Accept</button><button className="btn alt sm" disabled={busy} onClick={() => answer(r, false)}><X size={14} />Decline</button></div></div>)}
    {reqs.filter(r => r.kind !== "by_patient").map(r => { const forChild = r.patient_id !== acct.user!.id; const kind = r.kind as "parent" | "physician"; return <div key={r.id} className="lreq">{kind === "parent" ? <Users size={18} /> : <Stethoscope size={18} />}<div>
      <b>{label(who[r.from_id], kind)} wants to connect{forChild ? ` with your child ${who[r.patient_id]?.username ?? ""}` : ""} as {kind === "parent" ? "a parent" : "a physician"}.</b>
      <p>{forChild ? seeText(kind, who[r.patient_id]?.age_band, false) : seeText(kind, age, adult)} Only say yes if you know who this is.</p></div>
      <div className="row"><button className="btn sm" disabled={busy} onClick={() => answer(r, true)}><Check size={14} />Yes, connect</button><button className="btn alt sm" disabled={busy} onClick={() => answer(r, false)}><X size={14} />No</button></div></div>; })}
    {msg && <p className="muted" role="status">{msg}</p>}</div>);
}

/** The people connected to this patient, with the option to disconnect. */
export function MyCarers() {
  const acct = useAccount(); const sb = supabase();
  const [rows, setRows] = useState<{ id: string; kind: "parent" | "physician"; shares?: boolean }[]>([]); const [who, setWho] = useState<Record<string, Who>>({});
  const load = useCallback(async () => {
    if (!sb || !acct.user) return;
    const [f, p] = await Promise.all([sb.from("family_links").select("parent_id,teen_shares_chats").eq("child_id", acct.user.id), sb.from("physician_links").select("physician_id").eq("patient_id", acct.user.id)]);
    const r = [...((f.data ?? []) as { parent_id: string; teen_shares_chats: boolean }[]).map(x => ({ id: x.parent_id, kind: "parent" as const, shares: x.teen_shares_chats })), ...((p.data ?? []) as { physician_id: string }[]).map(x => ({ id: x.physician_id, kind: "physician" as const }))];
    setRows(r); setWho(await names(r.map(x => x.id)));
  }, [sb, acct.user]);
  useEffect(() => { load(); }, [load]);
  if (!acct.user) return null;
  const teen = acct.row?.age_band === "13-15" || acct.row?.age_band === "16-18";
  const drop = async (r: { id: string; kind: string }) => { if (!sb || !acct.user) return; if (r.kind === "parent") await sb.from("family_links").delete().eq("parent_id", r.id).eq("child_id", acct.user.id); else await sb.from("physician_links").delete().eq("physician_id", r.id).eq("patient_id", acct.user.id); load(); };
  const share = async (id: string, on: boolean) => { if (!sb || !acct.user) return; await sb.from("family_links").update({ teen_shares_chats: on }).eq("parent_id", id).eq("child_id", acct.user.id); load(); };
  return (<div className="card" id="links"><div className="eyebrow">Your care circle</div><h2>Who is connected to you</h2>
    <p className="muted">Give your ID to a parent or physician so they can send a request (you decide whether to accept), or add your doctor's ID below.</p>
    {rows.length === 0 ? <p className="muted">No one yet.</p> : <ul className="plain carers">{rows.map(r => <li key={r.kind + r.id}>{r.kind === "parent" ? <Users size={16} /> : <Stethoscope size={16} />}<span><b>{label(who[r.id], r.kind)}</b> <span className="muted">{r.kind === "parent" ? "Parent" : "Physician"}</span></span>
      {r.kind === "parent" && teen && <label className="inline"><input type="checkbox" checked={!!r.shares} onChange={e => share(r.id, e.target.checked)} /> Share my chats</label>}
      <button className="btn alt sm" onClick={() => drop(r)}>Disconnect</button></li>)}</ul>}
    <AddPhysician patientId={acct.user.id} onDone={load} />
    <PendingLinks compact /></div>);
}

/** Parents and physicians: paste one or many IDs (commas, spaces or new lines). */
export function AddById({ kind, onDone }: { kind: "parent" | "physician"; onDone?: () => void }) {
  const sb = supabase(); const [raw, setRaw] = useState(""); const [busy, setBusy] = useState(false); const [out, setOut] = useState<string | null>(null);
  const parsed = parseIds(raw);
  const go = async () => {
    if (!sb || !parsed.ids.length) return; setBusy(true); setOut(null);
    const { data, error } = await sb.rpc("request_links", { p_ids: parsed.ids, p_kind: kind }); setBusy(false);
    if (error) { setOut(error.message); return; }
    const d = data as { requested: number; not_found: string[]; already: number; self: number };
    setOut([`${d.requested} request${d.requested === 1 ? "" : "s"} sent.`, d.already ? `${d.already} already connected.` : "", d.not_found.length ? `No patient with ID ${d.not_found.map(formatId).join(", ")}.` : "", parsed.bad.length ? `Ignored ${parsed.bad.join(", ")} (IDs are 8 digits).` : ""].filter(Boolean).join(" "));
    setRaw(""); onDone?.();
  };
  return (<div className="addids"><label htmlFor={"ids-" + kind}>{kind === "parent" ? "Your child's ID" : "Patient IDs"} <span className="muted">{kind === "physician" ? "(paste many at once: commas, spaces or new lines)" : "(add more than one with commas)"}</span></label>
    <textarea id={"ids-" + kind} rows={kind === "physician" ? 3 : 1} value={raw} onChange={e => setRaw(e.target.value)} placeholder={kind === "physician" ? "4821 0937, 5530 1184, 7702 6631" : "4821 0937"} />
    <div className="row"><button className="btn" onClick={go} disabled={busy || !parsed.ids.length}><UserPlus size={15} />{parsed.ids.length > 1 ? `Send ${parsed.ids.length} requests` : "Send request"}</button>
      <span className="muted">{parsed.ids.length ? `${parsed.ids.length} ID${parsed.ids.length > 1 ? "s" : ""} found` : ""}</span></div>
    <p className="muted">Each {kind === "parent" ? "child" : "patient"} sees your request{kind === "physician" ? " (or their parent, for younger children)" : ""} and is told what you will be able to see before saying yes.</p>
    {out && <p role="status">{out}</p>}</div>);
}

/** Outgoing requests still waiting, for parents and physicians. */
export function Outgoing({ refresh }: { refresh?: number }) {
  const acct = useAccount(); const sb = supabase(); const [rows, setRows] = useState<Req[]>([]); const [who, setWho] = useState<Record<string, Who>>({});
  useEffect(() => { if (!sb || !acct.user) return; sb.from("link_requests").select("*").eq("from_id", acct.user.id).neq("kind", "by_patient").neq("status", "accepted").order("created_at", { ascending: false }).limit(200)
    .then(async ({ data }) => { const r = (data ?? []) as Req[]; setRows(r); setWho(await names(r.map(x => x.patient_id))); }); }, [sb, acct.user, refresh]);
  if (!rows.length) return null;
  return (<details className="outgoing"><summary>{rows.filter(r => r.status === "pending").length} waiting for an answer{rows.some(r => r.status === "declined") ? `, ${rows.filter(r => r.status === "declined").length} declined` : ""}</summary>
    <ul className="plain">{rows.map(r => <li key={r.id}><code>{formatId(who[r.patient_id]?.public_id) || "patient"}</code> <span className="muted">{r.status === "pending" ? "waiting" : "declined"} · {new Date(r.created_at).toLocaleDateString()}</span>
      <button className="linkbtn" onClick={async () => { await sb?.from("link_requests").delete().eq("id", r.id); setRows(x => x.filter(y => y.id !== r.id)); }}>Cancel</button></li>)}</ul></details>);
}

/** Small banner for other pages: "1 connection request". */
export function LinkBadge() {
  const acct = useAccount(); const [n, setN] = useState(0);
  useEffect(() => { const sb = supabase(); if (!sb || !acct.user) return; sb.from("link_requests").select("id,from_id,kind,patient_id,status,created_at").eq("status", "pending").then(({ data }) => setN(toAnswer((data ?? []) as Req[], acct.user!.id).length)); }, [acct.user]);
  if (!n) return null;
  return <Link href={acct.mode === "physician" ? "/physician" : "/account#links"} className="linkbadge"><Bell size={14} />{n} connection request{n > 1 ? "s" : ""}</Link>;
}

/** A patient (or a parent, for their child) asks a physician to connect by the physician's ID. The physician accepts. */
export function AddPhysician({ patientId, onDone, forChild }: { patientId: string; onDone?: () => void; forChild?: string | null }) {
  const sb = supabase(); const acct = useAccount(); const [raw, setRaw] = useState(""); const [busy, setBusy] = useState(false); const [out, setOut] = useState<string | null>(null);
  const [waiting, setWaiting] = useState<Req[]>([]); const [who, setWho] = useState<Record<string, Who>>({});
  const parsed = parseIds(raw); const kid = !forChild && acct.mode === "child" && young(acct.row?.age_band);
  const load = useCallback(async () => { if (!sb) return; const { data } = await sb.from("link_requests").select("*").eq("patient_id", patientId).eq("kind", "by_patient").eq("status", "pending");
    const r = (data ?? []) as Req[]; setWaiting(r); setWho(await names(r.map(x => x.from_id))); }, [sb, patientId]);
  useEffect(() => { load(); }, [load]);
  const go = async () => { if (!sb || !parsed.ids.length) return; setBusy(true); setOut(null);
    const { data, error } = await sb.rpc("request_physicians", { p_ids: parsed.ids, p_patient: forChild ? patientId : null }); setBusy(false);
    if (error) { setOut(error.message); return; } const d = data as { requested: number; not_found: string[]; already: number };
    setOut([d.requested ? (kid ? "Sent! Your doctor will say yes on their side." : `Request sent. The physician accepts it on their side.`) : "", d.already ? "Already connected." : "", d.not_found.length ? `No physician with ID ${d.not_found.map(formatId).join(", ")}. Check the number with your doctor.` : ""].filter(Boolean).join(" "));
    setRaw(""); load(); onDone?.(); };
  return (<div className="addids addphys"><label htmlFor={"phys-" + patientId}><Stethoscope size={14} /> {kid ? "Your doctor's ID number" : forChild ? `Add ${forChild}'s physician by their ID` : "Add your physician by their ID"}</label>
    <div className="row"><input id={"phys-" + patientId} type="text" inputMode="numeric" value={raw} onChange={e => setRaw(e.target.value)} placeholder="1234 5678" style={{ maxWidth: 200 }} />
      <button className="btn sm" onClick={go} disabled={busy || !parsed.ids.length}><UserPlus size={14} />{kid ? "Send" : "Send request"}</button></div>
    <p className="muted">{kid ? "Ask your doctor for their ID. They will see your chats and how you're doing once they say yes." : "Your physician can find their ID on their Account page. Once they accept, they can see your progress, check-ins, questions and conversations."}</p>
    {waiting.length > 0 && <ul className="plain">{waiting.map(r => <li key={r.id} className="muted">Waiting for {who[r.from_id]?.username ?? "the physician"}{who[r.from_id]?.public_id ? ` (ID ${formatId(who[r.from_id].public_id)})` : ""} to accept · <button className="linkbtn" onClick={async () => { await sb?.from("link_requests").delete().eq("id", r.id); load(); }}>Cancel</button></li>)}</ul>}
    {out && <p role="status">{out}</p>}</div>);
}
