"use client";
// Real photos of equipment, offered in chat and on procedure pages, always behind a tap with a content note. They show
// machines and rooms, not bodies. Children under 13 get a gentler offer that suggests looking with a grown-up.
// Every photo shows its license, author and source.
import { useState } from "react";
import { Camera, ExternalLink } from "lucide-react";
import type { Level } from "@/lib/content";
import { bumpUsage } from "@/lib/usage";

interface Img { title: string; thumb: string; page: string; license: string; author: string; description: string; }
export const PHOTO_TOPICS = new Set(["mri", "ct", "pet", "ultrasound", "echo", "xray", "bonescan", "radiation", "hearing", "bloodtest", "catheter", "picc", "transfusion", "chemo", "anesthesia"]);
/** Under-13 child readers get the gentler wording; everyone can choose to look. */
export const youngReader = (age: Level, role: string) => (role === "child" || role === "together") && (age === "3-5" || age === "6-8" || age === "9-12");

export default function ImagePanel({ topicId, title, age, role, compact = false }: { topicId: string; title: string; age: Level; role: string; compact?: boolean }) {
  const [state, setState] = useState<"closed" | "loading" | "open" | "error">("closed"); const [imgs, setImgs] = useState<Img[]>([]);
  if (!PHOTO_TOPICS.has(topicId)) return null; const kid = youngReader(age, role);
  const load = async () => {
    setState("loading"); bumpUsage("photos");
    try { const r = await fetch(`/api/images?topic=${encodeURIComponent(topicId)}`); const j = await r.json(); if (j.error === "busy") { setState("error"); return; } setImgs(j.images ?? []); setState("open"); } catch { setState("error"); }
  };
  if (compact && state === "closed") return <span className="photooffer"><button className="btn alt sm" onClick={load}><Camera size={14} /> {kid ? "See a real photo of the machine" : `Show real photos of ${title.toLowerCase()} equipment`}</button>{kid && <span className="muted">Real hospital machines. You can look with a grown-up.</span>}</span>;
  return (<div className={compact ? "imgpanel inchat" : "card imgpanel"}>
    {!compact && <div className="imgh"><Camera size={18} /><div><h2>Real photos</h2><p className="muted">Photos of the kind of equipment used for a {title.toLowerCase()}. They show machines and rooms, not people's bodies, but real hospital photos can still feel like a lot. Look only if you want to{kid ? ", and maybe with a grown-up" : ""}.</p></div></div>}
    {state === "closed" && <button className="btn alt" onClick={load}>Show real photos</button>}
    {state === "loading" && <p className="muted">Finding openly licensed photos…</p>}
    {state === "error" && <p className="muted">Couldn&apos;t load photos right now. Please try again in a few minutes. <button className="btn alt sm" onClick={load}>Try again</button></p>}
    {state === "open" && (imgs.length ? <div className="imggrid">{imgs.map(i => <figure key={i.page}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={i.thumb} alt={i.description || i.title} loading="lazy" referrerPolicy="no-referrer" />
      <figcaption><b>{i.title}</b><span>{i.author} · {i.license}</span><a href={i.page} target="_blank" rel="noreferrer">Source <ExternalLink size={11} /></a></figcaption></figure>)}</div>
      : <p className="muted">No suitable openly licensed photos found for this one.</p>)}
    {state === "open" && <p className="muted" style={{ marginTop: 12 }}>From Wikimedia Commons, filtered to public-domain and Creative Commons images. Equipment at your hospital may look different.</p>}
  </div>);
}
