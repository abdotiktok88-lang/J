#!/usr/bin/env bash
# Sends real push notifications (FCM) for admin notifications stored in the Realtime Database.
# Credentials come from GitHub OIDC (Workload Identity Federation). No stored keys.
set -euo pipefail

DB="https://foodscienceapp-default-rtdb.firebaseio.com"
PROJECT="foodscienceapp"
WINDOW_HOURS=3
TOKEN="${GCP_ACCESS_TOKEN:?missing access token}"
TEST_PHONE="${TEST_PHONE:-}"
TEST_TITLE="${TEST_TITLE:-}"
TEST_BODY="${TEST_BODY:-}"
echo "::add-mask::$TOKEN"
AUTH=(-H "Authorization: Bearer $TOKEN")

phone_ok() { [[ "$1" =~ ^[0-9+]{6,20}$ ]]; }
enc() { printf '%s' "$1" | sed 's/+/%2B/g'; }

# send_one <fcm token> <title> <body> <url> <tag>  -> echoes: ok | dead | fail
send_one() {
  local payload code
  payload=$(jq -n --arg t "$1" --arg title "$2" --arg body "$3" --arg url "$4" --arg tag "$5" \
    '{message:{token:$t,data:{title:$title,body:$body,url:$url,tag:$tag},webpush:{headers:{Urgency:"high",TTL:"86400"}}}}')
  code=$(curl -sS -o /tmp/fcm_resp.json -w '%{http_code}' -X POST \
    "${AUTH[@]}" -H 'Content-Type: application/json' \
    "https://fcm.googleapis.com/v1/projects/$PROJECT/messages:send" -d "$payload" || echo 000)
  if [ "$code" = "200" ]; then echo ok; return; fi
  if jq -e '(.error.status=="NOT_FOUND") or ([.error.details[]?.errorCode]|index("UNREGISTERED"))' /tmp/fcm_resp.json >/dev/null 2>&1; then
    echo dead
  else
    echo "fail"
    echo "FCM error status $code: $(jq -r '(.error.status // "unknown") + " | " + (.error.message // "")' /tmp/fcm_resp.json 2>/dev/null)" >&2
  fi
}

drop_token() {
  phone_ok "$1" || return 0
  curl -sS -o /dev/null -X DELETE "${AUTH[@]}" "$DB/fcm_tokens/$(enc "$1").json" || true
  curl -sS -o /dev/null -X DELETE "${AUTH[@]}" "$DB/users/$(enc "$1")/fcm_token.json" || true
}

# ---------- test mode: one phone only, no database changes except dead-token cleanup ----------
if [ -n "$TEST_PHONE" ]; then
  phone_ok "$TEST_PHONE" || { echo "Invalid test phone format"; exit 1; }
  tok=$(curl -sS "${AUTH[@]}" "$DB/fcm_tokens/$(enc "$TEST_PHONE").json" | jq -r 'if type=="string" then . else empty end')
  [ -n "$tok" ] || { echo "No token saved for the test phone"; exit 1; }
  echo "::add-mask::$tok"
  r=$(send_one "$tok" "${TEST_TITLE:-إشعار تجريبي 🔔}" "${TEST_BODY:-لو وصلك ده يبقى الإشعارات شغالة والتطبيق مقفول.}" "" "test-$(date +%s)")
  echo "Test result: $r"
  [ "$r" = ok ] || exit 1
  exit 0
fi

# ---------- scheduled mode ----------
now_ms=$(( $(date +%s) * 1000 ))
cutoff_ms=$(( now_ms - WINDOW_HOURS * 3600 * 1000 ))
curl -sS "${AUTH[@]}" "$DB/app_notifications.json?orderBy=%22%24key%22&limitToLast=50" -o /tmp/notifs.json
pending=$(jq -c --argjson cutoff "$cutoff_ms" '
  if type=="object" then to_entries else [] end
  | map(select(.value.sent != true
      and ((.value.timestamp // 0) >= $cutoff)
      and (.value.title|type=="string") and (.value.body|type=="string")
      and (.value.title|length>0) and (.value.body|length>0)))
  | sort_by(.value.timestamp)' /tmp/notifs.json)
count=$(jq 'length' <<<"$pending")
echo "Pending notifications: $count"
[ "$count" -gt 0 ] || exit 0

curl -sS "${AUTH[@]}" "$DB/fcm_tokens.json" -o /tmp/tokens.json
jq -r 'if type=="object" then to_entries[] | select(.value|type=="string") | "\(.key)\t\(.value)" else empty end' /tmp/tokens.json > /tmp/tokens.tsv
total=$(wc -l < /tmp/tokens.tsv | tr -d ' ')
echo "Devices with tokens: $total"
while IFS=$'\t' read -r _ t; do echo "::add-mask::$t"; done < /tmp/tokens.tsv

for i in $(seq 0 $((count - 1))); do
  id=$(jq -r ".[$i].key" <<<"$pending")
  title=$(jq -r ".[$i].value.title" <<<"$pending")
  body=$(jq -r ".[$i].value.body" <<<"$pending")
  url=$(jq -r ".[$i].value.url // \"\"" <<<"$pending")
  case "$url" in http://*|https://*) ;; *) url="";; esac
  ok=0; dead=0; fail=0
  while IFS=$'\t' read -r phone t; do
    phone_ok "$phone" || continue
    r=$(send_one "$t" "$title" "$body" "$url" "n-$id")
    case "$r" in
      ok) ok=$((ok+1));;
      dead) dead=$((dead+1)); drop_token "$phone";;
      *) fail=$((fail+1));;
    esac
  done < /tmp/tokens.tsv
  echo "Notification $id: sent=$ok removed_dead=$dead failed=$fail"
  if [ "$total" -gt 0 ] && [ "$ok" -eq 0 ] && [ "$dead" -eq 0 ]; then
    echo "Nothing delivered, leaving it unsent to retry next run."; exit 1
  fi
  curl -sS -o /dev/null -X PATCH "${AUTH[@]}" -H 'Content-Type: application/json' \
    "$DB/app_notifications/$id.json" \
    -d "$(jq -n --argjson ok "$ok" --argjson fail "$fail" '{sent:true,sentAt:{".sv":"timestamp"},sentCount:$ok,failedCount:$fail}')"
done
