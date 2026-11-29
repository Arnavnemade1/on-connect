import { gate, logAccess, participants } from "@/lib/admin";
import CohortManager, { type Cohort } from "./CohortManager";

export const dynamic = "force-dynamic";
/** Researcher-made groups of child accounts (for example a study arm, a clinic, or an age group). Pseudonyms only. */
export default async function Cohorts() {
  const g = await gate(); if (!g.ok) return null; await logAccess(g.ctx, "view_cohorts");
  const [ps, { data: cs }, { data: ms }] = await Promise.all([participants(g.ctx), g.ctx.sb.from("cohorts").select("*").order("created_at"), g.ctx.sb.from("cohort_members").select("cohort_id,user_id,added_at")]);
  const people = ps.filter(p => p.user_type !== "caregiver").map(p => ({ user_id: p.user_id, pseudonym: p.pseudonym, age_band: p.age_band }));
  const cohorts = ((cs ?? []) as Omit<Cohort, "members">[]).map(c => ({ ...c, members: ((ms ?? []) as { cohort_id: string; user_id: string }[]).filter(m => m.cohort_id === c.id).map(m => m.user_id) }));
  return (<><div className="admhead"><div><div className="eyebrow">Cohorts</div><h1>Groups of participants</h1>
    <p className="muted">Group consented child accounts by study arm, clinic, age or anything else, then compare their metrics on the <a href="/admin/metrics">Metrics</a> page. Only consented participants appear here.</p></div></div>
    <CohortManager initial={cohorts} people={people} /></>);
}
