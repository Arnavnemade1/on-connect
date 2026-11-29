"use client";
// Reading something a physician assigned. The page measures whether it was actually read: time counts only while the tab is
// visible and the reader has interacted in the last 30 seconds, and scroll depth shows whether they reached the end. Finishing
// much faster than a typical reading speed for their age is recorded as "skimmed". The physician sees the result.
import { use, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Check, CircleHelp, Volume2, Square } from "lucide-react";
import { supabase } from "@/lib/supabase/client";
import { useAccount } from "@/lib/account";
import { expectedSeconds, readStatus, type ReadStatus } from "@/lib/roles";
import { useProfile } from "@/lib/store";
import { useReadAloud } from "@/components/Voice";
import Md from "@/components/Md";
import type { Assignment } from "@/components/CareTeam";

const IDLE_MS = 30000;
export default function AssignmentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params); const acct = useAccount(); const [profile] = useProfile(); const voice = useReadAloud();
  const [a, setA] = useState<Assignment | null>(null); const [missing, setMissing] = useState(false); const [done, setDone] = useState<ReadStatus | null>(null);
  const secs = useRef(0); const maxScroll = useRef(0); const lastAct = useRef(Date.now()); const body = useRef<HTMLDivElement>(null); const [shownSecs, setShownSecs] = useState(0); const listened = useRef(false);
  const age = acct.mode === "adult" ? "adult" : profile.age;
  useEffect(() => { const sb = supabase(); if (!sb || !acct.user) return; sb.from("assignments").select("*").eq("id", id).maybeSingle().then(({ data }) => (data ? setA(data as Assignment) : setMissing(true))); }, [id, acct.user]);
  const flush = useCallback((status: ReadStatus, understood?: boolean) => { const sb = supabase(); if (!sb || !a || a.patient_id !== acct.user?.id) return; sb.rpc("track_assignment", { p_id: a.id, p_seconds: Math.round(secs.current), p_scroll: Math.round(maxScroll.current), p_status: status, p_understood: understood ?? null }); }, [a, acct.user]);
  useEffect(() => {
    if (!a) return;
    const act = () => { lastAct.current = Date.now(); };
    const measure = () => { const el = body.current; if (!el) return; const r = el.getBoundingClientRect(); const seen = Math.min(r.height, Math.max(0, innerHeight - r.top)); maxScroll.current = Math.max(maxScroll.current, r.height <= 0 ? 100 : Math.round((seen / r.height) * 100)); act(); };
    const tick = setInterval(() => { if (document.visibilityState === "visible" && (Date.now() - lastAct.current < IDLE_MS || voice.speaking)) { secs.current += 1; setShownSecs(s => s + 1); } }, 1000);
    const save = setInterval(() => flush("opened"), 15000);
    const leave = () => { if (!done) flush(readStatus(secs.current, maxScroll.current, a.words, age)); };
    addEventListener("scroll", measure, { passive: true }); addEventListener("pointermove", act); addEventListener("keydown", act); addEventListener("touchstart", act); addEventListener("pagehide", leave); measure(); flush("opened");
    return () => { clearInterval(tick); clearInterval(save); removeEventListener("scroll", measure); removeEventListener("pointermove", act); removeEventListener("keydown", act); removeEventListener("touchstart", act); removeEventListener("pagehide", leave); leave(); };
  }, [a]); // eslint-disable-line react-hooks/exhaustive-deps
  if (missing) return <><h1>Not found</h1><p>This reading isn&apos;t available. <Link href="/dashboard">Back to the dashboard</Link></p></>;
  if (!a) return <p className="muted">Loading…</p>;
  const finish = (understood: boolean) => {
    // Listening to the whole thing read aloud counts as reading it.
    const st = listened.current ? "read" : readStatus(secs.current, Math.max(maxScroll.current, 100), a.words, age); setDone(st); flush(st, understood);
  };
  const need = expectedSeconds(a.words, age);
  return (<><Link href="/dashboard" className="muted"><ArrowLeft size={14} /> Dashboard</Link>
    <div className="eyebrow">From your physician · {new Date(a.created_at).toLocaleDateString()}</div><h1>{a.title}</h1>
    <div className="row"><button className="btn alt sm" onClick={() => { if (voice.speaking) voice.stop(); else { voice.speak(a.id, a.body).then(() => { listened.current = true; }); } }}>{voice.speaking ? <Square size={13} fill="currentColor" /> : <Volume2 size={14} />}{voice.speaking ? "Stop" : "Read it to me"}</button>
      <span className="muted">About {Math.max(1, Math.round(need / 60))} min to read</span></div>
    <div className="card assignbody" ref={body}><Md text={a.body} />{a.topic_id && <p><Link href={`/procedures/${a.topic_id}`}>See the full explainer in the Procedures tab</Link></p>}</div>
    {done ? <div className="card"><p><Check size={16} /> {done === "read" ? "Thanks for reading it. Your physician will see that you've read it." : "Thanks! It looks like you went through this quickly. If you have time, read it again slowly; your physician can see how it went."}</p><Link className="btn" href="/dashboard">Back to my dashboard</Link></div>
      : <div className="card"><h2>Done reading?</h2><div className="row"><button className="btn" onClick={() => finish(true)}><Check size={15} />I read it and understand</button><button className="btn alt" onClick={() => finish(false)}><CircleHelp size={15} />I read it but have questions</button></div>
        <p className="muted">Time reading so far: {Math.floor(shownSecs / 60)}:{String(shownSecs % 60).padStart(2, "0")}. Your physician sees whether this was opened, read or skimmed.</p></div>}
  </>);
}
