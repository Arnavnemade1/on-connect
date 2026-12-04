"use client";
// Voice mode: a simpler screen for talking instead of typing. Tap the circle and talk; recording stops by itself when you
// stop talking; the question is sent; the answer is spoken back (short, the important parts first). The conversation is
// the same chat as text mode, saved as text, so people can switch either way at any time. Quick checks are asked out loud
// and answered by voice; if the answer is unclear, it asks once more and then shows buttons.
import { useCallback, useEffect, useRef, useState } from "react";
import { Keyboard, Loader2, Mic, Square, Subtitles } from "lucide-react";
import { useDictation, type useReadAloud } from "@/components/Voice";
import { matchChoice, spokenQuestion } from "@/lib/voice";
import type { Msg } from "@/lib/store";
import Md from "@/components/Md";

type Phase = "idle" | "listening" | "transcribing" | "thinking" | "speaking" | "asking" | "answering";
interface Props {
  msgs: Msg[]; busy: boolean; young: boolean; lang: { code: string; speech: string };
  voice: ReturnType<typeof useReadAloud>;
  onAsk: (text: string) => void; onCheck: (m: Msg, choice: number) => void; onExit: () => void;
  onFinish?: () => void; finishLabel?: string; say: (t: string) => void;
}

export default function VoiceMode({ msgs, busy, young, lang, voice, onAsk, onCheck, onExit, onFinish, finishLabel, say }: Props) {
  const [phase, setPhase] = useState<Phase>("idle"); const [caption, setCaption] = useState(false); const [heard, setHeard] = useState("");
  const [buttons, setButtons] = useState(false); const tries = useRef(0); const spokenFor = useRef<string | null>(null); const quizFor = useRef<Msg | null>(null);
  const lastBot = [...msgs].reverse().find(m => m.role === "bot");
  const quiz = lastBot?.reply?.teachback && !lastBot.check ? lastBot : null;

  const onText = useCallback((t: string, note?: string) => {
    if (note) say(note);
    const q = quizFor.current;
    if (q && q.reply?.teachback) {                 // answering a quick check by voice
      const opts = q.reply.teachback.q.options; const c = t ? matchChoice(t, opts) : null; setHeard(t);
      if (c != null) { quizFor.current = null; onCheck(q, c); const right = c === q.reply.teachback.q.answer; setPhase("speaking");
        voice.speak("fb-" + q.id, right ? (young ? "Yes! That's right. Great job." : "That's right.") : `Not quite. The answer is: ${opts[q.reply.teachback.q.answer]}. That's okay, it's a tricky one.`, lang.speech).then(() => setPhase("idle")); return; }
      tries.current++;
      if (tries.current < 2) { setPhase("speaking"); voice.speak("re-" + q.id, "Sorry, I didn't catch that. Can you say it again? You can say A, B or C.", lang.speech).then(() => { setPhase("answering"); dict.toggle(); }); }
      else { setButtons(true); setPhase("idle"); }
      return;
    }
    if (!t.trim()) { setPhase("idle"); return; }
    setHeard(t); setPhase("thinking"); onAsk(t);
  }, [onAsk, onCheck, say, voice, young, lang.speech]); // eslint-disable-line react-hooks/exhaustive-deps
  const dict = useDictation(onText, lang.code, { autoStop: true });

  useEffect(() => { if (dict.state === "recording") setPhase(quizFor.current ? "answering" : "listening"); else if (dict.state === "working") setPhase("transcribing"); }, [dict.state]);
  useEffect(() => { if (busy) setPhase("thinking"); }, [busy]);
  // When a new answer arrives, speak it; then, if it carries a quick check, ask it out loud and listen for the answer.
  useEffect(() => {
    if (busy || !lastBot || spokenFor.current === lastBot.id || !lastBot.text) return;
    spokenFor.current = lastBot.id; setPhase("speaking"); setButtons(false);
    voice.speak(lastBot.id, lastBot.text, lang.speech).then(() => {
      if (spokenFor.current !== lastBot.id) return;
      const tb = lastBot.reply?.teachback;
      if (tb && !lastBot.check) { quizFor.current = lastBot; tries.current = 0; setPhase("asking"); voice.speak("q-" + lastBot.id, spokenQuestion(tb.q.q, tb.q.options), lang.speech).then(() => { if (quizFor.current === lastBot) { setPhase("answering"); dict.toggle(); } }); }
      else setPhase("idle");
    });
  }, [lastBot?.id, lastBot?.text, busy]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { voice.stop(); dict.cancel(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const tap = () => {
    if (phase === "speaking" || phase === "asking") { voice.stop(); if (quizFor.current) { setPhase("answering"); dict.toggle(); } else setPhase("idle"); return; }
    if (phase === "thinking" || phase === "transcribing") return;
    dict.toggle();
  };
  const label: Record<Phase, string> = young
    ? { idle: "Tap and talk", listening: "I'm listening…", transcribing: "Got it…", thinking: "Let me think…", speaking: "Tap to stop me", asking: "Quick question!", answering: "Say your answer" }
    : { idle: "Tap to talk", listening: "Listening… just stop talking when you're done", transcribing: "Writing down what you said…", thinking: "Thinking…", speaking: "Speaking · tap to stop", asking: "Quick check", answering: "Listening for your answer…" };
  const live = phase === "listening" || phase === "answering";
  return (<div className={"vmode" + (young ? " young" : "")} aria-live="polite">
    <div className="vtop"><span className="vtag">Voice mode</span><span className="grow" />
      {!young && <button className={"hbtn" + (caption ? " on" : "")} onClick={() => setCaption(c => !c)} aria-pressed={caption} title="Show the words"><Subtitles size={18} /></button>}
      <button className="btn alt sm" onClick={() => { voice.stop(); dict.cancel(); onExit(); }}><Keyboard size={15} />{young ? "Type instead" : "Switch to chat"}</button></div>
    <div className="vcenter">
      <button className={`vorb ${phase}`} onClick={tap} aria-label={label[phase]} style={live ? { ["--lv" as string]: String(dict.level) } : undefined}>
        <span className="ring" /><span className="ring r2" />
        {phase === "thinking" || phase === "transcribing" ? <Loader2 size={young ? 64 : 48} className="spin" /> : phase === "speaking" || phase === "asking" ? <Square size={young ? 44 : 34} fill="currentColor" /> : <Mic size={young ? 72 : 52} />}
      </button>
      <p className="vlabel">{label[phase]}</p>
      {heard && !young && <p className="vheard">You said: “{heard}”</p>}
      {(caption || buttons) && lastBot?.text && phase !== "thinking" && <div className="vcap"><Md text={voice.part?.text && caption ? voice.part.text : lastBot.text.slice(0, 600)} /></div>}
      {buttons && quiz?.reply?.teachback && <div className="vquiz"><p>{quiz.reply.teachback.q.q}</p><div className="row">{quiz.reply.teachback.q.options.map((o, i) => <button key={i} className="btn alt" onClick={() => { quizFor.current = null; setButtons(false); onCheck(quiz, i); }}>{"ABCD"[i]}. {o}</button>)}</div></div>}
    </div>
    <p className="vdisc">{young ? "Answers are made by a computer and can be wrong. Check with your doctor or nurse." : "Answers are AI-generated and can be wrong. Confirm medical information with your care team."}</p>
    {onFinish && msgs.some(m => m.role === "bot") && <div className="vfoot"><button className="btn alt" onClick={() => { voice.stop(); onFinish(); }}>{finishLabel ?? "Finish"}</button></div>}
  </div>);
}
