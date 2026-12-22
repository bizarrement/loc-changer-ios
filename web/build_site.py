"""Assemble la passerelle web LOC CHANGER dans web/_site (publiée par GitHub Pages).

- copie la page (index.html, style.css, app.js, licence.js, logo, icône) ;
- copie les données SIGNÉES telles quelles (aucune re-signature, aucune clé ici) :
    data/latest-ios.json + .sig   (dernière release de loc-changer-ios)
    data/licences.json            (registre des licences, release « licences » de loc-changer)
  Les copies servent seulement à l'affichage ; l'app et la page vérifient les signatures.
- génère sidestore.json : source SideStore / AltStore (option pour ceux qui utilisent SideStore).

Usage : python build_site.py [--hors-ligne]
"""

from __future__ import annotations

import json
import shutil
import sys
import urllib.request
from pathlib import Path

WEB = Path(__file__).resolve().parent
ROOT = WEB.parent
OUT = WEB / "_site"
SITE_URL = "https://bizarrement.github.io/tovaru-58/"
SOURCES = {
    "latest-ios.json": "https://github.com/bizarrement/tovaru-58/releases/latest/download/latest-ios.json",
    "latest-ios.json.sig": "https://github.com/bizarrement/tovaru-58/releases/latest/download/latest-ios.json.sig",
    "licences.json": "https://github.com/bizarrement/brelkin-41/releases/download/licences/licences.json",
}
PAGE_FILES = ["index.html", "tuto.html", "style.css", "app.js",
              "licence.js"]
MAX_BYTES = 8 * 1024 * 1024


def fetch(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": "LOC-CHANGER-site"})
    with urllib.request.urlopen(req, timeout=30) as r:  # noqa: S310 (URL fixe en https)
        data = r.read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES:
        raise SystemExit(f"Fichier trop gros : {url}")
    return data


def source(manifest: dict | None) -> dict:
    app = {
        "name": "LOC CHANGER",
        "bundleIdentifier": "com.asko.locchanger",
        "developerName": "Asko",
        "subtitle": "Position de l'iPhone, déplacements, itinéraires.",
        "localizedDescription": "LOC CHANGER pour iPhone. Licence requise. Le changement de position de tout l'iPhone "
                                "demande le mode développeur, l'app WireGuard et un appairage fait une fois avec le PC.",
        "iconURL": SITE_URL + "icon.png",
        "tintColor": "#E5383B",
        "category": "utilities",
        "versions": [],
        "appPermissions": {"entitlements": [], "privacy": {
            "NSLocationWhenInUseUsageDescription": "Afficher votre position réelle.",
            "NSLocalNetworkUsageDescription": "Services développeur de cet iPhone par le tunnel local."}},
    }
    if manifest:
        ios = manifest["ios"]
        app["versions"].append({
            "version": manifest["version"], "date": manifest.get("published", ""),
            "localizedDescription": manifest.get("notes", ""), "downloadURL": ios["file"],
            "size": ios["size"], "sha256": ios["sha256"], "minOSVersion": "17.0",
        })
    return {"name": "LOC CHANGER", "identifier": "com.asko.locchanger.source", "subtitle": "Created by Asko",
            "website": SITE_URL, "iconURL": SITE_URL + "icon.png", "tintColor": "#E5383B", "apps": [app], "news": []}


def main() -> None:
    offline = "--hors-ligne" in sys.argv
    if OUT.exists():
        shutil.rmtree(OUT)
    (OUT / "data").mkdir(parents=True)
    for name in PAGE_FILES:
        shutil.copy2(WEB / name, OUT / name)
    shutil.copy2(ROOT / "Resources/Assets.xcassets/Logo.imageset/logo.svg", OUT / "logo.svg")
    shutil.copy2(ROOT / "Resources/Assets.xcassets/AppIcon.appiconset/icon-1024.png", OUT / "icon.png")
    (OUT / ".nojekyll").write_text("", encoding="ascii")

    manifest = None
    if not offline:
        for name, url in SOURCES.items():
            try:
                (OUT / "data" / name).write_bytes(fetch(url))
            except Exception as exc:  # la page affiche « indisponible » plutôt que de bloquer la publication
                print(f"Attention : {name} indisponible ({exc})")
        try:
            manifest = json.loads((OUT / "data/latest-ios.json").read_bytes())
        except Exception:
            manifest = None
    (OUT / "sidestore.json").write_text(json.dumps(source(manifest), ensure_ascii=False, indent=1), encoding="utf-8")
    print("Site prêt :", OUT, "| version iPhone :", manifest["version"] if manifest else "aucune")


if __name__ == "__main__":
    main()
