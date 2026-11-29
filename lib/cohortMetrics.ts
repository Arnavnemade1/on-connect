// Participant- and cohort-level summaries of metrics-2.0 for researchers. The unit of analysis is the participant:
// each participant contributes one mean within-conversation change per measure, so heavy users do not dominate.
import { acrossSessions, MEASURES, type Measure, type SessionQuant } from "./quant";
import { bootstrapCI, hedgesG, mean, welch } from "./stats";
import { wilson } from "./adminMetrics";

export interface ParticipantQuant { uid: string; pseudonym: string; age: string | null; sessions: SessionQuant[]; x: ReturnType<typeof acrossSessions>; }
const r1 = (v: number) => (Number.isFinite(v) ? Math.round(v * 10) / 10 : null);
const r3 = (v: number) => (Number.isFinite(v) ? Math.round(v * 1000) / 1000 : null);

export function cohortSummary(ps: ParticipantQuant[]) {
  const change = Object.fromEntries(MEASURES.map(m => { const xs = ps.map(p => p.x.change[m.id].mean).filter((v): v is number => v != null);
    const ci = xs.length >= 3 ? bootstrapCI(xs).map(v => r1(v)) as [number | null, number | null] : null; return [m.id, { n: xs.length, mean: xs.length ? r1(mean(xs)) : null, ci, values: xs }]; })) as Record<Measure, { n: number; mean: number | null; ci: [number | null, number | null] | null; values: number[] }>;
  const k = ps.reduce((a, p) => a + p.x.accuracy.k, 0), n = ps.reduce((a, p) => a + p.x.accuracy.n, 0); const rk = ps.reduce((a, p) => a + p.x.retention.k, 0), rn = ps.reduce((a, p) => a + p.x.retention.n, 0);
  const w = wilson(k, n), rw = wilson(rk, rn);
  // Mean self-report at each conversation index (1st, 2nd, …), averaged over participants who reached it.
  const trend = Object.fromEntries(MEASURES.map(m => { const maxI = Math.max(0, ...ps.map(p => p.x.change[m.id].bySession.length));
    return [m.id, Array.from({ length: maxI }, (_, i) => { const ys = ps.map(p => p.x.change[m.id].bySession[i]?.y).filter((v): v is number => Number.isFinite(v)); return ys.length ? { x: i, y: Math.round(mean(ys)), label: `n=${ys.length}` } : null; }).filter(Boolean) as { x: number; y: number; label: string }[]]; })) as Record<Measure, { x: number; y: number; label: string }[]>;
  return { participants: ps.length, sessions: ps.reduce((a, p) => a + p.x.sessions, 0), checkins: ps.reduce((a, p) => a + p.x.checkins, 0), change, trend,
    accuracy: { k, n, pct: n ? Math.round((k / n) * 100) : null, ci: w ? w.map(v => Math.round(v * 100)) : null }, retention: { k: rk, n: rn, pct: rn ? Math.round((rk / rn) * 100) : null, ci: rw ? rw.map(v => Math.round(v * 100)) : null } };
}

/** Cohort A vs cohort B on each measure's participant-level change: difference, Welch's t-test, Hedges' g. */
export function compareCohorts(a: ReturnType<typeof cohortSummary>, b: ReturnType<typeof cohortSummary>) {
  return MEASURES.map(m => { const xa = a.change[m.id].values, xb = b.change[m.id].values; const w = welch(xa, xb);
    return { id: m.id, label: m.label, nA: xa.length, nB: xb.length, diff: w ? r1(w.diff) : null, ci: w ? w.ci.map(v => r1(v)) : null, p: w ? r3(w.p) : null, g: w ? r1(hedgesG(xa, xb)) : null }; });
}
