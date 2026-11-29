"use client";
// Real photos of equipment, offered only to readers aged 13+ and to parents and caregivers, behind a tap with a content
// note. Younger readers see the illustrated step-by-step picture instead. Every photo shows its license and author.
import { useState } from "react";
import { Camera, ExternalLink } from "lucide-react";
import type { Level } from "@/lib/content";
import { bumpUsage } from "@/lib/usage";

interface Img { title: string; thumb: string; page: string; license: string; author: string; description: string; }
export const PHOTO_TOPICS = new Set(["mri", "ct", "pet", "ultrasound", "echo", "xray", "bonescan", "radiation", "hearing", "bloodtest", "catheter", "picc", "transfusion", "chemo", "anesthesia"]);
export const canSeePhotos = (age: Level, role: string) => role !== "child" || age === "13-15" || age === "16-18";

export default function ImagePanel({ topicId, title, age, role, compact = false }: { topicId: string; title: string; age: Level; role: string; compact?: boolean }) {
  const [state, setState] = useState<"closed" | "loading" | "open" | "error">("closed"); const [imgs, setImgs] = useState<Img[]>([]);
  if (!canSeePhotos(age, role) || !PHOTO_TOPICS.has(topicId)) return null;
  const load = async () => {
    setState("loading"); bumpUsage("photos");
    try { const r = await fetch(`/api/images?topic=${encodeURIComponent(topicId)}`); const j = await r.json(); if (j.error === "busy") { setState("error"); return; } setImgs(j.images ?? []); setState("open"); } catch { setState("error"); }
  };
  if (compact && state === "closed") return <button className="btn alt sm" onClick={load}><Camera size={14} /> Real photos from the web</button>;
  return (<div className={compact ? "imgpanel inchat" : "card imgpanel"}>
    {!compact && <div className="imgh"><Camera size={18} /><div><h2>Real photos</h2><p className="muted">Photos of the kind of equipment used for a {title.toLowerCase()}. They show machines and rooms, not people's bodies, but real hospital photos can still feel like a lot. Look only if you want to.</p></div></div>}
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
