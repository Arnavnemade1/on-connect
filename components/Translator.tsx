"use client";
// Translates the whole interface into the language chosen in the language menu. It walks the page's visible text (and
// placeholders, titles and labels), translates new strings in small batches through /api/translate, caches them on this
// device, and keeps watching for new text as pages change. Switching back to English restores the original words.
// Skipped: chat answers (already written in the chosen language), what the person typed, code, and anything marked
// translate="no".
import { useEffect } from "react";
import { useProfile } from "@/lib/store";
import { langOf } from "@/lib/langs";

const BASE_SKIP = "script,style,noscript,textarea,code,pre,kbd,svg,[translate='no'],.notranslate,.umsg,.vheard,.convos,.heldpre .umsg,.btext[data-lang='live']";
const ATTRS = ["placeholder", "title", "aria-label"] as const;
const orig = new WeakMap<Node, string>();           // text node → its English text
const origAttr = new WeakMap<Element, Record<string, string>>();
const touched = new Set<Node | Element>();

const worth = (s: string) => { const t = s.trim(); return t.length > 1 && /[A-Za-z]{2}/.test(t) && !/^(https?:|www\.|[\w.-]+@)/.test(t) && !/^[A-Z0-9 _.-]{1,6}$/.test(t); };
function loadCache(code: string): Record<string, string> { try { return JSON.parse(localStorage.getItem(`onc.i18n.${code}`) ?? "{}"); } catch { return {}; } }
function saveCache(code: string, c: Record<string, string>) { try { const keys = Object.keys(c); if (keys.length > 4000) for (const k of keys.slice(0, keys.length - 4000)) delete c[k]; localStorage.setItem(`onc.i18n.${code}`, JSON.stringify(c)); } catch { /* storage full or blocked */ } }

export default function Translator() {
  const [profile] = useProfile(); const lang = langOf(profile.lang);
  useEffect(() => {
    // Answers already written in the chosen language are left alone; older answers in another language are translated too.
    const SKIP = `${BASE_SKIP},.btext[data-lang='${lang.code}']`;
    const html = document.documentElement; html.lang = lang.code; html.dir = lang.rtl ? "rtl" : "ltr";
    // Back to English: restore everything that was translated.
    if (lang.code === "en") {
      for (const n of touched) {
        if (n.nodeType === Node.TEXT_NODE) { const o = orig.get(n); if (o != null && n.nodeValue !== o) n.nodeValue = o; }
        else { const a = origAttr.get(n as Element); if (a) for (const [k, v] of Object.entries(a)) (n as Element).setAttribute(k, v); }
      }
      touched.clear(); return;
    }
    const cache = loadCache(lang.code); const pending = new Set<string>(); let inflight = false; let timer = 0; let dead = false;
    const split = (s: string) => { const m = s.match(/^(\s*)([\s\S]*?)(\s*)$/)!; return [m[1], m[2], m[3]] as const; };
    const applyText = (n: Text) => {
      const cur = n.nodeValue ?? ""; const known = orig.get(n);
      // React may have changed the text since we translated it: then the current text is the new English original.
      if (known == null || (cur !== known && cur !== cache[split(known)[1]] && split(cur)[1] !== cache[split(known)[1]])) orig.set(n, cur);
      const en = orig.get(n)!; const [a, core, z] = split(en); if (!worth(core)) return;
      const t = cache[core]; if (t) { const v = a + t + z; if (n.nodeValue !== v) n.nodeValue = v; touched.add(n); } else pending.add(core);
    };
    const applyAttrs = (el: Element) => {
      for (const k of ATTRS) { const v = el.getAttribute(k); if (!v) continue; const saved = origAttr.get(el) ?? {};
        if (saved[k] == null || (v !== saved[k] && v !== cache[saved[k]])) saved[k] = v; origAttr.set(el, saved);
        const en = saved[k]; if (!worth(en)) continue; const t = cache[en]; if (t) { if (v !== t) el.setAttribute(k, t); touched.add(el); } else pending.add(en); }
    };
    const scan = (root: Node) => {
      const el = root.nodeType === Node.ELEMENT_NODE ? root as Element : root.parentElement; if (!el || el.closest(SKIP)) return;
      if (root.nodeType === Node.TEXT_NODE) { applyText(root as Text); return; }
      const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, { acceptNode: n => (n.nodeType === Node.ELEMENT_NODE && (n as Element).matches(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
      if (root.nodeType === Node.ELEMENT_NODE) applyAttrs(root as Element);
      for (let n = w.nextNode(); n; n = w.nextNode()) { if (n.nodeType === Node.TEXT_NODE) applyText(n as Text); else applyAttrs(n as Element); }
    };
    const tried = new Set<string>();   // strings that failed once are left in English for this visit, so errors never loop
    const flush = async () => {
      if (inflight || dead || !pending.size) return; inflight = true;
      // Up to four batches at once, so a page in a new language fills in within a few seconds.
      const all = [...pending].filter(x => !tried.has(x)).slice(0, 160); pending.clear(); all.forEach(x => tried.add(x));
      const chunks: string[][] = []; let cur: string[] = [], size = 0;   // about 40 strings or 5,000 characters per request
      for (const x of all) { if (cur.length && (cur.length >= 40 || size + x.length > 5000)) { chunks.push(cur); cur = []; size = 0; } cur.push(x); size += x.length; }
      if (cur.length) chunks.push(cur);
      await Promise.all(chunks.map(async batch => {
        try {
          const r = await fetch("/api/translate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ lang: lang.code, strings: batch }) });
          const j = await r.json().catch(() => null) as { out?: Record<string, string> } | null;
          if (j?.out) { Object.assign(cache, j.out); saveCache(lang.code, cache); if (!dead) scan(document.body); }
        } catch { /* offline: keep English */ }
      }));
      inflight = false; if (!dead) { scan(document.body); for (const x of tried) pending.delete(x); if (pending.size) timer = window.setTimeout(flush, 150); }
    };
    const run = () => { scan(document.body); if (pending.size) { clearTimeout(timer); timer = window.setTimeout(flush, 120); } };
    run();
    const mo = new MutationObserver(muts => { let any = false;   // our own edits come back here too; applying them again changes nothing
      for (const m of muts) { if (m.type === "characterData") { if (m.target.parentElement && !m.target.parentElement.closest(SKIP)) { applyText(m.target as Text); any = true; } }
        else if (m.type === "attributes") { applyAttrs(m.target as Element); any = true; }
        else m.addedNodes.forEach(n => { scan(n); any = true; }); }
      if (any && pending.size) { clearTimeout(timer); timer = window.setTimeout(flush, 200); } });
    mo.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: [...ATTRS] });
    return () => { dead = true; mo.disconnect(); clearTimeout(timer); };
  }, [lang.code, lang.rtl]);
  return null;
}
