// Rebuilds sessions from Supabase rows so the same metric code (lib/quant.ts) runs for the parent view and for researchers.
import type { Msg } from "./store";
import type { Reply } from "./engine";
import { MEASURES, sessionQuant, type CheckIn, type Measure, type RetentionItem, type SessionQuant } from "./quant";

export interface MsgRowLite { user_id: string; id: string; conversation_id: string; role: "user" | "assistant"; content: string; report: Record<string, unknown> | null; created_at: string; }
export interface ConvRowLite { user_id: string; id: string; title: string | null; created_at: string; }
export interface CheckRowLite { user_id: string; conversation_id: string | null; message_id: string | null; topic: string; question: string; choice: number; correct: boolean; ts: string; }
export interface CheckinRow { id: string; user_id: string; conversation_id: string | null; message_id: string | null; phase: CheckIn["phase"]; who: CheckIn["who"]; scale: 4 | 10; worry: number | null; confusion: number | null; confidence: number | null; understanding: number | null; ts: string; }
export interface RetentionRow { id: string; user_id: string; topic: string; question: string; conversation_id: string | null; asked_conversation: string | null; created_turn: number | null; due_turn: number | null; created_at: string | null; asked_at: string | null; choice: number | null; correct: boolean | null; gap_turns: number | null; gap_minutes: number | null; }

export const toCheckin = (r: CheckinRow): CheckIn => ({ id: r.id, ts: r.ts, conv: r.conversation_id, msgId: r.message_id, phase: r.phase, who: r.who, scale: r.scale,
  values: Object.fromEntries(MEASURES.map(m => [m.id, r[m.id as Measure]]).filter(([, v]) => v != null)) as CheckIn["values"] });
export const toRetention = (r: RetentionRow): RetentionItem => ({ id: r.id, topic: r.topic, q: r.question, options: [], answer: -1, conv: r.conversation_id, createdTurn: r.created_turn ?? 0, dueTurn: r.due_turn ?? 0,
  createdAt: r.created_at ?? "", askedAt: r.asked_at ?? undefined, askedConv: r.asked_conversation, choice: r.choice ?? undefined, correct: r.correct ?? undefined, gapTurns: r.gap_turns ?? undefined, gapMinutes: r.gap_minutes ?? undefined });

/** One SessionQuant per conversation for one user. Conversations hidden by privacy rules still count through their check-ins. */
export function remoteSessions(uid: string, convs: ConvRowLite[], msgs: MsgRowLite[], checks: CheckRowLite[], checkins: CheckIn[], retention: RetentionItem[]): SessionQuant[] {
  const mine = msgs.filter(m => m.user_id === uid); const ids = new Set([...convs.filter(c => c.user_id === uid).map(c => c.id), ...checkins.map(c => c.conv).filter((c): c is string => !!c)]);
  return [...ids].map(id => {
    const rows = mine.filter(m => m.conversation_id === id).sort((a, b) => a.created_at.localeCompare(b.created_at));
    const out: Msg[] = rows.map(m => {
      if (m.role === "user") return { id: m.id, role: "user", text: m.content };
      const r = (m.report ?? {}) as Record<string, unknown>; const k = checks.find(c => c.user_id === uid && c.message_id === m.id);
      const reply = { ...r, text: m.content, id: m.id, ts: m.created_at, topicId: (r.topic as string) ?? null, conv: id, signals: (r.signals as Reply["signals"]) ?? [], trace: [], used: [], changed: [], notDone: [], adaptations: (r.adaptations as string[]) ?? [], safety: (r.safety as string) ?? null, source: null, memory: {} as Reply["memory"],
        teachback: r.teachback ? { topic: (r.teachback as { topic: string }).topic, q: { q: (r.teachback as { question: string }).question, options: [], answer: 0 }, index: 0 } : null } as Reply;
      return { id: m.id, role: "bot", text: m.content, reply, check: k ? { topic: k.topic, q: k.question, choice: k.choice, correct: k.correct, ts: k.ts } : undefined };
    });
    const title = convs.find(c => c.user_id === uid && c.id === id)?.title ?? "Private conversation";
    return sessionQuant({ id, title, msgs: out }, checkins, retention);
  });
}
