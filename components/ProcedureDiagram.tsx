"use client";
// Friendly step-by-step demonstrations. One illustrated scene per kind of experience (lying in a scanner, a wand on the
// skin, curling up for a needle test, a line or tube, a hearing test, sleep medicine, a radiation machine, a blood draw).
// Each topic's steps (from lib/content) drive the frames, so the picture and the words always describe the same moment.
// Schematic and gentle on purpose: no needles shown entering skin, no blood, nothing a young child would find frightening.
import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import { bumpUsage } from "@/lib/usage";

type Scene = "tunnel" | "xray" | "wand" | "curl" | "line" | "nose" | "ears" | "sleep" | "beam" | "draw";
export const SCENE: Record<string, Scene> = {
  mri: "tunnel", ct: "tunnel", pet: "tunnel", bonescan: "tunnel", xray: "xray", ultrasound: "wand", echo: "wand",
  lp: "curl", bonemarrow: "curl", biopsy: "sleep", catheter: "line", picc: "line", chemo: "line", transfusion: "line", transplant: "line",
  ngtube: "nose", hearing: "ears", anesthesia: "sleep", embolization: "sleep", ablation: "sleep", radiation: "beam", bloodtest: "draw",
};
const ALT: Record<Scene, string> = {
  tunnel: "A child lies on a padded bed that slides into a round scanner while a grown-up waits nearby.",
  xray: "A child stands still in front of a flat panel while a camera arm takes a picture.",
  wand: "A child lies on a bed while a smooth wand with gel moves on the skin and a screen shows the picture.",
  curl: "A child lies on their side, curled up like a ball, while the care team works at the lower back.",
  line: "A child sits in a comfy chair; a thin tube runs from a bag on a pole to a small line in the chest or arm.",
  nose: "A side view of a head with a thin soft tube going through the nose down to the tummy.",
  ears: "A child wears headphones and raises a hand when they hear a sound.",
  sleep: "A child lies on a bed with a soft mask; a monitor shows a steady heartbeat while the team watches.",
  beam: "A child lies still on a treatment table while a large machine moves around them without touching them.",
  draw: "A child's arm rests on a pillow while a nurse collects blood into a small tube; a bandage comes after.",
};

const Kid = ({ x, y, lying = false, curled = false, cls = "" }: { x: number; y: number; lying?: boolean; curled?: boolean; cls?: string }) =>
  lying ? <g className={"pd-kid " + cls} transform={`translate(${x} ${y})`}><circle cx="0" cy="0" r="13" className="skin" /><rect x="12" y="-11" width={curled ? 34 : 70} height="22" rx="11" className="shirt" />
    {curled ? <path d="M44 -6 C66 -14 72 8 54 14 L40 14" className="legs" /> : <rect x="80" y="-9" width="56" height="18" rx="9" className="legs" />}</g>
  : <g className={"pd-kid " + cls} transform={`translate(${x} ${y})`}><circle cx="0" cy="-58" r="14" className="skin" /><rect x="-16" y="-42" width="32" height="44" rx="12" className="shirt" /><rect x="-13" y="0" width="11" height="40" rx="5" className="legs" /><rect x="2" y="0" width="11" height="40" rx="5" className="legs" /></g>;
const Adult = ({ x, y }: { x: number; y: number }) => <g className="pd-adult" transform={`translate(${x} ${y})`}><circle cx="0" cy="-74" r="13" /><rect x="-17" y="-60" width="34" height="56" rx="12" /><rect x="-14" y="-6" width="12" height="46" rx="5" /><rect x="2" y="-6" width="12" height="46" rx="5" /></g>;
const Floor = () => <line x1="10" y1="196" x2="390" y2="196" className="pd-floor" />;

function scene(s: Scene, step: number) {
  const at = (n: number) => step >= n; const on = (n: number) => (step === n ? " pd-hot" : "");
  switch (s) {
    case "tunnel": return <><Floor /><g className={"pd-machine" + on(3)}><rect x="210" y="40" width="150" height="150" rx="40" /><circle cx="285" cy="115" r="42" className="pd-hole" /></g>
      <g className="pd-slide" style={{ transform: `translateX(${at(3) ? 120 : 0}px)` }}><rect x="60" y="130" width="170" height="14" rx="7" className="pd-bed" /><Kid x={84} y={116} lying /></g>
      <rect x="70" y="144" width="12" height="52" className="pd-leg" /><rect x="200" y="144" width="12" height="52" className="pd-leg" />
      {at(1) && <g className={"pd-iv" + on(1)}><line x1="40" y1="40" x2="40" y2="196" /><rect x="30" y="44" width="20" height="28" rx="5" /></g>}
      <g className={on(0)}><Adult x={30} y={156} /></g>{at(2) && step < 3 && <text x="200" y="28" className="pd-note">resting and waiting</text>}</>;
    case "xray": return <><Floor /><rect x="250" y="40" width="16" height="150" rx="6" className={"pd-panel" + on(2)} /><Kid x={225} y={156} />
      <g className={"pd-machine" + on(2)}><rect x="40" y="24" width="12" height="172" rx="5" /><rect x="40" y="70" width="90" height="34" rx="10" /></g>
      {at(2) && <g className="pd-rays">{[0, 1, 2].map(i => <line key={i} x1="132" y1={80 + i * 7} x2="220" y2={70 + i * 14} />)}</g>}{at(1) && <rect x="208" y="102" width="34" height="34" rx="6" className="pd-apron" />}</>;
    case "wand": return <><Floor /><rect x="40" y="130" width="230" height="14" rx="7" className="pd-bed" /><Kid x={64} y={116} lying />
      <g className={"pd-screen" + on(2)}><rect x="290" y="40" width="90" height="66" rx="8" /><path d="M300 80 L318 80 L324 62 L332 96 L340 72 L348 80 L370 80" className="pd-wave" /></g><rect x="320" y="106" width="30" height="90" className="pd-leg" />
      {at(1) && <circle cx="120" cy="114" r="10" className="pd-gel" />}{at(2) && <g className={"pd-wand pd-hot"}><rect x="112" y="80" width="16" height="30" rx="7" /><path d="M120 80 C120 60 200 40 300 60" className="pd-cord" /></g>}</>;
    case "curl": return <><Floor /><rect x="40" y="130" width="230" height="14" rx="7" className="pd-bed" /><Kid x={70} y={116} lying curled />
      {at(1) && <circle cx="108" cy="110" r="14" className={"pd-spot" + on(1) + on(2)} />}{at(2) && <g className="pd-tray"><rect x="290" y="100" width="70" height="10" rx="4" /><rect x="304" y="86" width="10" height="14" rx="3" /><rect x="320" y="86" width="10" height="14" rx="3" /><rect x="336" y="86" width="10" height="14" rx="3" /></g>}
      <g className={on(0)}><Adult x={330} y={156} /></g>{at(3) && <rect x="100" y="104" width="16" height="12" rx="3" className="pd-bandage" />}</>;
    case "line": return <><Floor /><g className={"pd-chair"}><rect x="70" y="120" width="110" height="20" rx="8" /><rect x="70" y="60" width="22" height="80" rx="8" /></g><Kid x={130} y={120} />
      <g className={"pd-iv" + on(1) + on(2)}><line x1="270" y1="30" x2="270" y2="196" /><rect x="254" y="36" width="32" height="44" rx="8" />{at(2) && <circle cx="270" cy="96" r="3" className="pd-drip" />}</g>
      {at(1) && <path d="M270 80 C270 130 200 120 140 84" className={"pd-tube" + on(1) + on(2)} />}{at(3) && <rect x="132" y="76" width="16" height="12" rx="3" className="pd-bandage" />}</>;
    case "nose": return <><g className="pd-head"><path d="M140 40 C200 30 240 70 236 120 C234 150 220 160 216 190 L150 190 C150 170 120 160 118 140 L104 132 L114 120 C108 110 108 96 116 90 C114 60 120 44 140 40Z" className="skin" /></g>
      <path d="M380 196 L250 196" className="pd-floor" />{at(1) && <path d="M112 112 C130 110 170 116 180 150 C188 176 200 190 210 196" className={"pd-tube" + on(1)} />}{at(2) && <rect x="118" y="114" width="14" height="10" rx="3" className={"pd-bandage" + on(2)} />}
      <g className={"pd-tummy" + on(3)}><ellipse cx="300" cy="150" rx="48" ry="30" /><text x="300" y="155" textAnchor="middle" className="pd-note">tummy</text></g>{at(3) && <path d="M210 196 C240 196 256 160 270 150" className="pd-tube pd-hot" />}</>;
    case "ears": return <><Floor /><Kid x={160} y={156} cls={at(1) ? "pd-raise" : ""} /><path d="M142 -4 C142 -30 178 -30 178 -4" transform="translate(0 102)" className={"pd-phones" + on(0)} />
      <rect x="136" y="92" width="10" height="16" rx="4" className="pd-phones-cup" /><rect x="174" y="92" width="10" height="16" rx="4" className="pd-phones-cup" />
      {at(1) && <g className="pd-waves pd-hot">{[0, 1, 2].map(i => <path key={i} d={`M${200 + i * 14} 84 C${210 + i * 14} 94 ${210 + i * 14} 108 ${200 + i * 14} 118`} />)}</g>}
      {at(1) && <rect x="176" y="40" width="10" height="44" rx="5" className="pd-arm" />}{at(2) && <g className={"pd-probe pd-hot"}><circle cx="140" cy="100" r="6" /></g>}<g className={on(3)}><Adult x={320} y={156} /></g></>;
    case "sleep": return <><Floor /><rect x="40" y="130" width="230" height="14" rx="7" className="pd-bed" /><Kid x={64} y={116} lying />
      {at(1) && <g className={on(1)}><Adult x={20} y={156} /></g>}{at(2) && <ellipse cx="62" cy="112" rx="10" ry="8" className={"pd-mask" + on(2)} />}
      <g className={"pd-screen" + (at(2) ? " pd-hot" : "")}><rect x="290" y="40" width="90" height="66" rx="8" /><path d="M300 80 L318 80 L324 62 L332 96 L340 72 L348 80 L370 80" className="pd-wave pd-beat" /></g><rect x="320" y="106" width="30" height="90" className="pd-leg" />
      {at(3) && <text x="160" y="40" className="pd-note">waking up slowly</text>}</>;
    case "beam": return <><Floor /><rect x="60" y="140" width="220" height="14" rx="7" className="pd-bed" /><Kid x={84} y={126} lying /><rect x="150" y="154" width="40" height="42" className="pd-leg" />
      <g className={"pd-gantry" + (at(2) ? " pd-spin pd-hot" : "")} style={{ transformOrigin: "170px 130px" }}><rect x="150" y="20" width="40" height="60" rx="12" /></g>
      {at(0) && <g className={on(0)}><circle cx="150" cy="128" r="3" className="pd-mark" /></g>}{at(1) && <path d="M60 128 L280 128" className={"pd-laser" + on(1)} />}</>;
    case "draw": return <><Floor /><rect x="80" y="120" width="220" height="16" rx="8" className="pd-pillow" /><path d="M90 112 L260 112 C276 112 280 128 266 130 L90 130Z" className="skin" />
      {at(1) && <rect x="150" y="108" width="40" height="8" rx="3" className={"pd-band" + on(1)} />}{at(2) && <g className="pd-hot"><rect x="210" y="60" width="16" height="40" rx="5" className="pd-vial" /><rect x="210" y="80" width="16" height="20" rx="4" className="pd-vialfill" /></g>}
      {at(3) && <rect x="214" y="110" width="22" height="12" rx="4" className="pd-bandage pd-hot" />}<g className={on(0)}><Adult x={340} y={156} /></g></>;
  }
}

export default function ProcedureDiagram({ topicId, steps, title }: { topicId: string; steps: string[]; title: string }) {
  const s = SCENE[topicId] ?? "sleep"; const n = Math.min(4, steps.length); const [i, setI] = useState(0); const [play, setPlay] = useState(false);
  useEffect(() => { setI(0); setPlay(false); }, [topicId]);
  useEffect(() => { if (!play) return; const t = setInterval(() => setI(x => (x + 1 < n ? x + 1 : (setPlay(false), x))), 3600); return () => clearInterval(t); }, [play, n]);
  const go = (k: number) => { setI(Math.max(0, Math.min(n - 1, k))); bumpUsage("diagrams"); };
  return (<figure className="pd" aria-label={`Step-by-step picture: ${title}`}>
    <svg viewBox="0 0 400 210" role="img" aria-label={`${ALT[s]} Step ${i + 1} of ${n}: ${steps[i]}`}>{scene(s, i)}</svg>
    <figcaption><div className="pd-steps" role="tablist" aria-label="Steps">{steps.slice(0, n).map((_, k) => <button key={k} role="tab" aria-selected={k === i} className={k === i ? "on" : k < i ? "done" : ""} onClick={() => go(k)} aria-label={`Step ${k + 1}`} />)}</div>
      <p aria-live="polite"><b>Step {i + 1}.</b> {steps[i]}</p>
      <div className="pd-ctl"><button className="ib" onClick={() => go(i - 1)} disabled={i === 0} aria-label="Previous step"><ChevronLeft size={16} /></button>
        <button className="ib" onClick={() => { if (i === n - 1) setI(0); setPlay(p => !p); bumpUsage("diagrams"); }} aria-label={play ? "Pause" : "Play all steps"}>{play ? <Pause size={15} /> : <Play size={15} />}</button>
        <button className="ib" onClick={() => go(i + 1)} disabled={i === n - 1} aria-label="Next step"><ChevronRight size={16} /></button>
        <span className="muted">Picture, not to scale. What you see in your hospital may look different.</span></div></figcaption>
  </figure>);
}
