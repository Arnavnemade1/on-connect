"use client";
// "By the numbers": the quantitative measures for one conversation, and their change across conversations.
import { Download } from "lucide-react";
import { MEASURES, QUANT_COLUMNS, quantRow, SELF_REPORT_NOTE, toCsv, type acrossSessions, type SessionQuant } from "@/lib/quant";
import { Dumbbells, Spark, TrendChart } from "@/components/charts";

const show = (v: number | null | undefined, unit = "") => (v == null ? "n/a" : `${v}${unit}`);
const signed = (v: number | null) => (v == null ? "n/a" : `${v > 0 ? "+" : ""}${v}`);
const dl = (name: string, body: string, type = "text/csv") => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([body], { type })); a.download = name; a.click(); };

export function SessionNumbers({ q }: { q: SessionQuant }) {
  const sr = MEASURES.map(m => ({ id: m.id, label: m.label, first: q.self[m.id].first, last: q.self[m.id].last, better: m.better }));
  const anySelf = MEASURES.some(m => q.self[m.id].n > 0);
  const rows: [string, string, string][] = [
    ["Comprehension check accuracy", q.checksAnswered ? `${q.checkAccuracy}% (${q.checksCorrect} of ${q.checksAnswered})` : "n/a", "Quick checks answered correctly right after an explanation."],
    ["Delayed retention", q.retentionAsked ? `${q.retentionRate}% (${q.retentionCorrect} of ${q.retentionAsked})` : "n/a", `A passed check asked again ${5}+ answers later or next session.`],
    ["Turns to understanding", show(q.turnsToUnderstand), "Answers from first explanation of a topic to the first passed check or “I get it” (1 = first try)."],
    ["Confusion signals per 10 messages", show(q.confusionPer10), "“I don't get it” or “simpler”, per 10 of the reader's messages."],
    ["Clarification requests", String(q.clarifications), "Confused, simpler, example or more-detail requests."],
    ["Explanations revised", String(q.revisions), "Answers whose approach changed after confusion or a missed check."],
    ["Reading-level gap", show(q.gradeGap, " grades"), "Average distance between measured and target reading grade."],
    ["Words per answer", show(q.meanWords), "Average answer length."],
    ["Session length", show(q.minutes, " min"), "First to last answer."],
  ];
  return (<section id="quant" className="rsec"><h2>By the numbers</h2><p className="sub">Measured during this conversation. Self-report values are on a 0–100 scale (children answer 0–4, caregivers 0–10). {SELF_REPORT_NOTE}</p>
    <div className="qgrid">
      <div className="qcard"><h3>Self-report: start to latest</h3>{anySelf ? <Dumbbells rows={sr} /> : <p className="muted">No check-ins yet. They appear before the first question, after every second answer, and at the end (the flag button in chat).</p>}</div>
      <div className="qcard"><h3>Self-report over the conversation</h3><TrendChart xLabel="check-in" series={MEASURES.map(m => ({ id: m.id, label: m.label, points: q.self[m.id].series }))} /></div>
    </div>
    <table className="qt"><thead><tr><th>Measure</th><th>First</th><th>Latest</th><th>Change</th><th>Trend</th><th>Readings</th></tr></thead>
      <tbody>{MEASURES.map(m => { const s = q.self[m.id]; return <tr key={m.id}><td><i className={`sw s-${m.id}`} />{m.label} <span className="muted">({m.better} is better)</span></td><td>{show(s.first)}</td><td>{show(s.last)}</td><td>{signed(s.change)}</td><td><Spark id={m.id} points={s.series} /></td><td>{s.n}</td></tr>; })}</tbody></table>
    <table className="qt"><thead><tr><th>Learning and behavior</th><th>Value</th><th>Definition</th></tr></thead><tbody>{rows.map(([a, b, c]) => <tr key={a}><td>{a}</td><td><b>{b}</b></td><td className="muted">{c}</td></tr>)}</tbody></table>
    <div className="row"><button className="btn alt sm" onClick={() => dl(`session-${q.conv}-metrics.csv`, toCsv([QUANT_COLUMNS, quantRow(q)]))}><Download size={14} />Metrics CSV</button></div>
  </section>);
}

export function AcrossNumbers({ x, sessions }: { x: ReturnType<typeof acrossSessions>; sessions: SessionQuant[] }) {
  if (!x.sessions) return null;
  return (<section className="rsec"><h2>By the numbers, across conversations</h2><p className="sub">{x.sessions} {x.sessions === 1 ? "conversation" : "conversations"}, {x.checkins} check-ins, {x.activeDays} active {x.activeDays === 1 ? "day" : "days"}. Change is latest minus first check-in within each conversation; 95% intervals are bootstrap (means) or Wilson (proportions) and appear from 3 conversations. {SELF_REPORT_NOTE}</p>
    <table className="qt"><thead><tr><th>Measure</th><th>Mean change</th><th>95% CI</th><th>Effect size (dz)</th><th>Trend per conversation</th><th>n</th></tr></thead>
      <tbody>{MEASURES.map(m => { const c = x.change[m.id]; return <tr key={m.id}><td><i className={`sw s-${m.id}`} />{m.label} <span className="muted">({m.better} is better)</span></td><td><b>{signed(c.mean)}</b></td><td>{c.ci ? `${c.ci[0]} to ${c.ci[1]}` : "n/a"}</td><td>{show(c.dz)}</td><td>{signed(c.trend)}</td><td>{c.n}</td></tr>; })}</tbody></table>
    <div className="qgrid">
      <div className="qcard"><h3>Latest self-report per conversation</h3><TrendChart xLabel="conversation" series={MEASURES.map(m => ({ id: m.id, label: m.label, points: x.change[m.id].bySession }))} /></div>
      <div className="qcard"><h3>Check accuracy per conversation</h3><TrendChart xLabel="conversation" unit="%" series={[{ id: "accuracy", label: "Accuracy", points: x.accuracy.bySession }]} /></div>
    </div>
    <div className="nums"><div><b>{x.accuracy.pct == null ? "n/a" : `${x.accuracy.pct}%`}</b><span>Check accuracy ({x.accuracy.k}/{x.accuracy.n}){x.accuracy.ci ? `, CI ${x.accuracy.ci[0]}–${x.accuracy.ci[1]}%` : ""}</span></div>
      <div><b>{x.retention.pct == null ? "n/a" : `${x.retention.pct}%`}</b><span>Delayed retention ({x.retention.k}/{x.retention.n}){x.retention.ci ? `, CI ${x.retention.ci[0]}–${x.retention.ci[1]}%` : ""}</span></div>
      <div><b>{show(x.turnsToUnderstand.mean)}</b><span>Turns to understanding</span></div><div><b>{show(x.confusionPer10.mean)}</b><span>Confusion signals per 10 messages</span></div>
      <div><b>{show(x.gradeGap.mean)}</b><span>Reading-level gap (grades)</span></div><div><b>{show(x.minutes.mean, " min")}</b><span>Average session length</span></div></div>
    <div className="row"><button className="btn alt sm" onClick={() => dl("all-sessions-metrics.csv", toCsv([QUANT_COLUMNS, ...sessions.map(quantRow)]))}><Download size={14} />All sessions CSV</button></div>
  </section>);
}
