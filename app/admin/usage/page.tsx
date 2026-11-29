import { gate, logAccess } from "@/lib/admin";
import { Bars, Empty } from "../ui";

export const dynamic = "force-dynamic";
const LABEL: Record<string, string> = { child: "Child and teen patients", adult: "Adult patients", parent: "Parents and caregivers", physician: "Physicians", researcher: "Research team" };
interface Row { type: string; accounts: number; active_7d: number; active_30d: number; conversations: number; questions_asked: number; patient_links: number | null; assignments_sent: number | null; questions_answered: number | null; family_links: number | null }
/** How the platform is used, by account type. Counts only: no names, IDs, messages or per-person data (research_usage() returns aggregates). */
export default async function Usage() {
  const g = await gate(); if (!g.ok) return null; await logAccess(g.ctx, "view_usage");
  const { data, error } = await g.ctx.sb.rpc("research_usage"); const rows = (data ?? []) as Row[];
  if (error) return <Empty><h2>Usage is unavailable</h2><p>{error.message}</p></Empty>;
  const phys = rows.find(r => r.type === "physician"); const par = rows.find(r => r.type === "parent");
  return (<><div className="admhead"><div><div className="eyebrow">Usage</div><h1>Platform usage</h1><p className="muted">Aggregate counts across all accounts, including people who are not in research. No individual data is shown or available here.</p></div></div>
    <section className="admsec"><div className="wrap"><table><thead><tr><th>Account type</th><th>Accounts</th><th>Active (7 days)</th><th>Active (30 days)</th><th>Conversations</th><th>Questions asked</th></tr></thead><tbody>
      {rows.map(r => <tr key={r.type}><td>{LABEL[r.type] ?? r.type}</td><td>{r.accounts}</td><td>{r.active_7d}</td><td>{r.active_30d}</td><td>{r.conversations}</td><td>{r.questions_asked}</td></tr>)}</tbody></table></div></section>
    <section className="admsec two"><div><h2>Physicians</h2>{phys ? <table><tbody><tr><td>Physician accounts</td><td>{phys.accounts}</td></tr><tr><td>Patient connections</td><td>{phys.patient_links ?? 0}</td></tr><tr><td>Readings sent</td><td>{phys.assignments_sent ?? 0}</td></tr><tr><td>Patient questions answered</td><td>{phys.questions_answered ?? 0}</td></tr><tr><td>Connections per physician</td><td>{phys.accounts ? Math.round(((phys.patient_links ?? 0) / phys.accounts) * 10) / 10 : "–"}</td></tr></tbody></table> : <p className="muted">No physician accounts yet.</p>}</div>
      <div><h2>Families</h2>{par ? <table><tbody><tr><td>Parent accounts</td><td>{par.accounts}</td></tr><tr><td>Parent–child connections</td><td>{par.family_links ?? 0}</td></tr></tbody></table> : <p className="muted">No parent accounts yet.</p>}
        <h3>Accounts by type</h3><Bars rows={rows.map(r => [LABEL[r.type] ?? r.type, r.accounts])} /></div></section></>);
}
