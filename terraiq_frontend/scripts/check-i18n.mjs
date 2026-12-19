// Fails if en.json and hi.json do not have exactly the same keys, or if any value is empty.
import fs from "node:fs";
const load = (f) => JSON.parse(fs.readFileSync(new URL(`../src/locales/${f}`, import.meta.url), "utf8"));
const flat = (o, p = "") =>
  Object.entries(o).flatMap(([k, v]) => (v && typeof v === "object" ? flat(v, `${p}${k}.`) : [[`${p}${k}`, v]]));
const en = new Map(flat(load("en.json")));
const hi = new Map(flat(load("hi.json")));
const missingHi = [...en.keys()].filter((k) => !hi.has(k));
const missingEn = [...hi.keys()].filter((k) => !en.has(k));
const empty = [...en, ...hi].filter(([, v]) => v === "").map(([k]) => k);
if (missingHi.length || missingEn.length || empty.length) {
  if (missingHi.length) console.error("Missing in hi.json:", missingHi.join(", "));
  if (missingEn.length) console.error("Missing in en.json:", missingEn.join(", "));
  if (empty.length) console.error("Empty values:", empty.join(", "));
  process.exit(1);
}
console.log(`i18n OK: ${en.size} keys in both languages`);
