"use client";
// Parent view: pair with a child's code, then follow their progress. What a parent can read is enforced by the
// database (row level security), not by this page: under 13, chats are visible; 13+, only if the teen shares them.
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Link2, MessageSquare } from "lucide-react";
import { supabase } from "@/lib/supabase/client";
import { useSync } from "@/components/SyncProvider";
import { acrossSessions, MEASURES } from "@/lib/quant";
import { remoteSessions, toCheckin, toRetention, type CheckinRow, type CheckRowLite, type ConvRowLite, type MsgRowLite, type RetentionRow } from "@/lib/remote";
import { Dumbbells, TrendChart } from "@/components/charts";
import Md from "@/components/Md";

interface Child { id: string; pseudonym: string; age: string | null; shares: boolean; convs: ConvRowLite[]; msgs: MsgRowLite[]; checks: CheckRowLite[]; checkins: CheckinRow[]; retention: RetentionRow[]; }
const teenBand = (a: string | null) => a === "13-15" || a === "16-18";

function ChildCard({ c }: { c: Child }) {
  const checkins = useMemo(() => c.checkins.map(toCheckin), [c]); const ret = useMemo(() => c.retention.map(toRetention), [c]);
  const sessions = useMemo(() => remoteSessions(c.id, c.convs, c.msgs, c.checks, checkins, ret), [c, checkins, ret]);
  const x = useMemo(() => acrossSessions(sessions, checkins, ret), [sessions, checkins, ret]);
  const latest = [...sessions].filter(s => MEASURES.some(m => s.self[m.id].n)).sort((a, b) => (b.start ?? "").localeCompare(a.start ?? ""))[0];
  const [open, setOpen] = useState<string | null>(null);
  const chatsVisible = c.convs.length > 0; const k = c.checks.filter(r => r.correct).length;
  return (<div className="card"><div className="eyebrow">Paired child</div><h2><code>{c.pseudonym}</code>{c.age && <span className="muted"> · ages {c.age.replace("-", "–")}</span>}</h2>
    <div className="nums"><div><b>{x.sessions}</b><span>Conversations</span></div><div><b>{c.checks.length ? `${Math.round((k / c.checks.length) * 100)}%` : "n/a"}</b><span>Quick checks right ({k}/{c.checks.length})</span></div>
      <div><b>{x.retention.pct == null ? "n/a" : `${x.retention.pct}%`}</b><span>Remembered later ({x.retention.k}/{x.retention.n})</span></div><div><b>{checkins.length}</b><span>Check-ins</span></div></div>
    <div className="qgrid">{latest ? <div><h3>Latest conversation: how they felt</h3><Dumbbells rows={MEASURES.map(m => ({ id: m.id, label: m.label, first: latest.self[m.id].first, last: latest.self[m.id].last, better: m.better }))} /></div> : <p className="muted">No check-ins yet.</p>}
      {x.sessions > 1 && <div><h3>Across conversations</h3><TrendChart xLabel="conversation" series={MEASURES.map(m => ({ id: m.id, label: m.label, points: x.change[m.id].bySession }))} /></div>}</div>
    <h3 style={{ marginTop: 16 }}>Conversations</h3>
    {chatsVisible ? <ul className="plain pconvs">{[...c.convs].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 10).map(cv => <li key={cv.id}>
      <button className="linkbtn" onClick={() => setOpen(o => (o === cv.id ? null : cv.id))}><MessageSquare size={14} />{cv.title || "Conversation"} <span className="muted">{new Date(cv.created_at).toLocaleDateString()}</span></button>
      {open === cv.id && <div className="pmsgs">{c.msgs.filter(m => m.conversation_id === cv.id).sort((a, b) => a.created_at.localeCompare(b.created_at)).map(m => <div key={m.id} className={m.role}><b>{m.role === "user" ? "Your child" : "Answer"}</b>{m.role === "user" ? <p>{m.content}</p> : <Md text={m.content} />}</div>)}</div>}</li>)}</ul>
      : <p className="muted">{teenBand(c.age) && !c.shares ? "Their chats are private. Teens choose whether to share chats; you can still see how they're doing above." : "No saved conversations yet."}</p>}
  </div>);
}

export default function ParentPage() {
  const { user, configured, ready } = useSync(); const sb = supabase();
  const [code, setCode] = useState(""); const [msg, setMsg] = useState<string | null>(null); const [kids, setKids] = useState<Child[] | null>(null); const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    if (!sb || !user) return;
    const { data: links } = await sb.from("family_links").select("*").eq("parent_id", user.id);
    const ids = (links ?? []).map(l => l.child_id as string); if (!ids.length) { setKids([]); return; }
    const [p, cv, m, k, ci, r] = await Promise.all([sb.from("profiles").select("user_id,pseudonym,age_band").in("user_id", ids), sb.from("conversations").select("user_id,id,title,created_at").in("user_id", ids),
      sb.from("messages").select("user_id,id,conversation_id,role,content,report,created_at").in("user_id", ids).limit(5000), sb.from("comprehension_checks").select("*").in("user_id", ids),
      sb.from("checkins").select("*").in("user_id", ids), sb.from("retention_checks").select("*").in("user_id", ids)]);
    setKids(ids.map(id => { const pr = (p.data ?? []).find(x => x.user_id === id); const l = (links ?? []).find(x => x.child_id === id);
      return { id, pseudonym: pr?.pseudonym ?? "Child", age: pr?.age_band ?? null, shares: !!l?.teen_shares_chats, convs: ((cv.data ?? []) as ConvRowLite[]).filter(x => x.user_id === id), msgs: ((m.data ?? []) as MsgRowLite[]).filter(x => x.user_id === id),
        checks: ((k.data ?? []) as CheckRowLite[]).filter(x => x.user_id === id), checkins: ((ci.data ?? []) as CheckinRow[]).filter(x => x.user_id === id), retention: ((r.data ?? []) as RetentionRow[]).filter(x => x.user_id === id) }; }));
  }, [sb, user]);
  useEffect(() => { load(); }, [load]);
  const redeem = async () => {
    if (!sb) return; setBusy(true); setMsg(null);
    const { data, error } = await sb.rpc("redeem_pair_code", { p_code: code.replace(/\D/g, "") });
    setBusy(false); if (error) { setMsg(/too many/i.test(error.message) ? "Too many tries. Please wait an hour and ask for a new code." : "Something went wrong. Please try again."); return; }
    if (!data) { setMsg("That code didn't work. Codes work once and expire after 15 minutes, so ask for a new one."); return; }
    setCode(""); setMsg("Paired."); load();
  };
  if (!ready) return null;
  return (<><div className="eyebrow">Family</div><h1>Parent page</h1>
    <p>Follow how your child is doing: their check-ins, quick checks and what they remembered. Under 13, you can also read their chats. Teens 13 and older decide whether to share their chats, which follows standard adolescent-confidentiality practice.</p>
    {!configured ? <div className="callout">Accounts are not set up on this copy of the app.</div> : !user ? <div className="callout">Create or sign in to a parent account on the <Link href="/account">Account page</Link>, then come back here to pair.</div> : <>
      <div className="card"><h2>Pair with your child</h2><p className="muted">On your child&apos;s account, open Account and tap “Get a pairing code”. Type the 6 digits here.</p>
        <div className="row"><input type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={7} value={code} onChange={e => setCode(e.target.value)} placeholder="123 456" aria-label="Pairing code" style={{ maxWidth: 180, fontSize: "1.25rem", letterSpacing: ".12em" }} />
          <button className="btn" onClick={redeem} disabled={busy || code.replace(/\D/g, "").length !== 6}><Link2 size={15} />Pair</button></div>{msg && <p className="muted" role="status">{msg}</p>}</div>
      {kids === null ? <p className="muted">Loading…</p> : kids.length === 0 ? <p className="muted">No paired children yet.</p> : kids.map(c => <ChildCard key={c.id} c={c} />)}
      <div className="card"><h2>Your own questions</h2><p>You can ask questions in caregiver mode, written for adults. <Link href="/chat">Open chat</Link> · <Link href="/setup">Set your profile to parent or caregiver</Link></p></div></>}
  </>);
}
