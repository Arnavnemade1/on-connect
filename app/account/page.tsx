"use client";
// Accounts: username + password (children often have no email); email or phone is optional and encrypted, for recovery.
// At sign-up people choose patient, parent, physician or research team. Physician and research accounts wait for an
// administrator. Every account has a unique 8-digit ID shown here.
// Research participation is a separate, explicit step for patients, stored server-side, and can be withdrawn.
import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { BadgeCheck, Check, Clock, CloudOff, Copy, LogOut, Plus, RefreshCw, Trash2, X } from "lucide-react";
import { useSync } from "@/components/SyncProvider";
import { supabase } from "@/lib/supabase/client";
import { SHARE_KEY, shareHistory } from "@/lib/research";
import { useAccount, refreshAccount } from "@/lib/account";
import { useChat } from "@/lib/chat";
import { ChildPairing } from "@/components/Family";
import { MyCarers, PendingLinks } from "@/components/Links";
import { ACCOUNT_TYPES, displayName, formatId, isPatient, loginEmail, usernameOk, type AccountType } from "@/lib/roles";
import { LEVELS, PROFILES } from "@/lib/content";

const ERRORS: Record<string, string> = { signin_failed: "That link did not work. It may have expired. Try again.", missing_code: "The link was incomplete. Try again.", not_configured: "Accounts are not set up on this deployment." };
const CONSENT_VERSION = "onconnect-consent-draft-2";
const MODE_LABEL: Record<string, string> = { child: "Patient", adult: "Adult patient", parent: "Parent or caregiver", physician: "Physician", researcher: "Research team", admin: "Administrator" };
interface Kid { username: string; password: string; age: string }

function SignIn() {
  const sb = supabase(); const router = useRouter(); const [who, setWho] = useState(""); const [pw, setPw] = useState(""); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false); const [forgot, setForgot] = useState(false);
  const go = async (e: React.FormEvent) => { e.preventDefault(); if (!sb) return; setBusy(true); setErr(null);
    const { error } = await sb.auth.signInWithPassword({ email: loginEmail(who), password: pw }); setBusy(false);
    if (error) setErr(/invalid/i.test(error.message) ? "That username and password don't match." : error.message); else router.push("/dashboard"); };
  return (<form onSubmit={go}>
    <label htmlFor="who">Username</label><input id="who" type="text" autoComplete="username" autoCapitalize="none" required value={who} onChange={e => setWho(e.target.value)} placeholder="your username (or email for older accounts)" />
    <label htmlFor="pw">Password</label><input id="pw" type="password" autoComplete="current-password" required value={pw} onChange={e => setPw(e.target.value)} />
    <div className="row"><button className="btn" disabled={busy || !who.trim() || pw.length < 8}>{busy ? "Signing in…" : "Sign in"}</button>
      <button type="button" className="linkbtn" onClick={() => setForgot(f => !f)}>Forgot password?</button></div>
    {forgot && <p className="muted">If you added an email or phone number when you signed up, ask your care team or the study administrator to reset your password; they can confirm it&apos;s you with that contact. Children can ask the parent who set up their account.</p>}
    {err && <div className="banner" role="alert">{err}</div>}</form>);
}

function SignUp() {
  const sb = supabase(); const router = useRouter();
  const [type, setType] = useState<AccountType | null>(null); const [age, setAge] = useState<string>("9-12");
  const [u, setU] = useState(""); const [pw, setPw] = useState(""); const [pw2, setPw2] = useState(""); const [contact, setContact] = useState(false); const [email, setEmail] = useState(""); const [phone, setPhone] = useState("");
  const [note, setNote] = useState(""); const [kids, setKids] = useState<Kid[]>([]); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false); const [done, setDone] = useState<{ id: string; kids: { username: string; id: string }[] } | null>(null);
  const patientType: AccountType = age === "adult" ? "adult" : "child";
  const kidsOk = kids.every(k => usernameOk(k.username) && k.password.length >= 8 && k.username.toLowerCase() !== u.toLowerCase());
  const ok = type && usernameOk(u) && pw.length >= 8 && pw === pw2 && kidsOk && (!contact || email.includes("@") || phone.replace(/\D/g, "").length >= 7);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); if (!sb || !type || !ok) return; setBusy(true); setErr(null);
    const t = type === "child" ? patientType : type;
    const { data, error } = await sb.rpc("create_account", { p_username: u.trim().toLowerCase(), p_password: pw, p_type: t, p_age: type === "child" ? age : null, p_email: contact && email.trim() ? email.trim() : null, p_phone: contact && phone.trim() ? phone.trim() : null, p_note: note.trim() || null });
    if (error) { setBusy(false); setErr(error.message.replace(/^.*?:\s/, "")); return; }
    const { error: e2 } = await sb.auth.signInWithPassword({ email: (data as { email: string }).email, password: pw });
    if (e2) { setBusy(false); setErr(`Account created, but signing in failed: ${e2.message}`); return; }
    const made: { username: string; id: string }[] = [];
    for (const k of kids) { const { data: d, error: ek } = await sb.rpc("create_child_account", { p_username: k.username.trim().toLowerCase(), p_password: k.password, p_age: k.age }); if (ek) { setErr(`Could not create ${k.username}: ${ek.message}`); } else made.push({ username: k.username, id: (d as { public_id: string }).public_id }); }
    setBusy(false); refreshAccount(); setDone({ id: (data as { public_id: string }).public_id, kids: made });
  };
  if (done) return (<div><h2><BadgeCheck size={20} /> You&apos;re all set</h2><p>Your ID is <b className="bigid">{formatId(done.id)}</b>. You can always find it in the menu.</p>
    {done.kids.length > 0 && <><p>Your children&apos;s accounts are ready and connected to you. They sign in with their own username and password:</p><ul>{done.kids.map(k => <li key={k.id}><b>{k.username}</b> · ID {formatId(k.id)}</li>)}</ul><p className="muted">When they first sign in, they&apos;re told that you can see their chats (under 13) or their progress (13 and older).</p></>}
    {type === "researcher" && <div className="callout"><Clock size={15} /> An administrator needs to approve your research team account. Until then you can use the informational chat.</div>}
    {type === "physician" && <div className="callout">You can start straight away. You only see a patient&apos;s information after they (or their parent) accept your request.</div>}
    <button className="btn" onClick={() => router.push("/dashboard")}>Go to my dashboard</button></div>);
  return (<form onSubmit={submit}>
    <label>I am…</label>
    <div className="typegrid">{ACCOUNT_TYPES.filter(t => t.id !== "adult").map(t => <button type="button" key={t.id} className={"typecard" + (type === t.id ? " on" : "")} aria-pressed={type === t.id} onClick={() => setType(t.id)}><b>{t.id === "child" ? "A patient" : t.label}</b><span>{t.id === "child" ? "Learning about my own care (kids, teens and adults)" : t.who}</span>{t.needsApproval && <em>Needs approval</em>}</button>)}</div>
    {type === "child" && <><label>How old are you?</label><div className="chips">{[...LEVELS, "adult"].map(a => <button type="button" key={a} className={"chip" + (age === a ? " on" : "")} aria-pressed={age === a} onClick={() => setAge(a)}>{a === "adult" ? "18 or older" : a} {a !== "adult" && <span className="muted">{PROFILES[a as keyof typeof PROFILES]}</span>}</button>)}</div>
      {age !== "adult" && <p className="muted">Under 13? It&apos;s best if a parent makes your account with you (choose “Parent or caregiver” and add yourself as a child).</p>}</>}
    {type && <>
      <label htmlFor="u">Choose a username</label><input id="u" type="text" autoCapitalize="none" autoComplete="username" value={u} onChange={e => setU(e.target.value.toLowerCase())} placeholder="letters, numbers, dots or underscores" maxLength={24} />
      <p className="muted">{u && !usernameOk(u) ? "3 to 24 characters: letters, numbers, dots or underscores." : "Don't use your real name. Usernames are private to you and the people you connect with."}</p>
      <label htmlFor="p1">Password <span className="muted">(at least 8 characters)</span></label><input id="p1" type="password" autoComplete="new-password" value={pw} onChange={e => setPw(e.target.value)} />
      <label htmlFor="p2">Type it again</label><input id="p2" type="password" autoComplete="new-password" value={pw2} onChange={e => setPw2(e.target.value)} />{pw2 && pw !== pw2 && <p className="muted">The passwords don&apos;t match.</p>}
      <label className="inline"><input type="checkbox" checked={contact} onChange={e => setContact(e.target.checked)} /> Add an email or phone number for account recovery (optional)</label>
      {contact && <div className="grid2"><div><label htmlFor="em">Email</label><input id="em" type="email" value={email} onChange={e => setEmail(e.target.value)} /></div><div><label htmlFor="ph">Phone (text)</label><input id="ph" type="tel" value={phone} onChange={e => setPhone(e.target.value)} /></div>
        <p className="muted" style={{ gridColumn: "1/-1" }}>Stored encrypted. Only used to confirm it&apos;s you if you lose your password; never for marketing and never shown to researchers.</p></div>}
      {(type === "physician" || type === "researcher") && <><label htmlFor="note">{type === "physician" ? "Hospital or clinic, and your role" : "Your study or institution"} <span className="muted">{type === "physician" ? "(shown to patients you connect with)" : "(helps the administrator approve you)"}</span></label><input id="note" type="text" maxLength={300} value={note} onChange={e => setNote(e.target.value)} /></>}
      {type === "parent" && <div className="kids"><h3>Add your children now <span className="muted">(optional)</span></h3><p className="muted">We create their accounts and connect them to you. You can also add them later by their ID.</p>
        {kids.map((k, i) => <div key={i} className="kidrow"><input type="text" aria-label="Child's username" placeholder="child's username" value={k.username} onChange={e => setKids(ks => ks.map((x, j) => (j === i ? { ...x, username: e.target.value.toLowerCase() } : x)))} />
          <input type="password" aria-label="Child's password" placeholder="their password (8+)" value={k.password} onChange={e => setKids(ks => ks.map((x, j) => (j === i ? { ...x, password: e.target.value } : x)))} />
          <select aria-label="Child's age" value={k.age} onChange={e => setKids(ks => ks.map((x, j) => (j === i ? { ...x, age: e.target.value } : x)))}>{LEVELS.map(a => <option key={a} value={a}>Ages {a}</option>)}</select>
          <button type="button" className="ib" aria-label="Remove" onClick={() => setKids(ks => ks.filter((_, j) => j !== i))}><X size={15} /></button></div>)}
        {kids.length < 10 && <button type="button" className="btn alt sm" onClick={() => setKids(ks => [...ks, { username: "", password: "", age: "6-8" }])}><Plus size={14} />Add a child</button>}</div>}
      <div className="row" style={{ marginTop: 20 }}><button className="btn" disabled={busy || !ok}>{busy ? "Creating…" : "Create account"}</button></div>
      <p className="muted">Passwords are hashed with bcrypt and never stored or shown in plain text.</p></>}
    {err && <div className="banner" role="alert">{err}</div>}</form>);
}

/** What each kind of account is for, with the places it uses most. */
const ROLE_INFO: Partial<Record<string, { what: string[]; links: [string, string][] }>> = {
  physician: { what: ["Add patients by ID (they or their parent accept first)", "See progress, check-ins, readings and questions for connected patients", "Add context the patient can read but not change, and send readings"], links: [["/physician", "My patients"], ["/physician/questions", "Patient questions"], ["/chat", "Information chat"]] },
  researcher: { what: ["Results across participants who consented to research", "Group participants into cohorts and compare them", "Simulate any profile without saving anything"], links: [["/admin", "Research dashboard"], ["/admin/cohorts", "Cohorts"], ["/admin/usage", "Usage"], ["/simulate", "Simulate"]] },
  admin: { what: ["Approve or reject research team accounts", "Everything the research team sees", "Every administrator action is recorded in the access log"], links: [["/admin/approvals", "Approvals"], ["/admin", "Research dashboard"], ["/admin/usage", "Usage"]] },
  parent: { what: ["See how each connected child is doing", "Readings and answers from their doctor", "Add context so explanations fit your child"], links: [["/parent", "Parent dashboard"], ["/chat", "Ask a question"]] },
};
function IdCard() {
  const acct = useAccount(); const [copied, setCopied] = useState(false);
  if (!acct.user) return null;
  const pending = acct.request && acct.request.status !== "approved" && acct.mode !== "admin"; const info = ROLE_INFO[acct.mode];
  return (<div className="card acctcard"><div className="acctmain">
      <div className="acctid"><div className="eyebrow">Your ID</div><div className="bigid">{formatId(acct.publicId) || "…"}</div>
        <div className="acctwho"><b>{displayName(acct.user.email, acct.username)}</b><span className={"rolebadge r-" + acct.mode}>{MODE_LABEL[acct.mode]}</span></div></div>
      <div className="acctcopy"><button className="btn alt sm" onClick={() => { navigator.clipboard?.writeText(acct.publicId ?? ""); setCopied(true); setTimeout(() => setCopied(false), 1200); }} disabled={!acct.publicId}>{copied ? <Check size={14} /> : <Copy size={14} />}{copied ? "Copied" : "Copy ID"}</button>
        <p className="muted">{isPatient(acct.mode) ? "Share it with your parent or doctor so they can connect with you." : acct.mode === "parent" ? "Your children's IDs connect them to you." : acct.mode === "physician" ? "Patients can see this ID when you connect." : "Your account ID."}</p></div></div>
    {info && <div className="acctinfo"><ul>{info.what.map(w => <li key={w}>{w}</li>)}</ul><div className="acctlinks">{info.links.map(([h, l]) => <Link key={h} href={h} className="btn alt sm">{l}</Link>)}</div></div>}
    {pending && <div className="callout"><Clock size={15} /> Your research team account is {acct.request!.status === "rejected" ? "not approved. Contact the administrator." : "waiting for an administrator to approve it."} <button className="linkbtn" onClick={async () => { await supabase()?.auth.refreshSession(); refreshAccount(); }}><RefreshCw size={13} /> Check again</button></div>}</div>);
}

function ChooseType() {
  const sb = supabase(); const [t, setT] = useState<AccountType>("child"); const [age, setAge] = useState("9-12"); const [busy, setBusy] = useState(false);
  return (<div className="card"><h2>What kind of account is this?</h2><p className="muted">This account was made before account types existed. Choose one so you see the right pages.</p>
    <div className="chips">{ACCOUNT_TYPES.map(x => <button key={x.id} className={"chip" + (t === x.id ? " on" : "")} onClick={() => setT(x.id)}>{x.label}</button>)}</div>
    {t === "child" && <div className="chips">{LEVELS.map(a => <button key={a} className={"chip" + (age === a ? " on" : "")} onClick={() => setAge(a)}>Ages {a}</button>)}</div>}
    <button className="btn" disabled={busy} onClick={async () => { if (!sb) return; setBusy(true); await sb.rpc("choose_account_type", { p_type: t, p_age: t === "child" ? age : null }); setBusy(false); refreshAccount(); }}>Save</button></div>);
}

function Account() {
  const { configured, user, status, lastSync, error, syncNow, signOut, deleteCloud, ready } = useSync(); const q = useSearchParams(); const acct = useAccount(); const chat = useChat();
  const [tab, setTab] = useState<"signin" | "signup">(q.get("new") ? "signup" : "signin");
  const [err, setErr] = useState<string | null>(q.get("error") ? ERRORS[q.get("error")!] ?? "Sign-in failed." : null); const [msg, setMsg] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const [consent, setConsent] = useState<{ on: boolean; at: string | null; pseudonym: string | null } | null>(null); const [ack, setAck] = useState({ age: false, approved: false });
  const [confirmDel, setConfirmDel] = useState(false); const [confirmClear, setConfirmClear] = useState(false); const [delReq, setDelReq] = useState<string | null>(null);
  const sb = supabase();
  useEffect(() => { if (!user || !sb) return; sb.from("profiles").select("research_consent,consent_at,pseudonym").eq("user_id", user.id).maybeSingle().then(({ data }) => setConsent(data ? { on: data.research_consent, at: data.consent_at, pseudonym: data.pseudonym } : { on: false, at: null, pseudonym: null })); }, [user, sb]);
  const setResearch = async (on: boolean) => { if (!sb || !user) return; setBusy(true);
    const { error: e } = await sb.from("profiles").upsert({ user_id: user.id, research_consent: on, consent_at: on ? new Date().toISOString() : null, consent_version: on ? CONSENT_VERSION : null, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
    setBusy(false); if (e) return setErr(/paired parent/i.test(e.message) ? "Under 13, a parent account needs to be connected first so they can give permission." : e.message); try { localStorage.setItem(SHARE_KEY, on ? "1" : "0"); } catch {} if (on) void shareHistory(); setConsent(c => ({ on, at: on ? new Date().toISOString() : null, pseudonym: c?.pseudonym ?? null })); };
  const clearChats = async () => { chat.clearAll(); if (sb && user) await sb.rpc("clear_my_chats"); setConfirmClear(false); setMsg("All your chats were deleted, on this device and in your account."); };
  const requestDeletion = async () => { if (!sb || !user) return; const { error: e } = await sb.from("deletion_requests").insert({ user_id: user.id, reason: "Requested from the account page" }); setDelReq(e ? `Could not send the request: ${e.message}` : "Request sent. An administrator will delete the account."); };
  const patient = isPatient(acct.mode);
  return (<><div className="eyebrow">You</div><h1>{user ? "Your account" : "Sign in or create an account"}</h1>
    {!user && <p>Onconnect works without an account; everything stays in this browser. An account keeps your conversations, connects you with your parent or doctor, and follows you to another device.</p>}
    {!configured && <div className="card"><h2><CloudOff size={18} style={{ verticalAlign: "-3px", marginRight: 8 }} />Accounts are not connected</h2><p>This deployment has no Supabase project, so data stays on this device.</p></div>}
    {configured && ready && !user && <div className="card"><div className="tabs" role="tablist">{([["signin", "Sign in"], ["signup", "Create account"]] as const).map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{l}</button>)}</div>
      {tab === "signin" ? <SignIn /> : <SignUp />}{err && <div className="banner" role="alert">{err}</div>}</div>}

    {configured && user && <>
      <IdCard />
      {acct.loaded && !acct.accountType && <ChooseType />}
      <PendingLinks />
      <div className="card"><h2>Signed in</h2>
        <p className="muted">{status === "syncing" ? "Saving…" : status === "error" ? "Sync problem" : "Saved and up to date"} · last sync {lastSync ? new Date(lastSync).toLocaleString() : "never"}</p>{(error || err) && <div className="banner" role="alert">{error ?? err}</div>}
        <div className="row"><button className="btn alt" onClick={syncNow} disabled={status === "syncing"}><RefreshCw size={15} />Sync now</button>{patient && <Link className="btn alt" href="/history">Conversation history</Link>}<button className="btn alt" onClick={signOut}><LogOut size={15} />Sign out</button></div></div>
      {patient && <MyCarers />}
      {acct.mode === "child" && <details className="card"><summary><b>Other way to connect a parent: a 6-digit code</b></summary><ChildPairing /></details>}
      {acct.mode === "parent" && <div className="card"><div className="eyebrow">Family</div><h2>Your children</h2><p>Add children by ID, create their accounts and follow their progress on the <Link href="/parent">Parent dashboard</Link>.</p></div>}
      {acct.mode === "physician" && <div className="card"><div className="eyebrow">Patients</div><h2>Your patients</h2><p>Add patients by ID and review them on the <Link href="/physician">Patients page</Link>.</p></div>}

      {patient && <div className="card"><h2>Research participation</h2>
        {consent?.on ? <><p>You are taking part in research as participant <code>{consent.pseudonym}</code> since {consent.at ? new Date(consent.at).toLocaleDateString() : "–"}. Researchers see your conversations and measurements under that code, never your username, ID or contact details.</p>
          <div className="row"><button className="btn alt" disabled={busy} onClick={() => setResearch(false)}>Stop taking part</button></div></>
          : <><p>Using Onconnect does not enroll you in research. If a study you agreed to join asks you to, you can share your conversations and measurements under a code instead of your name.</p>
            <label className="ck"><input type="checkbox" checked={ack.age} onChange={e => setAck({ ...ack, age: e.target.checked })} />I am 18 or older, or my parent or guardian has given permission and I agree to take part.</label>
            <label className="ck"><input type="checkbox" checked={ack.approved} onChange={e => setAck({ ...ack, approved: e.target.checked })} />I was invited by a study approved by a review committee (for example an IRB or science fair SRC).</label>
            <div className="row"><button className="btn" disabled={busy || !ack.age || !ack.approved} onClick={() => setResearch(true)}>Take part in research</button></div></>}</div>}

      {patient && <div className="card" id="clear"><h2>Clear all chats</h2><p>Delete every conversation, on this device and in your account. Your profile, check-ins and connections stay.</p>
        {confirmClear ? <div className="row"><button className="btn danger" onClick={clearChats}><Trash2 size={15} />Yes, delete all my chats</button><button className="btn alt" onClick={() => setConfirmClear(false)}>Cancel</button></div> : <button className="btn alt" onClick={() => setConfirmClear(true)}><Trash2 size={15} />Clear all chats</button>}</div>}

      <div className="card"><h2>Delete my data</h2><p>Erase everything stored in the cloud for this account. Data on this device is not touched.</p>
        {confirmDel ? <div className="row"><button className="btn danger" onClick={async () => { await deleteCloud(); setConfirmDel(false); setMsg("Cloud data erased."); }}>Yes, erase it</button><button className="btn alt" onClick={() => setConfirmDel(false)}>Cancel</button></div> : <div className="row"><button className="btn alt" onClick={() => setConfirmDel(true)}>Erase cloud data</button><button className="btn alt" onClick={requestDeletion}>Request account deletion</button></div>}
        {delReq && <p className="muted">{delReq}</p>}</div>
      {msg && <div className="toast" role="status">{msg}</div>}</>}
  </>);
}
export default function AccountPage() { return <Suspense><Account /></Suspense>; }
