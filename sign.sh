#!/usr/bin/env bash
set -euo pipefail

# sign.sh — Re-signe un IPA avec zsign pour distribution enterprise In-House.
# Extrait les entitlements DEPUIS le .mobileprovision, jamais depuis le binaire.
#
# Usage : ./sign.sh <input.ipa> <cert.p12> <password> <profile.mobileprovision> [output.ipa]

if [ $# -lt 4 ]; then
    echo "Usage: $0 <input.ipa> <cert.p12> <p12_password> <profile.mobileprovision> [output.ipa]"
    exit 1
fi

INPUT_IPA="$1"
P12_CERT="$2"
P12_PASS="$3"
PROVISION="$4"
OUTPUT_IPA="${5:-latest/LocChanger.ipa}"

for f in "$INPUT_IPA" "$P12_CERT" "$PROVISION"; do
    [ -f "$f" ] || { echo "ERREUR: fichier introuvable: $f"; exit 1; }
done

command -v zsign >/dev/null 2>&1 || { echo "ERREUR: zsign non trouvé dans PATH"; exit 1; }

WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT

# --- Extraction des entitlements depuis le mobileprovision ---
# Le profil est un CMS signé contenant un plist. security (macOS) ou openssl le décode.
if command -v security >/dev/null 2>&1; then
    security cms -D -i "$PROVISION" > "$WORK/profile.plist" 2>/dev/null
else
    openssl smime -inform DER -verify -noverify -in "$PROVISION" -out "$WORK/profile.plist" 2>/dev/null \
        || openssl cms -inform DER -verify -noverify -in "$PROVISION" -out "$WORK/profile.plist" 2>/dev/null
fi

[ -s "$WORK/profile.plist" ] || { echo "ERREUR: impossible de décoder le mobileprovision"; exit 1; }

# Extraire le dict Entitlements du profil
if command -v plutil >/dev/null 2>&1; then
    plutil -extract Entitlements xml1 -o "$WORK/entitlements.plist" "$WORK/profile.plist"
elif command -v PlistBuddy >/dev/null 2>&1; then
    /usr/libexec/PlistBuddy -x -c "Print :Entitlements" "$WORK/profile.plist" > "$WORK/entitlements.plist"
else
    # Fallback python (disponible sur la plupart des CI)
    python3 -c "
import plistlib, sys
with open('$WORK/profile.plist','rb') as f: p = plistlib.load(f)
ent = p.get('Entitlements')
if not ent: sys.exit('ERREUR: pas de clé Entitlements dans le profil')
with open('$WORK/entitlements.plist','wb') as f: plistlib.dump(ent, f)
"
fi

[ -s "$WORK/entitlements.plist" ] || { echo "ERREUR: entitlements vides dans le profil"; exit 1; }

# --- Vérifications ---
# get-task-allow doit être false pour distribution (pas debug)
if grep -q '<key>get-task-allow</key>' "$WORK/entitlements.plist"; then
    if grep -A1 'get-task-allow' "$WORK/entitlements.plist" | grep -q '<true/>'; then
        echo "ERREUR: get-task-allow est true dans le profil — ce n'est pas un profil de distribution"
        exit 1
    fi
fi

# Extraire le Team ID depuis le profil
TEAM_ID=$(python3 -c "
import plistlib
with open('$WORK/profile.plist','rb') as f: p = plistlib.load(f)
teams = p.get('TeamIdentifier', [])
print(teams[0] if teams else '')
" 2>/dev/null || true)

if [ -z "$TEAM_ID" ]; then
    echo "AVERTISSEMENT: Team ID non trouvé dans le profil, application-identifier non vérifié"
else
    echo "Team ID: $TEAM_ID"
    # Vérifier que application-identifier est préfixé par le Team ID
    APP_ID=$(python3 -c "
import plistlib
with open('$WORK/entitlements.plist','rb') as f: p = plistlib.load(f)
print(p.get('application-identifier', ''))
" 2>/dev/null || true)
    if [ -n "$APP_ID" ] && [[ "$APP_ID" != "$TEAM_ID."* ]]; then
        echo "ERREUR: application-identifier ($APP_ID) n'est pas préfixé par le Team ID ($TEAM_ID)"
        exit 1
    fi
    echo "application-identifier: $APP_ID"
fi

echo "Entitlements extraits du profil:"
cat "$WORK/entitlements.plist"

# --- Signature ---
mkdir -p "$(dirname "$OUTPUT_IPA")"

zsign -k "$P12_CERT" -p "$P12_PASS" -m "$PROVISION" -e "$WORK/entitlements.plist" -o "$OUTPUT_IPA" "$INPUT_IPA"

echo ""
echo "Signé: $OUTPUT_IPA"
echo "Taille: $(du -h "$OUTPUT_IPA" | cut -f1)"
