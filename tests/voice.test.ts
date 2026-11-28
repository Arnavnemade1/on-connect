import { describe, expect, it } from "vitest";
import { chunks, maxAudioBytes, sameWords, speakable, trimSilence, wav } from "@/lib/voice";

describe("voice helpers", () => {
  it("strips markdown, citation markers and bullets before speaking", () => {
    expect(speakable("**An MRI** takes pictures [1].\n- It is loud\n1. Lie still")).toBe("An MRI takes pictures. It is loud. Lie still.");
  });
  it("splits into whole-sentence chunks under the limit", () => {
    const t = Array.from({ length: 12 }, (_, i) => `Sentence number ${i + 1} is here.`).join(" ");
    const c = chunks(t, 100); expect(c.length).toBeGreaterThan(2); expect(c.every(x => x.length <= 160)).toBe(true); expect(c.join(" ")).toBe(t);
  });
  it("accepts the same words and rejects an answer to a question", () => {
    expect(sameWords("What happens during a biopsy? Will it hurt?", "What happens during a biopsy, will it hurt?")).toBe(true);
    expect(sameWords("Will it hurt?", "During a biopsy, a small sample of tissue is taken from your body for testing.")).toBe(false);
    expect(sameWords("Will it hurt?", "")).toBe(false);
    expect(sameWords("It takes 30 minutes.", "It takes thirty minutes.")).toBe(true);
  });
  it("caps runaway audio and trims trailing silence", () => {
    expect(maxAudioBytes("one two three")).toBeLessThan(24000 * 2 * 8);
    const pcm = new Uint8Array(24000 * 2 * 2); const v = new DataView(pcm.buffer); for (let i = 0; i < 24000; i++) v.setInt16(i * 2, 5000 * Math.sin(i / 5), true);
    expect(trimSilence(pcm).length).toBeLessThan(pcm.length * 0.7);
    expect(String.fromCharCode(...wav(pcm).slice(0, 4))).toBe("RIFF");
  });
});
