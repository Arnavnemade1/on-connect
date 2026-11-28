import { describe, expect, it } from "vitest";
import { acrossSessions, askAfter, isDue, norm, sessionQuant, slope, turnMeasures, type CheckIn, type RetentionItem } from "@/lib/quant";
import type { Msg } from "@/lib/store";
import type { Reply } from "@/lib/engine";

const reply = (o: Partial<Reply>): Reply => ({ text: "x", topicId: "mri", used: [], changed: [], notDone: [], adaptations: [], safety: null, source: null, trace: [], memory: {} as Reply["memory"], signals: [], ...o });
const bot = (id: string, o: Partial<Reply>, check?: Msg["check"]): Msg => ({ id, role: "bot", text: "a", reply: reply({ id, ...o }), check });
const user = (id: string): Msg => ({ id, role: "user", text: "q" });
const ci = (conv: string, phase: CheckIn["phase"], ts: string, values: CheckIn["values"], who: CheckIn["who"] = "child"): CheckIn => ({ id: ts, ts, conv, msgId: null, phase, who, scale: who === "child" ? 4 : 10, values });

describe("quant", () => {
  it("normalizes child and caregiver scales to 0-100", () => { expect(norm(2, 4)).toBe(50); expect(norm(7, 10)).toBe(70); });
  it("asks after every second answer and rotates measures", () => {
    expect([1, 2, 3, 4].map(askAfter)).toEqual([false, true, false, true]);
    expect(turnMeasures(1)).not.toEqual(turnMeasures(2));
  });
  it("schedules retention five answers later or in the next conversation", () => {
    const r: RetentionItem = { id: "r", topic: "mri", q: "q", options: [], answer: 0, conv: "c1", createdTurn: 2, dueTurn: 7, createdAt: "" };
    expect(isDue(r, "c1", 6)).toBe(false); expect(isDue(r, "c1", 7)).toBe(true); expect(isDue(r, "c2", 0)).toBe(true); expect(isDue({ ...r, correct: true }, "c2", 9)).toBe(false);
  });
  it("computes session metrics", () => {
    const msgs = [user("u1"), bot("b1", { ts: "2026-11-28T10:00:00Z", signals: [], teachback: { topic: "mri", q: { q: "", options: [], answer: 0 }, index: 0 }, metrics: { words: 100, sentences: 5, avgSentence: 20, grade: 6, terms: 1 }, plan: { targetGrade: 5 } as Reply["plan"] }, { topic: "mri", q: "", choice: 1, correct: false, ts: "" }),
      user("u2"), bot("b2", { ts: "2026-11-28T10:06:00Z", signals: ["CONFUSED"], revise: "changed", teachback: { topic: "mri", q: { q: "", options: [], answer: 0 }, index: 1 } }, { topic: "mri", q: "", choice: 0, correct: true, ts: "" })];
    const q = sessionQuant({ id: "c1", title: "t", msgs }, [ci("c1", "pre", "2026-11-28T09:59:00Z", { worry: 3, understanding: 1 }), ci("c1", "post", "2026-11-28T10:07:00Z", { worry: 1, understanding: 3 })], []);
    expect(q.answers).toBe(2); expect(q.minutes).toBe(6); expect(q.checkAccuracy).toBe(50); expect(q.turnsToUnderstand).toBe(2); expect(q.revisions).toBe(1);
    expect(q.confusionPer10).toBe(5); expect(q.gradeGap).toBe(1);
    expect(q.self.worry).toMatchObject({ first: 75, last: 25, change: -50, n: 2 }); expect(q.self.understanding.change).toBe(50); expect(q.self.confidence.n).toBe(0);
  });
  it("summarizes change across sessions with intervals from three sessions", () => {
    const mk = (id: string, day: string, a: number, b: number) => sessionQuant({ id, title: id, msgs: [user("u"), bot("b" + id, { ts: `${day}T10:00:00Z` })] }, [ci(id, "pre", `${day}T09:00:00Z`, { worry: a }), ci(id, "post", `${day}T11:00:00Z`, { worry: b })], []);
    const s = [mk("a", "2026-11-01", 4, 2), mk("b", "2026-11-02", 3, 2), mk("c", "2026-11-03", 3, 1)];
    const x = acrossSessions(s, [], []);
    expect(x.sessions).toBe(3); expect(x.change.worry.n).toBe(3); expect(x.change.worry.mean).toBeLessThan(0); expect(x.change.worry.ci).not.toBeNull(); expect(x.activeDays).toBe(3);
  });
  it("computes a least-squares slope", () => { expect(slope([10, 20, 30])).toBe(10); expect(slope([1, 2])).toBeNull(); });
});
