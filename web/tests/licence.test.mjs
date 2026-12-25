// Tests de web/licence.js : vecteurs créés par le module Python de LOC CHANGER Windows (make_vectors.py)
// avec une clé de test, + vérification du VRAI registre et de la VRAIE fiche si les copies sont présentes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import * as L from "../licence.js";

const V = JSON.parse(readFileSync(new URL("./vectors.json", import.meta.url)));

test("registre authentique accepté, falsifié ou signé par une autre clé refusé", async () => {
  assert.ok(Array.isArray((await L.verifyRegistry(V.registry, [V.publicKey])).entries));
  const forged = structuredClone(V.registry); forged.entries[0].e = 1;
  await assert.rejects(L.verifyRegistry(forged, [V.publicKey]), { code: "invalid_registry" });
  await assert.rejects(L.verifyRegistry(V.registry), { code: "invalid_registry" }); // vraies clés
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
