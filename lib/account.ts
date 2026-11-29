"use client";
// Which interface to show. Signed in: physician, researcher and admin come only from app_metadata.role (set by an
// administrator); otherwise the account type chosen at sign-up (child patient, adult patient, parent). Signed out: the
// role in the local profile. The account row (ID, username, type) is cached per user so every component shares one fetch.
import { useEffect, useState } from "react";
import { useSync } from "@/components/SyncProvider";
import { supabase } from "@/lib/supabase/client";
import { useProfile } from "@/lib/store";
import { modeFor, type AccountType, type Mode } from "@/lib/roles";

export type { Mode };
export interface AccountRow { account_type: AccountType; public_id: string | null; username: string | null; age_band: string | null; pseudonym: string | null; research_consent: boolean }
export interface RoleRequest { role: "physician" | "researcher"; status: "pending" | "approved" | "rejected"; created_at: string }
const cache = new Map<string, Promise<{ row: AccountRow | null; req: RoleRequest | null }>>();
const EV = "onc:account";
export function refreshAccount() { cache.clear(); dispatchEvent(new Event(EV)); }

async function fetchRow(uid: string) {
  const sb = supabase(); if (!sb) return { row: null, req: null };
  const [p, r] = await Promise.all([
    sb.from("profiles").select("account_type,public_id,username,age_band,pseudonym,research_consent").eq("user_id", uid).maybeSingle(),
    sb.from("role_requests").select("role,status,created_at").eq("user_id", uid).maybeSingle(),
  ]);
  return { row: (p.data as AccountRow) ?? null, req: (r.data as RoleRequest) ?? null };
}

export function useAccount() {
  const { user, configured, ready } = useSync(); const [profile] = useProfile();
  const [row, setRow] = useState<AccountRow | null>(null); const [req, setReq] = useState<RoleRequest | null>(null); const [loaded, setLoaded] = useState(false); const [tick, setTick] = useState(0);
  const appRole = String((user?.app_metadata as Record<string, unknown> | undefined)?.role ?? "");
  useEffect(() => { const h = () => setTick(t => t + 1); addEventListener(EV, h); return () => removeEventListener(EV, h); }, []);
  useEffect(() => {
    let off = false; if (!user) { setRow(null); setReq(null); setLoaded(ready); return; }
    if (!cache.has(user.id)) cache.set(user.id, fetchRow(user.id));
    cache.get(user.id)!.then(v => { if (!off) { setRow(v.row); setReq(v.req); setLoaded(true); } });
    return () => { off = true; };
  }, [user, ready, tick]);
  const accountType = row?.account_type ?? null;
  const mode: Mode = user ? modeFor(appRole, accountType) : modeFor("", null, profile.role);
  return {
    mode, user, configured, loaded, signedIn: !!user, appRole, accountType, row, request: req,
    researcher: mode === "researcher" || mode === "admin", admin: mode === "admin", physician: mode === "physician" || mode === "admin",
    publicId: row?.public_id ?? null, username: row?.username ?? null,
    refresh: refreshAccount,
  };
}

/** The research panel in chat (how each answer was adapted, the message report, memory and algorithm steps): always on for
 *  the research team; anyone else can turn it on in their profile. Research pages and full reports stay research-team only. */
export function readGuestResearch() { try { return localStorage.getItem("onc.research") === "1"; } catch { return false; } }
export function useResearchAccess() {
  const acct = useAccount(); const [guest, setGuest] = useState(false);
  useEffect(() => { setGuest(readGuestResearch()); const h = () => setGuest(readGuestResearch()); addEventListener("storage", h); addEventListener(EV, h); return () => { removeEventListener("storage", h); removeEventListener(EV, h); }; }, []);
  return acct.researcher || guest;
}
