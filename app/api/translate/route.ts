// Interface translation: short UI strings (menus, buttons, headings, page text) → the chosen language. Chat answers are
// already written in that language by the chat pipeline, so they are never sent here. Results are cached per language on
// the server (and on the device), so each string is translated once.
import { NextResponse } from "next/server";
import { clientIp, limited } from "@/lib/ratelimit";
import { generate, pickLLM } from "@/lib/llm";
import { LANGS } from "@/lib/langs";

export const maxDuration = 60;
const cache = new Map<string, string>();   // `${lang}\u0000${text}` → translation
const MAX_ITEMS = 60, MAX_LEN = 4000;

export async function POST(req: Request) {
  if (limited("tr:" + clientIp(req), 150)) return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  const b = await req.json().catch(() => null) as { lang?: unknown; strings?: unknown } | null;
  const lang = LANGS.find(l => l.code === b?.lang && l.code !== "en");
  const strings = Array.isArray(b?.strings) ? (b!.strings as unknown[]).filter((s): s is string => typeof s === "string" && s.trim().length > 0 && s.length <= MAX_LEN).slice(0, MAX_ITEMS) : [];
  if (!lang || !strings.length) return NextResponse.json({ error: "Need a supported language and some text" }, { status: 400 });
  const out: Record<string, string> = {}; const todo: string[] = [];
  for (const s of strings) { const hit = cache.get(`${lang.code}\u0000${s}`); if (hit) out[s] = hit; else todo.push(s); }
  if (todo.length) {
    const llm = pickLLM(); if (!llm) return NextResponse.json({ out, error: "No model configured" }, { status: Object.keys(out).length ? 200 : 503 });
    const system = `Translate text (usually English, sometimes another language) into ${lang.name} for a children's hospital education app used by children, parents and clinicians.
Rules: translate each item faithfully and naturally, keeping it about the same length; keep the meaning of medical words exact (use the standard ${lang.name} term, and keep abbreviations like MRI, CT, PET, IV, PICC as they are); keep numbers, IDs, emoji, punctuation, "Onconnect" and any {placeholders} unchanged; keep leading and trailing spaces; keep markdown and line breaks; do not add explanations. Longer items may be whole paragraphs of patient education: translate them completely and accurately.
Input is a JSON array of strings. Output only a JSON array of the same length with the translations in the same order.`;
    const g = await generate(llm, system, [{ role: "user", text: JSON.stringify(todo) }], { timeout: 45000, maxOutputTokens: 6000 });
    let arr: unknown = null; try { const m = g.text?.match(/\[[\s\S]*\]/); arr = m ? JSON.parse(m[0]) : null; } catch { arr = null; }
    if (Array.isArray(arr) && arr.length === todo.length) {
      todo.forEach((s, i) => { const t = arr![i]; if (typeof t === "string" && t.trim() && t.length < s.length * 4 + 40) { out[s] = t; cache.set(`${lang.code}\u0000${s}`, t); } });
    } else if (!Object.keys(out).length) return NextResponse.json({ error: g.error ?? "Translation failed" }, { status: 502 });
  }
  return NextResponse.json({ out });
}
