"use client";
export default function Privacy() {
  const keys = () => Object.keys(localStorage).filter(k => k.startsWith("onc."));
  const exp = () => { const o: Record<string, unknown> = {}; keys().forEach(k => { try { o[k] = JSON.parse(localStorage.getItem(k)!); } catch { o[k] = localStorage.getItem(k); } }); const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify(o, null, 2)], { type: "application/json" })); a.download = "onconnect-my-data.json"; a.click(); };
  const del = () => { if (confirm("Delete ALL Onconnect data in this browser? This cannot be undone.")) { keys().forEach(k => localStorage.removeItem(k)); location.href = "/"; } };
  return (<><div className="eyebrow">Privacy</div><h1>Privacy and your data</h1>
    <div className="card"><h2>Where your data lives</h2><ul><li>Profile, chats, memory, questions, check-ins and saved items are stored <b>in this browser</b>. If you sign in on the <a href="/account">Account</a> page they are also copied to your private cloud account so they can follow you between devices. Without signing in, nothing is saved on a server.</li>
      <li>When you ask a question, the question text, your age range, preferences and any notes you wrote in your profile are sent through this app&apos;s server to an AI model provider (OpenRouter, which routes to the model) to write the answer.</li>
      <li>Please don&apos;t enter names, addresses, or other identifying details.</li><li>Nothing is shared with caregivers or clinicians. Optional research sharing sends only measurements, never your text, and is off unless you switch it on in <a href="/account">Account</a>.</li></ul></div>
    <div className="card"><h2>What we never collect</h2>
      <p>Following the HIPAA Safe Harbor list of identifiers, the app never asks for a name, date of birth, address, phone number, email in chat, or medical record number. An age range stands in for a birthday, and research records use a random code such as P-3F9A21C0.</p>
      <p>If something like that is typed into a message anyway, it is replaced with a label such as <code>[name removed]</code> on this device, again on the server, and before the AI model or the database sees it. This is a safety net, not a guarantee, so please leave personal details out.</p>
      <p className="muted">HIPAA applies to hospitals, clinics and insurers. This research prototype follows its de-identification standard as good practice; it is not itself a covered entity.</p></div>
    <div className="card"><h2>Accounts</h2><ul>
      <li>Accounts use a username and password, so children don&apos;t need an email. Passwords are stored only as bcrypt hashes. An optional email or phone number, for account recovery, is encrypted in the database and can only be decrypted by an administrator.</li>
      <li>Every account has an 8-digit ID. Parents and physicians use it to send a connection request; nothing is shared until the patient (or, for a physician and a younger child, their parent) accepts, and they are told exactly what will be visible first.</li>
      <li>A physician linked to a patient can see their profile, conversations, check-ins and quiz results, add context to their profile, send readings and answer questions. Readings record whether they were opened, read or skimmed (time on screen and scroll depth), and that is shown to the physician.</li>
      <li>Research team accounts must be approved by an administrator before they get any access. Physicians see nothing about a patient until that patient (or, for a child, their parent) accepts the connection.</li>
      <li>Uploaded photos and files are sent to the AI model to answer your question and are not stored by the app. Crop out names and faces first.</li></ul></div>
    <div className="card"><h2>Family and research accounts</h2><ul>
      <li>A parent can create a child&apos;s account (linked straight away; the child is told when they first sign in), add a child by ID, or pair with a 6-digit code that works once and expires after 15 minutes.</li>
      <li>A paired parent can see a child&apos;s check-ins, quick checks and reports. For children under 13 they can also read chats. Teens 13 and older decide whether to share chats, and can unpair at any time.</li>
      <li>Researchers only see accounts that joined research, by a random code, never a username, ID or contact detail. Usage statistics they see across everyone are counts only. Children under 13 need a paired parent before they can join.</li>
      <li>These rules are enforced by the database itself, not just by the app&apos;s screens.</li></ul></div>
    <div className="card"><h2>Voice</h2><p>Read aloud sends the answer text, and voice typing sends your recording, through OpenRouter to OpenAI's audio model to make speech or a transcript. The app does not save recordings. Transcripts have personal details removed before you see them. Choose "Device voice" in your profile to keep read-aloud entirely on this device.</p></div>
    <div className="card"><h2>Your controls</h2><div className="row"><button className="btn" onClick={exp}>Export my data (JSON)</button><button className="btn alt" onClick={del}>Delete all my data</button></div></div></>);
}
