"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Volume2 } from "lucide-react";
import { useParams } from "next/navigation";
import { GLOSSARY, PROFILES, TOPICS, type Level } from "@/lib/content";
import { PROC, QUIZ } from "@/lib/more";
import { useProfile, useViewed } from "@/lib/store";
import { useReadAloud } from "@/components/Voice";
import ProcedureDiagram from "@/components/ProcedureDiagram";
import ImagePanel from "@/components/ImagePanel";
import { FAMILY_LABEL } from "@/lib/content-more";
import { useAccount } from "@/lib/account";

type Simple = { steps: string[]; purpose?: string[]; before?: string[]; experience?: string[]; after?: string[] };
/** Younger readers get the page's approved text reworded at their age (cached on this device and on the server). */
function useSimplified(topicId: string | undefined, age: Level, on: boolean) {
  const [s, setS] = useState<Simple | null>(null); const [state, setState] = useState<"idle" | "loading" | "done" | "error">("idle");
  useEffect(() => { setS(null); setState("idle"); if (!topicId || !on) return; const k = `onc.simple.${topicId}.${age}`;
    try { const c = localStorage.getItem(k); if (c) { setS(JSON.parse(c)); setState("done"); return; } } catch { /* storage blocked */ }
    setState("loading"); fetch("/api/simplify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ topicId, age }) }).then(r => r.json()).then(j => { if (j.sections) { setS(j.sections); setState("done"); try { localStorage.setItem(k, JSON.stringify(j.sections)); } catch { /* full */ } } else setState("error"); }).catch(() => setState("error"));
  }, [topicId, age, on]);
  return { s, state };
}

export default function Procedure() {
  const { id } = useParams<{ id: string }>(); const t = TOPICS.find(x => x.id === id);
  const [profile] = useProfile(); const [, setViewed] = useViewed(); const acct = useAccount();
  const adultish = ["adult", "parent", "physician", "researcher", "admin"].includes(acct.mode); const young = !adultish && (profile.age === "3-5" || profile.age === "6-8");
  const [mode, setMode] = useState<"guide" | "walk">("guide"); const [depthSet, setDepth] = useState<"simple" | "standard" | "detailed" | null>(null);
  const depth = depthSet ?? (young ? "simple" : adultish ? "detailed" : "standard");
  const simpleAge: Level = adultish ? "16-18" : profile.age; const wantSimple = !adultish && (profile.age === "3-5" || profile.age === "6-8" || profile.age === "9-12") && depth !== "detailed";
  const sim = useSimplified(t?.id, simpleAge, wantSimple);
  const [i, setI] = useState(0); const [ans, setAns] = useState<Record<number, number>>({}); const [simple, setSimple] = useState(false);
  useEffect(() => { if (t) setViewed(v => [t.id, ...v.filter(x => x !== t.id)].slice(0, 20)); /* eslint-disable-next-line */ }, [id]);
  if (!t) return <p>Procedure not found. <Link href="/procedures">Back</Link></p>;
  const d0 = PROC[t.id]; const lvl: Level = depth === "simple" ? (young ? profile.age : "6-8") : depth === "detailed" ? "16-18" : adultish ? "16-18" : profile.age;
  const S = sim.state === "done" && sim.s ? sim.s : null;
  const d = d0 ? { ...d0, purpose: S?.purpose?.[0] ?? d0.purpose, before: S?.before ?? d0.before, experience: S?.experience ?? d0.experience, after: S?.after ?? d0.after } : d0;
  const steps = S?.steps ?? t.steps; const E = (e: string) => (young ? <span aria-hidden className="secemoji">{e} </span> : null);
  const quiz = QUIZ[t.id] ?? [];
  const stages = [{ n: "Introduction", b: [t.why[simple ? "6-8" : profile.age]] }, { n: "Meeting the medical team", b: ["You will usually meet the people who will take care of you, like nurses, a doctor and a technologist. They can answer questions before anything starts."] },
    ...(d ? [{ n: "General preparation", b: d.before }] : []), ...steps.map((s, k) => ({ n: `During · step ${k + 1}`, b: [s] })), ...(d ? [{ n: "Recovery and follow-up", b: d.after }] : [])];
  const voice = useReadAloud(); const speak = (s: string) => (voice.speaking === "proc" ? voice.stop() : voice.speak("proc", s));
  const last = i === stages.length;
  return (<>
    <Link href="/procedures" className="muted">← All procedures</Link>
    <div className="eyebrow" style={{ marginTop: 10 }}>Procedure explorer</div><h1>{t.title}</h1>
    <div className="tabs"><button className={mode === "guide" ? "on" : ""} onClick={() => setMode("guide")}>Guide</button><button className={mode === "walk" ? "on" : ""} onClick={() => { setMode("walk"); setI(0); }}>Interactive walkthrough</button>
      {mode === "guide" && <><span style={{ width: 16 }} />{(["simple", "standard", "detailed"] as const).map(x => <button key={x} className={"chip" + (depth === x ? " on" : "")} onClick={() => setDepth(x)}>{x}</button>)}</>}
      {mode === "walk" && <button className={"chip" + (simple ? " on" : "")} onClick={() => setSimple(s => !s)}>{simple ? "Simple mode" : "Standard mode"}</button>}</div>
    {t.fam && <div className={`fam fam-${t.fam}`} style={{ margin: "4px 0 16px" }}><span className="famchip">{FAMILY_LABEL[t.fam]}</span></div>}
    {mode === "guide" ? <>
      {wantSimple && <p className="muted simnote">{sim.state === "loading" ? "Making the words easier for you…" : S ? `Words made easier for ages ${simpleAge} from the approved text (no facts changed).` : sim.state === "error" ? "Showing the standard wording." : ""}</p>}
      <div className={young ? "bigfig" : ""}><ProcedureDiagram topicId={t.id} steps={steps} title={t.title} /></div>
      <ImagePanel topicId={t.id} title={t.title} age={profile.age} role={profile.role} />
      <div className="card"><h2>{E("💡")}1. What is it?</h2><p>{t.why[lvl]}</p><div className="muted">Wording for ages {lvl} ({PROFILES[lvl]}).</div></div>
      {d && <div className="card"><h2>{E("🩺")}2. Why might doctors do this?</h2><p>{d.purpose}</p></div>}
      {d && depth !== "simple" && <div className="card"><h2>3. What equipment might be used?</h2><ul>{d.equipment.map(e => <li key={e}>{e}</li>)}</ul></div>}
      {d && <div className="card"><h2>{E("🎒")}4. Before</h2><ul>{d.before.map(e => <li key={e}>{e}</li>)}</ul></div>}
      <div className="card"><h2>{E("👣")}5. What generally happens during</h2><ol className={young ? "howsteps" : ""}>{steps.map(s => <li key={s}>{s}</li>)}</ol><p className="muted">{t.example}</p></div>
      {d && <div className="card"><h2>{E("🤲")}6. What might you experience?</h2><ul>{d.experience.map(e => <li key={e}>{e}</li>)}</ul></div>}
      {d && <div className="card"><h2>{E("🌈")}7. Afterward</h2><ul>{d.after.map(e => <li key={e}>{e}</li>)}</ul></div>}
      <div className="card"><h2>8. Words to know</h2>{t.terms.map(x => <p key={x}><b>{x}</b>: {GLOSSARY[x]}</p>)}</div>
      <div className="card"><h2>9. Questions you might ask your doctor</h2><ul>{t.questions.map(q => <li key={q}>{q}</li>)}</ul><Link className="btn alt sm" href="/questions">Add to My questions</Link></div>
      <div className="card"><h2>10. Sources and review</h2><p className="muted">Onconnect draft content, not yet clinician-reviewed. Each hospital does procedures a little differently. Your care team has the final word.</p></div></>
    : <div className="card">
      <div className="progress"><i style={{ width: `${(Math.min(i, stages.length) / stages.length) * 100}%` }} /></div>
      {!last ? <><div className="muted">Stage {i + 1} of {stages.length}</div><h2>{stages[i].n}</h2>
        {stages[i].b.map(x => <p key={x}>{x}</p>)}
        <div className="banner">Question to think about or ask: {t.questions[i % t.questions.length]}</div>
        <div className="row"><button className="btn alt" disabled={i === 0} onClick={() => setI(i - 1)}>Previous</button><button className="btn" onClick={() => setI(i + 1)}>Next</button>
          <button className="btn alt" onClick={() => speak(stages[i].b.join(" "))}><Volume2 size={15} /> {voice.speaking === "proc" ? "Stop" : "Read aloud"}</button><Link className="btn alt" href="/procedures">Pause and exit</Link></div></>
      : <><h2>Quick check (optional)</h2>{quiz.map((q, k) => <div key={q.q} style={{ margin: "14px 0" }}><b>{q.q}</b><div className="chips" style={{ marginTop: 6 }}>{q.options.map((o, x) => <button key={o} className={"chip" + (ans[k] === x ? (x === q.answer ? " on" : "") : "")} style={ans[k] === x && x !== q.answer ? { borderColor: "#d9822b" } : undefined} onClick={() => setAns({ ...ans, [k]: x })}>{o}</button>)}</div>
        {ans[k] !== undefined && <div className="muted" style={{ marginTop: 4 }}>{ans[k] === q.answer ? "Yes, that's right." : "Not quite. Try another one."}</div>}</div>)}
        <div className="row"><button className="btn alt" onClick={() => setI(stages.length - 1)}>Back</button><button className="btn" onClick={() => setMode("guide")}>Finish</button></div></>}
    </div>}</>);
}
