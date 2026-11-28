"use client";
import { useState } from "react";
import Link from "next/link";
import { Search } from "lucide-react";
import { TOPICS } from "@/lib/content";
import { FAMILY_LABEL, type Family } from "@/lib/content-more";

export default function Procedures() {
  const [fam, setFam] = useState<Family | "all">("all"); const [q, setQ] = useState("");
  const fams = Object.keys(FAMILY_LABEL) as Family[];
  const list = TOPICS.filter(t => (fam === "all" || t.fam === fam) && (t.title + " " + t.keywords.join(" ")).toLowerCase().includes(q.toLowerCase()));
  return (<><div className="eyebrow">Procedure explorer</div><h1>Understand a procedure</h1>
    <p className="muted" style={{ maxWidth: 640 }}>{TOPICS.length} guides. Each covers why it may be done, a step-by-step picture, what usually happens before, during and after, and questions to ask. Different hospitals do things differently, so check with your care team about yours.</p>
    <div className="pfilter"><label className="psearch"><Search size={15} /><input type="text" value={q} onChange={e => setQ(e.target.value)} placeholder="Search procedures" aria-label="Search procedures" /></label>
      <div className="chips"><button className={"chip" + (fam === "all" ? " on" : "")} onClick={() => setFam("all")}>All</button>{fams.map(f => <button key={f} className={`chip fam fam-${f}` + (fam === f ? " on" : "")} onClick={() => setFam(f)}><span className="famdot" />{FAMILY_LABEL[f]}</button>)}</div></div>
    <div className="feat" style={{ marginTop: 20 }}>{list.map(t => <Link key={t.id} href={`/procedures/${t.id}`} className={`card famcard fam fam-${t.fam ?? "tests"}`} style={{ textDecoration: "none", color: "inherit", marginBottom: 0 }}>
      <span className="famchip" style={{ marginBottom: 10 }}>{FAMILY_LABEL[t.fam ?? "tests"]}</span><h3>{t.title}</h3><p className="muted" style={{ margin: 0 }}>{t.why["9-12"].split(". ")[0]}.</p></Link>)}
      {list.length === 0 && <p className="muted">No procedure matches. Try another word, or ask in chat.</p>}</div></>);
}
