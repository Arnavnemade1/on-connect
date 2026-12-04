"use client";
// Loads what a parent or physician may see about linked patients. Row level security decides what comes back: for example a
// parent of a teen gets no chats unless the teen shares them. The insights are simple, explainable rules over that data.
import { supabase } from "@/lib/supabase/client";
import { acrossSessions, MEASURES, normValue, type CheckIn } from "@/lib/quant";
import { remoteSessions, toCheckin, toRetention, type CheckinRow, type CheckRowLite, type ConvRowLite, type MsgRowLite, type RetentionRow } from "@/lib/remote";
import type { Assignment, CareQ } from "@/components/CareTeam";
import { TOPICS } from "@/lib/content";

export interface PatientCtx { patient_id: string; author_id: string; kind: "physician" | "parent"; diagnosis: string | null; body: string; culture?: string | null; updated_at: string }
export interface Patient {
  id: string; username: string | null; publicId: string | null; age: string | null; type: string; pseudonym: string | null;
  convs: ConvRowLite[]; msgs: MsgRowLite[]; checks: CheckRowLite[]; checkins: CheckinRow[]; retention: RetentionRow[];
  assignments: Assignment[]; questions: CareQ[]; context: PatientCtx[]; shares?: boolean; linkedAt?: string;
}

export async function loadPatients(ids: string[]): Promise<Patient[]> {
  const sb = supabase(); if (!sb || !ids.length) return [];
  const q = <T,>(p: PromiseLike<{ data: T[] | null }>) => p.then(r => r.data ?? []);
  const [p, cv, m, k, ci, r, a, cq, cx] = await Promise.all([
    q(sb.from("profiles").select("user_id,username,public_id,age_band,account_type,pseudonym").in("user_id", ids)),
    q(sb.from("conversations").select("user_id,id,title,created_at").in("user_id", ids).limit(3000)),
    q(sb.from("messages").select("user_id,id,conversation_id,role,content,report,created_at").in("user_id", ids).order("created_at").limit(8000)),
    q(sb.from("comprehension_checks").select("*").in("user_id", ids).limit(5000)),
    q(sb.from("checkins").select("*").in("user_id", ids).limit(5000)), q(sb.from("retention_checks").select("*").in("user_id", ids).limit(5000)),
    q(sb.from("assignments").select("*").in("patient_id", ids).order("created_at", { ascending: false }).limit(2000)),
    q(sb.from("care_questions").select("*").in("patient_id", ids).order("created_at", { ascending: false }).limit(2000)),
    q(sb.from("patient_context").select("*").in("patient_id", ids)),
  ]);
  type P = { user_id: string; username: string | null; public_id: string | null; age_band: string | null; account_type: string; pseudonym: string | null };
  return ids.map(id => { const pr = (p as P[]).find(x => x.user_id === id); const by = <T extends { user_id?: string; patient_id?: string }>(rows: unknown[]) => (rows as T[]).filter(x => (x.user_id ?? x.patient_id) === id);
    return { id, username: pr?.username ?? null, publicId: pr?.public_id ?? null, age: pr?.age_band ?? null, type: pr?.account_type ?? "child", pseudonym: pr?.pseudonym ?? null,
      convs: by<ConvRowLite>(cv), msgs: by<MsgRowLite>(m), checks: by<CheckRowLite>(k), checkins: by<CheckinRow>(ci), retention: by<RetentionRow>(r),
      assignments: by<Assignment>(a), questions: by<CareQ>(cq), context: by<PatientCtx>(cx) }; });
}

export function summarize(pt: Patient) {
  const checkins: CheckIn[] = pt.checkins.map(toCheckin); const ret = pt.retention.map(toRetention);
  const sessions = remoteSessions(pt.id, pt.convs, pt.msgs, pt.checks, checkins, ret);
  const x = acrossSessions(sessions, checkins, ret);
  const latest = (id: (typeof MEASURES)[number]["id"]) => { const v = [...checkins].sort((a, b) => b.ts.localeCompare(a.ts)).map(c => normValue(c, id)).find(n => n != null); return v ?? null; };
  const lastActive = [pt.msgs.at(-1)?.created_at, checkins.map(c => c.ts).sort().at(-1)].filter(Boolean).sort().at(-1) ?? null;
  const userQs = pt.msgs.filter(m => m.role === "user");
  const topics = new Map<string, number>(); for (const mm of pt.msgs) { const t = (mm.report as { topicId?: string } | null)?.topicId; if (t) topics.set(t, (topics.get(t) ?? 0) + 1); }
  const missed = new Map<string, number>(); for (const c of pt.checks) if (!c.correct) missed.set(c.topic, (missed.get(c.topic) ?? 0) + 1);
  const confusionMsgs = userQs.filter(mm => /don'?t (get|understand)|confus|simpler|what does .* mean/i.test(mm.content)).length;
  return { sessions, x, checkins, latest, lastActive, questionsAsked: userQs.length, topics: [...topics].sort((a, b) => b[1] - a[1]).map(([id, n]) => ({ id, n, title: TOPICS.find(t => t.id === id)?.title ?? id })),
    missed: [...missed].sort((a, b) => b[1] - a[1]).map(([id, n]) => ({ id, n, title: TOPICS.find(t => t.id === id)?.title ?? id })), confusionMsgs };
}

export interface Flag { level: "high" | "watch" | "ok"; text: string }
/** Plain rules a physician can check: high or rising worry, rising confusion, unanswered questions, skimmed reading, missed checks. */
export function flags(pt: Patient, s: ReturnType<typeof summarize>): Flag[] {
  const out: Flag[] = []; const w = s.latest("worry"), c = s.latest("confusion");
  if (w != null && w >= 75) out.push({ level: "high", text: `High worry at last check-in (${w}/100)` });
  else if ((s.x.change.worry.mean ?? 0) >= 15) out.push({ level: "watch", text: `Worry tends to rise during conversations (+${s.x.change.worry.mean})` });
  if (c != null && c >= 60) out.push({ level: "watch", text: `Still confused at last check-in (${c}/100)` });
  const open = pt.questions.filter(q => !q.answer).length; if (open) out.push({ level: "watch", text: `${open} unanswered question${open > 1 ? "s" : ""}` });
  const skim = pt.assignments.filter(a => a.status === "skimmed").length; if (skim) out.push({ level: "watch", text: `${skim} reading${skim > 1 ? "s" : ""} skimmed` });
  const unopened = pt.assignments.filter(a => a.status === "new" && Date.now() - +new Date(a.created_at) > 3 * 864e5).length; if (unopened) out.push({ level: "watch", text: `${unopened} reading${unopened > 1 ? "s" : ""} not opened after 3 days` });
  if (s.missed[0] && s.missed[0].n >= 2) out.push({ level: "watch", text: `Missed quick checks on ${s.missed[0].title} ${s.missed[0].n} times` });
  return out;
}
