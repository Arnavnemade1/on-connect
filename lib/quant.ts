// Quantitative measures (metrics-2.0). Self-report check-ins, delayed retention, comprehension and behavioral metrics,
// computed per session (conversation) and across sessions, so change can be reported with numbers.
//
// Self-report items are single-item ratings written for this project. The child face format follows the idea of
// published faces scales for children (for example the Children's Fear Scale: McMurtry, Noel, Chambers & McGrath, 2011, Health Psychology,
// doi:10.1037/a0024817, checked in Crossref 2026-11-28), but these items are NOT a validated instrument and are labeled as such everywhere they appear.
// All values are stored raw (0–4 for children, 0–10 for caregivers) and analyzed on a common 0–100 scale.
import type { Msg } from "./store";
import { bootstrapCI, mean, sd } from "./stats";
import { wilson } from "./adminMetrics";

export type Measure = "worry" | "confusion" | "confidence" | "understanding";
export interface MeasureDef { id: Measure; label: string; child: string; adult: string; pre?: string; low: string; high: string; better: "lower" | "higher"; }
export const MEASURES: MeasureDef[] = [
  { id: "worry", label: "Worry", child: "How worried do you feel right now?", adult: "How worried or stressed do you feel right now?", low: "Not worried", high: "Very worried", better: "lower" },
  { id: "confusion", label: "Confusion", child: "How mixed up does this feel?", adult: "How confusing does this feel?", low: "Not confusing", high: "Very confusing", better: "lower" },
  { id: "confidence", label: "Confidence", child: "Could you explain this to someone else?", adult: "How confident are you that you could explain this to someone?", low: "Not at all", high: "Totally", better: "higher" },
  { id: "understanding", label: "Understanding", child: "How well do you understand it now?", adult: "How well do you understand it now?", pre: "How well do you understand what's happening with your care right now?", low: "Not at all", high: "Completely", better: "higher" },
];
export const MEASURE_BY_ID = Object.fromEntries(MEASURES.map(m => [m.id, m])) as Record<Measure, MeasureDef>;
export const SELF_REPORT_NOTE = "Single-item self-report ratings written for this project, not a validated instrument.";

export type Phase = "pre" | "turn" | "post";
export interface CheckIn { id: string; ts: string; conv: string | null; msgId: string | null; phase: Phase; who: "child" | "caregiver"; scale: 4 | 10; values: Partial<Record<Measure, number>>; }
export interface RetentionItem { id: string; topic: string; q: string; options: string[]; answer: number; conv: string | null; createdTurn: number; dueTurn: number; createdAt: string; askedAt?: string; askedConv?: string | null; choice?: number; correct?: boolean; gapTurns?: number; gapMinutes?: number; }

/** 0–100 on a common scale. */
export const norm = (v: number, scale: number) => Math.round((v / scale) * 100);
export const normValue = (c: CheckIn, m: Measure) => (c.values[m] == null ? null : norm(c.values[m]!, c.scale));

/** Which two measures the in-chat check-in asks after an answer, rotating so each is asked every other time. */
/** Before the first question only worry and understanding make sense; confusion and confidence are about an explanation. */
export const PRE_MEASURES: Measure[] = ["worry", "understanding"];
export const turnMeasures = (n: number): Measure[] => (n % 2 === 0 ? ["worry", "understanding"] : ["confusion", "confidence"]);
/** Ask after every second answer (the 2nd, 4th, 6th, …), to measure change without asking after every reply. */
export const askAfter = (answerIndex: number) => answerIndex > 0 && answerIndex % 2 === 0;
/** A passed quick check is asked again at least five answers later, or in the next conversation. */
export const RETENTION_GAP = 5;
export const isDue = (r: RetentionItem, conv: string | null, answersInConv: number) => r.correct == null && (r.conv !== conv || answersInConv >= r.dueTurn);

const r1 = (x: number) => (Number.isFinite(x) ? Math.round(x * 10) / 10 : null);
const pct = (k: number, n: number) => (n ? Math.round((k / n) * 100) : null);

export interface Point { x: number; y: number; label?: string }
export interface SessionQuant {
  conv: string; title: string; start: string | null; end: string | null; minutes: number | null;
  questions: number; answers: number;
  confusionPer10: number | null; clarifications: number; revisions: number;
  checksOffered: number; checksAnswered: number; checksCorrect: number; checkAccuracy: number | null;
  turnsToUnderstand: number | null; understoodTopics: number;
  retentionAsked: number; retentionCorrect: number; retentionRate: number | null;
  gradeGap: number | null; meanWords: number | null;
  self: Record<Measure, { first: number | null; last: number | null; change: number | null; n: number; series: Point[] }>;
}

/** Every number for one conversation. `checkins` and `retention` may include other conversations; they are filtered here. */
export function sessionQuant(conv: { id: string; title: string; msgs: Msg[] }, checkins: CheckIn[], retention: RetentionItem[]): SessionQuant {
  const msgs = conv.msgs; const users = msgs.filter(m => m.role === "user"); const bots = msgs.filter(m => m.role === "bot" && m.reply);
  const times = bots.map(m => m.reply!.ts).filter(Boolean).map(t => +new Date(t!)).filter(Number.isFinite).sort((a, b) => a - b);
  const signals = bots.flatMap(m => m.reply!.signals ?? []);
  const confusion = signals.filter(s => s === "CONFUSED" || s === "SIMPLER").length;
  const clar = signals.filter(s => s === "CONFUSED" || s === "SIMPLER" || s === "WANTS_EXAMPLE" || s === "MORE_DETAIL").length;
  const offered = bots.filter(m => m.reply!.teachback).length; const answered = bots.filter(m => m.check); const correct = answered.filter(m => m.check!.correct).length;
  // Turns to understanding: for each topic, answers from its first explanation to the first passed check or "I get it" (1 = first answer).
  const firstSeen = new Map<string, number>(); const solved = new Map<string, number>();
  bots.forEach((m, i) => { const t = m.reply!.topicId; if (!t) return; if (!firstSeen.has(t)) firstSeen.set(t, i);
    if (!solved.has(t) && ((m.check?.correct) || (m.reply!.signals ?? []).includes("UNDERSTOOD"))) solved.set(t, i - firstSeen.get(t)! + 1); });
  const ret = retention.filter(r => r.askedConv === conv.id && r.correct != null);
  const gaps = bots.map(m => (m.reply!.metrics && m.reply!.plan ? Math.abs(m.reply!.metrics.grade - m.reply!.plan.targetGrade) : NaN)).filter(Number.isFinite);
  const words = bots.map(m => m.reply!.metrics?.words ?? NaN).filter(Number.isFinite);
  const mine = checkins.filter(c => c.conv === conv.id).sort((a, b) => a.ts.localeCompare(b.ts));
  const self = Object.fromEntries(MEASURES.map(d => {
    const pts = mine.map((c, i) => ({ c, i, v: normValue(c, d.id) })).filter(p => p.v != null);
    const series = pts.map(p => ({ x: p.i, y: p.v!, label: p.c.phase === "pre" ? "Start" : p.c.phase === "post" ? "End" : `After answer` }));
    const first = series[0]?.y ?? null; const last = series.length > 1 ? series[series.length - 1].y : null;
    return [d.id, { first, last, change: first != null && last != null ? last - first : null, n: series.length, series }];
  })) as SessionQuant["self"];
  return {
    conv: conv.id, title: conv.title, start: times.length ? new Date(times[0]).toISOString() : null, end: times.length ? new Date(times[times.length - 1]).toISOString() : null,
    minutes: times.length > 1 ? r1((times[times.length - 1] - times[0]) / 60000) : null, questions: users.length, answers: bots.length,
    confusionPer10: users.length ? r1((confusion / users.length) * 10) : null, clarifications: clar, revisions: bots.filter(m => m.reply!.revise).length,
    checksOffered: offered, checksAnswered: answered.length, checksCorrect: correct, checkAccuracy: pct(correct, answered.length),
    turnsToUnderstand: solved.size ? r1(mean([...solved.values()])) : null, understoodTopics: solved.size,
    retentionAsked: ret.length, retentionCorrect: ret.filter(r => r.correct).length, retentionRate: pct(ret.filter(r => r.correct).length, ret.length),
    gradeGap: gaps.length ? r1(mean(gaps)) : null, meanWords: words.length ? Math.round(mean(words)) : null, self,
  };
}

export interface Summary { n: number; mean: number | null; ci: [number, number] | null; sd: number | null; }
const summarize = (xs: number[]): Summary => ({ n: xs.length, mean: xs.length ? r1(mean(xs)) : null, ci: xs.length >= 3 ? (bootstrapCI(xs).map(v => r1(v)!) as [number, number]) : null, sd: xs.length >= 2 ? r1(sd(xs)) : null });
/** Least-squares slope per session index (change per session), null with fewer than 3 points. */
export function slope(ys: number[]): number | null {
  if (ys.length < 3) return null; const xs = ys.map((_, i) => i); const mx = mean(xs), my = mean(ys);
  const num = xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0), den = xs.reduce((a, x) => a + (x - mx) ** 2, 0); return den ? r1(num / den) : null;
}

/** Across sessions: within-session change per measure (mean, 95% bootstrap CI, paired effect size dz), and trends. */
export function acrossSessions(sessions: SessionQuant[], checkins: CheckIn[], retention: RetentionItem[]) {
  const ordered = [...sessions].filter(s => s.answers > 0 || MEASURES.some(m => s.self[m.id].n > 0)).sort((a, b) => (a.start ?? "").localeCompare(b.start ?? ""));
  const change = Object.fromEntries(MEASURES.map(d => {
    const deltas = ordered.map(s => s.self[d.id].change).filter((v): v is number => v != null);
    const sm = summarize(deltas); const dz = deltas.length >= 2 && sd(deltas) > 0 ? r1(mean(deltas) / sd(deltas)) : null;
    const lasts = ordered.map(s => s.self[d.id].last ?? s.self[d.id].first).filter((v): v is number => v != null);
    return [d.id, { ...sm, dz, trend: slope(lasts), bySession: ordered.map((s, i) => ({ x: i, y: s.self[d.id].last ?? s.self[d.id].first ?? NaN, label: s.title })).filter(p => Number.isFinite(p.y)) }];
  })) as Record<Measure, Summary & { dz: number | null; trend: number | null; bySession: Point[] }>;
  const answered = ordered.reduce((a, s) => a + s.checksAnswered, 0), correct = ordered.reduce((a, s) => a + s.checksCorrect, 0);
  const rAsked = retention.filter(r => r.correct != null); const rCorrect = rAsked.filter(r => r.correct).length;
  const ac = wilson(correct, answered), rc = wilson(rCorrect, rAsked.length);
  return {
    sessions: ordered.length, checkins: checkins.length, change,
    accuracy: { k: correct, n: answered, pct: pct(correct, answered), ci: ac ? ac.map(v => Math.round(v * 100)) as [number, number] : null, bySession: ordered.map((s, i) => ({ x: i, y: s.checkAccuracy ?? NaN, label: s.title })).filter(p => Number.isFinite(p.y)) },
    retention: { k: rCorrect, n: rAsked.length, pct: pct(rCorrect, rAsked.length), ci: rc ? rc.map(v => Math.round(v * 100)) as [number, number] : null, meanGapTurns: rAsked.length ? r1(mean(rAsked.map(r => r.gapTurns ?? NaN).filter(Number.isFinite))) : null },
    confusionPer10: summarize(ordered.map(s => s.confusionPer10).filter((v): v is number => v != null)),
    turnsToUnderstand: summarize(ordered.map(s => s.turnsToUnderstand).filter((v): v is number => v != null)),
    gradeGap: summarize(ordered.map(s => s.gradeGap).filter((v): v is number => v != null)),
    minutes: summarize(ordered.map(s => s.minutes).filter((v): v is number => v != null)),
    activeDays: new Set(ordered.map(s => (s.start ?? "").slice(0, 10)).filter(Boolean)).size,
  };
}

export const QUANT_COLUMNS = ["conversation", "start", "minutes", "questions", "answers", "confusion_per_10", "clarifications", "revisions", "checks_offered", "checks_answered", "checks_correct", "check_accuracy_pct", "turns_to_understand", "retention_asked", "retention_correct", "retention_pct", "grade_gap", "mean_words", ...MEASURES.flatMap(m => [`${m.id}_first`, `${m.id}_last`, `${m.id}_change`])];
export function quantRow(s: SessionQuant): (string | number | null)[] {
  return [s.conv, s.start, s.minutes, s.questions, s.answers, s.confusionPer10, s.clarifications, s.revisions, s.checksOffered, s.checksAnswered, s.checksCorrect, s.checkAccuracy, s.turnsToUnderstand, s.retentionAsked, s.retentionCorrect, s.retentionRate, s.gradeGap, s.meanWords, ...MEASURES.flatMap(m => [s.self[m.id].first, s.self[m.id].last, s.self[m.id].change])];
}
export const toCsv = (rows: (string | number | null)[][]) => rows.map(r => r.map(v => (v == null ? "" : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v))).join(",")).join("\n");
