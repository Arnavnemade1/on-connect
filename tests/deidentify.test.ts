import { describe, expect, it } from "vitest";
import { deidentify, redactionSummary } from "@/lib/deidentify";

const kinds = (s: string) => deidentify(s).redactions.map(r => r.kind).sort();

describe("deidentify", () => {
  it("removes a self-introduced name but keeps the sentence", () => {
    const r = deidentify("Hi, my name is Maya Lopez and I have an MRI tomorrow");
    expect(r.text).toBe("Hi, my name is [name removed] and I have an MRI tomorrow"); expect(kinds("my name is Maya")).toEqual(["name"]);
  });
  it("removes family names", () => {
    expect(deidentify("My mom's name is Priya").text).toBe("My mom's name is [name removed]");
    expect(deidentify("my brother named Leo is scared").text).toContain("[name removed]");
  });
  it("leaves ordinary phrases that are not names", () => {
    for (const s of ["call me later please", "I'm scared about the biopsy", "my name is not important", "My mom is here"]) expect(deidentify(s).total).toBe(0);
  });
  it("removes contact details and numbers", () => {
    expect(kinds("email me at kid.test@example.com")).toEqual(["email"]);
    expect(kinds("call (555) 123-4567")).toEqual(["phone"]);
    expect(kinds("my ssn is 123-45-6789")).toEqual(["ssn"]);
    expect(kinds("MRN: A1234567")).toEqual(["record"]);
    expect(kinds("the number 12345678 on my band")).toEqual(["record"]);
    expect(kinds("see https://example.com/me")).toEqual(["url"]);
    expect(kinds("from 192.168.0.1")).toEqual(["ip"]);
  });
  it("removes full dates and month-day dates but not times or durations", () => {
    expect(kinds("born 03/14/2015")).toEqual(["date"]);
    expect(kinds("my scan is on March 14")).toEqual(["date"]);
    expect(kinds("2026-12-01 appointment")).toEqual(["date"]);
    for (const s of ["the scan takes 30 to 60 minutes", "come at 3:30", "I may be tired", "in 2 weeks"]) expect(deidentify(s).total).toBe(0);
  });
  it("removes street addresses and ZIP codes", () => {
    expect(kinds("we live at 42 Maple Street")).toEqual(["address"]);
    expect(kinds("zip code 94110")).toEqual(["zip"]);
  });
  it("does not touch medical content", () => {
    for (const s of ["My ANC is 1500 and platelets are 150,000", "1.5 Tesla MRI", "I got 2 units of blood", "Is a CT scan safe?", "What does a port feel like at 6 years old?"]) expect(deidentify(s).total).toBe(0);
  });
  it("is idempotent", () => { const once = deidentify("my name is Sam, phone 555-123-4567").text; expect(deidentify(once).total).toBe(0); expect(deidentify(once).text).toBe(once); });
  it("summarises in plain words", () => { expect(redactionSummary(deidentify("my name is Sam, phone 555-123-4567").redactions)).toBe("a phone number and a name"); });
});
