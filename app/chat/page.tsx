"use client";
import { deidentify, redactionSummary } from "@/lib/deidentify";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AudioLines, FileText, Paperclip, ArrowDown, ArrowUp, BookOpen, Bookmark, BookmarkCheck, Check, Cloud, CloudOff, Copy, CornerDownRight, Download, Flag, Info, Magnet, Loader2, Mic, PanelRight, Printer, RotateCw, Scan, ShieldCheck, Square, Stethoscope, ThumbsDown, ThumbsUp, Volume2, X, type LucideIcon } from "lucide-react";
import { useBookmarks, useChecks, useCheckins, useLocal, useLog, useMemory, useProfile, useRetention, useViewed, type LogEvent, type Msg } from "@/lib/store";
import CheckInCard, { RetentionCard } from "@/components/CheckIn";
import { askAfter, isDue, MEASURES, PRE_MEASURES, RETENTION_GAP, turnMeasures, type CheckIn } from "@/lib/quant";
import { QUIZ } from "@/lib/more";
import { WORDS } from "@/lib/more";
import { useChat } from "@/lib/chat";
import type { Reply } from "@/lib/engine";
import { DEFAULT_MEMORY, recordCheck, reverseEvent } from "@/lib/memory";
import { initialConfig } from "@/lib/params";
import { AdaptLine, AnswerDiagram, CareQuestions, Citations, TeachBack } from "@/components/AnswerExtras";
import MessageReport from "@/components/MessageReport";
import { readVoice, useDictation, useReadAloud } from "@/components/Voice";
import { bumpUsage } from "@/lib/usage";
import MemoryPanel from "@/components/MemoryPanel";
import { useSync } from "@/components/SyncProvider";
import { TOPICS } from "@/lib/content";
import { LANGS, langOf } from "@/lib/langs";
import { useSmooth } from "@/lib/useSmooth";
import Md from "@/components/Md";
import { shareAnswer } from "@/lib/research";
import { useAccount, useResearchAccess } from "@/lib/account";
import { audienceOf as audienceFor, composerPlaceholder, finishLabel, highlightHint } from "@/lib/roles";
import { sessionQuant } from "@/lib/quant";
import VoiceMode from "@/components/VoiceMode";
import FinishScores from "@/components/FinishScores";
import { LinkBadge } from "@/components/Links";
import { supabase } from "@/lib/supabase/client";
import type { Attachment, CareContext } from "@/lib/pipeline";

const SUGGEST: Record<"child" | "young" | "adult" | "parent" | "physician", [string, LucideIcon][]> = {
  child: [["What happens during a biopsy?", Stethoscope], ["What is an MRI?", Magnet], ["Can you explain a CT scan?", Scan], ["What does tissue mean?", BookOpen]],
  young: [["What is an MRI?", Magnet], ["Will a blood test hurt?", Stethoscope], ["What is a CT scan?", Scan]],
  adult: [["What happens during a bone marrow biopsy?", Stethoscope], ["What is my PET scan looking for?", Scan], ["What is chemotherapy like day to day?", Magnet], ["What questions should I ask my care team?", BookOpen]],
  parent: [["How do I explain an MRI to a 6-year-old?", Magnet], ["What happens during a lumbar puncture?", Stethoscope], ["How can I help my child before a blood draw?", BookOpen], ["What does neutropenia mean?", Scan]],
  physician: [["Summarize patient-education points for lumbar puncture", Stethoscope], ["Draft a PET scan explanation for ages 6–8", Scan], ["What do the sources say about MRI sedation in children?", Magnet], ["Plain-language definition of neutropenia", BookOpen]],
};
const TEXT_EXT = /\.(txt|md|csv|json)$/i;
/** Reads an upload. Photos are scaled down on the device (max 1600 px) so they upload quickly; PDFs up to 4 MB; text up to 60,000 characters. */
async function readUpload(f: File): Promise<Attachment | string> {
  if (f.type.startsWith("image/")) {
    const url = URL.createObjectURL(f); const img = new Image(); img.src = url; await img.decode().catch(() => null);
    if (!img.width) return `Couldn't open ${f.name}.`; const k = Math.min(1, 1600 / Math.max(img.width, img.height)); const c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); return { name: f.name, kind: "image", data: c.toDataURL("image/jpeg", 0.85) };
  }
  if (f.type === "application/pdf") { if (f.size > 4_000_000) return `${f.name} is over 4 MB.`; const data = await new Promise<string>(res => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.readAsDataURL(f); }); return { name: f.name, kind: "pdf", data }; }
  if (f.type.startsWith("text/") || TEXT_EXT.test(f.name)) { const t = await f.text(); return { name: f.name, kind: "text", data: t.slice(0, 60000) }; }
  return `${f.name}: only photos, PDFs and text files can be read.`;
}
const uid = () => Math.random().toString(36).slice(2, 10);
interface Live { id: string; text: string; status: string; committed: boolean; }
interface Health { ok: boolean; status: string; model: string; }

/** One assistant bubble. While `animate` is on, text is revealed smoothly as it streams in. */
function Bubble({ text, animate, rtl, lang, onTick, onCaughtUp }: { text: string; animate: boolean; rtl: boolean; lang: string; onTick: () => void; onCaughtUp: () => boolean | void }) {
  const shown = useSmooth(text, animate, onCaughtUp);
  useEffect(onTick, [shown]); // eslint-disable-line react-hooks/exhaustive-deps
  // data-lang tells the interface translator which language this answer is already in (answers in another language are translated).
  return <div className="btext" data-lang={animate ? "live" : lang} dir={rtl ? "rtl" : "auto"}><Md text={shown} />{animate && <span className="caret" aria-hidden />}</div>;
}

export default function Chat() {
  const [profile, setProfile, pready] = useProfile();
  const acct = useAccount(); const researchAccess = useResearchAccess();
  const aud = audienceFor(acct.mode, profile.age); const informational = aud === "parent" || aud === "physician"; const patient = !informational; const young = aud === "3-5" || aud === "6-8";
  const [voiceMode, setVoiceMode] = useLocal<boolean>("onc.voicemode", false); const [files, setFiles] = useState<Attachment[]>([]); const fileRef = useRef<HTMLInputElement>(null);
  const [finish, setFinish] = useState(false); const [care, setCare] = useState<CareContext[]>([]);
  const { active, activeId, ready, addMsg, patchMsg, removeMsg, newChat } = useChat();
  const msgs = active?.msgs ?? [];
  const [, setLog] = useLog(); const [marks, setMarks] = useBookmarks(); const [memory, setMemory] = useMemory(); const [, setViewed] = useViewed(); const [, setChecks] = useChecks(); const sync = useSync();
  /** Saves structured events to the account when signed in (spec 21.2). Local storage is always written first. */
  const voice = useReadAloud();
  const [checkins, setCheckins] = useCheckins(); const [retention, setRetention] = useRetention(); const [skips, setSkips] = useLocal<string[]>("onc.ciskip", []);
  const [pendingPre, setPendingPre] = useState<string | null>(null); const [post, setPost] = useState(false);
  const onDictated = useCallback((t: string, note?: string) => { if (t) { bumpUsage("dictation"); setInput(i => (i ? i + " " : "") + t); ta.current?.focus(); } if (note) say(note); }, []);
  const record = (kind: string, payload: Record<string, unknown>) => { if (sync.user) fetch("/api/record", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind, ...payload }) }).catch(() => {}); };
  const [pick, setPick] = useState<{ text: string; x: number; y: number } | null>(null);
  const [input, setInput] = useState(""); const [live, setLive] = useState<Live | null>(null); const busy = live !== null;
  const [sel, setSel] = useState<string | null>(null); const [drawer, setDrawer] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [health, setHealth] = useState<Health | null>(null); const [toast, setToast] = useState<string | null>(null); const [fu, setFu] = useState<{ id: string; qs: string[] } | null>(null);
  const [announce, setAnnounce] = useState(""); const [tab, setTab] = useState<"answer" | "memory" | "trace">("answer"); const [pendingQ, setPendingQ] = useState<string | null>(null); const sentQ = useRef(false);
  const scroller = useRef<HTMLDivElement>(null); const ta = useRef<HTMLTextAreaElement>(null); const abort = useRef<AbortController | null>(null); const stick = useRef(true); const [away, setAway] = useState(false);
  const lang = langOf(profile.lang);

  const toBottom = useCallback(() => { const el = scroller.current; if (el && stick.current) el.scrollTop = el.scrollHeight; }, []);
  useEffect(toBottom, [msgs.length, live?.status, toBottom]);
  const liveConvo = useRef<string | null>(null);   // the conversation the in-flight answer belongs to
  useEffect(() => { setSel(null); setFu(null); if (activeId !== liveConvo.current) { abort.current?.abort(); setLive(null); } }, [activeId]);
  const checkHealth = useCallback(() => { setHealth(null); fetch("/api/health").then(r => r.json()).then(setHealth).catch(() => setHealth({ ok: false, status: "server unreachable", model: "" })); }, []);
  useEffect(checkHealth, [checkHealth]);
  const say = (t: string) => { setToast(t); setTimeout(() => setToast(null), 2600); };
  // Context the patient's physician or parent added to their profile goes with each question (the patient can read it, not edit it).
  useEffect(() => { const sb = supabase(); if (!sb || !sync.user || !patient) { setCare([]); return; } sb.from("patient_context").select("kind,diagnosis,body,culture").eq("patient_id", sync.user.id).then(({ data }) => setCare((data ?? []) as CareContext[])); }, [sync.user, patient]);
  useEffect(() => { setFinish(false); }, [activeId]);
  // Voice mode has no typing animation to signal "answer finished", so release the answer as soon as it is saved;
  // otherwise the page would stay busy and voice mode would wait forever instead of speaking.
  useEffect(() => { if (voiceMode && live?.committed) setLive(null); }, [voiceMode, live?.committed]);
  const [held, setHeld] = useState<string | null>(null);
  const [typing, setTyping] = useState(false);   // young children: typing box shown instead of the big talk button   // first question, waiting for the quick "before we start" check-in
  const addFiles = async (list: FileList | null) => { if (!list) return; for (const f of Array.from(list).slice(0, 4 - files.length)) { const r = await readUpload(f); if (typeof r === "string") say(r); else setFiles(fs => [...fs, r].slice(0, 4)); } if (fileRef.current) fileRef.current.value = ""; };
  const dict = useDictation(onDictated, lang.code);

  useEffect(() => { if (!ready || !pready || sentQ.current) return; sentQ.current = true; const q = new URLSearchParams(location.search).get("q"); if (q) { history.replaceState(null, "", "/chat"); newChat(); setPendingQ(q); } }, [ready, pready, newChat]);
  useEffect(() => { if (pendingQ && !active) { const q = pendingQ; setPendingQ(null); send(q); } }); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null; const typing = el && (el.tagName === "TEXTAREA" || el.tagName === "INPUT" || el.tagName === "SELECT" || el.isContentEditable);
      if (e.key === "/" && !typing && !e.metaKey && !e.ctrlKey) { e.preventDefault(); ta.current?.focus(); }
      if (e.key === "Escape") { if (abort.current && busy) abort.current.abort(); else setDrawer(false); }
    };
    addEventListener("keydown", k); return () => removeEventListener("keydown", k);
  }, [busy]);

  async function send(raw: string, clar: string | null = null, regenOf: Msg | null = null, viaVoice = false, pre: string | null = null) {
    if (!raw.trim() || busy) return;
    // The "before we start" check-in appears after someone sends their first question (not on the empty start screen),
    // then the question goes as soon as it is answered or closed. Voice mode skips it to stay simple.
    if (pre == null && !regenOf && !clar && !viaVoice && !voiceMode && msgs.length === 0 && needPre) { setHeld(raw.trim()); setInput(""); return; }
    const attach = regenOf ? [] : files; if (!regenOf) setFiles([]);
    // Names, contact details, record numbers and full dates never leave this device or get saved.
    const di = deidentify(raw); const q = di.text; if (di.total) say(`For your privacy we removed ${redactionSummary(di.redactions)} before sending.`);
    const base = regenOf ? msgs.slice(0, msgs.findLastIndex(m => m.role === "user")) : msgs;          // history excludes the turn being (re)answered
    const last = [...base].reverse().find(m => m.reply?.topicId)?.reply?.topicId ?? null;
    const memIn = regenOf ? ([...base].reverse().find(m => m.reply)?.reply?.memory ?? DEFAULT_MEMORY) : memory;   // regenerate must not double-count signals
    const history = base.slice(-8).map(m => ({ role: m.role, text: m.text }));
    const userMsgId = regenOf ? ([...base].reverse().find(m => m.role === "user")?.id ?? uid()) : uid();
    const sid = regenOf ? (active?.id ?? uid()) : addMsg({ id: userMsgId, role: "user", text: attach.length ? `${q}\n\n📎 ${attach.map(f => f.name).join(", ")}` : q });
    const preId = pre && pre !== "skip" ? pre : pendingPre;
    if (preId) { const pid = preId; setCheckins(cs => cs.map(c => (c.id === pid ? { ...c, conv: sid } : c))); setPendingPre(null); }
    liveConvo.current = sid; setInput(""); if (ta.current) ta.current.style.height = "auto"; stick.current = true; setFu(null);
    const id = uid(); const ac = new AbortController(); abort.current = ac; let text = "";
    setLive({ id, text: "", status: "Thinking", committed: false });
    try {
      const r = await fetch("/api/chat", { method: "POST", signal: ac.signal, headers: { "content-type": "application/json" }, body: JSON.stringify({ question: q, redactions: di.redactions, profile, lastTopic: last, memory: memIn, history, stream: true, conversationId: sid, messageId: id, userMessageId: userMsgId, title: active?.title ?? q.slice(0, 48), careContext: care, attachments: attach, voice: viaVoice || voiceMode }) });
      if (!r.ok || !r.body) throw new Error(r.status === 429 ? "rate" : "http");
      const reader = r.body.getReader(); const dec = new TextDecoder(); let buf = ""; let final: Reply | null = null;
      for (;;) {
        const { done, value } = await reader.read(); if (done) break;
        buf += dec.decode(value, { stream: true }); let i: number;
        while ((i = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (!line) continue;
          const ev = JSON.parse(line);
          if (ev.t === "delta") { text += ev.d; const t = text; setLive(l => l && { ...l, text: t, status: "Writing" }); }
          else if (ev.t === "replace") { text = ev.text; const t = text; setLive(l => l && { ...l, text: t }); }
          else if (ev.t === "status") setLive(l => l && { ...l, status: ev.s });
          else if (ev.t === "final") final = ev.reply; else if (ev.t === "error") throw new Error(ev.message);
        }
      }
      if (!final) throw new Error("incomplete");
      const reply: Reply = { ...final, id };
      if (regenOf) removeMsg(regenOf.id);
      setMemory(reply.memory); if (reply.topicId) setViewed(v => [reply.topicId!, ...v.filter(x => x !== reply.topicId)].slice(0, 20));
      addMsg({ id, role: "bot", text: reply.text, reply }); setSel(id);
      if (!voiceMode && patient) { const vp = readVoice(); let stored = false; try { stored = !!localStorage.getItem("onc.voice"); } catch { /* blocked */ } if (stored ? vp.auto : profile.age === "3-5" || profile.age === "6-8") { bumpUsage("readAloud"); voice.speak(id, reply.text, lang.speech); } } setLive(l => l && { ...l, text: reply.text, committed: true });
      const ev: LogEvent = { id, session: sid, signals: reply.signals, level: reply.plan?.level, events: reply.events?.length ?? 0, reversals: 0, emotion: reply.psych?.declined ? "declined" : reply.psych?.type ?? null, acknowledged: reply.psych?.expressed ? reply.psych.acknowledged : null, citeCoverage: reply.citations?.coverage ?? null, citeWeak: reply.citations?.weak ?? 0, checks: 0, checksCorrect: 0, latency: reply.latencyMs, memoryOps: (reply.ops ?? []).filter(o => o.op !== "accessed" && o.op !== "confirmed").length, stage: profile.stage || "", role: profile.role, resources: reply.resources?.length ?? 0, targetGrade: reply.plan?.targetGrade ?? null, ts: reply.ts ?? new Date().toISOString(), age: profile.age, detail: profile.detail, format: profile.format, topic: reply.topicId, adaptations: reply.adaptations, source: reply.source,
        coverage: reply.coverage ?? null, grade: reply.metrics?.grade ?? null, words: reply.metrics?.words ?? null, model: reply.model ?? "unknown", promptVersion: reply.promptVersion ?? "", safety: reply.safety, clarification: regenOf ? "REGENERATE" : clar, feedback: null, lang: reply.lang, mode: reply.mode };
      setLog(l => [...l, ev]); void shareAnswer(ev);
    } catch (e) {
      const stopped = e instanceof DOMException && e.name === "AbortError";
      if (stopped && text.trim()) addMsg({ id, role: "bot", text, stopped: true });
      else if (!stopped) addMsg({ id: uid(), role: "bot", text: e instanceof Error && e.message === "rate" ? "You're sending messages very quickly. Please wait a moment and try again." : "Sorry, something went wrong reaching the server. Check your connection and try again.", stopped: true });
      setLive(null);
    }
  }
  const finished = (m: Msg) => { setLive(l => (l?.id === m.id ? null : l)); setAnnounce("Answer ready."); if (!m.reply) return;
    const reply = m.reply; const fallback = reply.topicId ? TOPICS.find(t => t.id === reply.topicId)?.questions.slice(0, 3) ?? [] : []; setFu({ id: m.id, qs: fallback });
    const q = [...msgs].reverse().find(x => x.role === "user")?.text ?? "";
    fetch("/api/followups", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ question: q, answer: m.text, topicId: reply.topicId, profile }) }).then(r => r.json()).then(j => { if (j.questions?.length) setFu(f => (f?.id === m.id ? { id: m.id, qs: j.questions } : f)); }).catch(() => {}); };

  const init = initialConfig(profile);
  const onCheck = (m: Msg, choice: number) => { const tb = m.reply?.teachback; if (!tb || m.check) return; const correct = choice === tb.q.answer; const ts = new Date().toISOString();
    const out = recordCheck(memory, { topic: tb.topic, topicTitle: TOPICS.find(t => t.id === tb.topic)?.title ?? tb.topic, correct, question: tb.q.q, conv: active?.id ?? null, initial: init, ts });
    setMemory(out.memory); const check = { topic: tb.topic, q: tb.q.q, choice, correct, ts }; patchMsg(m.id, { check }); setChecks(c => [...c, check]);
    if (correct) { const turn = msgs.filter(x => x.role === "bot" && x.reply).length; setRetention(rs => rs.some(r => r.q === tb.q.q && r.correct == null) ? rs : [...rs, { id: uid(), topic: tb.topic, q: tb.q.q, options: tb.q.options, answer: tb.q.answer, conv: active?.id ?? null, createdTurn: turn, dueTurn: turn + RETENTION_GAP, createdAt: ts }]); }
    setLog(l => l.map(e => (e.id === m.id ? { ...e, checks: (e.checks ?? 0) + 1, checksCorrect: (e.checksCorrect ?? 0) + (correct ? 1 : 0), events: (e.events ?? 0) + out.events.length } : e)));
    record("check", { conversationId: active?.id, messageId: m.id, check, events: out.events, ops: out.ops, memory: out.memory }); setAnnounce(correct ? "Correct." : "Not quite. The next explanation will change approach."); };
  const undo = (eventId: string, msgId?: string) => { setMemory(reverseEvent(memory, eventId, init)); if (msgId) setLog(l => l.map(e => (e.id === msgId ? { ...e, reversals: (e.reversals ?? 0) + 1 } : e))); record("reversal", { conversationId: active?.id, event: eventId }); say("Undone. The next answer uses the previous setting."); };
  const who: CheckIn["who"] = aud === "adult" || informational ? "caregiver" : "child";
  const saveCheckin = (c: CheckIn) => { setCheckins(cs => [...cs, c]); bumpUsage("checkins"); record("checkin", { conversationId: c.conv, messageId: c.msgId, checkin: c }); say("Thanks. That helps us see whether the explanations are working."); };
  const skip = (key: string) => setSkips(s => [...s.slice(-200), key]);
  const answerRetention = (id: string, choice: number) => { const ts = new Date().toISOString(); const turn = msgs.filter(x => x.role === "bot" && x.reply).length;
    setRetention(rs => rs.map(r => { if (r.id !== id) return r; const correct = choice === r.answer; const out = { ...r, askedAt: ts, askedConv: active?.id ?? null, choice, correct, gapTurns: r.conv === active?.id ? turn - r.createdTurn : null as unknown as number, gapMinutes: Math.round((+new Date(ts) - +new Date(r.createdAt)) / 60000) };
      record("retention", { conversationId: active?.id, item: out }); setAnnounce(correct ? "Correct, you remembered." : "Not quite. That's okay, it's a good one to look at again."); return out; })); };
  const statusOf = (id: string) => memory.events.find(e => e.id === id)?.status;
  const stop = () => abort.current?.abort();
  const regen = (m: Msg) => { const u = [...msgs].reverse().find(x => x.role === "user"); if (u) send(u.text, "REGENERATE", m); };
  const fb = (id: string, f: Msg["feedback"]) => { patchMsg(id, { feedback: f }); setLog(l => l.map(e => e.id === id ? { ...e, feedback: f ?? null } : e)); };
  const speak = (m: Msg) => { if (voice.speaking === m.id) return voice.stop(); bumpUsage("readAloud"); voice.speak(m.id, m.text, lang.speech); };
  const copy = (m: Msg) => { navigator.clipboard?.writeText(m.text); setCopied(m.id); setTimeout(() => setCopied(null), 1200); };
  const save = (m: Msg) => setMarks(b => b.some(x => x.id === m.id) ? b.filter(x => x.id !== m.id) : [...b, { id: m.id, title: TOPICS.find(t => t.id === m.reply?.topicId)?.title ?? "Explanation", text: m.text, ts: new Date().toISOString() }]);
  const exportMd = () => { const body = msgs.map(m => `**${m.role === "user" ? "You" : "Onconnect"}:** ${m.text}`).join("\n\n"); const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([`# Onconnect conversation\n_${new Date().toLocaleString()} · ages ${profile.age} · ${lang.name}_\n\n${body}\n\n---\nGeneral education only, not advice about your own care. Draft content pending clinician review.\n`], { type: "text/markdown" })); a.download = "onconnect-conversation.md"; a.click(); };

  const onSel = () => { const s = window.getSelection(); const t = s?.toString().trim() ?? ""; if (!t || t.length > 40 || !s?.anchorNode?.parentElement?.closest(".btext")) { setPick(null); return; }
    const r = s.getRangeAt(0).getBoundingClientRect(); setPick({ text: t, x: r.left + r.width / 2, y: r.top }); };
  const def = pick ? WORDS.find(w => w.term.toLowerCase() === pick.text.toLowerCase().replace(/[^a-z ]/gi, "")) : null;
  if (!ready || !pready) return null;
  const rep = msgs.find(m => m.id === sel)?.reply ?? [...msgs].reverse().find(m => m.reply)?.reply;
  const lastBot = [...msgs].reverse().find(m => m.role === "bot");
  const lastTopic = [...msgs].reverse().find(m => m.reply?.topicId)?.reply?.topicId;
  const follow = fu && fu.id === lastBot?.id ? fu.qs : lastTopic ? TOPICS.find(t => t.id === lastTopic)!.questions.slice(0, 3) : [];
  const items = live && !live.committed ? [...msgs, { id: live.id, role: "bot" as const, text: live.text }] : msgs;
  const en = (rep?.lang ?? "en") === "en";
  const answersSoFar = msgs.filter(m => m.role === "bot" && m.reply);
  const convId = active?.id ?? null;
  const needPre = patient && !pendingPre && !skips.includes(`pre:${convId ?? "new"}`) && !checkins.some(c => c.phase === "pre" && (c.conv === convId || (c.conv == null && c.id === pendingPre)));
  const turnFor = (m: Msg) => { if (!patient) return 0; const n = answersSoFar.findIndex(x => x.id === m.id) + 1; return m.id === lastBot?.id && askAfter(n) && !skips.includes(`turn:${m.id}`) && !checkins.some(c => c.msgId === m.id) ? n : 0; };
  const due = !patient ? undefined : retention.find(r => isDue(r, convId, answersSoFar.length) && !skips.includes(`ret:${r.id}`) && QUIZ[r.topic]);

  const convRetention = retention.filter(r => r.conv === convId && r.correct == null && QUIZ[r.topic] && !skips.includes(`ret:${r.id}`)).slice(0, 3);
  const postSkipped = skips.includes(`post:${convId}`);
  const finishEl = (<div className="finish" role="region" aria-label="Finishing up"><h3>{young ? "Great job today!" : aud === "adult" ? "Wrapping up" : "Before you go"}</h3>
    {!checkins.some(c => c.phase === "post" && c.conv === convId) && !postSkipped && <CheckInCard phase="post" measures={MEASURES.map(d => d.id)} who={who} conv={convId} msgId={null} onDone={saveCheckin} onSkip={() => skip(`post:${convId}`)} />}
    {convRetention.length > 0 && <><p className="muted">{young ? "Can you remember these?" : "One last check on what you learned earlier:"}</p>{convRetention.map(r => <RetentionCard key={r.id} q={r.q} options={r.options} onAnswer={c => answerRetention(r.id, c)} onSkip={() => skip(`ret:${r.id}`)} />)}</>}
    {(checkins.some(c => c.phase === "post" && c.conv === convId) || postSkipped) && !convRetention.length && active && <FinishScores q={sessionQuant(active, checkins, retention)} young={young} />}
    <div className="row"><button className="btn" onClick={() => { setFinish(false); newChat(); }}>Start a new conversation</button><button className="btn alt" onClick={() => setFinish(false)}>Keep asking</button></div></div>);
  const fin = finishLabel(aud); const postDone = checkins.some(c => c.phase === "post" && c.conv === convId);
  const startFinish = () => { setFinish(true); setTimeout(() => scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" }), 80); };
  const composerEl = (<div className="composer"><div className="col760">
    {files.length > 0 && <div className="fchips">{files.map((f, i) => <span key={i} className="fchip">{f.kind === "image" ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={f.data} alt="" /> : <FileText size={14} />}{f.name}<button onClick={() => setFiles(fs => fs.filter((_, j) => j !== i))} aria-label={`Remove ${f.name}`}><X size={12} /></button></span>)}
      {files.some(f => f.kind !== "text") && <span className="muted fnote">Photos and PDFs can show names or faces; crop those out first.</span>}</div>}
    <form className="pill" onSubmit={e => { e.preventDefault(); busy ? stop() : send(input); }}>
      <input ref={fileRef} type="file" hidden multiple accept="image/*,application/pdf,.txt,.md,.csv,text/plain" onChange={e => addFiles(e.target.files)} />
      {!young && <button type="button" className="icon" onClick={() => fileRef.current?.click()} disabled={files.length >= 4} aria-label="Attach a photo or file" title="Attach a photo, PDF or text file"><Paperclip size={18} /></button>}
      <textarea ref={ta} rows={1} value={input} placeholder={composerPlaceholder(aud)} aria-label="Your question" maxLength={1000} dir="auto"
        onChange={e => { setInput(e.target.value); e.target.style.height = "auto"; e.target.style.height = Math.min(180, e.target.scrollHeight) + "px"; }}
        onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(input); } }} />
      {dict.state === "recording" && <span className="rec" aria-live="polite"><i style={{ transform: `scaleY(${0.25 + dict.level * 0.75})` }} /><i style={{ transform: `scaleY(${0.2 + dict.level})` }} /><i style={{ transform: `scaleY(${0.25 + dict.level * 0.6})` }} />0:{String(dict.secs).padStart(2, "0")}</span>}
      <button type="button" className={"icon" + (dict.state !== "idle" ? " on" : "")} onClick={dict.toggle} disabled={dict.state === "working"} aria-label={dict.state === "recording" ? "Stop recording" : "Speak your question"} title={dict.state === "recording" ? "Tap to stop" : dict.state === "working" ? "Writing down what you said" : "Speak your question"}>{dict.state === "working" ? <Loader2 size={19} className="spin" /> : dict.state === "recording" ? <Square size={15} fill="currentColor" /> : <Mic size={19} />}</button>
      {busy ? <button type="button" className="send stopbtn" onClick={stop} aria-label="Stop answering"><Square size={13} fill="currentColor" /></button> : <button className="send" disabled={!input.trim()} aria-label="Send"><ArrowUp size={19} /></button>}
    </form>
    {patient && answersSoFar.length > 0 && !finish && <div className="finishrow"><button type="button" className="finishbtn" onClick={startFinish} disabled={busy}><Flag size={15} />{fin.button}</button>{fin.hint && <span className="muted">{fin.hint}</span>}</div>}
    <div className="fine">{msgs.length > 0 && <span className="hlhint">{highlightHint(aud)} · </span>}{aud === "physician" ? "AI-generated summaries of the listed sources. Verify against current guidelines." : young ? "Answers are made by a computer and can be wrong. Check with your doctor or nurse." : "Answers are AI-generated and can be wrong. Confirm medical information with your care team. General education, not advice about your own care."}</div>
  </div></div>);

  return (<div className="chatwrap">
    <div className="chathead">
      {patient ? <Link href="/setup" className="profpill" title="Edit your profile">Onconnect <span>{aud === "adult" ? "Adult patient" : profile.updatedAt ? `Ages ${profile.age} · ${profile.detail}` : "Set up your profile"}</span></Link>
        : <span className="profpill">Onconnect <span>{aud === "physician" ? "Physician information assistant" : "For parents and caregivers"}</span></span>}
      <span className="grow" />
      {sync.configured && <Link href="/account" className="savedpill" title={sync.user ? "Conversations and adaptation history are saved to your account" : "Not signed in: this conversation is kept only in this browser"}>{sync.user ? <><Cloud size={14} />Saved</> : <><CloudOff size={14} />Not saved</>}</Link>}
      <button className={"statuspill " + (health ? (health.ok ? "ok" : "warn") : "")} onClick={checkHealth} title={health ? `${health.model || "model"}: ${health.status}. Click to re-check.` : "Checking…"}><i className="dot" />{health ? (health.ok ? "Model online" : "Offline mode") : "Checking"}</button>
      <select className="langsel" translate="no" title="Language for the app and answers" value={lang.code} onChange={e => setProfile({ ...profile, lang: e.target.value })} aria-label="Language">{LANGS.map(l => <option key={l.code} value={l.code}>{l.native}</option>)}</select>
      <button className={"hbtn vtoggle" + (voiceMode ? " on" : "")} onClick={() => setVoiceMode(v => !v)} aria-pressed={voiceMode} title={voiceMode ? "Switch to chat" : "Voice mode: just talk"}><AudioLines size={18} /><span>Voice</span></button>
      <button className="hbtn" onClick={exportMd} disabled={!msgs.length} title="Download this conversation" aria-label="Download conversation"><Download size={18} /></button>
      <button className="hbtn" onClick={() => window.print()} disabled={!msgs.length} title="Print or save as PDF for your care team" aria-label="Print"><Printer size={18} /></button>
      {researchAccess && <button className={"hbtn" + (drawer ? " on" : "")} onClick={() => setDrawer(d => !d)} title="Research panel" aria-label="Research panel" aria-pressed={drawer}><PanelRight size={18} /></button>}</div>
    <LinkBadge />
    {health && !health.ok && <div className="offline" role="status"><i />Offline mode: answers come from the built-in approved-content engine and are less flexible{lang.code !== "en" ? ", English only" : ""}.<button onClick={checkHealth}>Re-check</button></div>}
    {voiceMode ? <VoiceMode msgs={msgs} busy={busy} young={young} lang={lang} voice={voice} say={say} onAsk={t => send(t, null, null, true)} onCheck={onCheck} onExit={() => setVoiceMode(false)}
        onFinish={patient ? () => { setVoiceMode(false); startFinish(); } : undefined} finishLabel={fin.button} />
    : items.length === 0 ? <div className="empty"><div className="col760">
      {!held && <div className="bigmark" />}<h1 className={held ? "small" : ""}>{young ? "Hi! What do you want to know?" : aud === "parent" ? "Ask about your child's care" : aud === "physician" ? "Find and summarize information" : "What would you like to understand?"}</h1>
      {!held && <p className="lede">{young ? (typing ? "Type your question below." : "Tap the button and ask me anything.") : aud === "physician" ? "Answers drawn from the approved content and verified sources, with citations." : aud === "parent" ? "Clear, sourced information for parents and caregivers." : "Explanations adapted to you, with a clear record of how."}</p>}
      {/* Young children get one main way in at a time: the big talk button, or the typing box. */}
      {young && !held && !typing && <><button className="talkbig" onClick={() => setVoiceMode(true)}><Mic size={40} /><span>Tap to talk</span></button>
        <button className="linkbtn typeinstead" onClick={() => { setTyping(true); setTimeout(() => ta.current?.focus(), 50); }}>Or type instead</button></>}
      {held ? <div className="heldpre"><div className="umsg"><div>{held}</div></div>
        <CheckInCard phase="pre" measures={PRE_MEASURES} who={who} conv={convId} msgId={null} onDone={c => { saveCheckin(c); const q = held; setHeld(null); send(q, null, null, false, c.id); }} onSkip={() => { const q = held; setHeld(null); send(q, null, null, false, "skip"); }} /></div> : <>
      {(!young || typing) && composerEl}
      {young && typing && <button className="linkbtn typeinstead" onClick={() => setTyping(false)}>Talk instead</button>}
      <div className="sugg">{SUGGEST[young ? "young" : aud === "adult" || aud === "parent" || aud === "physician" ? aud : "child"].map(([t, I]) => <button key={t} onClick={() => send(t)}><I size={16} />{t}</button>)}</div></>}
      {!young && !held && <p className="hint">{highlightHint(aud)} · Press <kbd>/</kbd> to type · <kbd>Esc</kbd> stops an answer</p>}</div></div> : <>
    <div className="scroll" ref={scroller} onMouseUp={onSel} onScroll={() => { const el = scroller.current!; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 140; setAway(a => { const v = !stick.current; return v === a ? a : v; }); }}><div className="col760">
      {items.map(m => m.role === "user" ? <div key={m.id} className="umsg"><div>{m.text}</div></div> : (
        <div key={m.id} className={"bmsg" + (m.id === sel && drawer ? " sel" : "")}>
          <div className="av" />
          <div className="bbody" onClick={() => m.reply && setSel(m.id)}>
            {m.id === live?.id && !live.text ? <div className="thinking"><span>{live.status}…</span></div>
              : <Bubble text={m.id === live?.id ? live.text : m.text} animate={m.id === live?.id} lang={m.reply?.lang ?? "en"} rtl={langOf(m.reply?.lang).rtl ?? false} onTick={toBottom} onCaughtUp={() => { if (!live?.committed) return false; finished(m as Msg); return true; }} />}
            {m.stopped && <div className="muted" style={{ marginTop: 6, fontSize: "var(--t1)" }}>Stopped</div>}
            {m.reply && m.id !== live?.id && <>
              {patient && <AdaptLine events={m.reply.events ?? []} statusOf={statusOf} onUndo={id => undo(id, m.id)} />}
              {patient && <TeachBack reply={m.reply} done={m.check} onAnswer={c => onCheck(m as Msg, c)} />}
              {turnFor(m as Msg) > 0 && <CheckInCard phase="turn" measures={turnMeasures(turnFor(m as Msg) / 2)} who={who} conv={convId} msgId={m.id} onDone={saveCheckin} onSkip={() => skip(`turn:${m.id}`)} />}
              {m.id === lastBot?.id && due && <RetentionCard q={due.q} options={due.options} onAnswer={c => answerRetention(due.id, c)} onSkip={() => skip(`ret:${due.id}`)} />}
              <AnswerDiagram reply={m.reply} auto={patient && m.id === lastBot?.id} age={profile.age} role={profile.role} />
              {aud !== "physician" && <CareQuestions reply={m.reply} />}
              <Citations reply={m.reply} />
              {m.reply.topicId && <div className="src"><ShieldCheck size={13} />{m.reply.source}</div>}
              <details><summary>Why this explanation?</summary>
                {m.reply.safety?.startsWith("SUPPORT") ? <p>This was a safety message. Nothing was personalized.</p> : <>
                  <b>What Onconnect used</b><ul>{m.reply.used.map(u => <li key={u}>{u}</li>)}</ul>
                  <b>What Onconnect changed</b><ul>{m.reply.changed.map(u => <li key={u}>{u}</li>)}</ul></>}
                <b>What Onconnect did not do</b><ul>{m.reply.notDone.map(u => <li key={u}>{u}</li>)}</ul></details>
              <div className={"acts" + (m.id === lastBot?.id ? " last" : "")}>
                <button title="Copy" aria-label="Copy" onClick={() => copy(m)}>{copied === m.id ? <Check size={16} /> : <Copy size={16} />}</button>
                <button title="Read aloud" aria-label="Read aloud" onClick={() => speak(m)}>{voice.speaking === m.id ? <Square size={14} fill="currentColor" /> : <Volume2 size={16} />}</button>
                <button title="Helpful" aria-label="Helpful" className={m.feedback === "up" ? "on" : ""} onClick={() => fb(m.id, "up")}><ThumbsUp size={16} /></button>
                <button title="Not helpful" aria-label="Not helpful" className={m.feedback === "down" ? "on" : ""} onClick={() => fb(m.id, "down")}><ThumbsDown size={16} /></button>
                <button title="Save" aria-label="Save" className={marks.some(b => b.id === m.id) ? "on" : ""} onClick={() => save(m)}>{marks.some(b => b.id === m.id) ? <BookmarkCheck size={16} /> : <Bookmark size={16} />}</button>
                {m.id === lastBot?.id && <button title="Answer again" aria-label="Regenerate" onClick={() => regen(m)}><RotateCw size={16} /></button>}
                {researchAccess && <button title="Research panel" aria-label="Research panel" onClick={() => { setSel(m.id); setDrawer(true); }}><Info size={16} /></button>}
                <span className="sep" />
                <button className="pillbtn" onClick={() => { fb(m.id, "simpler"); send("Can you explain that more simply?", "SIMPLER"); }}>Simpler</button>
                <button className="pillbtn" onClick={() => { fb(m.id, "detail"); send("Can you give more detail?", "MORE_DETAIL"); }}>More detail</button>
                <button className="pillbtn" onClick={() => send("Can you make that shorter?", "SHORTER")}>Shorter</button>
              </div></>}
            {m.stopped && !m.reply && m.id !== live?.id && m.id === lastBot?.id && <div className="acts last"><button onClick={() => { const u = [...msgs].reverse().find(x => x.role === "user"); if (u) { removeMsg(m.id); send(u.text); } }}><RotateCw size={14} /> Try again</button></div>}
          </div></div>))}
      {finish && patient && finishEl}
      {post && <CheckInCard phase="post" measures={MEASURES.map(d => d.id)} who={who} conv={convId} msgId={null} onDone={c => { saveCheckin(c); setPost(false); }} onSkip={() => setPost(false)} />}
      {!busy && follow.length > 0 && <div className="follow">{follow.map(f => <button key={f} onClick={() => send(f)}><CornerDownRight size={15} />{f}</button>)}</div>}
    </div></div>
    {away && <button className="tobottom" onClick={() => { stick.current = true; const el = scroller.current; if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" }); }} aria-label="Jump to latest"><ArrowDown size={17} /></button>}
    {composerEl}</>}
    <div className="sr" aria-live="polite">{announce}</div>
    {toast && <div className="toast" role="status">{toast}</div>}
    {pick && <div className="defpop" style={{ left: Math.max(8, Math.min(pick.x - 130, innerWidth - 270)), top: Math.max(8, pick.y - 12), transform: "translateY(-100%)" }} onMouseDown={e => e.preventDefault()}>
      {def ? <><b>{def.term}</b><p>{def.simple}</p><div className="muted">{def.example}</div></> : <p style={{ margin: 0 }}>“{pick.text}” isn't in the word list.</p>}
      <div className="row"><button className="btn sm" onClick={() => { send(`What does ${pick.text} mean?`); setPick(null); }}>Ask Onconnect</button><button className="btn alt sm" onClick={() => setPick(null)}>Close</button></div></div>}
    {researchAccess && <aside className={"drawer" + (drawer ? " open" : "")} aria-label="Research panel">
      <div className="drawerhead"><div><div className="eyebrow" style={{ marginBottom: 4 }}>Research panel</div><h2 style={{ margin: 0 }}>How this was made</h2></div><button className="ib" onClick={() => setDrawer(false)} aria-label="Close"><X size={16} /></button></div>
      <div className="tabs" role="tablist">{([["answer", "Message report"], ["memory", "Memory"], ["trace", "Algorithm"]] as const).map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{l}</button>)}</div>
      {tab === "memory" ? <MemoryPanel memory={memory} setMemory={setMemory} profile={profile} conv={active?.id ?? null} compact onChange={(k, d) => record(k, { conversationId: active?.id, ...d })} />
        : !rep ? <p className="muted">Ask a question to see how the answer was adapted, measured and grounded.</p>
        : tab === "answer" ? <MessageReport reply={rep} msg={msgs.find(m => m.reply === rep)} next={msgs[msgs.findIndex(m => m.reply === rep) + 2]} profile={profile} question={(() => { const i = msgs.findIndex(m => m.reply === rep); return [...msgs.slice(0, Math.max(0, i))].reverse().find(m => m.role === "user")?.text ?? ""; })()} />
        : <><ol className="trace">{rep.trace?.map(t => <li key={t.n} className={t.status}><b>{t.n}. {t.name}</b>{t.component && <em>{t.component}</em>}<span>{t.result}</span></li>)}</ol>
          {!rep.trace?.length && <p className="muted">This answer was saved before traces existed.</p>}<p className="muted">Each step is a component of the central engine. <Link href="/method">Method</Link></p></>}
    </aside>}
  </div>);
}
