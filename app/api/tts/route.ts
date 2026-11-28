// Read-aloud for one chunk of an answer: OpenRouter audio model → verified WAV.
// 200 audio/wav when the spoken words match the text; 422 when they don't (the client then uses the device voice);
// 503 when no key is configured or the model is unreachable.
import { NextResponse } from "next/server";
import { clientIp, limited } from "@/lib/ratelimit";
import { maxAudioBytes, sameWords, trimSilence, TTS_MODEL, ttsMessages, VOICES, wav } from "@/lib/voice";

export const maxDuration = 60;
const BASE = () => process.env.OPENROUTER_BASE || "https://openrouter.ai/api/v1";

export async function POST(req: Request) {
  if (limited("tts:" + clientIp(req), 90)) return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  const key = process.env.OPENROUTER_API_KEY; if (!key) return NextResponse.json({ error: "No voice key configured" }, { status: 503 });
  let b: { text?: unknown; voice?: unknown };
  try { b = await req.json(); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }
  const text = typeof b.text === "string" ? b.text.trim().slice(0, 420) : ""; if (!text) return NextResponse.json({ error: "Missing text" }, { status: 400 });
  const voice = VOICES.some(v => v.id === b.voice) ? (b.voice as string) : "marin";
  const messages = ttsMessages(text);
  try {
    const r = await fetch(`${BASE()}/chat/completions`, { method: "POST", signal: AbortSignal.any([req.signal, AbortSignal.timeout(30000)]),
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json", "x-title": "Pediatric oncology education prototype" },
      body: JSON.stringify({ model: TTS_MODEL(), stream: true, temperature: 0, modalities: ["text", "audio"], audio: { voice, format: "pcm16" }, messages }) });
    if (!r.ok || !r.body) return NextResponse.json({ error: `Voice model HTTP ${r.status}` }, { status: 503 });
    const reader = r.body.getReader(); const dec = new TextDecoder(); let buf = ""; let transcript = ""; const parts: Uint8Array[] = []; let size = 0; const cap = maxAudioBytes(text);
    const take = (line: string) => {
      if (!line.startsWith("data:")) return; const p = line.slice(5).trim(); if (!p || p === "[DONE]") return;
      try { const a = JSON.parse(p)?.choices?.[0]?.delta?.audio; if (!a) return; if (a.transcript) transcript += a.transcript;
        if (a.data) { const bin = Buffer.from(a.data, "base64"); parts.push(bin); size += bin.length; } } catch { /* keep-alive or partial line */ }
    };
    for (;;) {
      const { done, value } = await reader.read(); if (done) break; buf += dec.decode(value, { stream: true });
      let i: number; while ((i = buf.search(/\r?\n/)) >= 0) { take(buf.slice(0, i)); buf = buf.slice(i + (buf[i] === "\r" ? 2 : 1)); }
      // Stop early if the model has clearly started saying more than the text (for example, answering a question).
      if (transcript.length > text.length * 1.5 + 40 || size > cap) { await reader.cancel().catch(() => {}); break; }
    }
    if (buf) take(buf);
    // Safety: no audio leaves the server unless the transcript says the same words as the text.
    if (!sameWords(text, transcript)) return NextResponse.json({ error: "Voice did not match the text", transcript: transcript.slice(0, 200) }, { status: 422 });
    const all = new Uint8Array(size); let o = 0; for (const p of parts) { all.set(p, o); o += p.length; }
    const pcm = trimSilence(all.slice(0, Math.min(size, cap) & ~1));
    return new Response(Buffer.from(wav(pcm)), { headers: { "content-type": "audio/wav", "cache-control": "private, max-age=3600", "x-voice": voice } });
  } catch (e) { return NextResponse.json({ error: e instanceof Error ? e.name : "failed" }, { status: 503 }); }
}
