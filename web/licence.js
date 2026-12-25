// LOC CHANGER — vérification des signatures dans le navigateur (registre des licences, fiche de version).
// Copie exacte du format de locchanger/licensing.py (Windows) et Licensing/LicenseFormat.swift (iOS) :
// mêmes clés publiques, même registre signé (Ed25519). Aucune clé privée ici.

export const LICENCE_KEYS = [
  "HUH67cgJ3lH3EQ4rHUxNrdJq+GhXPL+965mkwREiz38=", // clé principale
  "IVJKQCsI5Ee+t4fnrzVQFvO8RcQ6l/2tfRqKXyz24sg=", // clé de secours
];
export const UPDATE_KEYS = [
  "uczt4Mw8wyyBYVSk8l8LcLvuQ7LeA7Sk86iT0hLmFak=", // clé principale
  "oBMk31QJQndnKg0pdfQHyS+IqBKqkgKmPYBUgMPRm1s=", // clé de secours
];

const enc = new TextEncoder();
const FILE_DOMAIN = concat(enc.encode("LOC-CHANGER-LICENSE-REGISTRY-v1"), new Uint8Array([0]));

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
