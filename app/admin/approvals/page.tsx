import { gate, logAccess } from "@/lib/admin";
import Approvals, { type Req } from "./Approvals";
import { Empty } from "../ui";

export const dynamic = "force-dynamic";
/** Physician and research team accounts wait here until an administrator approves them. Admins only. */
export default async function ApprovalsPage() {
  const g = await gate(); if (!g.ok) return null;
  if (g.ctx.role !== "admin") return <Empty><h2>Administrators only</h2><p>Approving physician and research accounts is limited to administrators.</p></Empty>;
  await logAccess(g.ctx, "view_approvals");
  const { data: rs } = await g.ctx.sb.from("role_requests").select("*").order("created_at", { ascending: false }).limit(500);
  const ids = ((rs ?? []) as { user_id: string }[]).map(r => r.user_id);
  const { data: ps } = ids.length ? await g.ctx.sb.from("profiles").select("user_id,username,public_id").in("user_id", ids) : { data: [] };
  const reqs: Req[] = ((rs ?? []) as Omit<Req, "username" | "public_id">[]).map(r => ({ ...r, ...(((ps ?? []) as { user_id: string; username: string | null; public_id: string | null }[]).find(p => p.user_id === r.user_id) ?? { username: null, public_id: null }) }));
  return (<><div className="admhead"><div><div className="eyebrow">Admin</div><h1>Approve accounts</h1><p className="muted">People who signed up as part of the research team (physicians no longer need approval; patients accept each one). Approving grants the role in their sign-in token (app_metadata), which they cannot edit. Check their note and, if needed, their contact details before approving. Every decision and contact view is logged.</p></div></div>
    <Approvals initial={reqs} /></>);
}
