"use client";
// Create, rename and delete cohorts and add or remove members. Writes use the researcher's own session, so the
// database policies (researcher role only) decide what is allowed.
import { useState } from "react";
import { Plus, Trash2, UserMinus, UserPlus } from "lucide-react";
import { supabase } from "@/lib/supabase/client";
import { useRouter } from "next/navigation";
import { parseIds } from "@/lib/roles";

export interface Cohort { id: string; name: string; note: string | null; created_at: string; members: string[]; }
interface Person { user_id: string; pseudonym: string; age_band: string | null; }

export default function CohortManager({ initial, people }: { initial: Cohort[]; people: Person[] }) {
  const sb = supabase(); const [cs, setCs] = useState(initial); const [name, setName] = useState(""); const [err, setErr] = useState<string | null>(null); const [pick, setPick] = useState<Record<string, string>>({});
  const byId = Object.fromEntries(people.map(p => [p.user_id, p])); const router = useRouter(); const [ids, setIds] = useState<Record<string, string>>({}); const [out, setOut] = useState<Record<string, string>>({});
  /** Paste many participant IDs at once (commas, spaces or new lines). Only research-consented accounts are added. */
  const addIds = async (c: Cohort) => { if (!sb) return; const { ids: list, bad } = parseIds(ids[c.id] ?? ""); if (!list.length) return;
    const { data, error } = await sb.rpc("cohort_add_ids", { p_cohort: c.id, p_ids: list }); if (error) return setErr(error.message);
    const d = data as { added: number; not_found: string[]; no_consent: string[] };
    setOut(o => ({ ...o, [c.id]: [`Added ${d.added}.`, d.not_found.length ? `${d.not_found.length} not found.` : "", d.no_consent.length ? `${d.no_consent.length} have not consented to research and were skipped.` : "", bad.length ? `Ignored: ${bad.join(", ")}.` : ""].filter(Boolean).join(" ") }));
    setIds(x => ({ ...x, [c.id]: "" })); router.refresh(); };
  const run = async (f: () => PromiseLike<{ error: { message: string } | null }>) => { setErr(null); const { error } = await f(); if (error) setErr(error.message); return !error; };
  const create = async () => { if (!sb || !name.trim()) return; const { data, error } = await sb.from("cohorts").insert({ name: name.trim().slice(0, 80) }).select().single(); if (error) return setErr(error.message); setCs(c => [...c, { ...(data as Cohort), members: [] }]); setName(""); };
  const rename = async (c: Cohort, n: string) => { if (!sb || !n.trim() || n === c.name) return; if (await run(() => sb.from("cohorts").update({ name: n.trim().slice(0, 80) }).eq("id", c.id))) setCs(x => x.map(y => (y.id === c.id ? { ...y, name: n.trim() } : y))); };
  const note = async (c: Cohort, n: string) => { if (!sb || n === (c.note ?? "")) return; if (await run(() => sb.from("cohorts").update({ note: n.slice(0, 500) || null }).eq("id", c.id))) setCs(x => x.map(y => (y.id === c.id ? { ...y, note: n } : y))); };
  const del = async (c: Cohort) => { if (!sb) return; if (await run(() => sb.from("cohorts").delete().eq("id", c.id))) setCs(x => x.filter(y => y.id !== c.id)); };
  const add = async (c: Cohort, uid: string) => { if (!sb || !uid || c.members.includes(uid)) return; if (await run(() => sb.from("cohort_members").insert({ cohort_id: c.id, user_id: uid }))) setCs(x => x.map(y => (y.id === c.id ? { ...y, members: [...y.members, uid] } : y))); };
  const addMany = async (c: Cohort, band: string) => { const ids = people.filter(p => p.age_band === band && !c.members.includes(p.user_id)).map(p => p.user_id); if (!sb || !ids.length) return;
    if (await run(() => sb.from("cohort_members").insert(ids.map(user_id => ({ cohort_id: c.id, user_id }))))) setCs(x => x.map(y => (y.id === c.id ? { ...y, members: [...y.members, ...ids] } : y))); };
  const remove = async (c: Cohort, uid: string) => { if (!sb) return; if (await run(() => sb.from("cohort_members").delete().eq("cohort_id", c.id).eq("user_id", uid))) setCs(x => x.map(y => (y.id === c.id ? { ...y, members: y.members.filter(m => m !== uid) } : y))); };
  const bands = [...new Set(people.map(p => p.age_band).filter(Boolean))] as string[];
  return (<>
    <section className="admsec"><h2>New cohort</h2><div className="row"><input type="text" value={name} onChange={e => setName(e.target.value)} placeholder="For example: Adaptive arm, Clinic A, Ages 9–12" maxLength={80} style={{ maxWidth: 380 }} aria-label="Cohort name" />
      <button className="btn" onClick={create} disabled={!name.trim()}><Plus size={15} />Create</button></div>{err && <div className="banner" role="alert">{err}</div>}</section>
    {cs.length === 0 && <p className="muted">No cohorts yet.</p>}
    {cs.map(c => <section key={c.id} className="admsec cohort">
      <div className="row" style={{ marginTop: 0 }}><input type="text" defaultValue={c.name} onBlur={e => rename(c, e.target.value)} aria-label="Cohort name" style={{ maxWidth: 320, fontWeight: 600 }} /><span className="muted">{c.members.length} members · created {new Date(c.created_at).toLocaleDateString()}</span><span className="grow" />
        <button className="btn alt sm" onClick={() => del(c)}><Trash2 size={13} />Delete cohort</button></div>
      <textarea defaultValue={c.note ?? ""} onBlur={e => note(c, e.target.value)} placeholder="Notes: inclusion criteria, arm, site (no names)" maxLength={500} rows={2} aria-label="Cohort notes" />
      <div className="row"><select value={pick[c.id] ?? ""} onChange={e => setPick(p => ({ ...p, [c.id]: e.target.value }))} aria-label="Participant to add" style={{ maxWidth: 260 }}><option value="">Add a participant…</option>
        {people.filter(p => !c.members.includes(p.user_id)).map(p => <option key={p.user_id} value={p.user_id}>{p.pseudonym}{p.age_band ? ` · ages ${p.age_band}` : ""}</option>)}</select>
        <button className="btn alt sm" disabled={!pick[c.id]} onClick={() => { add(c, pick[c.id]); setPick(p => ({ ...p, [c.id]: "" })); }}><UserPlus size={13} />Add</button>
        {bands.map(b => <button key={b} className="btn alt sm" onClick={() => addMany(c, b)}>Add all ages {b}</button>)}</div>
      <div className="row"><textarea rows={2} value={ids[c.id] ?? ""} onChange={e => setIds(x => ({ ...x, [c.id]: e.target.value }))} placeholder="Paste participant IDs: 4821 0937, 5530 1184, …" aria-label="Participant IDs" style={{ maxWidth: 480 }} />
        <button className="btn alt sm" disabled={!parseIds(ids[c.id] ?? "").ids.length} onClick={() => addIds(c)}><UserPlus size={13} />Add {parseIds(ids[c.id] ?? "").ids.length || ""} by ID</button></div>{out[c.id] && <p className="muted">{out[c.id]}</p>}
      {c.members.length > 0 && <div className="wrap"><table><thead><tr><th>Participant</th><th>Age band</th><th /></tr></thead><tbody>{c.members.map(uid => <tr key={uid}><td><code>{byId[uid]?.pseudonym ?? "withdrawn"}</code></td><td>{byId[uid]?.age_band ?? "–"}</td>
        <td><button className="btn alt sm" onClick={() => remove(c, uid)}><UserMinus size={13} />Remove</button></td></tr>)}</tbody></table></div>}
    </section>)}
  </>);
}
