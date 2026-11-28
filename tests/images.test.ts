import { describe, expect, it } from "vitest";
import { acceptable } from "@/lib/images";

describe("real-photo filter", () => {
  it("keeps openly licensed equipment photos", () => { expect(acceptable("mri", "MRI-Philips scanner", "CC BY 3.0")).toBe(true); expect(acceptable("picc", "PICC line catheter", "Public domain")).toBe(true); });
  it("drops photos of people or procedures in progress", () => { expect(acceptable("lp", "Wikipedian getting a lumbar puncture", "CC BY-SA 3.0")).toBe(false); expect(acceptable("chemo", "Patient lying in bed with infusion pump", "CC BY 2.0")).toBe(false); });
  it("drops off-topic matches and graphic content", () => { expect(acceptable("catheter", "Port wine", "CC BY 2.0")).toBe(false); expect(acceptable("ct", "CT of a tumor specimen", "CC BY 4.0")).toBe(false); });
  it("drops images without an open license", () => { expect(acceptable("mri", "MRI scanner", "All rights reserved")).toBe(false); });
  it("offers no photos for topics where equipment photos do not help", () => { expect(acceptable("lp", "lumbar puncture needle", "CC0")).toBe(false); });
});
