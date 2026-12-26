import fs from "fs";

const locales = ["en", "ru", "uz"];
const keySets = {};

function keys(obj, prefix = "") {
  return Object.entries(obj).flatMap(([k, v]) =>
    v && typeof v === "object" && !Array.isArray(v) ? keys(v, `${prefix}${k}.`) : [`${prefix}${k}`]
  );
}

for (const loc of locales) {
  const data = JSON.parse(fs.readFileSync(`messages/${loc}.json`, "utf8"));
  keySets[loc] = new Set(keys(data));
}

const base = keySets.en;
let ok = true;
for (const loc of locales.slice(1)) {
  const missing = [...base].filter((k) => !keySets[loc].has(k));
  const extra = [...keySets[loc]].filter((k) => !base.has(k));
  if (missing.length || extra.length) {
    console.error({ locale: loc, missing, extra });
    ok = false;
  }
}

if (!ok) process.exit(1);
console.log("i18n keys ok:", base.size, "across", locales.join(", "));
