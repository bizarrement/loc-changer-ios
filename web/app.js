// LOC CHANGER — passerelle web : version signée, liens vers l'app, vérification de licence, diagnostic.
import { checkLicence, verifyManifest, verifyRegistry, LicenceError } from "./licence.js";

const $ = (s) => document.querySelector(s);
const state = { manifest: null, manifestError: null, registry: null, registryError: null };
const ua = navigator.userAgent;
const isIOS = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const iosVersion = (() => { const m = ua.match(/OS (\d+)[._](\d+)/); return m ? Number(m[1]) + Number(m[2]) / 100 : null; })();

function toast(text) {
  const t = $("#toast");
  t.textContent = text; t.classList.add("show");
  clearTimeout(toast.timer); toast.timer = setTimeout(() => t.classList.remove("show"), 3200);
}

const fmtDate = (d) => d.toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });

async function get(path, as = "bytes") {
  const r = await fetch(path, { cache: "no-store" });
  if (!r.ok) throw new Error(String(r.status));
  return as === "text" ? r.text() : as === "json" ? r.json() : new Uint8Array(await r.arrayBuffer());
}

// ---------------------------------------------------------------- version en ligne

async function loadManifest() {
  const pill = $("#statusPill");
  try {
    const [body, sig] = await Promise.all([get("data/latest-ios.json"), get("data/latest-ios.json.sig", "text")]);
    const m = await verifyManifest(body, sig);
    state.manifest = m;
    pill.dataset.state = "ok";
    pill.querySelector("span").textContent = `Version ${m.version} disponible`;
    $("#statVersion").textContent = m.version;
    $("#statDate").textContent = m.published ? fmtDate(new Date(m.published + "T12:00:00")) : "—";
    $("#statSig").textContent = "Vérifiée";
    if (m.notes) { const n = $("#notes"); n.textContent = m.notes; n.hidden = false; }
    const ipa = encodeURIComponent(m.ios.file);
    $("#sideInstall").href = `sidestore://install?url=${ipa}`;
  } catch (e) {
    state.manifestError = e;
    pill.dataset.state = e.code === "invalid_manifest" ? "error" : "warn";
    pill.querySelector("span").textContent = e.code === "invalid_manifest" ? "Version refusée (signature invalide)"
      : e.code === "unsupported" ? "Vérification impossible sur ce navigateur" : "Aucune version en ligne pour l'instant";
    $("#statSig").textContent = e.code === "invalid_manifest" ? "Refusée" : "—";
    $("#sideInstall").removeAttribute("href");
    $("#sideInstall").setAttribute("aria-disabled", "true");
  }
  $("#sideSource").href = `sidestore://source?url=${encodeURIComponent(new URL("sidestore.json", location.href).href)}`;
}

// ---------------------------------------------------------------- liens vers l'app

/** Ouvre l'app par son lien. Si la page reste visible, l'app n'est probablement pas installée (ou a expiré). */
function openApp(url) {
  const hint = $("#appLinkHint");
  hint.hidden = true;
  let left = false;
  const onHide = () => { left = true; };
  document.addEventListener("visibilitychange", onHide, { once: true });
  window.addEventListener("pagehide", onHide, { once: true });
  location.href = url;
  setTimeout(() => {
    if (!left && !document.hidden) {
      hint.hidden = false;
      hint.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, 2200);
}

document.querySelectorAll("[data-app-link]").forEach((a) =>
  a.addEventListener("click", (ev) => {
    ev.preventDefault();
    if (!isIOS) { toast("À ouvrir sur l'iPhone, dans Safari."); return; }
    openApp(a.getAttribute("href"));
  }));

for (const id of ["#sideInstall", "#sideSource"]) {
  $(id).addEventListener("click", (ev) => {
    if (!$(id).getAttribute("href") || $(id).getAttribute("href") === "#") { ev.preventDefault(); toast("Indisponible pour l'instant."); }
    else if (!isIOS) { ev.preventDefault(); toast("À ouvrir sur l'iPhone, avec SideStore installé."); }
  });
}

// ---------------------------------------------------------------- feuille « Installer »

const sheet = $("#sheet");
function openSheet() { sheet.hidden = false; sheet.classList.remove("closing"); sheet.querySelector(".choice").focus({ preventScroll: true }); }
function closeSheet() {
  sheet.classList.add("closing"); sheet.querySelector(".sheet").classList.add("closing");
  setTimeout(() => { sheet.hidden = true; sheet.classList.remove("closing"); sheet.querySelector(".sheet").classList.remove("closing"); }, 240);
}
$("#installBtn").addEventListener("click", openSheet);
sheet.addEventListener("click", (ev) => {
  if (ev.target.closest("[data-close]")) return closeSheet();
  const c = ev.target.closest("[data-choice]")?.dataset.choice;
  if (!c) return;
  closeSheet();
  if (c === "app") { if (isIOS) openApp("locchanger://update"); else toast("À ouvrir sur l'iPhone, dans Safari."); }
  if (c === "first") setTimeout(() => $("#guide").scrollIntoView({ behavior: "smooth" }), 250);
  if (c === "sidestore") setTimeout(() => { const d = $("#maj details:last-of-type"); d.open = true; d.scrollIntoView({ behavior: "smooth", block: "center" }); }, 250);
});
document.addEventListener("keydown", (ev) => { if (ev.key === "Escape" && !sheet.hidden) closeSheet(); });

// ---------------------------------------------------------------- licence

async function registry() {
  if (state.registry) return state.registry;
  state.registry = await get("data/licences.json", "json");
  return state.registry;
}

$("#licForm").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const btn = $("#licBtn"), out = $("#licResult");
  btn.disabled = true; btn.textContent = "Vérification…";
  try {
    let reg;
    try { reg = await registry(); }
    catch { throw new LicenceError("network", "Registre des licences injoignable.", "Vérifiez la connexion Internet puis réessayez."); }
    const r = await checkLicence($("#licKey").value, $("#licCode").value, reg);
    out.className = "result ok";
    out.innerHTML = `<h4>Licence valide pour cet iPhone</h4><dl>
      <dt>Clé</dt><dd></dd><dt>Code iPhone</dt><dd></dd><dt>Formule</dt><dd></dd><dt>Fin</dt><dd></dd></dl>`;
    const dd = out.querySelectorAll("dd");
    dd[0].textContent = r.key; dd[1].textContent = r.machineCode; dd[2].textContent = r.plan;
    dd[3].textContent = r.expires ? r.expires.toLocaleString("fr-FR", { dateStyle: "long", timeStyle: "short" }) : "Aucune (illimitée)";
  } catch (e) {
    out.className = "result bad";
    out.innerHTML = "<h4></h4><p></p>";
    out.querySelector("h4").textContent = e instanceof LicenceError ? e.message : "Vérification impossible.";
    out.querySelector("p").textContent = e instanceof LicenceError ? e.hint : "";
  } finally {
    out.hidden = false; btn.disabled = false; btn.textContent = "Vérifier";
  }
});

// ---------------------------------------------------------------- diagnostic

function check(level, title, text) {
  const li = document.createElement("li");
  li.className = level;
  li.innerHTML = "<i></i><div><b></b><span></span></div>";
  li.querySelector("b").textContent = title;
  li.querySelector("span").textContent = text;
  $("#checks").append(li);
}

async function diagnostics() {
  $("#checks").replaceChildren();
  check(isIOS ? "ok" : "warn", isIOS ? "iPhone détecté" : "Pas un iPhone",
    isIOS ? "Les boutons ouvrent l'app LOC CHANGER." : "Ouvrez cette page sur l'iPhone, dans Safari.");
  if (isIOS) {
    const ok = iosVersion === null || iosVersion >= 17;
    check(ok ? "ok" : "bad", `iOS ${iosVersion ? Math.floor(iosVersion) : "?"}`, ok ? "Compatible (iOS 17 ou plus récent)." : "LOC CHANGER demande iOS 17 ou plus récent.");
  }
  check(navigator.onLine ? "ok" : "bad", navigator.onLine ? "Connexion Internet" : "Hors ligne",
    navigator.onLine ? "Les téléchargements sont possibles." : "Connectez-vous à Internet.");
  const m = state.manifest, me = state.manifestError;
  if (m) check("ok", `Version ${m.version} en ligne`, "Fiche signée par l'auteur : vérifiée.");
  else if (me?.code === "invalid_manifest") check("bad", "Version refusée", "La fiche de version n'est pas signée par l'auteur.");
  else if (me?.code === "unsupported") check("warn", "Vérification indisponible", me.hint);
  else check("warn", "Aucune version en ligne", "Réessayez plus tard.");
  try {
    const body = await verifyRegistry(await registry());
    const d = body.updated ? new Date(body.updated * 1000) : null;
    check("ok", "Registre des licences", d ? `Signé, mis à jour le ${fmtDate(d)}.` : "Signé.");
  } catch (e) {
    check(e.code === "unsupported" ? "warn" : "bad", "Registre des licences", e.code === "invalid_registry" ? e.message : "Injoignable pour l'instant.");
  }
}

// ---------------------------------------------------------------- démarrage

const io = new IntersectionObserver((entries) => entries.forEach((e) => {
  if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); }
}), { threshold: 0.08 });
document.querySelectorAll(".reveal").forEach((el) => io.observe(el));
if (!isIOS) $("#heroNote").textContent = "Ouvrez cette page sur votre iPhone, dans Safari. Gratuit avec votre Apple ID.";

loadManifest().then(diagnostics);
window.addEventListener("online", diagnostics);
window.addEventListener("offline", diagnostics);
