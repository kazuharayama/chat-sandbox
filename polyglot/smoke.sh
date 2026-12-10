#!/usr/bin/env bash
set -euo pipefail
base="${BASE_URL:-http://127.0.0.1:5174/api}"
curl -fsS --max-time 10 "$base/health"
curl -fsS --max-time 10 "$base/sessions" >/dev/null
curl -fsS --max-time 10 "$base/documents" >/dev/null
curl -fsS --max-time 180 -H 'Content-Type: application/json' -d '{"message":"こんにちは。短く返答して。","use_rag":false}' "$base/chat" | grep -q '"response"'
stream=$(curl -fsSN --max-time 180 -H 'Content-Type: application/json' -d '{"message":"短く挨拶して。","use_rag":true}' "$base/chat/stream")
grep -q '"type":"token"' <<< "$stream"
grep -q '"type":"done"' <<< "$stream"
echo 'RESULT: OK (health, sessions, documents, chat, SSE)'
