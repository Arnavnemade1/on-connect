"use client";
// Pairing a child account with a parent account. The child makes a single-use 6-digit code (valid 15 minutes);
// the parent types it on the Parent page. Teens (13+) choose whether a parent can read their chats.
import { useCallback, useEffect, useState } from "react";
import { Link2, Unlink } from "lucide-react";
import { supabase } from "@/lib/supabase/client";
import { useSync } from "@/components/SyncProvider";
import { useProfile } from "@/lib/store";

interface LinkRow { parent_id: string; child_id: string; teen_shares_chats: boolean; created_at: string; }
const code6 = () => { const a = new Uint32Array(1); crypto.getRandomValues(a); return String(a[0] % 1_000_000).padStart(6, "0"); };

export function ChildPairing() {
  const { user } = useSync(); const [profile] = useProfile(); const sb = supabase();
  const [code, setCode] = useState<{ code: string; exp: number } | null>(null); const [links, setLinks] = useState<LinkRow[]>([]); const [err, setErr] = useState<string | null>(null); const [now, setNow] = useState(Date.now());
  const teen = profile.age === "13-15" || profile.age === "16-18";
  const load = useCallback(async () => { if (!sb || !user) return; const { data } = await sb.from("family_links").select("*").eq("child_id", user.id); setLinks((data ?? []) as LinkRow[]); }, [sb, user]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (!code) return; const t = setInterval(() => { setNow(Date.now()); if (Date.now() > code.exp) { setCode(null); load(); } }, 1000); return () => clearInterval(t); }, [code, load]);
  if (!sb || !user) return null;
  const make = async () => {
    setErr(null);
    // Profiles exist after the first saved conversation; make sure there is one so the parent can see the age band.
    await sb.from("profiles").upsert({ user_id: user.id, age_band: profile.age, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
    for (let i = 0; i < 3; i++) { const c = code6(); const { error } = await sb.from("pair_codes").insert({ code: c, child_id: user.id }); if (!error) { setCode({ code: c, exp: Date.now() + 15 * 60_000 }); return; } }
    setErr("Couldn't make a code. Please try again.");
  };
  const share = async (l: LinkRow, v: boolean) => { await sb.from("family_links").update({ teen_shares_chats: v }).eq("parent_id", l.parent_id).eq("child_id", l.child_id); load(); };
  const unlink = async (l: LinkRow) => { await sb.from("family_links").delete().eq("parent_id", l.parent_id).eq("child_id", l.child_id); load(); };
  const left = code ? Math.max(0, Math.round((code.exp - now) / 1000)) : 0;
  return (<div className="card"><div className="eyebrow">Family</div><h2>Pair with a grown-up</h2>
    <p>A parent or caregiver can follow how you&apos;re doing: your check-ins, quick checks and reports.{teen ? " Because you're 13 or older, your chats stay private unless you turn sharing on." : " They can also read your chats, so they can help you with questions."}</p>
    {code ? <div className="paircode"><b aria-label={`Code ${code.code.split("").join(" ")}`}>{code.code.slice(0, 3)} {code.code.slice(3)}</b><span className="muted">Ask your grown-up to type this on their Parent page. It works once and expires in {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}.</span></div>
      : <button className="btn" onClick={make}><Link2 size={15} />Get a pairing code</button>}
    {err && <p className="muted">{err}</p>}
    {links.length > 0 && <><h3 style={{ marginTop: 20 }}>Paired grown-ups</h3><ul className="plain">{links.map(l => <li key={l.parent_id} className="linkrow"><span>Paired {new Date(l.created_at).toLocaleDateString()}</span>
      {teen && <label className="inline"><input type="checkbox" checked={l.teen_shares_chats} onChange={e => share(l, e.target.checked)} /> Let them read my chats</label>}
      <button className="btn alt sm" onClick={() => unlink(l)}><Unlink size={13} />Unpair</button></li>)}</ul></>}
  </div>);
}
