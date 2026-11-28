// Dictation: a short WAV recording → transcript (OpenRouter audio model). The transcript is de-identified before it is
// returned, and the audio is not stored anywhere.
import { NextResponse } from "next/server";
import { clientIp, limited } from "@/lib/ratelimit";
import { deidentify } from "@/lib/deidentify";
import { STT_SYSTEM, TTS_MODEL } from "@/lib/voice";

export const maxDuration = 60;
const BASE = () => process.env.OPENROUTER_BASE || "https://openrouter.ai/api/v1";
const MAX_BYTES = 3_000_000;   // about 90 s of 16 kHz mono 16-bit audio, under the 4.5 MB request limit once base64-encoded

export async function POST(req: Request) {
  if (limited("stt:" + clientIp(req), 40)) return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  const key = process.env.OPENROUTER_API_KEY; if (!key) return NextResponse.json({ error: "No voice key configured" }, { status: 503 });
  const audio = new Uint8Array(await req.arrayBuffer());
  if (audio.length < 1000) return NextResponse.json({ error: "Recording too short" }, { status: 400 });
  if (audio.length > MAX_BYTES) return NextResponse.json({ error: "Recording too long" }, { status: 413 });
  if (String.fromCharCode(...audio.slice(0, 4)) !== "RIFF") return NextResponse.json({ error: "Expected WAV audio" }, { status: 415 });
  const lang = (req.headers.get("x-lang") ?? "en").slice(0, 8);
  try {
    const r = await fetch(`${BASE()}/chat/completions`, { method: "POST", signal: AbortSignal.any([req.signal, AbortSignal.timeout(40000)]),
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json", "x-title": "Pediatric oncology education prototype" },
      body: JSON.stringify({ model: process.env.OPENROUTER_STT_MODEL || TTS_MODEL(), temperature: 0, modalities: ["text"], messages: [
        { role: "system", content: `${STT_SYSTEM}${lang !== "en" ? ` The speaker may use the language with code "${lang}"; transcribe in that language.` : ""}` },
        { role: "user", content: [{ type: "input_audio", input_audio: { data: Buffer.from(audio).toString("base64"), format: "wav" } }] }] }) });
    const j = await r.json().catch(() => null);
    if (!r.ok) return NextResponse.json({ error: `Transcription HTTP ${r.status}` }, { status: 503 });
    const raw = String(j?.choices?.[0]?.message?.content ?? "").trim().slice(0, 2000);
    const di = deidentify(raw);
    return NextResponse.json({ text: di.text, redactions: di.redactions });
  } catch (e) { return NextResponse.json({ error: e instanceof Error ? e.name : "failed" }, { status: 503 }); }
}
