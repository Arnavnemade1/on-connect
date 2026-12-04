"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Activity, Bone, BookOpen, Bookmark, Calculator, ChartLine, ChevronDown, ChevronsLeft, Cloud, History, Award, Grid3x3, Layers, ChevronsRight, CircleHelp, ClipboardCheck, FileText, FlaskConical, GitCompare, HeartPulse, LayoutDashboard, Library, Lock, Menu, MessageSquarePlus, Microscope, Palette, PenLine, Plus, ScrollText, Search, ShieldCheck, Stethoscope, Check, UserRound, Users, X, Sigma, type LucideIcon } from "lucide-react";
import { useChat } from "@/lib/chat";
import { useAccount } from "@/lib/account";
import { LANGS } from "@/lib/langs";

/** The language menu at the top of every page (the chat has its own in its header). It changes the whole interface and the answers. */
function LangSelect() {
  const [profile, setProfile] = useProfile();
  return <select className="langsel" translate="no" value={profile.lang ?? "en"} onChange={e => setProfile(p => ({ ...p, lang: e.target.value }))} aria-label="Language" title="Language for the app and answers">{LANGS.map(l => <option key={l.code} value={l.code}>{l.native}</option>)}</select>;
}
import { useProfile } from "@/lib/store";
import { formatId, type Mode } from "@/lib/roles";
import { THEMES, readTheme, resolveTheme, saveTheme, type ThemeChoice } from "@/lib/theme";

type Group = [string, [string, string, LucideIcon][]];
const LEARN: Group = ["Learn", [["/procedures", "Procedure explorer", Stethoscope], ["/anatomy", "Anatomy", Bone], ["/words", "Medical words", BookOpen]]];
const RESEARCH_PATHS = ["/simulate", "/research", "/report", "/study", "/protocol", "/eval", "/analysis", "/compare", "/log", "/method", "/paper", "/isef", "/algorithm"];
const RESEARCH: Group = ["Research", [["/admin", "Research dashboard", ShieldCheck], ["/simulate", "Simulate a patient", FlaskConical], ["/research", "Live results", ChartLine], ["/report", "Session report", FileText], ["/study", "Comprehension study", FlaskConical], ["/protocol", "Protocol & power", Calculator], ["/eval", "Evaluation harness", Activity], ["/analysis", "Data analysis", Sigma], ["/compare", "Compare ages", GitCompare], ["/literature", "Evidence", Library], ["/log", "Audit log", ScrollText], ["/clinician", "Clinician review", ClipboardCheck], ["/method", "Method", Microscope], ["/paper", "Paper draft", PenLine], ["/isef", "Science fair hub", Award], ["/guidelines", "Guideline matrix", Grid3x3], ["/algorithm", "Algorithm", Layers]]];
const ACCOUNT: [string, string, LucideIcon] = ["/account", "Account", Cloud];
const PRIVACY: [string, string, LucideIcon] = ["/privacy", "Privacy & data", Lock];
/** Each kind of account sees its own interface. Research pages are only for the research team (and guests trying the prototype). */
const NAV: Record<Mode | "guest", Group[]> = {
  child: [["Me", [["/dashboard", "My dashboard", LayoutDashboard], ["/questions", "My questions", CircleHelp], ["/feelings", "My feelings", HeartPulse], ["/setup", "My profile", UserRound]]], LEARN, ["More", [["/library", "Saved", Bookmark], ["/history", "Chat history", History], ["/family", "Family & school", Users], ACCOUNT, PRIVACY]]],
  adult: [["Me", [["/dashboard", "My dashboard", LayoutDashboard], ["/questions", "My questions", CircleHelp], ["/feelings", "How I'm feeling", HeartPulse], ["/setup", "My profile", UserRound]]], LEARN, ["More", [["/library", "Saved", Bookmark], ["/history", "Chat history", History], ACCOUNT, PRIVACY]]],
  parent: [["Family", [["/parent", "Parent dashboard", Users], ["/family", "Family & school", Users]]], LEARN, ["More", [["/library", "Saved", Bookmark], ACCOUNT, PRIVACY]]],
  physician: [["Patients", [["/physician", "My patients", Users], ["/physician/questions", "Patient questions", CircleHelp]]], LEARN, ["Evidence", [["/guidelines", "Guideline matrix", Grid3x3], ["/literature", "Evidence", Library], ["/clinician", "Content review", ClipboardCheck]]], ["More", [ACCOUNT, PRIVACY]]],
  researcher: [RESEARCH, LEARN, ["More", [ACCOUNT, PRIVACY]]],
  admin: [RESEARCH, ["Admin", [["/admin/approvals", "Approve accounts", ShieldCheck]]], LEARN, ["More", [ACCOUNT, PRIVACY]]],
  guest: [["Me", [["/dashboard", "Dashboard", LayoutDashboard], ["/questions", "My questions", CircleHelp], ["/feelings", "My feelings", HeartPulse], ["/setup", "My profile", UserRound]]], LEARN, ["Family", [["/parent", "Parent page", Users], ["/family", "Family & school", Users]]], ["More", [["/library", "Saved", Bookmark], ["/history", "Chat history", History], ACCOUNT, PRIVACY]]],
};

export default function Shell({ children }: { children: React.ReactNode }) {
  const path = usePathname(); const router = useRouter(); const { convos, activeId, select, newChat, remove } = useChat();
  const [theme, setTheme] = useState<ThemeChoice>("system"); const [tmenu, setTmenu] = useState(false); const [size, setSize] = useState(100); const [rail, setRail] = useState(false);
  const [shut, setShut] = useState<Record<string, boolean>>({}); const [pal, setPal] = useState(false); const [q, setQ] = useState(""); const [side, setSide] = useState(false); const [find, setFind] = useState("");
  const isChat = path === "/chat"; const acct = useAccount(); const [profile, setProfile] = useProfile();
  // Signed in: the interface for the account type. Guests trying the prototype see everything unless they hide research tools.
  const navKey: Mode | "guest" = acct.signedIn ? acct.mode : "guest";
  // Research pages are for research team accounts only. The "show research panel" setting only adds the panel in chat.
  const locked = RESEARCH_PATHS.some(h => path === h || path.startsWith(h + "/")) && !acct.researcher && (acct.loaded || !acct.signedIn);
  const groups = NAV[navKey];
  const young = (acct.mode === "child" || !acct.signedIn) && (profile.age === "3-5" || profile.age === "6-8");
  useEffect(() => { const el = document.documentElement; el.dataset.mode = acct.mode; el.dataset.age = acct.mode === "child" ? profile.age : acct.mode; if (young) el.dataset.young = "1"; else delete el.dataset.young; }, [acct.mode, profile.age, young]);
  // Keep the local profile's role in step with the account, so chat and pages adapt to who is signed in.
  useEffect(() => {
    if (!acct.signedIn || !acct.loaded) return;
    const want = acct.mode === "adult" ? "adult" : acct.mode === "parent" ? "caregiver" : acct.mode === "physician" ? "physician" : acct.mode === "child" ? (profile.role === "together" ? "together" : "child") : null;
    // The account's age band wins the first time someone signs in on this device; after that, their own profile edits do.
    let first = false; try { const k = `onc.agesync.${acct.user?.id}`; first = !localStorage.getItem(k); if (first) localStorage.setItem(k, "1"); } catch { /* storage blocked */ }
    const age = acct.mode === "child" && acct.row?.age_band && (first || !profile.updatedAt) ? acct.row.age_band : null;
    if ((want && want !== profile.role) || (age && age !== profile.age)) setProfile(p => ({ ...p, ...(want ? { role: want as typeof p.role } : {}), ...(age ? { age: age as typeof p.age } : {}) }));
  }, [acct.signedIn, acct.loaded, acct.mode, acct.row, profile.role, profile.age, profile.updatedAt, setProfile]);
  useEffect(() => { try { setTheme(readTheme()); setSize(Number(localStorage.getItem("onc.size")) || 100); setRail(localStorage.getItem("onc.rail") === "1"); } catch {} }, []);
  useEffect(() => {
    const apply = () => { document.documentElement.dataset.theme = path === "/" || path.startsWith("/admin") ? "night" : resolveTheme(theme); }; apply();
    const mq = matchMedia("(prefers-color-scheme: dark)"); mq.addEventListener("change", apply); return () => mq.removeEventListener("change", apply); }, [theme, path]);
  useEffect(() => { document.documentElement.style.fontSize = `${size}%`; try { localStorage.setItem("onc.size", String(size)); localStorage.setItem("onc.rail", rail ? "1" : "0"); } catch {} }, [size, rail]);
  useEffect(() => { const h = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPal(o => !o); } if (e.key === "Escape") { setPal(false); setSide(false); } };
    addEventListener("keydown", h); return () => removeEventListener("keydown", h); }, []);
  useEffect(() => setSide(false), [path]);
  const go = (h: string) => { router.push(h); setPal(false); setQ(""); };
  const items: [string, string][] = ([["/", "Landing page"], ["/chat", "New chat"], ...groups.flatMap(([, l]) => l).map(([h, l]) => [h, l])] as [string, string][]).filter(([, l]) => l.toLowerCase().includes(q.toLowerCase()));
  const list = convos.filter(c => c.title.toLowerCase().includes(find.toLowerCase()));
  const on = (h: string) => path === h || (h !== "/" && path.startsWith(h + "/"));
  const startChat = () => { newChat(); router.push("/chat"); };

  if (path === "/" || path.startsWith("/admin")) return <>{children}</>;   // landing page and the Research Admin backend have their own chrome
  return (<div className={"app" + (rail ? " railed" : "") + (isChat ? " chatmode" : "")}>
    <aside className={"side" + (side ? " open" : "") + (rail ? " rail" : "")} aria-label="Primary">
      <div className="sidetop"><Link href="/" className="logo" aria-label="Onconnect home"><span className="mark"><i /></span><span className="lbl">Onconnect</span></Link>
        <button className="ib ghost railbtn" onClick={() => setRail(r => !r)} aria-label={rail ? "Expand sidebar" : "Collapse sidebar"}>{rail ? <ChevronsRight size={16} /> : <ChevronsLeft size={16} />}</button>
        <button className="ib ghost closebtn" onClick={() => setSide(false)} aria-label="Close menu"><X size={16} /></button></div>
      <button className="newchat" onClick={startChat} title="New chat"><MessageSquarePlus size={17} /><span className="lbl">New chat</span></button>
      <button className="searchbtn" onClick={() => setPal(true)} title="Search and jump (⌘K)"><Search size={15} /><span className="lbl">Search or jump to…</span><kbd className="lbl">⌘K</kbd></button>
      <nav className="sidenav" aria-label="Sections">
        <div className="convhead lbl"><span>Chats</span><span className="muted">{convos.length}</span></div>
        <div className="convos lbl">
          {convos.length > 6 && <input className="find" type="text" placeholder="Filter chats" value={find} onChange={e => setFind(e.target.value)} aria-label="Filter chats" />}
          {list.length === 0 && <div className="muted" style={{ padding: "4px 10px" }}>{convos.length ? "No matches" : "No conversations yet"}</div>}
          {list.slice(0, 40).map(c => <div key={c.id} className={"citem" + (c.id === activeId && isChat ? " act" : "")}>
            <button onClick={() => { select(c.id); router.push("/chat"); }}>{c.title || "New chat"}</button>
            <button className="x" onClick={() => remove(c.id)} aria-label="Delete conversation"><X size={13} /></button></div>)}
        </div>
        {groups.map(([g, links]) => { const hasAct = links.some(([h]) => on(h)); const closed = !rail && (shut[g] ?? !hasAct); return <div key={g} className={"navgrp g-" + g.toLowerCase()}>
          <button className={"grp lbl" + (closed ? " shut" : "")} onClick={() => setShut(o => ({ ...o, [g]: !closed }))} aria-expanded={!closed}>{g}<ChevronDown size={13} /></button>
          {!closed && links.map(([h, l, I]) => <Link key={h} href={h} title={l} className={on(h) ? "act" : ""}><I size={17} /><span className="lbl">{l}</span></Link>)}</div>; })}
      </nav>
      <div className="sidefoot">
        <div className="tmenu"><button className="ib" onClick={() => setTmenu(o => !o)} aria-label="Color theme" aria-expanded={tmenu} title="Color theme"><Palette size={15} /></button>
          {tmenu && <div className="tpop" role="menu">{THEMES.map(t => <button key={t.id} role="menuitemradio" aria-checked={theme === t.id} onClick={() => { setTheme(t.id); saveTheme(t.id); setTmenu(false); }}>
            <span className={"tsw " + t.id} aria-hidden /><span><b>{t.label}</b><em>{t.hint}</em></span>{theme === t.id && <Check size={14} />}</button>)}</div>}</div>
        <button className="ib lbl" onClick={() => setSize(s => Math.max(85, s - 10))} aria-label="Smaller text">A−</button>
        <button className="ib lbl" onClick={() => setSize(s => Math.min(135, s + 10))} aria-label="Larger text">A+</button>
        <span className="lbl grow" />{acct.publicId ? <Link href="/account" className="idchip lbl" title="Your ID. Share it with your parent or care team to connect.">ID {formatId(acct.publicId)}</Link> : <span className="tag lbl" title="Not a medical device. Draft content.">prototype</span>}
      </div>
    </aside>
    {side && <div className="scrim" onClick={() => setSide(false)} />}
    <div className="mainpane" id="main" tabIndex={-1}>
      <div className="topbar"><button className="ib" onClick={() => setSide(true)} aria-label="Open menu"><Menu size={18} /></button><Link href="/" className="logo"><span className="mark"><i /></span>Onconnect</Link><span className="grow" />{!isChat && <LangSelect />}<button className="ib" onClick={startChat} aria-label="New chat"><Plus size={18} /></button></div>
      {isChat ? children : <div className="page"><div className="pagetop"><LangSelect /></div><div className="pagein">{locked ? <div className="card"><div className="eyebrow">Research team only</div><h1>This page is for the research team</h1><p>Research reports, logs and analyses are only shown to approved research team accounts.</p><Link className="btn" href="/dashboard">Back to my dashboard</Link></div> : children}</div><footer className="foot">Onconnect is a research prototype for general education. It does not replace your doctors, nurses, or other healthcare professionals. Content is draft and pending clinician review. {acct.signedIn ? "Your data is saved to your account." : "Data stays in this browser."}</footer></div>}
    </div>
    {pal && <div className="overlay" onClick={() => setPal(false)}><div className="pal" role="dialog" aria-label="Jump to" onClick={e => e.stopPropagation()}>
      <div className="palin"><Search size={16} /><input autoFocus type="text" value={q} onChange={e => setQ(e.target.value)} placeholder="Jump to a page…" aria-label="Jump to" onKeyDown={e => { if (e.key === "Enter" && items[0]) go(items[0][0]); }} /></div>
      {items.map(([h, l]) => <button key={h} onClick={() => go(h)}>{l}<span className="muted">{h}</span></button>)}
      {items.length === 0 && <div className="muted" style={{ padding: 12 }}>Nothing matches.</div>}</div></div>}
  </div>);
}
