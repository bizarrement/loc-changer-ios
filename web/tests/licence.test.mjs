// Tests de web/licence.js : vecteurs créés par le module Python de LOC CHANGER Windows (make_vectors.py)
// avec une clé de test, + vérification du VRAI registre et de la VRAIE fiche si les copies sont présentes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import * as L from "../licence.js";

const V = JSON.parse(readFileSync(new URL("./vectors.json", import.meta.url)));
const opts = { keys: [V.publicKey] };

test("licences valides, recopie approximative acceptée", async () => {
  const [a, b] = V.cases;
  const r = await L.checkLicence(a.key, a.machine, V.registry, opts);
  assert.equal(r.key, a.display); assert.equal(r.plan, "Illimitée"); assert.equal(r.expires, null);
  const sloppy = b.key.toLowerCase().replace(/0/g, "o").replace(/1/g, "l");
  const r2 = await L.checkLicence("  " + sloppy + " ", b.machine.replace(/-/g, " "), V.registry, opts);
  assert.equal(r2.plan, b.plan); assert.equal(r2.machineCode, b.machine);
});

test("refus : expirée, autre iPhone, inconnue, mal recopiée", async () => {
  const [a, b, c] = V.cases;
  await assert.rejects(L.checkLicence(c.key, c.machine, V.registry, opts), { code: "expired" });
  await assert.rejects(L.checkLicence(a.key, b.machine, V.registry, opts), { code: "wrong_machine" });
  await assert.rejects(L.checkLicence(V.unknownKey, a.machine, V.registry, opts), { code: "unknown_key" });
  const typo = a.key.slice(0, -1) + (a.key.at(-1) === "A" ? "B" : "A");
  await assert.rejects(L.checkLicence(typo, a.machine, V.registry, opts), { code: "invalid_key" });
  await assert.rejects(L.checkLicence(a.key, "ABC", V.registry, opts), { code: "invalid_machine" });
});

test("registre falsifié ou signé par une autre clé refusé", async () => {
  const [a] = V.cases;
  const forged = structuredClone(V.registry); forged.entries[0].e = 1;
  await assert.rejects(L.checkLicence(a.key, a.machine, forged, opts), { code: "invalid_registry" });
  await assert.rejects(L.checkLicence(a.key, a.machine, V.registry), { code: "invalid_registry" }); // vraies clés
  const entry = structuredClone(V.registry.entries[0]); entry.s += 1;
  await assert.rejects(L.parseEntry(entry, [V.publicKey]), { code: "invalid_registry" });
});

test("JSON canonique identique à Python (accents, guillemets, retours)", () => {
  assert.equal(L.canonical({ b: 1, a: ["é", "\"x\"\n", true, null] }), '{"a":["\\u00e9","\\"x\\"\\n",true,null],"b":1}');
  assert.throws(() => L.canonical({ x: 1.5 }));
});

test("versions", () => {
  assert.equal(L.compareVersions("0.10.0", "0.9.9"), 1);
  assert.equal(L.compareVersions("0.6", "0.6.0"), 0);
  assert.equal(L.compareVersions("0.5.0", "0.6.0"), -1);
});

const real = (n) => new URL(`../_site/data/${n}`, import.meta.url);
test("vrai registre des licences (signature du vendeur)", { skip: !existsSync(real("licences.json")) }, async () => {
  const body = await L.verifyRegistry(JSON.parse(readFileSync(real("licences.json"))));
  assert.ok(Array.isArray(body.entries));
});
test("vraie fiche latest-ios.json (clé de mises à jour)", { skip: !existsSync(real("latest-ios.json")) }, async () => {
  const m = await L.verifyManifest(readFileSync(real("latest-ios.json")), readFileSync(real("latest-ios.json.sig"), "utf8"));
  assert.match(m.version, /^\d+\.\d+\.\d+$/);
  await assert.rejects(L.verifyManifest(Buffer.concat([readFileSync(real("latest-ios.json")), Buffer.from(" ")]),
    readFileSync(real("latest-ios.json.sig"), "utf8")), { code: "invalid_manifest" });
});
