#!/usr/bin/env bash
# Times the network round trip from this device to servers in London, Frankfurt and Cape Town.
# Run it on a phone, in Termux:   bash tools/rtt.sh "MTN 4G"
# The label (optional) names the network you are on. Paste the whole output into the chat.
#
# Settings, all optional:
#   RTT_COUNT=20      samples per place (the 95th percentile needs about 20)
#   RTT_TARGETS="name=https://host/path name2=https://host2/"   replaces the three default places
#
# The default places are AWS regional endpoints that answer /ping, used only as a stand-in for "a server
# in that city". Each sample opens a fresh connection. "connect" is the pure network round trip
# (name lookup excluded), "TLS" is the secure handshake, "first byte" adds the server's reply.
set -u
LABEL="${1:-unlabelled}"
COUNT="${RTT_COUNT:-20}"
TARGETS="${RTT_TARGETS:-London=https://dynamodb.eu-west-2.amazonaws.com/ping Frankfurt=https://dynamodb.eu-central-1.amazonaws.com/ping CapeTown=https://dynamodb.af-south-1.amazonaws.com/ping}"

if ! command -v curl >/dev/null 2>&1; then
  echo "curl is missing. In Termux run:  pkg update -y && pkg install -y curl" >&2
  exit 2
fi

# "0.012345" seconds -> 12 whole milliseconds. Never divides by anything but 1000.
ms() { local t="${1/,/.}"; t="${t/./}"; echo $(( 10#${t:-0} / 1000 )); }
# Prints the nearest-rank percentile (arg 1) of the numbers on stdin.
pct() { local p="$1"; local -a a; mapfile -t a < <(sort -n); local n=${#a[@]}; [ "$n" -eq 0 ] && { echo "-"; return; }; echo "${a[$(( (p * n + 99) / 100 - 1 ))]}"; }
median() { local -a a; mapfile -t a < <(sort -n); local n=${#a[@]}; [ "$n" -eq 0 ] && { echo "-"; return; }
  if [ $((n % 2)) -eq 1 ]; then echo "${a[$((n / 2))]}"; else echo $(( (a[n / 2 - 1] + a[n / 2]) / 2 )); fi; }

# Self-test of the maths (used by test/rtt.test.js): prints 3 19 20 1 15.
if [ "${RTT_SELFTEST:-}" = 1 ]; then
  printf '%s\n' 5 1 4 2 3 | median; seq 1 20 | pct 95; seq 1 20 | pct 100; seq 1 20 | pct 1; printf '%s\n' 10 20 | median
  exit 0
fi

echo "Skillink RTT test  $(date -u +%Y-%m-%dT%H:%M:%SZ)  label=$LABEL  samples=$COUNT per place"
echo "$(curl --version | head -n 1)"
printf '%-10s %6s  %s\n' place ok/n "connect ms: min / median / p95 / max     dns   tls   first byte (median ms)"
results=""; anyok=0
for t in $TARGETS; do
  name="${t%%=*}"; url="${t#*=}"
  conn=(); dns=(); tls=(); ttfb=(); ok=0
  for ((i = 0; i < COUNT; i++)); do
    out="$(curl -sS -o /dev/null --max-time 8 -w '%{http_code} %{time_namelookup} %{time_connect} %{time_appconnect} %{time_starttransfer}' "$url" 2>/dev/null)" || out="000 0 0 0 0"
    set -- $out
    [ "$1" = "000" ] && continue
    ok=$((ok + 1))
    d=$(ms "$2"); c=$(ms "$3"); a=$(ms "$4"); f=$(ms "$5")
    conn+=($((c - d))); dns+=("$d"); ttfb+=($((f - a)))
    if [ "$a" -gt 0 ]; then tls+=($((a - c))); fi
  done
  [ "$ok" -gt 0 ] && anyok=1
  cmin=$(printf '%s\n' "${conn[@]:-}" | grep . | pct 1); cmed=$(printf '%s\n' "${conn[@]:-}" | grep . | median)
  cp95=$(printf '%s\n' "${conn[@]:-}" | grep . | pct 95); cmax=$(printf '%s\n' "${conn[@]:-}" | grep . | pct 100)
  dmed=$(printf '%s\n' "${dns[@]:-}" | grep . | median); tmed=$(printf '%s\n' "${tls[@]:-}" | grep . | median); fmed=$(printf '%s\n' "${ttfb[@]:-}" | grep . | median)
  printf '%-10s %3s/%-3s  %5s / %6s / %4s / %4s %12s %5s %8s\n' "$name" "$ok" "$COUNT" "$cmin" "$cmed" "$cp95" "$cmax" "$dmed" "$tmed" "$fmed"
  results="${results}RESULT place=$name ok=$ok/$COUNT connect_min=$cmin connect_med=$cmed connect_p95=$cp95 connect_max=$cmax dns_med=$dmed tls_med=$tmed ttfb_med=$fmed label=$LABEL"$'\n'
done
echo
printf '%s' "$results"
[ "$anyok" -eq 1 ] || { echo "Every sample failed. Check that this device is online, then run it again." >&2; exit 1; }
