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

// ---------------------------------------------------------------- additional research measures (v0.9)
import { normValue, type CheckIn } from "./quant";
import { expectedSeconds } from "./roles";
const median = (xs: number[]) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const pct = (k: number, n: number) => (n ? Math.round((k / n) * 100) : null);
export interface ReadingRow { status: "new" | "opened" | "skimmed" | "read"; active_seconds: number; words: number; understood: boolean | null; age: string | null }
export interface QuestionRow { created_at: string; answered_at: string | null }
/** More quantitative measures for the research dashboard. Each is defined so it can be reported as-is. */
export function extraMeasures(ps: ParticipantQuant[], checkins: CheckIn[], readings: ReadingRow[], questions: QuestionRow[]) {
  const improved = Object.fromEntries(MEASURES.map(m => { const xs = ps.map(p => p.x.change[m.id].mean).filter((v): v is number => v != null);
    const good = xs.filter(v => (m.better === "higher" ? v > 0 : v < 0)).length; return [m.id, { n: xs.length, pct: pct(good, xs.length) }]; })) as Record<Measure, { n: number; pct: number | null }>;
  // Start-to-finish change: sessions that have both a "before we start" and a "before you go" check-in.
  const byConv = new Map<string, CheckIn[]>(); for (const c of checkins) if (c.conv) byConv.set(c.conv, [...(byConv.get(c.conv) ?? []), c]);
  const prePost = Object.fromEntries(MEASURES.map(m => { const ds: number[] = [];
    for (const cs of byConv.values()) { const pre = cs.find(c => c.phase === "pre"), post = [...cs].reverse().find(c => c.phase === "post"); const a = pre && normValue(pre, m.id), b = post && normValue(post, m.id); if (a != null && b != null) ds.push(b - a); }
    return [m.id, { n: ds.length, mean: ds.length ? r1(mean(ds)) : null, ci: ds.length >= 3 ? bootstrapCI(ds).map(v => r1(v)) as [number | null, number | null] : null }]; })) as Record<Measure, { n: number; mean: number | null; ci: [number | null, number | null] | null }>;
  const sessions = ps.flatMap(p => p.sessions); const finished = [...byConv.values()].filter(cs => cs.some(c => c.phase === "post")).length;
  const ratio = readings.filter(r => r.status === "read" || r.status === "skimmed").map(r => r.active_seconds / Math.max(1, expectedSeconds(r.words, (r.age as never) ?? "adult")));
  const hours = questions.filter(q => q.answered_at).map(q => (+new Date(q.answered_at!) - +new Date(q.created_at)) / 36e5);
  return {
    improved, prePost,
    finishRate: pct(finished, sessions.length), checkinsPerSession: sessions.length ? r1(checkins.length / sessions.length) : null,
    sessionsPerParticipant: ps.length ? r1(sessions.length / ps.length) : null, medianMinutes: median(sessions.map(s => s.minutes).filter((v): v is number => v != null)),
    confusionPer10: median(sessions.map(s => s.confusionPer10).filter((v): v is number => v != null)), questionsPerSession: sessions.length ? r1(sessions.reduce((a, s) => a + s.questions, 0) / sessions.length) : null,
    readings: { n: readings.length, read: pct(readings.filter(r => r.status === "read").length, readings.length), skimmed: pct(readings.filter(r => r.status === "skimmed").length, readings.length), opened: pct(readings.filter(r => r.status === "opened").length, readings.length), unopened: pct(readings.filter(r => r.status === "new").length, readings.length), understood: pct(readings.filter(r => r.understood).length, readings.filter(r => r.understood != null).length), medianTimeRatio: ratio.length ? r1(median(ratio)!) : null },
    answers: { asked: questions.length, answered: hours.length, medianHours: hours.length ? r1(median(hours)!) : null },
  };
}
