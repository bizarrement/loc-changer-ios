#!/usr/bin/env bash
set -euo pipefail

# check-cert.sh — Vérifie l'expiration et la validité d'un certificat .p12.
# Usage : ./check-cert.sh <cert.p12> <password>

if [ $# -lt 2 ]; then
    echo "Usage: $0 <cert.p12> <password>"
    exit 1
fi

P12="$1"
PASS="$2"

[ -f "$P12" ] || { echo "ERREUR: fichier introuvable: $P12"; exit 1; }

# Extraire le certificat en PEM
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT

openssl pkcs12 -in "$P12" -passin "pass:$PASS" -clcerts -nokeys -out "$WORK/cert.pem" 2>/dev/null \
    || openssl pkcs12 -in "$P12" -passin "pass:$PASS" -clcerts -nokeys -out "$WORK/cert.pem" -legacy 2>/dev/null \
    || { echo "ERREUR: impossible d'ouvrir le .p12 (mauvais mot de passe ?)"; exit 1; }

[ -s "$WORK/cert.pem" ] || { echo "ERREUR: aucun certificat trouvé dans le .p12"; exit 1; }

# Infos du certificat
echo "=== Certificat ==="
openssl x509 -in "$WORK/cert.pem" -noout -subject -issuer -dates

# Vérifier l'expiration
EXPIRY=$(openssl x509 -in "$WORK/cert.pem" -noout -enddate | cut -d= -f2)
EXPIRY_EPOCH=$(date -d "$EXPIRY" +%s 2>/dev/null || date -j -f "%b %d %T %Y %Z" "$EXPIRY" +%s 2>/dev/null || echo 0)
NOW_EPOCH=$(date +%s)

if [ "$EXPIRY_EPOCH" -eq 0 ]; then
    echo "AVERTISSEMENT: impossible de parser la date d'expiration"
elif [ "$NOW_EPOCH" -ge "$EXPIRY_EPOCH" ]; then
    echo ""
    echo "ALERTE: CERTIFICAT EXPIRÉ depuis $(( (NOW_EPOCH - EXPIRY_EPOCH) / 86400 )) jours"
    exit 2
else
    DAYS_LEFT=$(( (EXPIRY_EPOCH - NOW_EPOCH) / 86400 ))
    echo ""
    echo "Valide encore $DAYS_LEFT jours (expire: $EXPIRY)"
    if [ "$DAYS_LEFT" -lt 30 ]; then
        echo "AVERTISSEMENT: expire dans moins de 30 jours — prévoir une rotation"
    fi
    if [ "$DAYS_LEFT" -lt 7 ]; then
        echo "ALERTE: expire dans moins de 7 jours"
        exit 2
    fi
fi

# Vérification OCSP (révocation) — best effort, pas toujours disponible
OCSP_URI=$(openssl x509 -in "$WORK/cert.pem" -noout -ocsp_uri 2>/dev/null || true)
if [ -n "$OCSP_URI" ]; then
    echo ""
    echo "Vérification OCSP: $OCSP_URI"
    openssl x509 -in "$WORK/cert.pem" -noout -issuer_hash > /dev/null 2>&1
    # Extraire le cert issuer pour la requête OCSP
    openssl pkcs12 -in "$P12" -passin "pass:$PASS" -cacerts -nokeys -out "$WORK/ca.pem" 2>/dev/null \
        || openssl pkcs12 -in "$P12" -passin "pass:$PASS" -cacerts -nokeys -out "$WORK/ca.pem" -legacy 2>/dev/null || true
    if [ -s "$WORK/ca.pem" ]; then
        OCSP_RESULT=$(openssl ocsp -issuer "$WORK/ca.pem" -cert "$WORK/cert.pem" \
            -url "$OCSP_URI" -resp_text 2>&1 || true)
        if echo "$OCSP_RESULT" | grep -qi "revoked"; then
            echo "ALERTE: CERTIFICAT RÉVOQUÉ"
            exit 3
        elif echo "$OCSP_RESULT" | grep -qi "good"; then
            echo "Statut OCSP: valide (non révoqué)"
        else
            echo "Statut OCSP: indéterminé (serveur inaccessible ou réponse inattendue)"
        fi
    else
        echo "CA introuvable dans le .p12 — vérification OCSP sautée"
    fi
else
    echo ""
    echo "Pas d'URI OCSP dans le certificat — vérification de révocation sautée"
fi

echo ""
echo "Contrôle terminé."
