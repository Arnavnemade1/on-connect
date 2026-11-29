import { gate, loadResearch, logAccess } from "@/lib/admin";
import { acrossSessions, MEASURES, QUANT_COLUMNS, quantRow, SELF_REPORT_NOTE } from "@/lib/quant";
import { remoteSessions, toCheckin, toRetention, type CheckinRow, type CheckRowLite, type ConvRowLite, type MsgRowLite, type RetentionRow } from "@/lib/remote";
import { cohortSummary, compareCohorts, type ParticipantQuant } from "@/lib/cohortMetrics";
import { TrendChart } from "@/components/charts";
import CsvButton from "@/components/CsvButton";
import { Empty } from "../ui";

export const dynamic = "force-dynamic";
const show = (v: number | null | undefined, u = "") => (v == null ? "n/a" : `${v}${u}`);
const signed = (v: number | null | undefined) => (v == null ? "n/a" : `${v > 0 ? "+" : ""}${v}`);

/** Quantitative outcomes for consented participants, by cohort, with a two-cohort comparison. */
export default async function Metrics({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const g = await gate(); if (!g.ok) return null; const sp = await searchParams; await logAccess(g.ctx, "view_metrics", sp.cohort ?? "all");
  const d = await loadResearch(g.ctx, { age: sp.age || undefined });
  const ids = d.ps.map(p => p.user_id);
  const [{ data: ci }, { data: rt }, { data: cs }, { data: cm }] = await Promise.all([
    ids.length ? g.ctx.sb.from("checkins").select("*").in("user_id", ids).limit(20000) : Promise.resolve({ data: [] }), ids.length ? g.ctx.sb.from("retention_checks").select("*").in("user_id", ids).limit(20000) : Promise.resolve({ data: [] }),
    g.ctx.sb.from("cohorts").select("id,name").order("created_at"), g.ctx.sb.from("cohort_members").select("cohort_id,user_id")]);
  const cohorts = (cs ?? []) as { id: string; name: string }[]; const members = (cm ?? []) as { cohort_id: string; user_id: string }[];
  const checkins = ((ci ?? []) as CheckinRow[]); const retention = ((rt ?? []) as RetentionRow[]);
  const all: ParticipantQuant[] = d.ps.map(p => { const c = checkins.filter(x => x.user_id === p.user_id).map(toCheckin); const r = retention.filter(x => x.user_id === p.user_id).map(toRetention);
    const sessions = remoteSessions(p.user_id, d.conversations as unknown as ConvRowLite[], d.msgs as unknown as MsgRowLite[], d.checks as unknown as CheckRowLite[], c, r);
    return { uid: p.user_id, pseudonym: p.pseudonym, age: p.age_band, sessions, x: acrossSessions(sessions, c, r) }; });
  const inCohort = (id?: string) => (id ? all.filter(p => members.some(m => m.cohort_id === id && m.user_id === p.uid)) : all);
  const A = inCohort(sp.cohort); const sA = cohortSummary(A); const B = sp.vs ? inCohort(sp.vs) : null; const sB = B ? cohortSummary(B) : null; const cmp = sB ? compareCohorts(sA, sB) : null;
  const nameOf = (id?: string) => (id ? cohorts.find(c => c.id === id)?.name ?? "Cohort" : "All consented participants");
  const csv = [["participant", "age_band", ...QUANT_COLUMNS], ...A.flatMap(p => p.sessions.map(s => [p.pseudonym, p.age ?? "", ...quantRow(s)]))];
  return (<><div className="admhead"><div><div className="eyebrow">Metrics</div><h1>Quantitative outcomes</h1>
    <p className="muted">Participant-level summaries: each participant contributes one mean within-conversation change per measure. Self-report on 0–100. {SELF_REPORT_NOTE}</p></div></div>
    <form className="admsec filters" method="get"><label>Cohort<select name="cohort" defaultValue={sp.cohort ?? ""}><option value="">All consented participants</option>{cohorts.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      <label>Compare with<select name="vs" defaultValue={sp.vs ?? ""}><option value="">No comparison</option>{cohorts.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      <label>Age band<select name="age" defaultValue={sp.age ?? ""}><option value="">All</option>{["3-5", "6-8", "9-12", "13-15", "16-18"].map(a => <option key={a} value={a}>{a}</option>)}</select></label>
      <button className="btn sm">Apply</button></form>
    {!A.length ? <Empty><p>No consented participants in this selection yet.</p></Empty> : <>
      <section className="admsec"><h2>{nameOf(sp.cohort)}</h2><div className="nums"><div><b>{sA.participants}</b><span>Participants</span></div><div><b>{sA.sessions}</b><span>Conversations</span></div><div><b>{sA.checkins}</b><span>Check-ins</span></div>
        <div><b>{show(sA.accuracy.pct, "%")}</b><span>Check accuracy {sA.accuracy.ci ? `(95% CI ${sA.accuracy.ci[0]}–${sA.accuracy.ci[1]}%, n=${sA.accuracy.n})` : ""}</span></div><div><b>{show(sA.retention.pct, "%")}</b><span>Delayed retention {sA.retention.ci ? `(95% CI ${sA.retention.ci[0]}–${sA.retention.ci[1]}%, n=${sA.retention.n})` : ""}</span></div></div>
        <div className="wrap"><table><thead><tr><th>Measure</th><th>Mean change per participant</th><th>95% bootstrap CI</th><th>Participants</th></tr></thead><tbody>
          {MEASURES.map(m => { const c = sA.change[m.id]; return <tr key={m.id}><td><i className={`sw s-${m.id}`} />{m.label} <span className="muted">({m.better} is better)</span></td><td><b>{signed(c.mean)}</b></td><td>{c.ci ? `${c.ci[0]} to ${c.ci[1]}` : "needs 3+"}</td><td>{c.n}</td></tr>; })}</tbody></table></div>
        <h3>Mean self-report by conversation number</h3><TrendChart xLabel="conversation number (1st, 2nd, …)" series={MEASURES.map(m => ({ id: m.id, label: m.label, points: sA.trend[m.id] }))} /></section>
      {cmp && sB && <section className="admsec"><h2>{nameOf(sp.cohort)} vs {nameOf(sp.vs)}</h2><p className="muted">Difference in mean participant-level change (first minus second cohort), Welch&apos;s t-test and Hedges&apos; g. Exploratory: no correction for multiple comparisons is applied here; see the Data analysis page for Holm-adjusted tests.</p>
        <div className="wrap"><table><thead><tr><th>Measure</th><th>n</th><th>Difference</th><th>95% CI</th><th>p</th><th>Hedges&apos; g</th></tr></thead><tbody>{cmp.map(r => <tr key={r.id}><td><i className={`sw s-${r.id}`} />{r.label}</td><td>{r.nA} vs {r.nB}</td><td><b>{signed(r.diff)}</b></td><td>{r.ci ? `${r.ci[0]} to ${r.ci[1]}` : "needs 2+ each"}</td><td>{show(r.p)}</td><td>{show(r.g)}</td></tr>)}</tbody></table></div>
        <div className="nums"><div><b>{show(sB.accuracy.pct, "%")}</b><span>{nameOf(sp.vs)}: check accuracy</span></div><div><b>{show(sB.retention.pct, "%")}</b><span>{nameOf(sp.vs)}: delayed retention</span></div><div><b>{sB.participants}</b><span>{nameOf(sp.vs)}: participants</span></div></div></section>}
      <section className="admsec"><h2>Participants</h2><div className="wrap"><table><thead><tr><th>Participant</th><th>Age</th><th>Conversations</th><th>Check accuracy</th><th>Retention</th><th>Turns to understand</th>{MEASURES.map(m => <th key={m.id}>{m.label} change</th>)}</tr></thead><tbody>
        {A.map(p => <tr key={p.uid}><td><a href={`/admin/participants/${p.pseudonym}`}><code>{p.pseudonym}</code></a></td><td>{p.age ?? "–"}</td><td>{p.x.sessions}</td><td>{show(p.x.accuracy.pct, "%")}</td><td>{show(p.x.retention.pct, "%")}</td><td>{show(p.x.turnsToUnderstand.mean)}</td>{MEASURES.map(m => <td key={m.id}>{signed(p.x.change[m.id].mean)}</td>)}</tr>)}</tbody></table></div>
        <div className="row"><CsvButton name={`metrics-${sp.cohort ?? "all"}.csv`} rows={csv} label="Session-level CSV (pseudonymized)" /></div></section></>}
  </>);
}
