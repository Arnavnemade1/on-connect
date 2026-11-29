"use client";
// Final scores shown when someone finishes a conversation: quick checks, what they remembered, and how their self-report
// changed from the start to the end. Younger children see the same numbers as stars and faces.
import { MEASURES, type SessionQuant } from "@/lib/quant";

const arrow = (d: number | null, better: "higher" | "lower") => d == null ? "" : d === 0 ? "no change" : (d > 0) === (better === "higher") ? `better by ${Math.abs(d)}` : `${better === "higher" ? "down" : "up"} ${Math.abs(d)}`;
export default function FinishScores({ q, young }: { q: SessionQuant; young: boolean }) {
  const self = MEASURES.map(m => ({ m, first: q.self[m.id].first, last: q.self[m.id].last, d: q.self[m.id].change })).filter(x => x.first != null);
  if (young) return (<div className="fscores young">
    {q.checksAnswered > 0 && <p className="stars" aria-label={`${q.checksCorrect} of ${q.checksAnswered} right`}>{"⭐".repeat(q.checksCorrect)}{"☆".repeat(q.checksAnswered - q.checksCorrect)}</p>}
    <p>{q.checksAnswered ? `You got ${q.checksCorrect} of ${q.checksAnswered} questions right!` : "Thanks for asking such good questions!"}</p>
    {q.retentionAsked > 0 && <p>You remembered {q.retentionCorrect} of {q.retentionAsked} things from before.</p>}
    {self.find(x => x.m.id === "worry" && x.d != null && x.d < 0) && <p>You feel less worried than when we started. 💛</p>}</div>);
  return (<div className="fscores"><h4>Your scores for this conversation</h4>
    <div className="nums">
      <div><b>{q.checksAnswered ? `${q.checksCorrect}/${q.checksAnswered}` : "–"}</b><span>Quick checks right</span></div>
      <div><b>{q.retentionAsked ? `${q.retentionCorrect}/${q.retentionAsked}` : "–"}</b><span>Remembered later</span></div>
      <div><b>{q.turnsToUnderstand ?? "–"}</b><span>Answers until it clicked</span></div>
      <div><b>{q.questions}</b><span>Questions asked</span></div></div>
    {self.length > 0 && <table className="qt"><thead><tr><th>How you felt</th><th>Start</th><th>End</th><th>Change</th></tr></thead><tbody>
      {self.map(x => <tr key={x.m.id}><td><i className={`sw s-${x.m.id}`} />{x.m.label}</td><td>{x.first}</td><td>{x.last ?? "–"}</td><td>{arrow(x.d, x.m.better)}</td></tr>)}</tbody></table>}
    <p className="muted">0–100 scale. These help you and your care team see whether explanations are working.</p></div>);
}
