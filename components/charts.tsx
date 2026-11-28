"use client";
// Small, dependency-free SVG charts for the metrics. Series colors come from --s-<measure> tokens (validated for light
// and dark surfaces); text always uses text tokens. Every chart has a hover tooltip and the numbers are also in a table.
import { useState } from "react";
import type { Point } from "@/lib/quant";

export interface Series { id: string; label: string; points: Point[] }
/** Line chart on a fixed 0–100 scale (or a given max), one axis, direct end labels, crosshair tooltip. */
export function TrendChart({ series, max = 100, height = 180, xLabel, unit = "" }: { series: Series[]; max?: number; height?: number; xLabel?: string; unit?: string }) {
  const [hx, setHx] = useState<number | null>(null);
  const n = Math.max(1, ...series.map(s => s.points.length ? Math.max(...s.points.map(p => p.x)) + 1 : 1));
  const W = 560, H = height, L = 34, R = 96, T = 12, B = 26; const x = (i: number) => L + (n === 1 ? (W - L - R) / 2 : (i / (n - 1)) * (W - L - R)); const y = (v: number) => T + (1 - v / max) * (H - T - B);
  const live = series.filter(s => s.points.length);
  if (!live.length) return <p className="muted">No data yet.</p>;
  return (<div className="chart"><svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Line chart: ${live.map(s => s.label).join(", ")}`}
    onMouseLeave={() => setHx(null)} onMouseMove={e => { const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect(); const px = ((e.clientX - r.left) / r.width) * W; setHx(Math.max(0, Math.min(n - 1, Math.round(((px - L) / (W - L - R)) * (n - 1))))); }}>
    {[0, 0.5, 1].map(f => <g key={f}><line x1={L} x2={W - R} y1={y(max * f)} y2={y(max * f)} className="grid" /><text x={L - 6} y={y(max * f) + 4} textAnchor="end" className="tick">{Math.round(max * f)}{unit}</text></g>)}
    {xLabel && <text x={(W - R + L) / 2} y={H - 6} textAnchor="middle" className="tick">{xLabel}</text>}
    {hx != null && <line x1={x(hx)} x2={x(hx)} y1={T} y2={H - B} className="cross" />}
    {live.map(s => { const pts = [...s.points].sort((a, b) => a.x - b.x); const last = pts[pts.length - 1];
      return <g key={s.id} className={`ser s-${s.id}`}>{pts.length > 1 && <polyline points={pts.map(p => `${x(p.x)},${y(p.y)}`).join(" ")} />}
        {pts.map(p => <circle key={p.x} cx={x(p.x)} cy={y(p.y)} r={hx === p.x ? 5 : 4} />)}
        <text x={x(last.x) + 9} y={y(last.y) + 4} className="dl">{s.label} {last.y}{unit}</text></g>; })}
  </svg>
  {hx != null && <div className="tip" style={{ left: `${(x(hx) / W) * 100}%` }}>{live.map(s => { const p = s.points.find(q => q.x === hx); return p ? <div key={s.id}><i className={`sw s-${s.id}`} />{s.label}: <b>{p.y}{unit}</b>{p.label ? <span className="muted"> · {p.label}</span> : null}</div> : null; })}</div>}
  {live.length > 1 && <div className="legend">{live.map(s => <span key={s.id}><i className={`sw s-${s.id}`} />{s.label}</span>)}</div>}
  </div>);
}

/** Tiny inline trend for a table cell or tile. */
export function Spark({ points, id, max = 100 }: { points: Point[]; id: string; max?: number }) {
  if (points.length < 2) return null; const W = 80, H = 22; const n = points.length;
  const pts = points.map((p, i) => `${(i / (n - 1)) * (W - 4) + 2},${H - 2 - (p.y / max) * (H - 4)}`).join(" ");
  return <svg className={`spark ser s-${id}`} viewBox={`0 0 ${W} ${H}`} width={W} height={H} aria-hidden><polyline points={pts} /></svg>;
}

/** Start → end dumbbell per measure, on 0–100. */
export function Dumbbells({ rows }: { rows: { id: string; label: string; first: number | null; last: number | null; better: "lower" | "higher" }[] }) {
  const have = rows.filter(r => r.first != null);
  if (!have.length) return <p className="muted">No check-ins yet.</p>;
  return (<div className="dumb">{have.map(r => { const a = r.first!, b = r.last; const good = b != null && (r.better === "lower" ? b < a : b > a); const same = b != null && a === b;
    return <div key={r.id} className="drow"><span className="dlab">{r.label}</span>
      <div className="dtrack" title={b != null ? `${r.label}: ${a} → ${b}` : `${r.label}: ${a} (one check-in so far)`}><span className="dline" style={{ left: `${Math.min(a, b ?? a)}%`, width: `${Math.abs((b ?? a) - a)}%` }} />
        <i className={`dpt start s-${r.id}`} style={{ left: `${a}%` }} />{b != null && <i className={`dpt end s-${r.id}`} style={{ left: `${b}%` }} />}</div>
      <span className="dval">{a}{b != null ? ` → ${b}` : ""}{b != null && !same && <em className={good ? "up" : "down"}>{b - a > 0 ? "+" : ""}{b - a} {good ? "better" : "worse"}</em>}</span></div>; })}
    <div className="dkey"><span><i className="dpt start" />first check-in</span><span><i className="dpt end" />latest</span><span className="muted">0–100 scale</span></div></div>);
}
