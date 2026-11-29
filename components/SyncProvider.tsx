"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase, supabaseConfigured } from "@/lib/supabase/client";
import { SYNC_KEYS, isSyncKey, planSync, type Meta, type RemoteRow } from "@/lib/sync";
import { WRITE, notifyRemote } from "@/lib/syncbus";

type Status = "off" | "signed-out" | "idle" | "syncing" | "error";
interface Ctx { configured: boolean; user: User | null; status: Status; lastSync: string | null; error: string | null; syncNow: () => Promise<void>; signOut: () => Promise<void>; deleteCloud: () => Promise<void>; ready: boolean; }
const C = createContext<Ctx>({ configured: false, user: null, status: "off", lastSync: null, error: null, syncNow: async () => {}, signOut: async () => {}, deleteCloud: async () => {}, ready: true });
export const useSync = () => useContext(C);

const META = "onc.syncmeta", LAST = "onc.synclast", LASTUSER = "onc.lastuser";
/** Personal data kept on this device. Cleared on sign-out, and when a different account signs in, so the next person on a shared
 *  device never sees (or merges in) someone else's chats. Display settings such as theme and text size are kept. */
const PERSONAL = [...SYNC_KEYS, "onc.checkins", "onc.retention", "onc.checks", "onc.ciskip", "onc.profilehist", "onc.voicemode", META, LAST];
function clearPersonal() { try { for (const k of PERSONAL) localStorage.removeItem(k); } catch { /* storage blocked */ } }
/** Returns true when the page must reload because another account's data was cleared. */
function switchUser(id: string): boolean {
  try { const prev = localStorage.getItem(LASTUSER); localStorage.setItem(LASTUSER, id); if (prev && prev !== id) { clearPersonal(); return true; } } catch { /* storage blocked */ }
  return false;
}
const readMeta = (): Meta => { try { return JSON.parse(localStorage.getItem(META) || "{}"); } catch { return {}; } };
const readLocal = (): Record<string, unknown> => { const o: Record<string, unknown> = {}; for (const k of SYNC_KEYS) { try { const v = localStorage.getItem(k); if (v !== null) o[k] = JSON.parse(v); } catch {} } return o; };

/** Uploads chats, checks and check-ins made on this device before signing in (or while offline) into the account, in
 *  small batches, so they become part of the person's record that linked parents, physicians and the study can see. */
async function importLocal() {
  const get = <T,>(k: string, d: T): T => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) as T : d; } catch { return d; } };
  const convos = get<{ id: string; msgs: unknown[] }[]>("onc.convos", []).filter(c => c?.msgs?.length);
  // Only when something new exists locally since the last upload from this device.
  const uid = (() => { try { return localStorage.getItem(LASTUSER) ?? ""; } catch { return ""; } })(); const fk = `onc.imported.${uid}`;
  const print = `${convos.reduce((a, c) => a + c.msgs.length, 0)}:${get<unknown[]>("onc.checks", []).length}:${get<unknown[]>("onc.checkins", []).length}:${get<unknown[]>("onc.retention", []).length}`;
  try { if (localStorage.getItem(fk) === print) return; } catch { /* storage blocked */ }
  const post = (body: Record<string, unknown>) => fetch("/api/record", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: "import", ...body }) }).then(r => r.ok).catch(() => false);
  for (let i = 0; i < convos.length; i += 10) if (!(await post({ convos: convos.slice(i, i + 10) }))) return;
  if (await post({ checks: get("onc.checks", []), checkins: get("onc.checkins", []), retention: get("onc.retention", []) })) { try { localStorage.setItem(fk, print); } catch { /* storage blocked */ } }
}

/** Local-first sync. The app always works from localStorage; when signed in, changes are mirrored to Supabase `user_state` and pulled on sign-in. */
export function SyncProvider({ children }: { children: React.ReactNode }) {
  const configured = supabaseConfigured();
  const [user, setUser] = useState<User | null>(null); const [ready, setReady] = useState(!configured);
  const [status, setStatus] = useState<Status>(configured ? "signed-out" : "off"); const [lastSync, setLast] = useState<string | null>(null); const [error, setError] = useState<string | null>(null);
  const dirty = useRef(new Set<string>()); const timer = useRef<ReturnType<typeof setTimeout> | null>(null); const busy = useRef(false); const uid = useRef<string | null>(null);

  const stampSync = () => { const t = new Date().toISOString(); setLast(t); try { localStorage.setItem(LAST, t); } catch {} };
  const fail = (e: unknown) => { setStatus("error"); setError(e instanceof Error ? e.message : typeof e === "object" && e && "message" in e ? String((e as { message: unknown }).message) : "Sync failed"); };

  const push = useCallback(async (keys: string[]) => {
    const sb = supabase(); const id = uid.current; if (!sb || !id || !keys.length) return;
    const now = new Date().toISOString(); const meta = readMeta(); const rows: { user_id: string; key: string; value: unknown; updated_at: string }[] = [];
    for (const key of keys) { try { const v = localStorage.getItem(key); if (v !== null) { rows.push({ user_id: id, key, value: JSON.parse(v), updated_at: now }); meta[key] = now; } } catch {} }
    if (!rows.length) return;
    const { error: e } = await sb.from("user_state").upsert(rows, { onConflict: "user_id,key" });
    if (e) throw e; try { localStorage.setItem(META, JSON.stringify(meta)); } catch {}
  }, []);

  const syncNow = useCallback(async () => {
    const sb = supabase(); const id = uid.current; if (!sb || !id || busy.current) return; busy.current = true; setStatus("syncing"); setError(null);
    try {
      const { data, error: e } = await sb.from("user_state").select("key,value,updated_at"); if (e) throw e;
      const plan = planSync(readLocal(), readMeta(), (data ?? []) as RemoteRow[]); const meta = readMeta(); const toPush: string[] = [];
      for (const a of plan) {
        if (a.op === "applyRemote" || a.op === "merged") { try { localStorage.setItem(a.key, JSON.stringify(a.value)); } catch {} notifyRemote(a.key); meta[a.key] = new Date().toISOString(); }
        if (a.op === "pushLocal" || a.op === "merged") toPush.push(a.key);
      }
      try { localStorage.setItem(META, JSON.stringify(meta)); } catch {}
      await push(toPush); stampSync(); setStatus("idle");
    } catch (e) { fail(e); } finally { busy.current = false; }
  }, [push]);

  // session
  useEffect(() => {
    const sb = supabase(); if (!sb) return; try { setLast(localStorage.getItem(LAST)); } catch {}
    sb.auth.getSession().then(({ data }) => { setUser(data.session?.user ?? null); uid.current = data.session?.user.id ?? null; setStatus(data.session ? "idle" : "signed-out"); setReady(true); if (data.session) { if (switchUser(data.session.user.id)) { location.reload(); return; } void syncNow().then(importLocal); } });
    const { data: sub } = sb.auth.onAuthStateChange((ev, s) => { uid.current = s?.user.id ?? null; setUser(s?.user ?? null); setStatus(s ? "idle" : "signed-out"); if (ev === "SIGNED_IN" && s) { if (switchUser(s.user.id)) { location.reload(); return; } void syncNow().then(importLocal); } });
    return () => sub.subscription.unsubscribe();
  }, [syncNow]);

  // mirror local writes (debounced)
  useEffect(() => {
    if (!configured) return;
    const h = (e: Event) => { const k = (e as CustomEvent).detail?.key as string; if (!uid.current || !isSyncKey(k)) return; dirty.current.add(k);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(async () => { const keys = [...dirty.current]; dirty.current.clear(); try { setStatus("syncing"); await push(keys); stampSync(); setStatus("idle"); } catch (err) { fail(err); } }, 2000); };
    addEventListener(WRITE, h); return () => { removeEventListener(WRITE, h); if (timer.current) clearTimeout(timer.current); };
  }, [configured, push]);

  const signOut = useCallback(async () => {
    try { await syncNow(); } catch { /* still sign out */ }
    await supabase()?.auth.signOut(); clearPersonal(); try { localStorage.removeItem(LASTUSER); } catch { /* storage blocked */ }
    location.href = "/account";
  }, [syncNow]);
  const deleteCloud = useCallback(async () => { const sb = supabase(); if (!sb) return; const { error: e } = await sb.rpc("delete_my_data"); if (e) fail(e); else { try { localStorage.removeItem(META); } catch {} setLast(null); } }, []);
  return <C.Provider value={{ configured, user, status, lastSync, error, syncNow, signOut, deleteCloud, ready }}>{children}</C.Provider>;
}
