// Feature-use counters kept on this device (read-aloud, dictation, check-ins), reported as research metrics.
export type UsageKey = "readAloud" | "dictation" | "checkins" | "photos" | "diagrams";
const KEY = "onc.usage";
export function readUsage(): Partial<Record<UsageKey, number>> { try { return JSON.parse(localStorage.getItem(KEY) ?? "{}"); } catch { return {}; } }
export function bumpUsage(k: UsageKey, by = 1) { try { const u = readUsage(); u[k] = (u[k] ?? 0) + by; localStorage.setItem(KEY, JSON.stringify(u)); } catch { /* storage blocked */ } }
