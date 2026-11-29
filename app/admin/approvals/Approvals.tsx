"use client";
import { useState } from "react";
import { Check, Eye, Trash2, X } from "lucide-react";
import { supabase } from "@/lib/supabase/client";
import { formatId } from "@/lib/roles";

export interface Req { user_id: string; role: "physician" | "researcher"; note: string | null; status: "pending" | "approved" | "rejected"; created_at: string; decided_at: string | null; username: string | null; public_id: string | null }
const audit = async (action: string, target: string, details?: Record<string, unknown>) => { const sb = supabase(); const { data } = await sb!.auth.getUser(); if (data.user) await sb!.from("admin_access_log").insert({ admin_id: data.user.id, action, target, details: details ?? null }); };
export default function Approvals({ initial }: { initial: Req[] }) {
  const [rs, setRs] = useState(initial); const [contact, setContact] = useState<Record<string, string>>({}); const [err, setErr] = useState<string | null>(null);
  const decide = async (r: Req, ok: boolean) => { const sb = supabase(); if (!sb) return; setErr(null); const { error } = await sb.rpc("admin_decide_role", { p_user: r.user_id, p_approve: ok });
    if (error) return setErr(error.message); await audit(ok ? "approve_role" : "reject_role", r.public_id ?? r.user_id, { role: r.role });
    setRs(x => x.map(y => (y.user_id === r.user_id ? { ...y, status: ok ? "approved" : "rejected", decided_at: new Date().toISOString() } : y))); };
  const reveal = async (r: Req) => { const sb = supabase(); if (!sb) return; const { data, error } = await sb.rpc("admin_contact", { p_user: r.user_id }); await audit("view_contact", r.public_id ?? r.user_id);
    const d = data as { email: string | null; phone: string | null } | null; setContact(c => ({ ...c, [r.user_id]: error ? error.message : d ? [d.email, d.phone].filter(Boolean).join(" · ") || "none given" : "none given" })); };
  const remove = async (r: Req) => { const sb = supabase(); if (!sb) return; setErr(null);
    if (!confirmDel(r)) return; const { error } = await sb.rpc("admin_delete_request", { p_user: r.user_id }); if (error) return setErr(error.message);
    setRs(x => x.filter(y => y.user_id !== r.user_id)); };
  const pending = rs.filter(r => r.status === "pending");
  return (<>{err && <div className="banner" role="alert">{err}</div>}
    <section className="admsec"><h2>Waiting ({pending.length})</h2>{!pending.length ? <p className="muted">Nothing waiting.</p> : <Table rows={pending} decide={decide} reveal={reveal} remove={remove} contact={contact} />}</section>
    <section className="admsec"><h2>Decided</h2><Table rows={rs.filter(r => r.status !== "pending")} decide={decide} reveal={reveal} remove={remove} contact={contact} /></section></>);
}
/** Two-step delete without a browser dialog: the first click arms the button for a few seconds. */
const armed = new Map<string, number>();
function confirmDel(r: Req) { const t = armed.get(r.user_id); if (t && Date.now() - t < 5000) { armed.delete(r.user_id); return true; } armed.set(r.user_id, Date.now()); return false; }
function Table({ rows, decide, reveal, remove, contact }: { rows: Req[]; decide: (r: Req, ok: boolean) => void; reveal: (r: Req) => void; remove: (r: Req) => void; contact: Record<string, string> }) {
  const [arm, setArm] = useState<string | null>(null);
  if (!rows.length) return <p className="muted">None.</p>;
  return (<div className="wrap"><table><thead><tr><th>Username</th><th>ID</th><th>Requested</th><th>Note</th><th>Asked</th><th>Status</th><th>Contact</th><th /></tr></thead><tbody>
    {rows.map(r => <tr key={r.user_id}><td>{r.username ?? "–"}</td><td><code>{formatId(r.public_id)}</code></td><td>{r.role === "physician" ? "Physician" : "Research team"}</td><td>{r.note ?? <span className="muted">none</span>}</td><td>{new Date(r.created_at).toLocaleDateString()}</td>
      <td>{r.status}</td><td>{contact[r.user_id] ?? <button className="btn alt sm" onClick={() => reveal(r)}><Eye size={13} />Show</button>}</td>
      <td className="row" style={{ margin: 0 }}>{r.status !== "approved" && <button className="btn sm" onClick={() => decide(r, true)}><Check size={13} />Approve</button>}{r.status !== "rejected" && <button className="btn alt sm" onClick={() => decide(r, false)}><X size={13} />{r.status === "approved" ? "Revoke" : "Reject"}</button>}
        <button className={"btn alt sm" + (arm === r.user_id ? " danger" : "")} title="Delete this entry from the list (a research team account also loses its access)" onClick={() => { setArm(a => (a === r.user_id ? null : r.user_id)); remove(r); setTimeout(() => setArm(a => (a === r.user_id ? null : a)), 5000); }}><Trash2 size={13} />{arm === r.user_id ? "Click again to delete" : "Delete"}</button></td></tr>)}</tbody></table></div>);
}
