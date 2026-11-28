// Filters for the real-photo search (see app/api/images/route.ts). Kept separate so they can be unit-tested.
export const QUERY: Record<string, string> = {
  mri: "MRI scanner", ct: "CT scanner", pet: "PET-CT scanner", ultrasound: "medical ultrasound machine", echo: "echocardiography machine", xray: "x-ray machine hospital",
  bonescan: "gamma camera nuclear medicine", radiation: "linear accelerator radiotherapy", hearing: "audiometry booth", bloodtest: "blood collection tubes laboratory",
  catheter: "port-a-cath implantable port", picc: "PICC line", transfusion: "blood bag transfusion", chemo: "infusion pump", anesthesia: "anaesthesia machine",
  ngtube: "nasogastric tube", lp: "lumbar puncture needle", bonemarrow: "bone marrow aspiration needle", transplant: "hematopoietic stem cell apheresis machine", biopsy: "microscope pathology laboratory",
  embolization: "interventional radiology suite", ablation: "interventional radiology suite", diagnosis: "pediatric hospital",
};
/** A result must mention the equipment it is meant to show. Topics without a useful equipment photo get no search. */
export const MUST: Record<string, RegExp> = {
  mri: /\bmri\b|magnetic resonance/i, ct: /\bct\b|computed tomography|cat scan/i, pet: /\bpet\b/i, ultrasound: /ultrasound|sonograph/i, echo: /echocardiograph|ultrasound/i,
  xray: /x-?ray|radiograph/i, bonescan: /gamma camera|nuclear medicine|spect/i, radiation: /linear accelerator|linac|radiotherapy|radiation therapy/i, hearing: /audiometr|hearing test|sound booth/i,
  bloodtest: /blood collection tube|vacutainer|blood sample tube/i, catheter: /port-a-cath|portacath|implant(able|ed) (venous )?port|central venous catheter/i, picc: /\bpicc\b|peripherally inserted/i, transfusion: /transfusion|blood bag/i,
  chemo: /infusion pump|syringe pump|iv pole/i, anesthesia: /ana?esthe(sia|tic) machine|anaesthesia|anesthesia/i,
};
/** Photos of a person or of a procedure in progress are excluded; the panel promises equipment and rooms only. */
export const PEOPLE = /patient|person|wikipedian|\bman\b|\bwoman\b|\bchild\b|\bboy\b|\bgirl\b|being performed|getting a|undergoing|extracted|after use|intubat|minister|ceremony|portrait|chest wall/i;
export const OPEN = /^(public domain|pd|cc0|cc[- ]by(-sa)?[- ]?\d(\.\d)?|cc by(-sa)? \d(\.\d)?)/i;
export const GRAPHIC = /surg(ery|ical)|operation|wound|blood(?!.?(bag|collection|tube|pressure|test))|incision|cadaver|autopsy|dissect|specimen|gross pathology|corpse|injur|trauma|lesion|biopsy specimen|necro|tumou?r/i;
/** True when a Commons result is openly licensed, about the right equipment, and shows no person or graphic content. */
export function acceptable(topicId: string, text: string, license: string): boolean {
  const must = MUST[topicId]; return !!must && OPEN.test(license) && !GRAPHIC.test(text) && !PEOPLE.test(text) && must.test(text);
}
