import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { expectedSeconds, finishLabel, formatId, loginEmail, modeFor, parseIds, readStatus, usernameOk } from "@/lib/roles";
import { matchChoice, spokenQuestion } from "@/lib/voice";
import { audienceOf, cleanAttachments, cleanCare, run } from "@/lib/pipeline";
import { DEFAULT_PROFILE } from "@/lib/engine";
import { extraMeasures } from "@/lib/cohortMetrics";
import { startMock, type Mock } from "./helpers";

describe("account modes", () => {
  it("privileges come only from the app role", () => {
    expect(modeFor("", "physician")).toBe("parent");          // asked to be a physician, not approved: informational only
    expect(modeFor("", "researcher")).toBe("parent");
    expect(modeFor("physician", "child")).toBe("physician");
    expect(modeFor("researcher", null)).toBe("researcher");
    expect(modeFor("admin", "adult")).toBe("admin");
    expect(modeFor("", "adult")).toBe("adult"); expect(modeFor("", "child")).toBe("child");
    expect(modeFor("", null, "caregiver")).toBe("parent");
  });
  it("usernames and sign-in emails", () => {
    expect(usernameOk("sam_7")).toBe(true); expect(usernameOk("ab")).toBe(false); expect(usernameOk("has space")).toBe(false);
    expect(loginEmail("Sam_7")).toBe("sam_7@users.onconnect.invalid"); expect(loginEmail("a@b.co")).toBe("a@b.co");
  });
});

describe("IDs", () => {
  it("formats 8-digit IDs", () => { expect(formatId("48210937")).toBe("4821 0937"); expect(formatId(null)).toBe(""); });
  it("parses pasted lists with commas, spaces, new lines and grouped digits", () => {
    expect(parseIds("4821 0937, 55301184\n7702-6631; 48210937 bad 123").ids).toEqual(["48210937", "55301184", "77026631"]);
    expect(parseIds("4821 0937, 55301184\n7702-6631; 48210937 bad 123").bad).toEqual(["bad", "123"]);
    expect(parseIds("").ids).toEqual([]);
  });
});

describe("reading tracking", () => {
  it("expected time scales with words and age", () => { expect(expectedSeconds(238, "adult")).toBe(60); expect(expectedSeconds(110, "6-8")).toBe(60); });
  it("classifies opened, skimmed and read", () => {
    expect(readStatus(200, 50, 300, "adult")).toBe("opened");        // never reached the end
    expect(readStatus(10, 100, 300, "adult")).toBe("skimmed");       // 300 words in 10 s
    expect(readStatus(40, 100, 300, "adult")).toBe("read");          // 40 s ≥ 40% of ~76 s
  });
});

describe("finish wording adapts to the reader", () => {
  it("differs by age and role", () => { expect(finishLabel("3-5").button).toMatch(/all done/i); expect(finishLabel("16-18").button).toBe("Finish conversation"); expect(finishLabel("adult").button).toMatch(/Finish/); });
});

describe("voice quick checks", () => {
  const opts = ["It takes pictures with magnets", "It uses a needle", "It is a kind of medicine"];
  it("matches by letter or position", () => { expect(matchChoice("B", opts)).toBe(1); expect(matchChoice("the first one", opts)).toBe(0); expect(matchChoice("number three", opts)).toBe(2); });
  it("matches by the words of the answer", () => { expect(matchChoice("I think it takes pictures with magnets", opts)).toBe(0); expect(matchChoice("a needle", opts)).toBe(1); });
  it("returns null when unclear", () => { expect(matchChoice("I don't know", opts)).toBeNull(); expect(matchChoice("", opts)).toBeNull(); });
  it("reads the options with letters", () => { expect(spokenQuestion("What is an MRI?", opts)).toMatch(/A: It takes pictures with magnets\. B:/); });
});

describe("pipeline inputs", () => {
  it("routes audiences", () => { expect(audienceOf({ ...DEFAULT_PROFILE, role: "adult" })).toBe("adult"); expect(audienceOf({ ...DEFAULT_PROFILE, role: "together" })).toBe("child"); expect(audienceOf({ ...DEFAULT_PROFILE, role: "physician" })).toBe("physician"); });
  it("accepts only images, PDFs and text within limits, and cleans names", () => {
    const out = cleanAttachments([{ name: "scan<1>.png", kind: "image", data: "data:image/png;base64,AAAA" }, { name: "x.exe", kind: "image", data: "data:application/x-msdownload;base64,AA" }, { name: "r.pdf", kind: "pdf", data: "data:application/pdf;base64,AA" }, { name: "n.txt", kind: "text", data: "hello" }, { name: "e", kind: "image", data: "data:image/png;base64,A" }]);
    expect(out.map(a => a.name)).toEqual(["scan_1_.png", "r.pdf", "n.txt"]);
  });
  it("de-identifies care-team context", () => { const c = cleanCare([{ kind: "physician", body: "Call mom at 555-123-4567", diagnosis: "ALL" }]); expect(c[0].body).not.toContain("555"); });
});

describe("pipeline audiences with a model", () => {
  let mock: Mock;
  beforeAll(async () => { mock = await startMock(); process.env.GEMINI_BASE = mock.url; process.env.GEMINI_API_KEY = "test-key"; delete process.env.OPENROUTER_API_KEY; delete process.env.LLM_PROVIDER; });
  afterAll(async () => { await mock.close(); });
  beforeEach(() => { mock.calls.length = 0; mock.setText("An MRI uses a big magnet to take pictures. This is general education, not advice about your own care."); });
  it("adult patients get adult language, no quiz and no child guidance matrix", async () => {
    const r = await run({ profile: { ...DEFAULT_PROFILE, role: "adult", age: "6-8" }, lastTopic: null, question: "what is an mri" });
    expect(r.teachback).toBeNull(); expect(mock.calls.at(-1)!.system).toMatch(/adult patient/); expect(r.trace.find(t => t.name === "GUIDELINES")?.result).toMatch(/for children/);
  });
  it("physicians get the information-retrieval prompt and no adaptive memory", async () => {
    const r = await run({ profile: { ...DEFAULT_PROFILE, role: "physician" }, lastTopic: null, question: "what is an mri" });
    expect(mock.calls.at(-1)!.system).toMatch(/information-retrieval assistant for physicians/); expect(r.teachback).toBeNull(); expect(r.events ?? []).toHaveLength(0);
  });
  it("care context and voice mode reach the prompt", async () => {
    await run({ profile: { ...DEFAULT_PROFILE }, lastTopic: null, question: "what is an mri", careContext: [{ kind: "physician", body: "MRI of the knee on Friday", diagnosis: "osteosarcoma" }], voice: true });
    const sys = mock.calls.at(-1)!.system; expect(sys).toMatch(/MRI of the knee on Friday/); expect(sys).toMatch(/VOICE MODE/);
  });
});

describe("extra research measures", () => {
  it("computes start-to-finish change and reading rates", () => {
    const ck = (conv: string, phase: "pre" | "post", worry: number) => ({ id: conv + phase, ts: "2026-11-28T10:00:00Z", conv, msgId: null, phase, who: "child" as const, scale: 4 as const, values: { worry } });
    const ex = extraMeasures([], [ck("a", "pre", 4), ck("a", "post", 2), ck("b", "pre", 3), ck("b", "post", 3)], [{ status: "read", active_seconds: 60, words: 238, understood: true, age: null }, { status: "skimmed", active_seconds: 5, words: 238, understood: null, age: null }], [{ created_at: "2026-11-28T10:00:00Z", answered_at: "2026-11-28T12:00:00Z" }]);
    expect(ex.prePost.worry.mean).toBe(-25); expect(ex.prePost.worry.n).toBe(2); expect(ex.readings.read).toBe(50); expect(ex.readings.skimmed).toBe(50); expect(ex.answers.medianHours).toBe(2);
  });
});
