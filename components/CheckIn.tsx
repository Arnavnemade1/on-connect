"use client";
// One-tap self-report check-in. Children answer on a 5-point face or dot scale (0–4); caregivers on 0–10.
// Always skippable; a skipped check-in is not recorded as a value.
import { useState } from "react";
import { MEASURE_BY_ID, SELF_REPORT_NOTE, type CheckIn, type Measure, type Phase } from "@/lib/quant";

const FACES = ["😌", "🙂", "😐", "😟", "😣"];   // calm → upset, for worry and confusion (higher = more)
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
const TITLE: Record<Phase, string> = { pre: "Before we start", turn: "Quick check-in", post: "Before you go" };

export default function CheckInCard({ phase, measures, who, conv, msgId, onDone, onSkip }: { phase: Phase; measures: Measure[]; who: "child" | "caregiver"; conv: string | null; msgId: string | null; onDone: (c: CheckIn) => void; onSkip: () => void }) {
  const scale = who === "child" ? 4 : 10; const [vals, setVals] = useState<Partial<Record<Measure, number>>>({});
  const complete = measures.every(m => vals[m] != null);
  const submit = () => onDone({ id: uid(), ts: new Date().toISOString(), conv, msgId, phase, who, scale, values: vals });
  return (<div className={"ci" + (measures.length > 2 ? " wide" : "")} role="group" aria-label={TITLE[phase]}>
    <div className="cih"><b>{TITLE[phase]}</b><span className="muted">{phase === "turn" ? "Two taps, or skip" : "Helps us see if explanations are working"}</span><button className="cix" onClick={onSkip}>Skip</button></div>
    <div className="ciqs">{measures.map(m => { const d = MEASURE_BY_ID[m]; const faces = who === "child" && d.better === "lower";
      return <div key={m} className="ciq"><p>{phase === "pre" && d.pre ? d.pre : who === "child" ? d.child : d.adult}</p>
        <div className={"cis" + (scale === 10 ? " ten" : "")} role="radiogroup" aria-label={d.label}>
          {Array.from({ length: scale + 1 }, (_, v) => <button key={v} role="radio" aria-checked={vals[m] === v} aria-label={`${v} of ${scale}${v === 0 ? `, ${d.low}` : v === scale ? `, ${d.high}` : ""}`}
            className={"m-" + m + (vals[m] === v ? " on" : "")} onClick={() => setVals(o => ({ ...o, [m]: v }))}>
            {faces ? <span className="face" aria-hidden>{FACES[v]}</span> : scale === 4 ? <span className="dots" aria-hidden>{Array.from({ length: 4 }, (_, k) => <i key={k} className={k < v ? "f" : ""} />)}</span> : v}</button>)}</div>
        <div className="cil"><span>{d.low}</span><span>{d.high}</span></div></div>; })}</div>
    <div className="row"><button className="btn sm" disabled={!complete} onClick={submit}>Save</button><span className="muted" style={{ fontSize: "var(--t1)" }}>{SELF_REPORT_NOTE}</span></div>
  </div>);
}

/** Delayed retention: the same quick-check question asked again later. */
export function RetentionCard({ q, options, onAnswer, onSkip }: { q: string; options: string[]; onAnswer: (choice: number) => void; onSkip: () => void }) {
  return (<div className="tb rt" role="group" aria-label="Memory check"><div className="tbh"><b>Remember this?</b><span className="muted">From earlier</span><button className="tbx" onClick={onSkip}>Skip</button></div>
    <p>{q}</p><div className="tbo">{options.map((o, i) => <button key={o} onClick={() => onAnswer(i)}>{o}</button>)}</div></div>);
}
