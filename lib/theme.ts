// Color presets. Bright is the default for children (light, colorful, still calm), Calm is the neutral research look,
// Night is dark with brighter accents. "system" follows the device: Bright by day, Night by night.
export type ThemeChoice = "bright" | "calm" | "night" | "system";
export const THEMES: { id: ThemeChoice; label: string; hint: string }[] = [
  { id: "bright", label: "Bright", hint: "Light and colorful" },
  { id: "calm", label: "Calm", hint: "Light and neutral" },
  { id: "night", label: "Night", hint: "Dark with soft color" },
  { id: "system", label: "Match device", hint: "Bright or Night" },
];
const KEY = "onc.theme";
/** Older versions stored "light" or "dark". */
export function readTheme(): ThemeChoice {
  try { const t = localStorage.getItem(KEY); if (t === "dark") return "night"; if (t === "light") return "calm"; if (t && THEMES.some(x => x.id === t)) return t as ThemeChoice; } catch { /* storage blocked */ }
  return "bright";   // Bright is the default: simpler and friendlier for children
}
export function saveTheme(t: ThemeChoice) { try { localStorage.setItem(KEY, t); } catch { /* storage blocked */ } }
export function resolveTheme(t: ThemeChoice): "bright" | "calm" | "night" {
  if (t !== "system") return t;
  return typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches ? "night" : "bright";
}
/** Inline script for <head> so the first paint already has the right colors. Landing page and admin keep their own look. */
export const THEME_BOOT = `try{var t=localStorage.getItem('${KEY}');if(t==='dark')t='night';if(t==='light')t='calm';if(!t)t='bright';if(t==='system')t=matchMedia('(prefers-color-scheme: dark)').matches?'night':'bright';var p=location.pathname;document.documentElement.dataset.theme=(p==='/'||p.indexOf('/admin')===0)?'night':t}catch(e){}`;
