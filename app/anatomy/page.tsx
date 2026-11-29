"use client";
// Anatomy explorer. Depth adapts to the reader: ages 3–8 get a big picture, one sentence and a comparison; 9–12 get the
// simple explanation and how it works; teens, adults, parents and physicians get the parts, the steps and why it matters in care.
import { useState } from "react";
import Link from "next/link";
import { ORGANS } from "@/lib/more";
import { TOPICS } from "@/lib/content";
import { ANATOMY } from "@/lib/anatomy";
import Body from "@/components/Body";
import { useProfile } from "@/lib/store";
import { useAccount } from "@/lib/account";
import { useReadAloud } from "@/components/Voice";
import { Square, Volume2 } from "lucide-react";

export default function Anatomy() {
  const [id, setId] = useState("brain"); const [profile] = useProfile(); const acct = useAccount(); const voice = useReadAloud();
  const adultish = ["adult", "parent", "physician", "researcher", "admin"].includes(acct.mode);
  const level = adultish ? 2 : profile.age === "3-5" || profile.age === "6-8" ? 0 : profile.age === "9-12" ? 1 : 2;
  const [depth, setDepth] = useState<number | null>(null); const d = depth ?? level;
  const o = ORGANS.find(x => x.id === id)!; const m = ANATOMY[id];
  const say = d === 0 ? m.kid : d === 1 ? `${o.simple} ${m.how.join(" ")}` : `${o.detail} ${m.how.join(" ")}`;
  return (<><div className="eyebrow">Anatomy</div><h1>{d === 0 ? "Your amazing body" : "Explore the body"}</h1>
    <p>{d === 0 ? "Tap a part of the body to learn about it." : "A general illustration of the body. It does not show your own body or your diagnosis. Select an organ or a label."}</p>
    <div className="anat">
      <div className="card figcard"><Body selected={id} onSelect={setId} /><div className="muted" style={{ textAlign: "center" }}>Schematic, not to scale</div></div>
      <div>
        <div className="card"><div className="chips toc">{ORGANS.map(x => <button key={x.id} className={"chip" + (x.id === id ? " on" : "")} onClick={() => setId(x.id)}>{d === 0 && <span aria-hidden>{ANATOMY[x.id]?.emoji} </span>}{x.name}</button>)}</div></div>
        <div className={"card organ" + (d === 0 ? " young" : "")}>
          <div className="organhead"><span className="organemoji" aria-hidden>{m.emoji}</span><h2>{o.name}</h2>
            <button className="btn alt sm" onClick={() => (voice.speaking ? voice.stop() : voice.speak(id, say))}>{voice.speaking ? <Square size={13} fill="currentColor" /> : <Volume2 size={14} />}{voice.speaking ? "Stop" : "Read to me"}</button></div>
          {d === 0 ? <p className="kidline">{m.kid}</p> : <p>{d === 1 ? o.simple : o.detail}</p>}
          {d >= 1 && <><h3>What actually happens</h3><ol className="howsteps">{m.how.map(s => <li key={s}>{s}</li>)}</ol></>}
          {d >= 2 && <><h3>Main parts</h3><dl className="parts">{m.parts.map(([n, w]) => <div key={n}><dt>{n}</dt><dd>{w}</dd></div>)}</dl>
            <h3>Why it matters in cancer care</h3><ul>{m.care.map(s => <li key={s}>{s}</li>)}</ul></>}
          {d === 1 && <><h3>In cancer care</h3><p>{m.care[0]}</p></>}
          <div className="chips" role="group" aria-label="How much detail">{["Simple", "How it works", "Full detail"].map((l, i) => <button key={l} className={"chip" + (d === i ? " on" : "")} onClick={() => setDepth(i)}>{l}</button>)}</div>
          {d >= 1 && <><h3 style={{ marginTop: 20 }}>Related words</h3><div className="chips">{o.terms.map(x => <Link key={x} className="chip" style={{ textDecoration: "none" }} href={`/words?q=${encodeURIComponent(x)}`}>{x}</Link>)}</div></>}
          <h3 style={{ marginTop: 20 }}>{d === 0 ? "Things doctors do here" : "Related procedures"}</h3><div className="chips">{o.procs.map(p => <Link key={p} className="chip" style={{ textDecoration: "none" }} href={`/procedures/${p}`}>{TOPICS.find(t => t.id === p)?.title}</Link>)}</div>
          {d >= 2 && <p className="muted" style={{ marginTop: 16 }}>General education, written in our own words; draft pending clinician review.</p>}</div></div></div></>);
}
