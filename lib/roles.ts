// Account types, IDs and audience-specific wording. Pure functions, shared by pages and tests.
import type { Level } from "./content";

export type AccountType = "child" | "adult" | "parent" | "physician" | "researcher";
/** Which interface a person sees. Privileged modes (physician, researcher, admin) come only from app_metadata.role. */
export type Mode = "child" | "adult" | "parent" | "physician" | "researcher" | "admin";

export const ACCOUNT_TYPES: { id: AccountType; label: string; who: string; needsApproval?: boolean }[] = [
  { id: "child", label: "Patient (under 18)", who: "A child or teen learning about their care" },
  { id: "adult", label: "Adult patient", who: "18 or older, learning about your own care" },
  { id: "parent", label: "Parent or caregiver", who: "Follow your child's progress and ask your own questions" },
  { id: "physician", label: "Physician or care team", who: "See linked patients (once they accept), answer questions, add context" },
  { id: "researcher", label: "Research team", who: "Study results across consenting participants", needsApproval: true },
];

/** The mode for a signed-in person. A research team account keeps a limited view until an admin approves it. Physicians
 *  start straight away; each patient (or their parent) still approves the link before anything is shared. */
export function modeFor(appRole: string, accountType: AccountType | null, localRole?: string): Mode {
  if (appRole === "admin") return "admin";
  if (appRole === "researcher") return "researcher";
  if (appRole === "physician") return "physician";
  if (accountType === "adult") return "adult";
  if (accountType === "parent" || accountType === "physician" || accountType === "researcher") return "parent";   // unapproved: informational only
  if (accountType === "child") return "child";
  if (localRole === "caregiver") return "parent";
  if (localRole === "adult") return "adult";
  if (localRole === "physician") return "physician";
  return "child";
}
export const isPatient = (m: Mode) => m === "child" || m === "adult";
export const isResearch = (m: Mode) => m === "researcher" || m === "admin";

export const formatId = (id: string | null | undefined) => (id && /^\d{8}$/.test(id) ? `${id.slice(0, 4)} ${id.slice(4)}` : id ?? "");
/** Parse a pasted list of IDs: commas, spaces, semicolons or new lines. Keeps 8-digit IDs, de-duplicated, in order. */
export function parseIds(raw: string): { ids: string[]; bad: string[] } {
  const parts = raw.split(/[\s,;]+/).map(s => s.trim()).filter(Boolean);
  // "1234 5678" is one ID written with a space: join pairs of 4-digit groups first.
  const joined: string[] = [];
  for (let i = 0; i < parts.length; i++) { if (/^\d{4}$/.test(parts[i]) && /^\d{4}$/.test(parts[i + 1] ?? "")) { joined.push(parts[i] + parts[i + 1]); i++; } else joined.push(parts[i]); }
  const ids: string[] = [], bad: string[] = [];
  for (const p of joined) { const d = p.replace(/[-_.]/g, ""); if (/^\d{8}$/.test(d)) { if (!ids.includes(d)) ids.push(d); } else bad.push(p); }
  return { ids, bad };
}
export const usernameOk = (u: string) => /^[a-z0-9_.]{3,24}$/.test(u.trim().toLowerCase());
export const syntheticEmail = (u: string) => `${u.trim().toLowerCase()}@users.onconnect.invalid`;
/** Sign-in accepts a username or, for older accounts, an email. */
export const loginEmail = (who: string) => (who.includes("@") ? who.trim() : syntheticEmail(who));
export const displayName = (email?: string | null, username?: string | null) => username ?? (email?.endsWith("@users.onconnect.invalid") ? email.split("@")[0] : email ?? "");

// ---------------------------------------------------------------- reading tracking
/** Typical silent reading speeds (words per minute). Under 9, assignments are usually read with or to the child. */
export const WPM: Record<Level | "adult", number> = { "3-5": 90, "6-8": 110, "9-12": 160, "13-15": 200, "16-18": 230, adult: 238 };
export function expectedSeconds(words: number, age: Level | "adult" | null): number { return Math.round((Math.max(1, words) / WPM[age ?? "adult"]) * 60); }
export type ReadStatus = "opened" | "skimmed" | "read";
/**
 * Classifies a reading session from time actually on screen (tab visible, not idle) and how far it was scrolled.
 * Read: reached the end and spent at least 40% of the expected reading time. Skimmed: reached the end much faster.
 * The 40% threshold allows fast readers; reading at under 40% of typical speed is unusual even for skilled readers.
 */
export function readStatus(activeSeconds: number, scrollPct: number, words: number, age: Level | "adult" | null): ReadStatus {
  const need = expectedSeconds(words, age);
  if (scrollPct < 90) return "opened";
  return activeSeconds >= Math.max(5, need * 0.4) ? "read" : "skimmed";
}
export const READ_LABEL: Record<"new" | ReadStatus, string> = { new: "Not opened", opened: "Opened, not finished", skimmed: "Skimmed (finished too fast to have read it)", read: "Read" };

// ---------------------------------------------------------------- audience wording
export type Audience = Level | "adult" | "parent" | "physician";
export const audienceOf = (mode: Mode, age: Level): Audience => (mode === "adult" ? "adult" : mode === "parent" ? "parent" : mode === "physician" ? "physician" : age);
export function finishLabel(a: Audience): { button: string; hint: string } {
  switch (a) {
    case "3-5": return { button: "I'm all done!", hint: "Tap when you don't have more questions" };
    case "6-8": return { button: "I'm done asking for now", hint: "We'll check how you feel" };
    case "9-12": return { button: "I'm done for now", hint: "Finish with a quick check-in" };
    case "13-15": case "16-18": return { button: "Finish conversation", hint: "That's all my questions for now" };
    case "adult": return { button: "Finish this conversation", hint: "Wrap up with a short check-in" };
    case "parent": case "physician": return { button: "End conversation", hint: "" };
  }
}
export function composerPlaceholder(a: Audience, voice = false): string {
  if (voice) return "Tap the circle and talk";
  return ({ "3-5": "Ask me anything", "6-8": "What do you want to know?", "9-12": "Ask about a test, scan or word", "13-15": "Ask about a procedure, scan or medical word", "16-18": "Ask about a procedure, scan or medical word",
    adult: "Ask about a procedure, test result, medical word or treatment", parent: "Ask a question about your child's care", physician: "Search sources, summarize evidence, draft patient explanations" } as Record<Audience, string>)[a];
}
export function highlightHint(a: Audience): string {
  if (a === "3-5" || a === "6-8") return "Don't know a word? Press on it and I'll tell you what it means.";
  if (a === "physician") return "Select a term to see its plain-language definition.";
  return "Highlight any word or phrase to get its definition.";
}
