// De-identification before anything leaves the device or is stored (HIPAA Safe Harbor style, 45 CFR 164.514(b)(2)).
// Removes the identifier types that can be detected reliably in free text: names the person gives for themselves or
// their family, contact details, record numbers, full dates, street addresses, ZIP codes, URLs and IP addresses.
// It is a safety net, not a guarantee: the app never asks for a name, and uses age bands instead of a date of birth.
export type IdKind = "name" | "email" | "phone" | "ssn" | "record" | "date" | "address" | "zip" | "url" | "ip";
export interface Redaction { kind: IdKind; count: number; }
export interface Deidentified { text: string; redactions: Redaction[]; total: number; }

const MONTH = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const NAME = "([A-Z][a-z'’-]+(?:\\s+[A-Z][a-z'’-]+){0,2})";
const REL = "(?:mom|mum|mother|dad|father|brother|sister|son|daughter|grandma|grandpa|grandmother|grandfather|aunt|uncle|cousin|husband|wife|partner|baby|kid|child)";
/** Case-insensitive letters for the lead-in only, so the name capture itself stays case-sensitive. */
const ci = (s: string) => s.replace(/[a-z]/g, c => `[${c}${c.toUpperCase()}]`);
const LABEL: Record<IdKind, string> = { name: "[name removed]", email: "[email removed]", phone: "[phone removed]", ssn: "[number removed]", record: "[record number removed]", date: "[date removed]", address: "[address removed]", zip: "[ZIP removed]", url: "[link removed]", ip: "[address removed]" };

// Order matters: the most specific patterns run first so a phone number is not half-eaten by the record-number rule.
const RULES: [IdKind, RegExp, ((m: string, ...g: string[]) => string)?][] = [
  ["email", /\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b/g],
  ["url", /\b(?:https?:\/\/|www\.)\S+/gi],
  ["ip", /\b(?:\d{1,3}\.){3}\d{1,3}\b/g],
  ["ssn", /\b\d{3}-\d{2}-\d{4}\b/g],
  ["phone", /(?:\+?1[\s.-]?)?(?:\(\d{3}\)\s?|\b\d{3}[\s.-])\d{3}[\s.-]\d{4}\b/g],
  ["record", /\b(?:mrn|medical record(?: number)?|record (?:no\.?|number|#)|patient (?:id|number|#)|account (?:no\.?|number|#)|member id|insurance id)\s*(?:is|:|#)?\s*[A-Z0-9-]{4,}\b/gi],
  ["record", /\b\d{7,}\b/g],
  ["date", new RegExp(`\\b\\d{1,2}[/.-]\\d{1,2}[/.-](?:\\d{4}|\\d{2})\\b|\\b\\d{4}-\\d{2}-\\d{2}\\b|\\b${MONTH}\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s+\\d{4})?\\b|\\b\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH}(?:,?\\s+\\d{4})?\\b`, "gi")],
  ["address", /\b\d{1,5}\s+(?:[A-Z][a-z]+\s){1,3}(?:street|st|avenue|ave|road|rd|lane|ln|drive|boulevard|blvd|court|ct|way|place|pl|terrace|circle)\b\.?/gi],
  ["zip", /\b(?:zip(?:\s?code)?\s*(?:is|:)?\s*|[A-Z]{2}\s+)\d{5}(?:-\d{4})?\b/g],
  // Names the person volunteers: their own, and their family's (Safe Harbor covers relatives and household members).
  ["name", new RegExp(`\\b(${ci("my name is|my name's|i am called|i'm called|call me|they call me")})\\s+${NAME}`, "g"), (_m, lead) => `${lead} ${LABEL.name}`],
  ["name", new RegExp(`\\b(${ci(`my ${REL}(?:'s name is| is called| is named| named|,)`)}\\s+)${NAME}`, "g"), (_m, lead) => `${lead}${LABEL.name}`],
  ["name", new RegExp(`\\b(${ci("name:")})\\s*${NAME}`, "g"), (_m, lead) => `${lead} ${LABEL.name}`],
];

/** Returns the text with identifiers replaced by labels such as "[phone removed]", and a count per kind. Idempotent. */
export function deidentify(input: string): Deidentified {
  let text = String(input ?? ""); const counts = new Map<IdKind, number>();
  for (const [kind, re, fn] of RULES) {
    text = text.replace(re, (...args) => {
      const m = args[0] as string; if (m.includes("removed]")) return m;
      // A name capture must start with a capital letter in the original text, so "call me later" is left alone.
      if (kind === "name") { const g = args.slice(1, -2) as string[]; const nm = g[g.length - 1] ?? ""; if (!/^[A-Z]/.test(nm) || /^(?:Doctor|Dr|Nurse|Mom|Dad|Maybe|Later|Please|Today|Tomorrow)\b/.test(nm)) return m; }
      counts.set(kind, (counts.get(kind) ?? 0) + 1);
      return fn ? fn(m, ...(args.slice(1, -2) as string[])) : LABEL[kind];
    });
  }
  const redactions = [...counts].map(([kind, count]) => ({ kind, count }));
  return { text, redactions, total: redactions.reduce((a, r) => a + r.count, 0) };
}

const KIND_WORD: Record<IdKind, string> = { name: "a name", email: "an email address", phone: "a phone number", ssn: "an ID number", record: "a record number", date: "a date", address: "an address", zip: "a ZIP code", url: "a link", ip: "an IP address" };
/** Plain-language summary for the reader, e.g. "a name and a phone number". */
export function redactionSummary(r: Redaction[]): string {
  const w = r.map(x => KIND_WORD[x.kind]); return w.length <= 1 ? (w[0] ?? "") : `${w.slice(0, -1).join(", ")} and ${w[w.length - 1]}`;
}
