"use client";
import { ChevronDown, ChevronUp } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useChat } from "@/lib/chat";
import { TOPICS } from "@/lib/content";
import { useBookmarks, useChecked, useCheckins, useFeelings, useMemory, useProfile, useRetention, useViewed } from "@/lib/store";
import { useMemo } from "react";
import { acrossSessions, MEASURES, sessionQuant } from "@/lib/quant";
import { Dumbbells, TrendChart } from "@/components/charts";
import { useEffect } from "react";
import { BookOpen, Bone, MessageCircle, Mic } from "lucide-react";
import { useAccount } from "@/lib/account";
import { PendingLinks } from "@/components/Links";
import { CareTeamCard } from "@/components/CareTeam";
import { formatId } from "@/lib/roles";

export default function Dashboard() {
  const router = useRouter(); const { convos, select, ready } = useChat();
  const [profile, setProfile, pr] = useProfile(); const [viewed] = useViewed(); const [marks] = useBookmarks(); const [done, setDone] = useChecked(); const [mem] = useMemory(); const [feel] = useFeelings();
  const [checkins] = useCheckins(); const [retention] = useRetention();
  const sessions = useMemo(() => convos.filter(c => c.msgs.some(m => m.reply)).map(c => sessionQuant(c, checkins, retention)), [convos, checkins, retention]);
  const x = useMemo(() => acrossSessions(sessions, checkins, retention), [sessions, checkins, retention]);
  const latest = [...sessions].filter(s => MEASURES.some(m => s.self[m.id].n)).sort((a, b) => (b.start ?? "").localeCompare(a.start ?? ""))[0];
  const acct = useAccount();
  // Each account type has its own home: parents their children, physicians their patients, researchers the research dashboard.
  useEffect(() => { if (!acct.signedIn || !acct.loaded) return; if (acct.mode === "parent") router.replace("/parent"); else if (acct.mode === "physician") router.replace("/physician"); else if (acct.mode === "researcher" || acct.mode === "admin") router.replace("/admin"); }, [acct.signedIn, acct.loaded, acct.mode, router]);
  if (!ready || !pr) return null;
  if (acct.signedIn && !["child", "adult"].includes(acct.mode)) return <p className="muted">Opening your dashboard…</p>;
  const young = acct.mode !== "adult" && (profile.age === "3-5" || profile.age === "6-8");
  if (young) return (<>
    <h1 className="younghi">Hi there! 👋</h1>
    <div className="bigtiles"><Link href="/chat" className="bt t1" onClick={() => { try { localStorage.setItem("onc.voicemode", "true"); } catch {} }}><Mic size={44} /><span>Talk to me</span></Link>
      <Link href="/chat" className="bt t2" onClick={() => { try { localStorage.setItem("onc.voicemode", "false"); } catch {} }}><MessageCircle size={44} /><span>Type a question</span></Link>
      <Link href="/anatomy" className="bt t3"><Bone size={44} /><span>My body</span></Link><Link href="/words" className="bt t4"><BookOpen size={44} /><span>Big words</span></Link></div>
    <PendingLinks /><CareTeamCard young />
    {x.accuracy.n > 0 && <div className="card"><h2>Your stars</h2><p className="stars">{"⭐".repeat(Math.min(20, x.accuracy.k))}</p><p>You got {x.accuracy.k} quick questions right!</p></div>}</>);
  const hr = new Date().getHours(); const hello = hr < 12 ? "Good morning" : hr < 18 ? "Good afternoon" : "Good evening";
  const plan = profile.topics; const finished = plan.filter(id => done[id]).length;
  const move = (i: number, d: number) => { const a = [...plan]; const j = i + d; if (j < 0 || j >= a.length) return; [a[i], a[j]] = [a[j], a[i]]; setProfile({ ...profile, topics: a }); };
  const next = TOPICS.filter(t => !viewed.includes(t.id) && !plan.includes(t.id)).slice(0, 3);
  const daily = TOPICS[new Date().getDate() % TOPICS.length];
  return (<>
    <div className="eyebrow">Dashboard{acct.publicId ? ` · ID ${formatId(acct.publicId)}` : ""}</div><h1>{hello}.</h1>
    <p className="muted">{profile.updatedAt ? `Profile: ages ${profile.age}, ${profile.detail} detail. Last updated ${new Date(profile.updatedAt).toLocaleDateString()}.` : <>You haven&apos;t built a profile yet. <Link href="/setup">Build one</Link> so explanations fit you.</>}</p>
    <PendingLinks /><CareTeamCard />
    <div className="kpi"><div><b>{viewed.length}</b><span>Topics explored</span></div><div><b>{marks.length}</b><span>Saved explanations</span></div><div><b>{convos.length}</b><span>Conversations</span></div><div><b>{feel.length}</b><span>Check-ins</span></div></div>
    {(latest || x.accuracy.n > 0) && <div className="card"><div className="row" style={{ marginTop: 0, justifyContent: "space-between" }}><h2 style={{ margin: 0 }}>Your progress</h2>{acct.researcher || !acct.signedIn ? <Link href="/report" className="muted">Full numbers</Link> : null}</div>
      <div className="qgrid">{latest && <div><h3>Latest conversation</h3><Dumbbells rows={MEASURES.map(m => ({ id: m.id, label: m.label, first: latest.self[m.id].first, last: latest.self[m.id].last, better: m.better }))} /></div>}
        {x.sessions > 1 && <div><h3>Across conversations</h3><TrendChart xLabel="conversation" series={MEASURES.map(m => ({ id: m.id, label: m.label, points: x.change[m.id].bySession }))} /></div>}</div>
      <div className="nums"><div><b>{x.accuracy.pct == null ? "n/a" : `${x.accuracy.pct}%`}</b><span>Quick checks right</span></div><div><b>{x.retention.pct == null ? "n/a" : `${x.retention.pct}%`}</b><span>Remembered later</span></div><div><b>{x.turnsToUnderstand.mean ?? "n/a"}</b><span>Tries to understand</span></div></div></div>}
    <div className="dashgrid">
      <div className="card"><h2>My learning plan</h2>
        {plan.length === 0 ? <p className="muted">No topics yet. Pick some in <Link href="/setup">My profile</Link>.</p> : <>
          <div className="bar" style={{ margin: "6px 0 12px" }}><i style={{ width: `${(finished / plan.length) * 100}%` }} /></div><p className="muted">{finished} of {plan.length} done</p>
          {plan.map((id, i) => <div key={id} className="step" style={{ alignItems: "center" }}><input type="checkbox" checked={!!done[id]} onChange={() => setDone({ ...done, [id]: !done[id] })} aria-label={`Mark ${id} done`} />
            <span style={{ flex: 1 }}><Link href={`/procedures/${id}`}>{TOPICS.find(t => t.id === id)?.title}</Link><div className="muted">Recommended because you selected it.</div></span>
            <button className="btn alt sm" onClick={() => move(i, -1)} aria-label="Move up"><ChevronUp size={14} /></button><button className="btn alt sm" onClick={() => move(i, 1)} aria-label="Move down"><ChevronDown size={14} /></button></div>)}</>}
      </div>
      <div className="card"><h2>Continue learning</h2>
        {viewed.length ? <div className="chips">{viewed.slice(0, 5).map(id => <Link key={id} href={`/procedures/${id}`} className="chip" style={{ textDecoration: "none" }}>{TOPICS.find(t => t.id === id)?.title}</Link>)}</div> : <p className="muted">Topics you ask about will show up here.</p>}
        <h3 style={{ marginTop: 16 }}>Suggested next</h3><div className="chips">{next.map(t => <Link key={t.id} href={`/procedures/${t.id}`} className="chip" style={{ textDecoration: "none" }}>{t.title}</Link>)}</div>
        <h3 style={{ marginTop: 16 }}>Today&apos;s suggestion</h3><p>Learn about <Link href={`/procedures/${daily.id}`}>{daily.title.toLowerCase()}</Link>.</p></div></div>
    <div className="card"><h2>Recent conversations and reports</h2>
      {convos.length === 0 ? <p className="muted">No conversations yet.</p> : convos.slice(0, 4).map(c => <div key={c.id} className="step" style={{ alignItems: "center" }}><span style={{ flex: 1 }}>{c.title}<div className="muted">{new Date(c.ts).toLocaleDateString()} · {c.msgs.filter(m => m.role === "user").length} questions</div></span>
        {(acct.researcher || !acct.signedIn) && <button className="btn alt sm" onClick={() => { select(c.id); router.push("/report"); }}>Report</button>}<button className="btn alt sm" onClick={() => { select(c.id); router.push("/chat"); }}>Open</button></div>)}</div>
    <div className="card"><h2>Chat memory</h2><p className="muted">{mem.records.filter(r => r.status === "active" || r.status === "unconfirmed").length} things remembered · {mem.events.length} adaptation events · {mem.events.filter(e => e.status === "reversed").length} undone. <Link href="/setup#memory">See, correct or delete them</Link></p>
      <h2 style={{ marginTop: 16 }}>Privacy</h2><p className="muted">Your data stays in this browser. <Link href="/privacy">Export or delete it</Link></p></div></>);
}
