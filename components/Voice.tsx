"use client";
// Read-aloud and dictation for the chat. Read-aloud uses the verified OpenRouter voice (one clip per sentence group,
// fetched one ahead so speech flows), and falls back to the most natural device voice for any clip that cannot be verified,
// for non-English answers, or when offline. Dictation records 16 kHz WAV on the device and transcribes it on the server.
import { useCallback, useEffect, useRef, useState } from "react";
import { chunks, speakable, wav, VOICES as VOICE_LIST, type VoiceId } from "@/lib/voice";
import { Loader2, Mic, Square } from "lucide-react";

export interface VoicePrefs { voice: VoiceId; rate: number; auto: boolean; engine: "model" | "device"; }
export const DEFAULT_VOICE: VoicePrefs = { voice: "marin", rate: 1, auto: false, engine: "model" };
const KEY = "onc.voice";
export function readVoice(): VoicePrefs { try { return { ...DEFAULT_VOICE, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") }; } catch { return DEFAULT_VOICE; } }
export function saveVoice(p: VoicePrefs) { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* storage blocked */ } }

/** Prefers the high-quality voices shipped with modern systems (Enhanced/Premium/Natural), then well-known good defaults. */
function deviceVoice(lang: string): SpeechSynthesisVoice | undefined {
  const all = speechSynthesis.getVoices().filter(v => v.lang.toLowerCase().startsWith(lang.slice(0, 2).toLowerCase()));
  const score = (v: SpeechSynthesisVoice) => (/natural|neural/i.test(v.name) ? 6 : 0) + (/premium|enhanced/i.test(v.name) ? 5 : 0) + (/ava|samantha|zoe|serena|allison|google us english|aria|jenny/i.test(v.name) ? 3 : 0) + (v.localService ? 1 : 0);
  return all.sort((a, b) => score(b) - score(a))[0];
}
function deviceSpeak(text: string, lang: string, rate: number, signal: AbortSignal): Promise<void> {
  return new Promise(res => {
    if (typeof speechSynthesis === "undefined" || signal.aborted) return res();
    const u = new SpeechSynthesisUtterance(text); u.lang = lang; u.rate = 0.9 * rate; u.pitch = 1.02; const v = deviceVoice(lang); if (v) u.voice = v;
    u.onend = () => res(); u.onerror = () => res(); signal.addEventListener("abort", () => { speechSynthesis.cancel(); res(); }, { once: true });
    speechSynthesis.speak(u);
  });
}

export function useReadAloud() {
  const [speaking, setSpeaking] = useState<string | null>(null); const [part, setPart] = useState<{ i: number; n: number; text: string } | null>(null);
  const [engineUsed, setEngineUsed] = useState<"model" | "device" | null>(null);
  const ac = useRef<AbortController | null>(null); const audio = useRef<HTMLAudioElement | null>(null);
  const stop = useCallback(() => { ac.current?.abort(); ac.current = null; audio.current?.pause(); try { speechSynthesis.cancel(); } catch { /* unsupported */ } setSpeaking(null); setPart(null); }, []);
  useEffect(() => stop, [stop]);

  const speak = useCallback(async (id: string, markdown: string, lang = "en-US", prefs: VoicePrefs = readVoice()) => {
    stop(); const ctl = new AbortController(); ac.current = ctl; setSpeaking(id);
    const pieces = chunks(speakable(markdown)); const useModel = prefs.engine === "model" && lang.toLowerCase().startsWith("en");
    const clip = (t: string) => fetch("/api/tts", { method: "POST", signal: ctl.signal, headers: { "content-type": "application/json" }, body: JSON.stringify({ text: t, voice: prefs.voice }) })
      .then(r => (r.ok ? r.blob() : null)).catch(() => null);
    let next = useModel && pieces[0] ? clip(pieces[0]) : null; let usedModel = false, usedDevice = false;
    for (let i = 0; i < pieces.length && !ctl.signal.aborted; i++) {
      setPart({ i, n: pieces.length, text: pieces[i] });
      const cur = next; next = useModel && pieces[i + 1] ? clip(pieces[i + 1]) : null;   // fetch one ahead while this one plays
      const blob = cur ? await cur : null; if (ctl.signal.aborted) break;
      if (blob && blob.size > 100) {
        usedModel = true; const url = URL.createObjectURL(blob); const el = new Audio(url); el.playbackRate = prefs.rate; audio.current = el;
        await new Promise<void>(res => { el.onended = () => res(); el.onerror = () => res(); ctl.signal.addEventListener("abort", () => { el.pause(); res(); }, { once: true }); el.play().catch(() => res()); });
        URL.revokeObjectURL(url);
      } else { usedDevice = true; await deviceSpeak(pieces[i], lang, prefs.rate, ctl.signal); }
    }
    setEngineUsed(usedModel && !usedDevice ? "model" : usedModel ? "model" : usedDevice ? "device" : null);
    if (ac.current === ctl) { setSpeaking(null); setPart(null); ac.current = null; }
  }, [stop]);
  return { speak, stop, speaking, part, engineUsed };
}

/** Records mono audio and returns 16 kHz WAV. Averages each block of samples when downsampling (a simple low-pass, so
 *  high frequencies don't fold back as noise), trims silence at both ends and evens out the volume for quiet voices. */
function toWav16k(chunksIn: Float32Array[], rate: number): Uint8Array {
  const len = chunksIn.reduce((a, c) => a + c.length, 0); const all = new Float32Array(len); let o = 0; for (const c of chunksIn) { all.set(c, o); o += c.length; }
  const ratio = rate / 16000; const n = Math.floor(len / ratio); const out = new Float32Array(n);
  for (let i = 0; i < n; i++) { const a = Math.floor(i * ratio), b = Math.max(a + 1, Math.floor((i + 1) * ratio)); let sum = 0; for (let j = a; j < b && j < len; j++) sum += all[j]; out[i] = sum / (b - a); }
  let peak = 0; for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(out[i]));
  const thr = Math.max(0.02, peak * 0.08); let st = 0, en = n; while (st < n && Math.abs(out[st]) < thr) st++; while (en > st && Math.abs(out[en - 1]) < thr) en--;
  st = Math.max(0, st - 4800); en = Math.min(n, en + 4800);            // keep 0.3 s either side so first and last words aren't clipped
  const gain = peak > 0.001 ? Math.min(8, 0.9 / peak) : 1; const m = en - st; const pcm = new DataView(new ArrayBuffer(m * 2));
  for (let i = 0; i < m; i++) { const s = Math.max(-1, Math.min(1, out[st + i] * gain)); pcm.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true); }
  return wav(new Uint8Array(pcm.buffer), 16000);
}

/** Dictation. With autoStop (voice mode), recording ends by itself after about 1.3 s of quiet once the person has spoken. */
export function useDictation(onText: (text: string, note?: string) => void, lang = "en", opts: { autoStop?: boolean } = {}) {
  const [state, setState] = useState<"idle" | "recording" | "working">("idle"); const [level, setLevel] = useState(0); const [secs, setSecs] = useState(0);
  const rec = useRef<{ ctx: AudioContext; stream: MediaStream; node: ScriptProcessorNode; buf: Float32Array[]; t0: number; timer: number } | null>(null);
  const finish = useCallback(async () => {
    const r = rec.current; if (!r) return; rec.current = null; clearInterval(r.timer);
    r.node.disconnect(); r.stream.getTracks().forEach(t => t.stop()); const rate = r.ctx.sampleRate; await r.ctx.close().catch(() => {});
    setLevel(0); if (Date.now() - r.t0 < 600) { setState("idle"); return; }
    setState("working");
    try {
      const res = await fetch("/api/stt", { method: "POST", headers: { "content-type": "audio/wav", "x-lang": lang }, body: new Blob([toWav16k(r.buf, rate) as BlobPart], { type: "audio/wav" }) });
      const j = await res.json().catch(() => null);
      if (res.ok && typeof j?.text === "string") onText(j.text, j.redactions?.length ? "Personal details were removed from what you said." : undefined);
      else onText("", res.status === 503 ? "Voice typing is unavailable right now. You can type instead." : "Couldn't make out that recording. Try again a little closer to the microphone.");
    } catch { onText("", "Couldn't reach the server for voice typing."); }
    setState("idle");
  }, [lang, onText]);
  const start = useCallback(async () => {
    if (rec.current) return finish();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      // A 16 kHz context lets the browser resample properly; some browsers refuse that for a microphone, so fall back.
      let ctx: AudioContext, src: MediaStreamAudioSourceNode;
      try { ctx = new AudioContext({ sampleRate: 16000 }); src = ctx.createMediaStreamSource(stream); } catch { ctx = new AudioContext(); src = ctx.createMediaStreamSource(stream); } const node = ctx.createScriptProcessor(4096, 1, 1); const buf: Float32Array[] = [];
      let spoke = false, quietSince = 0; const auto = !!opts.autoStop;
      node.onaudioprocess = e => { const d = e.inputBuffer.getChannelData(0); buf.push(new Float32Array(d)); let p = 0; for (let i = 0; i < d.length; i += 64) p = Math.max(p, Math.abs(d[i])); const lv = Math.min(1, p * 2.2); setLevel(lv);
        if (auto) { const now = Date.now(); if (lv > 0.12) { spoke = true; quietSince = 0; } else if (spoke) { quietSince ||= now; if (now - quietSince > 1300) { spoke = false; setTimeout(() => finish(), 0); } } } };
      src.connect(node); node.connect(ctx.destination);
      const t0 = Date.now(); const timer = window.setInterval(() => { const s = Math.floor((Date.now() - t0) / 1000); setSecs(s); if (s >= 60) finish(); }, 250);
      rec.current = { ctx, stream, node, buf, t0, timer }; setSecs(0); setState("recording");
    } catch { onText("", "Microphone permission is needed for voice typing."); }
  }, [finish, onText]);
  useEffect(() => () => { const r = rec.current; if (r) { clearInterval(r.timer); r.stream.getTracks().forEach(t => t.stop()); r.ctx.close().catch(() => {}); } }, []);
  const cancel = useCallback(() => { const r = rec.current; if (!r) return; rec.current = null; clearInterval(r.timer); r.node.disconnect(); r.stream.getTracks().forEach(t => t.stop()); r.ctx.close().catch(() => {}); setLevel(0); setState("idle"); }, []);
  return { state, level, secs, toggle: start, cancel };
}

/** Voice choice, speed and auto-read, with a preview. Saved on this device. */
export function VoiceSettings({ young }: { young: boolean }) {
  const [p, setP] = useState<VoicePrefs>(DEFAULT_VOICE); const { speak, stop, speaking } = useReadAloud();
  useEffect(() => { const v = readVoice(); setP({ ...v, auto: localStorage.getItem(KEY) ? v.auto : young }); }, [young]);
  const set = (n: Partial<VoicePrefs>) => { const v = { ...p, ...n }; setP(v); saveVoice(v); };
  const sample = "Hi. I can read my answers out loud. You can stop me any time, and ask me to say it a different way.";
  return (<div className="vset">
    <label>Read-aloud voice</label>
    <div className="chips">{VOICE_LIST.map(v => <button type="button" key={v.id} className={"chip" + (p.voice === v.id ? " on" : "")} onClick={() => set({ voice: v.id, engine: "model" })} title={v.hint}>{v.label}</button>)}
      <button type="button" className={"chip" + (p.engine === "device" ? " on" : "")} onClick={() => set({ engine: "device" })} title="Uses this device's built-in voice; nothing is sent to a server">Device voice</button></div>
    <div className="row"><button type="button" className="btn alt sm" onClick={() => (speaking ? stop() : speak("preview", sample, "en-US", p))}>{speaking ? "Stop" : "Play a sample"}</button>
      <span className="muted">{p.engine === "device" ? "Device voice: works offline, sounds different on each device." : "Natural voice, checked word for word against the answer before it plays."}</span></div>
    <label htmlFor="vrate">Speed <span className="muted">{p.rate === 1 ? "normal" : p.rate < 1 ? "slower" : "faster"}</span></label>
    <input id="vrate" type="range" min={0.75} max={1.25} step={0.05} value={p.rate} onChange={e => set({ rate: +e.target.value })} />
    <label className="inline"><input type="checkbox" checked={p.auto} onChange={e => set({ auto: e.target.checked })} /> Read each answer out loud automatically</label>
  </div>);
}

/** A small "Dictate" button for any text box: tap, talk, tap again; the words are added to the end of the box. */
export function DictateButton({ onText, lang = "en", label = "Dictate" }: { onText: (t: string) => void; lang?: string; label?: string }) {
  const [note, setNote] = useState<string | null>(null);
  const d = useDictation(useCallback((t: string, n?: string) => { if (t) onText(t); setNote(n ?? null); }, [onText]), lang);
  return (<span className="dictate"><button type="button" className={"btn alt sm" + (d.state === "recording" ? " rec-on" : "")} onClick={d.toggle} disabled={d.state === "working"} aria-pressed={d.state === "recording"}
    title={d.state === "recording" ? "Tap to stop" : "Speak instead of typing"}>{d.state === "working" ? <Loader2 size={14} className="spin" /> : d.state === "recording" ? <Square size={12} fill="currentColor" /> : <Mic size={14} />}
    {d.state === "recording" ? `Stop (0:${String(d.secs).padStart(2, "0")})` : d.state === "working" ? "Writing it down…" : label}</button>{note && <span className="muted">{note}</span>}</span>);
}
