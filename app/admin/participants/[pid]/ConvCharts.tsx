"use client";
// Worry, confusion, confidence and understanding over time for one participant: one chart per conversation (each check-in
// in order: before, during, after) and one across conversations (the last check-in of each). Values are 0–100.
import { useState } from "react";
import { TrendChart, type Series } from "@/components/charts";
import { MEASURES, normValue } from "@/lib/quant";
import { toCheckin, type CheckinRow } from "@/lib/remote";

const PH: Record<string, string> = { pre: "Before", turn: "During", post: "After" };
export default function ConvCharts({ rows, titles }: { rows: CheckinRow[]; titles: Record<string, string> }) {
  const cs = rows.map(toCheckin).sort((a, b) => a.ts.localeCompare(b.ts));
  const convs = [...new Set(cs.map(c => c.conv).filter(Boolean))] as string[];
  const [open, setOpen] = useState<string | null>(convs.at(-1) ?? null);
  if (!cs.length) return <p className="muted">No check-ins recorded for this participant yet.</p>;
  const across: Series[] = MEASURES.map(m => ({ id: m.id, label: m.label, points: convs.map((cv, i) => { const mine = cs.filter(c => c.conv === cv && normValue(c, m.id) != null); const last = mine.at(-1); return last ? { x: i, y: normValue(last, m.id)!, label: `${titles[cv] ?? "Conversation"} · ${new Date(last.ts).toLocaleDateString()}` } : null; }).filter(Boolean) as Series["points"] }));
  const within = (cv: string): Series[] => { const mine = cs.filter(c => c.conv === cv);
    return MEASURES.map(m => ({ id: m.id, label: m.label, points: mine.map((c, i) => ({ c, i })).filter(({ c }) => normValue(c, m.id) != null).map(({ c, i }) => ({ x: i, y: normValue(c, m.id)!, label: `${PH[c.phase] ?? c.phase} · ${new Date(c.ts).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` })) })); };
  return (<>
    <h3>Across conversations</h3><p className="muted">Last check-in of each conversation, oldest to newest. Worry and confusion: lower is better. Confidence and understanding: higher is better.</p>
    <TrendChart series={across} xLabel="Conversation" />
    <h3 style={{ marginTop: 24 }}>Within each conversation</h3>
    <div className="chips">{convs.map(cv => <button key={cv} className={"chip" + (open === cv ? " on" : "")} onClick={() => setOpen(cv)}>{titles[cv] ?? "Conversation"} <span className="muted">({cs.filter(c => c.conv === cv).length})</span></button>)}</div>
    {open && <TrendChart series={within(open)} xLabel="Check-in, in order (before → during → after)" />}
  </>);
}
