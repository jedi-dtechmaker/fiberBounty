#!/usr/bin/env bash
set -euo pipefail

test_dir=$(mktemp -d /tmp/fiberbounty-e2e-XXXXXX)
test_port=${E2E_PORT:-3101}
smtp_port=${E2E_SMTP_PORT:-2465}
test_origin="http://127.0.0.1:${test_port}"
node -e 'const net=require("node:net"); const ports=process.argv.slice(1).map(Number); const servers=ports.map(port=>net.createServer().once("error",()=>{console.error(`Test port ${port} is unavailable`);process.exit(1)}).listen(port,"127.0.0.1")); let ready=0; servers.forEach(server=>server.once("listening",()=>{if(++ready===servers.length) servers.forEach(s=>s.close())}))' "$test_port" "$smtp_port"
openssl req -x509 -newkey rsa:2048 -nodes -keyout "$test_dir/key.pem" -out "$test_dir/cert.pem" -days 1 -subj '/CN=127.0.0.1' -addext 'subjectAltName=IP:127.0.0.1' >/dev/null 2>&1

E2E_SMTP_KEY="$test_dir/key.pem" E2E_SMTP_CERT="$test_dir/cert.pem" E2E_SMTP_PORT="$smtp_port" E2E_MAILBOX_DIR="$test_dir/mail" node --import tsx tests/browser/smtp-sink.ts >"$test_dir/smtp.log" 2>&1 &
smtp_pid=$!
APP_URL="$test_origin" DATABASE_PATH="$test_dir/app.sqlite" SMTP_HOST=127.0.0.1 SMTP_PORT="$smtp_port" SMTP_SECURE=true SMTP_USER=test SMTP_PASSWORD=test SMTP_FROM=test@example.test NODE_EXTRA_CA_CERTS="$test_dir/cert.pem" node --env-file-if-exists=.env.local node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port "$test_port" >"$test_dir/app.log" 2>&1 &
app_pid=$!
trap 'kill "$smtp_pid" "$app_pid" 2>/dev/null || true' EXIT

for attempt in {1..30}; do
  if ! kill -0 "$smtp_pid" "$app_pid" 2>/dev/null; then
    cat "$test_dir/smtp.log" "$test_dir/app.log"
    exit 1
  fi
  if grep -q 'Ready in' "$test_dir/app.log" && grep -q 'listening on' "$test_dir/smtp.log" && curl --silent --fail "$test_origin/api/session" >/dev/null; then break; fi
  sleep 1
done
if ! grep -q 'Ready in' "$test_dir/app.log" || ! grep -q 'listening on' "$test_dir/smtp.log" || ! curl --silent --fail "$test_origin/api/session" >/dev/null; then
  cat "$test_dir/app.log"
  exit 1
fi
E2E_BASE_URL="$test_origin" E2E_MAILBOX_DIR="$test_dir/mail" node_modules/.bin/playwright test --output "$test_dir/results"
printf 'Test artifacts: %s\n' "$test_dir"
