#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
umask 077
fail() { echo "$*" >&2; exit 1; }
for tool in docker openssl; do command -v "$tool" >/dev/null || fail "Install $tool first."; done
docker compose version >/dev/null || fail 'Docker Compose v2 is required.'
docker info >/dev/null || fail 'Check access to the local Docker daemon.'
[[ -S /var/run/docker.sock ]] || fail 'The local Docker socket is required.'
[[ ! -L .env ]] || fail 'Use a regular .env file.'

ask() {
  local answer
  read -r -p "$1 [$2] " answer
  REPLY=${answer:-$2}
}
secret() {
  read -rs -p "$1 " REPLY
  echo
}
setting() {
  local value=$2
  [[ $value != *"'"* && $value != *'\'* && $value != *$'\r'* ]] || fail 'Use values without single quotes, backslashes or line breaks.'
  printf "%s='%s'\n" "$1" "$value" >>"$temp"
}

if [[ ! -e .env ]]; then
  echo 'muchosblock • This administrator controls the local Docker daemon.'
  echo 'Read the Minecraft EULA at https://aka.ms/MinecraftEULA'
  ask 'Accept the Minecraft EULA? Type yes to accept.' no
  [[ $REPLY == yes ]] || fail 'Setup cancelled before writing configuration.'
  temp=$(mktemp .env-init-XXXXXXXX)
  trap 'unlink "$temp"' EXIT
  setting MINECRAFT_EULA true
  secret 'Admin password (15+ characters, 6 distinct, use a password manager):'
  password=$REPLY
  secret 'Confirm password:'
  [[ $password == "$REPLY" ]] || fail 'Passwords differ.'
  trimmed=$(printf '%s' "$password" | sed 's/^[[:space:]]*//;s/[[:space:]]*$//')
  [[ ${#trimmed} -ge 15 && $(printf '%s' "$trimmed" | fold -w1 | sort -u | awk 'END{print NR}') -ge 6 ]] || fail 'Choose a longer, more varied password.'
  [[ ! ${trimmed,,} =~ ^(password|motdepasse|changeme|admin|1234567890|abcdefghijklmnopqrstuvwxyz)[0-9]*$ ]] || fail 'Choose a less predictable password.'
  setting PANEL_PASSWORD "$password"
  setting PANEL_SECRET "$(openssl rand -hex 32)"
  setting GOOGLE_TOKEN_ENCRYPTION_KEY "$(openssl rand -base64 32)"
  ask 'Local panel port' 8080
  port=$REPLY
  [[ $port =~ ^[1-9][0-9]{3,4}$ ]] && ((port>=1024 && port<=65535)) || fail 'Use port 1024–65535.'
  if (exec 3<>"/dev/tcp/127.0.0.1/$port") 2>/dev/null; then fail "Port $port already in use."; fi
  setting PANEL_PORT "$port"
  setting PANEL_ORIGIN "http://localhost:$port"
  zone=$(readlink -f /etc/localtime || true)
  zone=${zone#*/zoneinfo/}
  [[ -f /usr/share/zoneinfo/$zone ]] || zone=UTC
  ask 'Time zone' "$zone"
  [[ $REPLY != *..* && -f /usr/share/zoneinfo/$REPLY ]] || fail 'Use an IANA time zone.'
  setting TZ "$REPLY"
  ask 'Minecraft address shown to players' localhost
  setting PUBLIC_HOST "$REPLY"
  ask 'Set up optional integrations now?' no
  if [[ $REPLY == yes ]]; then
    secret 'CurseForge API key (Enter to skip):'
    setting CURSEFORGE_API_KEY "$REPLY"
    ask 'Google OAuth client ID (Enter to skip)' ''
    if [[ -n $REPLY ]]; then
      setting GOOGLE_CLIENT_ID "$REPLY"
      secret 'Google OAuth client secret:'
      [[ -n $REPLY ]] || fail 'Client secret required.'
      setting GOOGLE_CLIENT_SECRET "$REPLY"
      echo "Register http://localhost:$port/api/google/callback in Google Cloud."
    fi
  fi
  ln "$temp" .env
  unlink "$temp"
  trap - EXIT
else
  echo 'Reusing existing .env and secrets.'
  chmod 600 .env
fi
docker compose config -q
docker compose up -d --build --wait --wait-timeout 90
sed -n "s/^PANEL_ORIGIN=//p" .env | tr -d "'"
echo 'Logs: docker compose logs -f panel'
echo 'Stop panel: docker compose stop panel'
