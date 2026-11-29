// Rewrites a procedure page's approved text at a reader's age. It may only reword: no new facts, same number of items.
// Results are cached per topic and age (the approved text is the same for everyone), so each pair is generated once.
import { NextResponse } from "next/server";
import { clientIp, limited } from "@/lib/ratelimit";
import { generate, pickLLM } from "@/lib/llm";
import { TOPICS, LEVELS } from "@/lib/content";
import { PROC } from "@/lib/more";
import { metrics } from "@/lib/metrics";
import { BASE_GRADE } from "@/lib/engine";

export const maxDuration = 60;
type Sections = Record<string, string[]>;
const cache = new Map<string, Sections>();

export async function POST(req: Request) {
  if (limited(clientIp(req))) return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  const b = await req.json().catch(() => null) as { topicId?: string; age?: string } | null;
  const t = TOPICS.find(x => x.id === b?.topicId); const age = LEVELS.find(l => l === b?.age);
  if (!t || !age) return NextResponse.json({ error: "Unknown topic or age" }, { status: 400 });
  const key = `${t.id}:${age}`; const hit = cache.get(key); if (hit) return NextResponse.json({ sections: hit, cached: true });
  const d = PROC[t.id];
  const src: Sections = { steps: t.steps, ...(d ? { purpose: [d.purpose], before: d.before, experience: d.experience, after: d.after } : {}) };
  const llm = pickLLM(); if (!llm) return NextResponse.json({ error: "No model configured" }, { status: 503 });
  const target = BASE_GRADE[LEVELS.indexOf(age)];
  const system = `Rewrite patient-education text for a child aged ${age} (about reading grade ${target}). Rules: only reword what is given; do not add, remove or change any medical fact; keep every item, in the same order, one rewritten item per original item; short sentences, everyday words, warm and honest; no promises about outcomes. Return JSON only, with exactly the same keys and the same number of items per key.`;
  const g = await generate(llm, system, [{ role: "user", text: JSON.stringify(src) }], { timeout: 45000, maxOutputTokens: 1800 });
  let out: Sections | null = null;
  try { const m = g.text?.match(/\{[\s\S]*\}/); out = m ? JSON.parse(m[0]) : null; } catch { out = null; }
  // Validate the shape: same keys, same counts, strings only, and actually easier to read than the original.
  const ok = out && Object.keys(src).every(k => Array.isArray(out![k]) && out![k].length === src[k].length && out![k].every(s => typeof s === "string" && s.length > 2 && s.length < 600));
  if (!ok) return NextResponse.json({ error: g.error ?? "Could not simplify" }, { status: 502 });
  const before = metrics(Object.values(src).flat().join(" ")).grade, after = metrics(Object.values(out!).flat().join(" ")).grade;
  if (after > before) return NextResponse.json({ error: "The rewrite was not simpler" }, { status: 502 });
  cache.set(key, out!); return NextResponse.json({ sections: out, gradeBefore: before, gradeAfter: after });
}
