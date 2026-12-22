#!/bin/bash
# Measures reading receipts in an image, with the memory and CPU it has in production: receipt-memory.sh <image>
set -euo pipefail
image=$1 name=splitfairy-memory
script=$(cd "$(dirname "$0")" && pwd)/receipt-memory.mjs
# Pages and accounts reach the server on a volume, so making them does not count.
shared=(-v "$name:/data" -v "$script:/app/receipt-memory.mjs:ro" -e OLLAMA_URL=http://127.0.0.1:11434)
clean() {
  docker rm -f "$name" "$name-driver" >/dev/null 2>&1 || true
  docker volume rm -f "$name" >/dev/null 2>&1 || true
}
trap clean EXIT

measure() {
  local failed=0 state log
  clean
  echo "== $1"
  docker run --rm --name "$name-driver" --network none "${shared[@]}" "$image" node receipt-memory.mjs seed "$1" || return 1
  docker run -d --name "$name" --network none --memory=512m --memory-swap=512m --cpus=1 "${shared[@]}" \
    -e PUBLIC_URL=https://splitfairy.example.invalid -e SMTP_HOST=smtp.example.invalid \
    -e ADMIN_EMAIL=ci@example.invalid -e AUTH_SECRET="$(openssl rand -hex 32)" \
    "$image" node receipt-memory.mjs serve >/dev/null || return 1
  # In the network of the server, but not in its memory.
  docker run --rm --name "$name-driver" --network "container:$name" "${shared[@]}" "$image" node receipt-memory.mjs drive || failed=1
  docker stop -t 30 "$name" >/dev/null || failed=1
  state=$(docker inspect -f 'OOM-killed {{.State.OOMKilled}}, exit code {{.State.ExitCode}}' "$name") || failed=1
  log=$(docker logs "$name" 2>&1) || failed=1
  grep '^receipt-memory: ' <<<"$log" || failed=1
  [[ "$state" == 'OOM-killed false, exit code 0' ]] || failed=1
  if ((failed)); then
    echo "FAILED: $1 ($state)"
    tail -n 40 <<<"$log"
  fi
  return "$failed"
}

status=0
for scenario in ordinary long busy costly; do measure "$scenario" || status=1; done
exit "$status"
