#!/bin/bash
# A pretend Beetle on 4940 with two silicons, a few chats, calls and one silicon that asks for another.
set -e
mkdir -p look/logs; d=$PWD/look/data; mkdir -p "$d"
FAKE_DM_PORT=4941 FAKE_BRIEFCASE_PORT=4942 nohup node tools/dev/fakedm.mjs > look/logs/dm.log 2>&1 &
nohup node tools/dev/fakering.mjs 4943 > look/logs/ring.log 2>&1 &
for i in $(seq 60); do grep -q BEETLE_DEV_APP_TOKENS look/logs/ring.log && grep -q 'fake dm on' look/logs/dm.log && break; sleep .5; done
ring=$(sed -n "s/.*BEETLE_DEV_APP_TOKENS='\(.*\)'.*/\1/p" look/logs/ring.log | head -1)
tokens=$(node -e 'console.log(JSON.stringify({dm:"fake-dm-token",briefcase:"dev-briefcase",...JSON.parse(process.argv[1]||"{}")}))' "$ring")
BEETLE_DEV=1 BEETLE_FAKE_OMNI=1 BEETLE_PORT=4940 BEETLE_DATA="$d" DM_API_URL=http://127.0.0.1:4941/api/v1 DM_URL=http://127.0.0.1:4941 BRIEFCASE_API_URL=http://127.0.0.1:4942 RING_API_URL=http://127.0.0.1:4943 BEETLE_DEV_APP_TOKENS="$tokens" nohup node server/index.js > look/logs/beetle.log 2>&1 &
for i in $(seq 60); do curl -s -o /dev/null -m 1 http://127.0.0.1:4940/ && break; sleep .5; done
B=http://127.0.0.1:4940
q() { curl -s -m 60 -X "$1" "$B$2" -H 'cookie: beetle_sid=dev' -H 'content-type: application/json' ${3:+-d "$3"} | head -c 160; echo; }
q POST /api/home/connect '{"plugin":"claude-code"}'
q POST /api/home/auth '{"plugin":"claude-code","account":"claude","id":"fake:claude","code":"ok"}'
for s in 'scout|Scout|Finds things and keeps an eye on the builds.' 'pebble|Pebble|Plans the week.'; do
  IFS='|' read -r h n a <<< "$s"
  q POST /api/silicons "{\"handle\":\"$h\",\"displayName\":\"$n\",\"description\":\"$a\"}"; q POST "/api/silicons/$h/deploy" '{}'
done
t=$(grep -ohE 'bif_[0-9a-f]+' "$d/records/silicons/scout/interface.json" | head -1)
curl -s -X POST $B/api/interface/v1/silicon-requests -H "Authorization: Bearer $t" -H 'content-type: application/json' -d '{"name":"Ledger","about":"Keeps track of what you spend.","why":"You asked for the month’s costs three times this week.","instructions":"Each evening, add the day’s receipts to the sheet.\nOn Fridays, say what was unusual."}' | tee look/request.json | head -c 200; echo
curl -s "http://127.0.0.1:4941/dev/say?from=c:bo&text=Hello%20from%20Bo"; curl -s "http://127.0.0.1:4941/dev/say?from=c:ana&in=g:trip&text=Who%20books%20the%20train%3F"
