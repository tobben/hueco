#!/usr/bin/env bash
# Rökprov mot en körande Hueco. Kräver bara bash och curl. Ändrar ingenting (bara GET).
#
#   ./scripts/smoke.sh https://hueco.example.com
#   ./scripts/smoke.sh --insecure-local http://localhost:8080     # prov mot API:t utan HTTPS (utveckling/lokalt)
#   ./scripts/smoke.sh --insecure-local https://localhost         # lokal Caddy med `tls internal` (certifikatet litas inte på)
#
# Utan --insecure-local MÅSTE adressen vara https:// med ett certifikat som webbläsare litar på, och http -> https-omdirigeringen kontrolleras.
# Med --insecure-local hoppas certifikat-, HSTS- och omdirigeringskontrollerna över (HSTS skickas bara över https, och ett lokalt certifikat
# är inte betrott), och en synlig Server-rubrik ger bara varning, eftersom proxyn (Caddy) är den som tar bort den.
# Utgångskod 0 = allt OK, 1 = minst ett fel, 2 = felanvändning.
set -u
INSECURE=0
URL=""
for a in "$@"; do
  case "$a" in
    --insecure-local) INSECURE=1 ;;
    -h|--help) sed -n '2,10p' "$0"; exit 0 ;;
    -*) echo "Okänd flagga: $a" >&2; exit 2 ;;
    *) URL="${a%/}" ;;
  esac
done
[ -n "$URL" ] || { sed -n '2,10p' "$0" >&2; exit 2; }
command -v curl >/dev/null 2>&1 || { echo "curl saknas" >&2; exit 2; }
case "$URL" in
  https://*) ;;
  http://*) [ "$INSECURE" = 1 ] || { echo "FEL: adressen är http://. Appen ska köras över HTTPS. (--insecure-local för lokala prov.)" >&2; exit 2; } ;;
  *) echo "FEL: adressen måste börja med https:// (eller http:// med --insecure-local)" >&2; exit 2 ;;
esac

CURL=(curl -sS --max-time 20 --connect-timeout 10)
[ "$INSECURE" = 1 ] && CURL+=(-k)

FAILS=0; WARNS=0
ok()   { printf '  OK     %s\n' "$1"; }
fail() { printf '  FEL    %s\n' "$1"; FAILS=$((FAILS + 1)); }
warn() { printf '  VARNING %s\n' "$1"; WARNS=$((WARNS + 1)); }

# header <rubrik>: värdet på svarsrubriken i $HEAD (ej skiftlägeskänsligt), tomt om den saknas
header() { printf '%s\n' "$HEAD" | tr -d '\r' | grep -i "^$1:" | head -n 1 | sed 's/^[^:]*:[[:space:]]*//'; }
# fetch <sökväg>: sätter CODE, HEAD och BODY
fetch() {
  local out
  out="$("${CURL[@]}" -D - -w '\n__CODE__%{http_code}' "$URL$1" 2>&1)" || { CODE=000; HEAD=""; BODY="$(printf '%s' "$out" | head -n 1)"; return 1; }
  CODE="${out##*__CODE__}"
  out="${out%$'\n'__CODE__*}"
  HEAD="${out%%$'\r\n\r\n'*}"
  BODY="${out#*$'\r\n\r\n'}"
  return 0
}
expect_code() {   # expect_code <sökväg> <förväntad kod> <beskrivning>
  if fetch "$1"; then
    if [ "$CODE" = "$2" ]; then ok "$3 ($1 -> $CODE)"; else fail "$3: $1 gav $CODE, väntade $2"; fi
  else
    fail "$3: $1 kunde inte nås (${BODY:0:200})"
  fi
}

echo "Rökprov mot $URL"

# ---- HTTPS ----
if [ "$INSECURE" = 0 ]; then
  echo "HTTPS"
  if tls="$(curl -sS --max-time 20 --connect-timeout 10 -o /dev/null -w '%{ssl_verify_result} %{http_code}' "$URL/healthz" 2>&1)"; then
    if [ "${tls%% *}" = 0 ]; then ok "certifikatet är giltigt och betrott"; else fail "certifikatet verifierades inte (ssl_verify_result=${tls%% *})"; fi
  else
    fail "kunde inte ansluta över HTTPS eller certifikatet är ogiltigt: ${tls:0:200}"
  fi
  host="${URL#https://}"
  hp="$(curl -sS --max-time 20 --connect-timeout 10 -o /dev/null -w '%{http_code} %{redirect_url}' "http://${host}/" 2>&1)" || hp="fel ${hp:0:100}"
  case "$hp" in
    30[1278]\ https://*) ok "http -> https-omdirigering ($hp)" ;;
    *) fail "port 80 omdirigerar inte till https: $hp" ;;
  esac
fi

# ---- hälsa och publika vägar ----
echo "Hälsa och vägar"
if fetch /healthz; then
  if [ "$CODE" = 200 ] && printf '%s' "$BODY" | grep -q '"ok"'; then ok '/healthz svarar 200 {"status":"ok"} (databasen nås)'; else fail "/healthz gav $CODE: ${BODY:0:120}"; fi
else fail "/healthz kunde inte nås: ${BODY:0:200}"; fi
expect_code /api/v1/me 401 "kräver inloggning"
expect_code /api/v1/about 200 "/api/v1/about är publik"
expect_code /openapi/v1.json 404 "OpenAPI-specen serveras inte i produktion"
if fetch /api/v1/finns-inte; then
  if [ "$CODE" = 404 ] && header content-type | grep -qi 'json'; then ok "okänd /api-väg ger JSON-404"
  else fail "okänd /api-väg: kod $CODE, content-type '$(header content-type)' (väntade 404 + JSON)"; fi
else fail "okänd /api-väg kunde inte provas"; fi

# ---- startsidan och säkerhetsrubriker (på HTML-sidan) ----
echo "Startsidan och säkerhetsrubriker"
if fetch /; then
  if [ "$CODE" = 200 ] && header content-type | grep -qi 'text/html' && printf '%s' "$BODY" | grep -qi '<html'; then ok "startsidan serveras som HTML"
  else fail "startsidan: kod $CODE, content-type '$(header content-type)' (är PWA:n byggd och Web__Directory satt?)"; fi
  csp="$(header content-security-policy)"
  case "$csp" in
    *"default-src 'self'"*"frame-ancestors 'none'"*) ok "Content-Security-Policy finns och är strikt" ;;
    "") fail "Content-Security-Policy saknas" ;;
    *) fail "Content-Security-Policy ser oväntad ut: ${csp:0:120}" ;;
  esac
  if [ "$(header x-content-type-options | tr '[:upper:]' '[:lower:]')" = nosniff ]; then ok "X-Content-Type-Options: nosniff"; else fail "X-Content-Type-Options: nosniff saknas"; fi
  if [ -n "$(header referrer-policy)" ]; then ok "Referrer-Policy: $(header referrer-policy)"; else fail "Referrer-Policy saknas"; fi
  if [ "$INSECURE" = 0 ]; then
    hsts="$(header strict-transport-security)"
    case "$hsts" in
      *max-age=*) ok "HSTS: $hsts" ;;
      *) fail "Strict-Transport-Security saknas (är HUECO_TRUST_PROXY/Security__TrustForwardedHeaders=true och går trafiken via Caddy?)" ;;
    esac
    n="$(printf '%s\n' "$HEAD" | tr -d '\r' | grep -ic '^strict-transport-security:')"
    [ "$n" -le 1 ] || fail "Strict-Transport-Security skickas $n gånger (dubbel rubrik)"
  fi
  # Inget ska avslöja programvara eller version.
  srv="$(header server)"; xpb="$(header x-powered-by)"
  if [ -z "$xpb" ]; then ok "ingen X-Powered-By"; else fail "X-Powered-By läcker: $xpb"; fi
  if [ -z "$srv" ]; then ok "ingen Server-rubrik"
  elif [ "$INSECURE" = 1 ]; then warn "Server: $srv (utan Caddy framför syns Kestrel; Caddyfile tar bort den)"
  else fail "Server-rubriken läcker: $srv"; fi
else fail "startsidan kunde inte nås: ${BODY:0:200}"; fi
if fetch /api/v1/about; then
  if [ "$(header cache-control)" = no-store ]; then ok "API-svar har Cache-Control: no-store"; else fail "API-svar saknar Cache-Control: no-store (är '$(header cache-control)')"; fi
fi

echo
if [ "$FAILS" -eq 0 ]; then echo "ALLT OK. Varningar: $WARNS."; exit 0; fi
echo "$FAILS FEL." ; exit 1
