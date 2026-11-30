#!/usr/bin/env bash
# Skapar ett VAPID-nyckelpar (P-256) för dagliga påminnelser (ADR 0013, docs/DEPLOY.md).
#
#   bash scripts/gen-vapid.sh mailto:du@example.com            # skriver rader att klistra in i .env
#   bash scripts/gen-vapid.sh mailto:du@example.com >> .env    # lägger dem direkt i .env (rör inget annat)
#
# Skriver till standard ut, aldrig till någon fil. Den PRIVATA nyckeln är en hemlighet: den får inte checkas in, loggas eller mejlas.
# Byter du nyckelpar måste alla användare slå på påminnelsen igen (en prenumeration hör ihop med den publika nyckeln).
# Kräver bara openssl och bash. Nycklarna är råa P-256-värden i base64url, precis som Push__VapidPublicKey/-PrivateKey vill ha dem.
set -euo pipefail

subject="${1:-${PUSH_SUBJECT:-}}"
if [[ -z "$subject" || "$subject" == -h || "$subject" == --help ]]; then
  echo "Användning: bash scripts/gen-vapid.sh mailto:du@example.com" >&2
  echo "  (adressen är kontakten push-tjänsterna får om något går fel; en https-adress går också)" >&2
  exit 2
fi
if [[ ! "$subject" =~ ^(mailto:[^@[:space:]]+@[^@[:space:]]+|https://[^[:space:]]+)$ ]]; then
  echo "Subject måste vara mailto:namn@domän eller en https-adress, fick: $subject" >&2
  exit 2
fi
command -v openssl >/dev/null || { echo "openssl saknas." >&2; exit 1; }

b64url() { openssl base64 -A | tr '+/' '-_' | tr -d '='; }
unhex()  { perl -ne 'chomp; print pack("H*", $_)'; }

pem="$(openssl ecparam -name prime256v1 -genkey -noout 2>/dev/null)"
text="$(printf '%s\n' "$pem" | openssl ec -text -noout 2>/dev/null)"
# priv: 32 byte (ibland med en inledande 00), pub: 65 byte (0x04 + X + Y). Båda som hex utan kolon och blanksteg.
priv_hex="$(printf '%s\n' "$text" | awk '/^priv:/{f=1;next} /^pub:/{f=0} f' | tr -d ' :\n' | sed -E 's/^00//')"
pub_hex="$(printf '%s\n' "$text" | awk '/^pub:/{f=1;next} /^ASN1 OID/{f=0} f' | tr -d ' :\n')"

if [[ ${#priv_hex} -ne 64 || ${#pub_hex} -ne 130 || "${pub_hex:0:2}" != "04" ]]; then
  echo "Kunde inte läsa nyckelparet ur openssl (oväntat format)." >&2
  exit 1
fi

pub="$(printf '%s' "$pub_hex" | unhex | b64url)"
priv="$(printf '%s' "$priv_hex" | unhex | b64url)"

cat <<EOF
# VAPID-nycklar för dagliga påminnelser. Skapade $(date -u +%Y-%m-%dT%H:%M:%SZ). Den privata nyckeln är en hemlighet.
PUSH_ENABLED=true
PUSH_VAPID_PUBLIC_KEY=$pub
PUSH_VAPID_PRIVATE_KEY=$priv
PUSH_SUBJECT=$subject
EOF
