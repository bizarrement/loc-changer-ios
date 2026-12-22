// LOC CHANGER — vérification des licences dans le navigateur.
// Copie exacte du format de locchanger/licensing.py (Windows) et Licensing/LicenseFormat.swift (iOS) :
// mêmes clés publiques, même registre signé (Ed25519), même code iPhone. Aucune clé privée ici.

export const LICENCE_KEYS = [
  "HUH67cgJ3lH3EQ4rHUxNrdJq+GhXPL+965mkwREiz38=", // clé principale
  "IVJKQCsI5Ee+t4fnrzVQFvO8RcQ6l/2tfRqKXyz24sg=", // clé de secours
];
export const UPDATE_KEYS = [
  "uczt4Mw8wyyBYVSk8l8LcLvuQ7LeA7Sk86iT0hLmFak=", // clé principale
  "oBMk31QJQndnKg0pdfQHyS+IqBKqkgKmPYBUgMPRm1s=", // clé de secours
];

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const KEY_CHARS = 16;
const enc = new TextEncoder();
const ENTRY_DOMAIN = concat(enc.encode("LOC-CHANGER-LICENSE-ENTRY-v1"), new Uint8Array([0]));
const FILE_DOMAIN = concat(enc.encode("LOC-CHANGER-LICENSE-REGISTRY-v1"), new Uint8Array([0]));
const PLANS = { 1: "7 jours", 2: "30 jours", 3: "1 an" };

export class LicenceError extends Error {
  constructor(code, message, hint = "") {
    super(message);
    this.code = code;
    this.hint = hint;
  }
}

export function concat(...parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let i = 0;
  for (const p of parts) { out.set(p, i); i += p.length; }
  return out;
}

export function fromBase64(text) {
  const bin = atob(String(text).trim());
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

export function fromHex(hex) {
  if (typeof hex !== "string" || hex.length % 2 || /[^0-9a-f]/i.test(hex)) return null;
  return Uint8Array.from(hex.match(/../g) || [], (b) => parseInt(b, 16));
}

export const toHex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

export async function sha256(bytes) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
}

export function base32(bytes) {
  let out = "", acc = 0, bits = 0;
  for (const b of bytes) {
    acc = (acc << 8) | b; bits += 8;
    while (bits >= 5) { bits -= 5; out += ALPHABET[(acc >> bits) & 31]; }
    acc &= (1 << bits) - 1;
  }
  if (bits > 0) out += ALPHABET[(acc << (5 - bits)) & 31];
  return out;
}

export function group(text, size) {
  return text.match(new RegExp(`.{1,${size}}`, "g"))?.join("-") ?? "";
}

/** Majuscules, sans espaces ni tirets ; O→0 et I/L→1 (recopie à la main). */
export function normalize(text) {
  return String(text).toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
}

export async function keyBody(text) {
  let clean = normalize(text);
  if (clean.length === KEY_CHARS + 3 && clean.startsWith("10C")) clean = clean.slice(3);
  if (clean.length !== KEY_CHARS || [...clean].some((c) => !ALPHABET.includes(c))) {
    throw new LicenceError("invalid_key", "Clé invalide.", "Une clé ressemble à LOC-XXXX-XXXX-XXXX-XXXX.");
  }
  const check = ALPHABET[(await sha256(enc.encode("loc-changer-check:" + clean.slice(0, -1))))[0] >> 3];
  if (check !== clean.at(-1)) {
    throw new LicenceError("invalid_key", "Clé mal recopiée.", "Un caractère ne correspond pas : recopiez-la depuis le message reçu.");
  }
  return clean;
}

export async function keyHash(text) {
  return (await sha256(enc.encode("loc-changer-key-v1:" + (await keyBody(text))))).slice(0, 16);
}

export async function displayKey(text) {
  return "LOC-" + group(await keyBody(text), 4);
}

/** json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=True) de Python, octet pour octet. */
export function canonical(value) {
  if (value === null) return "null";
  if (value === true || value === false) return String(value);
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) throw new LicenceError("invalid_registry", "Registre non reconnu.");
    return String(value);
  }
  if (typeof value === "string") {
    let out = '"';
    for (let i = 0; i < value.length; i++) {
      const u = value.charCodeAt(i);
      if (u === 0x22) out += '\\"';
      else if (u === 0x5c) out += "\\\\";
      else if (u === 0x0a) out += "\\n";
      else if (u === 0x0d) out += "\\r";
      else if (u === 0x09) out += "\\t";
      else if (u === 0x08) out += "\\b";
      else if (u === 0x0c) out += "\\f";
      else if (u >= 0x20 && u <= 0x7e) out += value[i];
      else out += "\\u" + u.toString(16).padStart(4, "0");
    }
    return out + '"';
  }
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (typeof value === "object") {
    const keys = Object.keys(value).sort((a, b) => {
      const x = [...a].map((c) => c.codePointAt(0)), y = [...b].map((c) => c.codePointAt(0));
      for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] !== y[i]) return x[i] - y[i];
      return x.length - y.length;
    });
    return "{" + keys.map((k) => canonical(k) + ":" + canonical(value[k])).join(",") + "}";
  }
  throw new LicenceError("invalid_registry", "Registre non reconnu.");
}

/** Signature Ed25519 valide pour l'une des clés publiques ? (WebCrypto : Safari 17+, Chrome 137+, Node 20+) */
export async function verifyEd25519(signature, message, keys) {
  for (const k of keys) {
    try {
      const key = await crypto.subtle.importKey("raw", fromBase64(k), { name: "Ed25519" }, false, ["verify"]);
      if (await crypto.subtle.verify({ name: "Ed25519" }, key, signature, message)) return true;
    } catch (e) {
      if (e && e.name === "NotSupportedError") {
        throw new LicenceError("unsupported", "Navigateur trop ancien pour vérifier les signatures.", "Mettez l'iPhone à jour (iOS 17 ou plus récent).");
      }
    }
  }
  return false;
}

export async function verifyRegistry(registry, keys = LICENCE_KEYS) {
  const bad = new LicenceError("invalid_registry", "Registre des licences non reconnu.", "Il n'a pas été signé par le vendeur.");
  if (!registry || typeof registry !== "object" || typeof registry.sig !== "string") throw bad;
  const { sig, ...body } = registry;
  let ok = false;
  try { ok = await verifyEd25519(fromBase64(sig), concat(FILE_DOMAIN, enc.encode(canonical(body))), keys); }
  catch (e) { if (e.code === "unsupported") throw e; throw bad; }
  if (!ok || body.format !== 1 || !Array.isArray(body.entries)) throw bad;
  return body;
}

function u32(n) { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n); return b; }

export async function parseEntry(d, keys = LICENCE_KEYS) {
  const bad = new LicenceError("invalid_registry", "Licence non reconnue (signature invalide).");
  const h = fromHex(d?.h), m = fromHex(d?.m);
  const ints = [d?.s, d?.i, d?.e].every((v) => Number.isInteger(v) && v >= 0 && v <= 0xffffffff);
  if (!h || h.length !== 16 || !m || m.length !== 10 || !ints || !Number.isInteger(d.p) || d.p < 0 || d.p > 255 || typeof d.sig !== "string") throw bad;
  const packed = concat(new Uint8Array([1]), h, m, u32(d.s), u32(d.i), u32(d.e), new Uint8Array([d.p]));
  if (!(await verifyEd25519(fromBase64(d.sig), concat(ENTRY_DOMAIN, packed), keys))) throw bad;
  return { keyHash: h, machine: m, serial: d.s, issued: d.i, expires: d.e, plan: d.p };
}

export function planLabel(e) {
  if (e.expires === 0) return "Illimitée";
  if (PLANS[e.plan]) return PLANS[e.plan];
  const s = e.expires - e.issued;
  return s >= 86400 ? `${Math.round(s / 86400)} jours` : `${Math.max(1, Math.round(s / 60))} minutes`;
}

/**
 * Vérifie une clé pour un code iPhone dans le registre signé.
 * Renvoie { key, plan, expires (Date|null), serial, machineCode } ou lève LicenceError.
 * Une clé désactivée par le vendeur n'est plus dans le registre : elle est refusée.
 */
export async function checkLicence(keyText, machineCodeText, registry, { keys = LICENCE_KEYS, now = Date.now() } = {}) {
  const hash = toHex(await keyHash(keyText));
  const code = normalize(machineCodeText);
  if (code.length !== 16 || [...code].some((c) => !ALPHABET.includes(c))) {
    throw new LicenceError("invalid_machine", "Code iPhone invalide.", "Il est affiché dans l'app : Réglages › Code iPhone (XXXX-XXXX-XXXX-XXXX).");
  }
  const body = await verifyRegistry(registry, keys);
  const raw = body.entries.find((x) => x && x.h === hash);
  if (!raw) throw new LicenceError("unknown_key", "Clé inconnue ou désactivée.", "Vérifiez-la, ou demandez une nouvelle clé au vendeur.");
  const e = await parseEntry(raw, keys);
  if (base32(e.machine) !== code) {
    throw new LicenceError("wrong_machine", "Cette clé a été créée pour un autre appareil.", "Envoyez votre code iPhone au vendeur pour obtenir la bonne clé.");
  }
  if (e.expires !== 0 && now / 1000 >= e.expires) throw new LicenceError("expired", "Cette clé a expiré.", "Demandez une nouvelle clé au vendeur.");
  return {
    key: await displayKey(keyText),
    plan: planLabel(e),
    expires: e.expires === 0 ? null : new Date(e.expires * 1000),
    serial: e.serial,
    machineCode: group(base32(e.machine), 4),
  };
}

// ---------------------------------------------------------------- fiche de version iPhone

export function compareVersions(a, b) {
  const x = String(a).split(".").map((n) => parseInt(n, 10) || 0), y = String(b).split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const l = x[i] || 0, r = y[i] || 0;
    if (l !== r) return l < r ? -1 : 1;
  }
  return 0;
}

/** Vérifie latest-ios.json (octets exacts) avec sa signature, comme l'app iPhone. */
export async function verifyManifest(bodyBytes, signatureText, keys = UPDATE_KEYS) {
  const bad = new LicenceError("invalid_manifest", "Fiche de version refusée : signature invalide.");
  let ok = false;
  try { ok = await verifyEd25519(fromBase64(signatureText), bodyBytes, keys); }
  catch (e) { if (e.code === "unsupported") throw e; throw bad; }
  if (!ok) throw bad;
  const m = JSON.parse(new TextDecoder().decode(bodyBytes));
  const ios = m?.ios;
  if (typeof m?.version !== "string" || compareVersions(m.version, "0") <= 0 || !ios || typeof ios.file !== "string"
      || !ios.file.startsWith("https://") || !Number.isInteger(ios.size) || !/^[0-9a-f]{64}$/i.test(ios.sha256 || "")) {
    throw new LicenceError("invalid_manifest", "Fiche de version illisible.");
  }
  return m;
}
