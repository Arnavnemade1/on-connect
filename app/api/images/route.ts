// Real-photo search for a procedure, from Wikimedia Commons (free, no key; includes NIH public-domain media).
// Only openly licensed images (public domain, CC0, CC BY, CC BY-SA) are returned, each with its license, author and
// source link. Graphic results (surgery, wounds, blood, specimens) are filtered out by title and description.
// The client only offers these to readers aged 13+ and to parents, behind a tap. (NIH Open-i was tried first; its
// search API returned an HTML page instead of JSON on 2026-11-28, so it is not used.)
import { NextResponse } from "next/server";
import { clientIp, limited } from "@/lib/ratelimit";
import { TOPICS } from "@/lib/content";
import { acceptable, MUST, QUERY } from "@/lib/images";

export const dynamic = "force-dynamic";
const cache = new Map<string, { at: number; body: unknown }>();   // one Commons call per topic per day per server instance
const strip = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

export async function GET(req: Request) {
  if (limited("img:" + clientIp(req), 60)) return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  const topic = new URL(req.url).searchParams.get("topic") ?? ""; const t = TOPICS.find(x => x.id === topic);
  if (!t) return NextResponse.json({ error: "Unknown topic" }, { status: 400 });
  const must = MUST[t.id]; if (!must) return NextResponse.json({ topic: t.id, source: "Wikimedia Commons", images: [], note: "No equipment photos for this topic; see the step-by-step picture." });
  const hit = cache.get(t.id); if (hit && Date.now() - hit.at < 86_400_000) return NextResponse.json(hit.body);
  const q = QUERY[t.id] ?? t.title;
  const url = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(q + " filetype:bitmap")}&gsrlimit=24&prop=imageinfo&iiprop=url|extmetadata|mime&iiurlwidth=480&format=json&origin=*`;
  try {
    const r = await fetch(url, { headers: { "user-agent": "PediatricEducationPrototype/0.8 (research prototype)" }, signal: AbortSignal.timeout(8000), next: { revalidate: 86400 } });
    if (!r.ok) return NextResponse.json({ images: [], error: r.status === 429 ? "busy" : `Commons HTTP ${r.status}` });
    const j = await r.json(); const pages = Object.values(j?.query?.pages ?? {}) as { index: number; title: string; imageinfo?: { thumburl: string; descriptionurl: string; mime: string; extmetadata: Record<string, { value: string }> }[] }[];
    const images = pages.sort((a, b) => a.index - b.index).flatMap(p => {
      const ii = p.imageinfo?.[0]; if (!ii || !/^image\/(jpeg|png|webp)$/.test(ii.mime)) return [];
      const m = ii.extmetadata ?? {}; const license = strip(m.LicenseShortName?.value ?? ""); const desc = strip(m.ImageDescription?.value ?? "").slice(0, 220);
      const title = p.title.replace(/^File:/, "").replace(/\.[a-z]+$/i, "").replace(/_/g, " ");
      if (!acceptable(t.id, `${title} ${desc}`, license)) return [];
      return [{ title, thumb: ii.thumburl, page: ii.descriptionurl, license, author: strip(m.Artist?.value ?? "Unknown").slice(0, 80), description: desc }];
    }).slice(0, 6);
    const body = { topic: t.id, query: q, source: "Wikimedia Commons", images }; cache.set(t.id, { at: Date.now(), body });
    return NextResponse.json(body);
  } catch (e) { return NextResponse.json({ images: [], error: e instanceof Error ? e.name : "failed" }); }
}
