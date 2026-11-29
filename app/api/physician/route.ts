// Physician assistant: drafts a summary of a linked patient's learning data and suggests context and readings to send.
// Only approved physicians (app_metadata.role) can call it. Input is already de-identified and is de-identified again here.
// Nothing is saved or sent to the patient: the physician reviews and edits every suggestion first.
import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { clientIp, limited } from "@/lib/ratelimit";
import { generate, pickLLM } from "@/lib/llm";
import { deidentify } from "@/lib/deidentify";
import { TOPICS } from "@/lib/content";

export const maxDuration = 60;
interface Body { patientId: string; age: string | null; type: string; stats: Record<string, unknown>; questions: string[]; context: string; ask?: "summary" | "assignment"; topicId?: string | null }

export async function POST(req: Request) {
  if (limited(clientIp(req))) return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  const sb = await supabaseServer(); if (!sb) return NextResponse.json({ error: "not configured" }, { status: 503 });
  const { data } = await sb.auth.getUser(); const role = String((data.user?.app_metadata as Record<string, unknown> | undefined)?.role ?? "");
  if (role !== "physician" && role !== "admin") return NextResponse.json({ error: "Approved physician accounts only" }, { status: 403 });
  let b: Body; try { b = await req.json(); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }
  // The physician must be linked to this patient (checked through row level security as the physician).
  const { data: link } = await sb.from("physician_links").select("patient_id").eq("physician_id", data.user!.id).eq("patient_id", String(b.patientId ?? "")).maybeSingle();
  if (!link && role !== "admin") return NextResponse.json({ error: "Not linked to this patient" }, { status: 403 });
  const llm = pickLLM(); if (!llm) return NextResponse.json({ error: "No model configured" }, { status: 503 });
  const qs = (Array.isArray(b.questions) ? b.questions : []).slice(-60).map(q => deidentify(String(q).slice(0, 300)).text);
  const reader = b.type === "adult" ? "an adult patient" : `a child aged ${b.age ?? "unknown"}`;
  const topic = b.topicId ? TOPICS.find(t => t.id === b.topicId) : null;
  if (b.ask === "assignment") {
    const level = b.type === "adult" ? "16-18" : (b.age ?? "9-12") as keyof NonNullable<typeof topic>["why"];
    const system = `You write short patient-education readings that a physician will review before sending. Reader: ${reader}. Write at their reading level (${b.type === "adult" ? "about grade 8" : `ages ${b.age}`}), warm and honest, 120 to 250 words, simple markdown (short paragraphs, a few bullets). Only general education; no doses, no prognosis, no individual medical advice. Return JSON only: {"title": string, "body": string}.`;
    const user = `${topic ? `Topic: ${topic.title}. Approved content for this age: ${topic.why[level] ?? ""} Steps: ${topic.steps.join(" | ")}` : "Topic: the patient's main areas of confusion."}\nPhysician's context: ${deidentify(String(b.context ?? "").slice(0, 1500)).text}\nRecent patient questions: ${qs.join(" | ")}`;
    const g = await generate(llm, system, [{ role: "user", text: user }], { timeout: 40000, maxOutputTokens: 900 });
    const j = parse(g.text); return j?.title ? NextResponse.json({ title: String(j.title).slice(0, 120), body: String(j.body ?? "").slice(0, 6000) }) : NextResponse.json({ error: g.error ?? "Could not draft" }, { status: 502 });
  }
  const system = `You help a physician review ${reader} who uses an education app before and during cancer care. You get the patient's full learning record: every conversation's report, self-report check-ins over time (0-100: worry and confusion lower is better; confidence and understanding higher is better), quick checks and delayed memory checks by topic, what each answer adapted to (confusion signals, feelings the patient expressed, reading level), questions they sent to the care team, assigned readings and whether they were actually read, and context already on their profile.
Analyze it as a whole. Use only the data given and say when there is too little data to tell. Be concise and clinical. Do not diagnose and do not recommend treatment; focus on understanding, worry, improvement over time, unmet needs and what to explain next. Cite numbers and dates where they support a point.
Return JSON only: {"summary": string (3-5 sentences), "progress": string (how understanding, confusion, worry and confidence changed across conversations and over time, with numbers), "understanding": {"solid": string[] (max 4 topics or ideas they understand), "shaky": string[] (max 4 they are still unsure about)}, "feelings": string (1-3 sentences on worry and confidence, including feelings they expressed), "needs": string[] (max 4 unmet information or support needs), "concerns": string[] (max 4 things worth a closer look), "talkingPoints": string[] (max 4 things to cover at the next visit), "suggestedContext": string (2-3 sentences the physician could add to the patient's profile so the app explains things in the right context; mark anything uncertain as "confirm"), "suggestedReadings": [{"title": string, "why": string, "topicId": string | null}] (max 3; topicId one of ${TOPICS.map(t => t.id).join(", ")} or null)}.`;
  const user = `Full learning record (JSON): ${JSON.stringify(b.stats).slice(0, 14000)}\nThe patient's questions in the app, oldest to newest (de-identified): ${qs.join(" | ") || "none visible"}\nContext on their profile: ${deidentify(String(b.context ?? "").slice(0, 2000)).text || "none"}`;
  const g = await generate(llm, system, [{ role: "user", text: user }], { timeout: 50000, maxOutputTokens: 1600 });
  const j = parse(g.text); return j?.summary ? NextResponse.json(j) : NextResponse.json({ error: g.error ?? "Could not summarize" }, { status: 502 });
}
function parse(t?: string): Record<string, unknown> | null { if (!t) return null; const m = t.match(/\{[\s\S]*\}/); try { return m ? JSON.parse(m[0]) : null; } catch { return null; } }
