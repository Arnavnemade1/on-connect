"use client";
// Which interface to show. Signed in: the account type stored in Supabase (child or parent), or researcher when the
// administrator set app_metadata.role. Signed out: the role chosen in the local profile (caregiver gets the parent view).
import { useEffect, useState } from "react";
import { useSync } from "@/components/SyncProvider";
import { supabase } from "@/lib/supabase/client";
import { useProfile } from "@/lib/store";

export type Mode = "child" | "parent" | "researcher";
export function useAccount() {
  const { user, configured } = useSync(); const [profile] = useProfile(); const [type, setType] = useState<"child" | "parent" | null>(null);
  const role = String((user?.app_metadata as Record<string, unknown> | undefined)?.role ?? "");
  const researcher = role === "researcher" || role === "admin";
  useEffect(() => {
    let off = false; const sb = supabase(); if (!sb || !user) { setType(null); return; }
    sb.from("profiles").select("account_type").eq("user_id", user.id).maybeSingle().then(({ data }) => { if (!off) setType((data?.account_type as "child" | "parent") ?? null); });
    return () => { off = true; };
  }, [user]);
  const local: "child" | "parent" = profile.role === "caregiver" ? "parent" : "child";
  const mode: Mode = researcher ? "researcher" : type ?? local;
  return { mode, user, configured, researcher, signedIn: !!user, accountType: type ?? local, refresh: () => setType(null) };
}
