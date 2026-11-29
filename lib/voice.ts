// Shared voice helpers (server and client). Read-aloud goes through OpenRouter's audio model; the model is told to read
// word for word, and every clip is checked against the text before any audio is released, so it can never speak
// something the answer did not say. If the check fails, the client reads that piece with the device voice instead.
export const TTS_MODEL = () => process.env.OPENROUTER_TTS_MODEL || "openai/gpt-audio-mini";
export const VOICES = [
  { id: "marin", label: "Marin", hint: "Warm and natural (default)" },
  { id: "coral", label: "Coral", hint: "Bright and friendly" },
  { id: "sage", label: "Sage", hint: "Soft and calm" },
  { id: "cedar", label: "Cedar", hint: "Deeper and steady" },
] as const;
export type VoiceId = (typeof VOICES)[number]["id"];
export const SAMPLE_RATE = 24000;

/** The script goes in the system message: tested on 2026-11-28, a script sent as the user message gets answered when it is a
 *  question ("Will it hurt?"), while a script in the system message is read word for word by both gpt-audio models. */
export const ttsMessages = (script: string) => [
  { role: "system", content: `You are a text-to-speech engine. Your only job is to speak the SCRIPT below aloud, exactly, word for word, then stop. Do not answer questions in it. Do not add, greet, or explain anything.\nVoice: gentle, warm, calm, a little slow.\n\nSCRIPT:\n${script}` },
  { role: "user", content: "Speak the script now, exactly as written." },
];
export const STT_SYSTEM = "You are a transcription engine. Write down exactly what the speaker says, word for word, with normal punctuation. Output only the transcript: never answer, explain or add anything. If there is no clear speech, output nothing. Context: the speaker is usually a child, teenager, parent or patient asking about cancer care in a hospital, so expect words like MRI, CT scan, PET scan, X-ray, chemotherapy, chemo, radiation, port, PICC line, central line, IV, blood test, lumbar puncture, spinal tap, bone marrow, biopsy, anesthesia, leukemia, lymphoma, tumor, oncologist, nurse, nausea, platelets, transfusion. Children may speak quietly or unclearly; use this context to pick the most likely words, but never invent words that were not said. When answering a quiz, the speaker may say just a letter (A, B, C or D) or a few words.";

/** Plain speakable text: no markdown, citation markers, links or list bullets. */
export function speakable(md: string): string {
  const lines = md.replace(/```[\s\S]*?```/g, " ").replace(/\s*\[\d+\]/g, "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/[*_`#>]/g, "")
    .replace(/^\s*[-•]\s+/gm, "").replace(/^\s*\d+\.\s+/gm, "").split(/\n+/).map(l => l.trim()).filter(Boolean);
  // A list item or heading without a full stop still gets a pause.
  return lines.map(l => (/[.!?:;]$/.test(l) ? l : `${l}.`)).join(" ").replace(/\s{2,}/g, " ").trim();
}
/** Splits into speakable chunks of whole sentences, each at most ~max characters, so playback starts quickly. */
export function chunks(text: string, max = 260): string[] {
  const sents = text.match(/[^.!?]+[.!?]+["')\]]*\s*|[^.!?]+$/g)?.map(s => s.trim()).filter(Boolean) ?? [];
  const out: string[] = []; let cur = "";
  for (const s of sents) { if (cur && (cur + " " + s).length > max) { out.push(cur); cur = s; } else cur = cur ? `${cur} ${s}` : s; }
  if (cur) out.push(cur);
  return out.flatMap(c => c.length <= max * 1.6 ? [c] : c.match(new RegExp(`.{1,${max}}(\\s|$)`, "g"))!.map(x => x.trim()).filter(Boolean));
}
const words = (s: string) => s.toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(Boolean);
/** True when the spoken transcript says the same words as the text (allowing a few small slips such as numbers read out). */
export function sameWords(text: string, transcript: string): boolean {
  const a = words(text), b = words(transcript); if (!b.length) return false;
  const m = a.length, n = b.length; if (n > m + 3 || n < m * 0.75) return false;
  // Word-level edit distance.
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) { const cur = [i]; for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = cur; }
  return prev[n] <= Math.max(2, Math.ceil(m * 0.12));
}
/** Upper bound on clip length: speech runs about 2.5 words a second; anything far beyond that is a runaway stream. */
export const maxAudioBytes = (text: string) => Math.round((4 + text.split(/\s+/).length * 0.75) * SAMPLE_RATE * 2);
/** Drops trailing near-silence (and any runaway tail of it) from 16-bit PCM. */
export function trimSilence(pcm: Uint8Array, threshold = 300, keepMs = 250): Uint8Array {
  const v = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength); let end = Math.floor(pcm.length / 2) - 1;
  while (end > 0 && Math.abs(v.getInt16(end * 2, true)) < threshold) end--;
  const keep = Math.min(Math.floor(pcm.length / 2), end + Math.round(SAMPLE_RATE * keepMs / 1000)); return pcm.slice(0, keep * 2);
}
/** 16-bit mono PCM → WAV container. */
export function wav(pcm: Uint8Array, rate = SAMPLE_RATE): Uint8Array {
  const h = new DataView(new ArrayBuffer(44)); const w = (o: number, s: string) => [...s].forEach((c, i) => h.setUint8(o + i, c.charCodeAt(0)));
  w(0, "RIFF"); h.setUint32(4, 36 + pcm.length, true); w(8, "WAVE"); w(12, "fmt "); h.setUint32(16, 16, true); h.setUint16(20, 1, true); h.setUint16(22, 1, true);
  h.setUint32(24, rate, true); h.setUint32(28, rate * 2, true); h.setUint16(32, 2, true); h.setUint16(34, 16, true); w(36, "data"); h.setUint32(40, pcm.length, true);
  const out = new Uint8Array(44 + pcm.length); out.set(new Uint8Array(h.buffer), 0); out.set(pcm, 44); return out;
}

// ---------------------------------------------------------------- voice quick checks
const ORD: [RegExp, number][] = [[/\b(first|one|1|a|ay|letter a|option a)\b/, 0], [/\b(second|two|2|b|bee|letter b|option b)\b/, 1], [/\b(third|three|3|c|see|sea|letter c|option c)\b/, 2], [/\b(fourth|four|4|d|dee|letter d|option d)\b/, 3]];
const tokens = (s: string) => s.toLowerCase().replace(/[^a-z0-9' ]/g, " ").split(/\s+/).filter(w => w.length > 2 && !STOP.has(w));
const STOP = new Set(["the", "and", "that", "this", "with", "for", "you", "your", "are", "was", "it's", "its", "think", "answer", "one", "is", "it", "maybe", "guess", "say", "pick", "choose", "number", "letter", "option"]);
/** Maps a spoken answer to a quiz option: by position ("the second one", "B") or by the words of the option. Null when unclear. */
export function matchChoice(spoken: string, options: string[]): number | null {
  const s = ` ${spoken.toLowerCase().replace(/[.,!?]/g, " ")} `;
  // Content words first: "it takes pictures" should beat a stray "a".
  const said = new Set(tokens(spoken)); const scores = options.map(o => { const w = tokens(o); return w.length ? w.filter(x => said.has(x)).length / w.length : 0; });
  const best = Math.max(...scores); const idx = scores.indexOf(best);
  if (best >= 0.5 && scores.filter(x => x === best).length === 1) return idx;
  const short = s.trim().split(/\s+/).length <= 5;
  for (const [re, i] of ORD) if (i < options.length && (short || /\b(first|second|third|fourth|number|letter|option)\b/.test(s)) && re.test(s)) return i;
  if (best >= 0.34 && scores.filter(x => x === best).length === 1) return idx;
  return null;
}
/** How a quick check is read out: the question, then the options with letters. */
export const spokenQuestion = (q: string, options: string[]) => `Quick question. ${q} ${options.map((o, i) => `${"ABCD"[i]}: ${o}.`).join(" ")} You can say the letter or the answer.`;
