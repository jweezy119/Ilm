#!/bin/sh
# Run the Laya model on IPv4 0.0.0.0:8000 (Fly's IPv4 health check) and the
# IPv6-only proxy on [::]:8000 (the API's .internal address). Both sockets
# share the port because the proxy sets IPV6_V6ONLY.
set -eu

laya-serve &
MODEL_PID=$!

python3 /laya-proxy.py &
PROXY_PID=$!

cleanup() {
  kill "$MODEL_PID" "$PROXY_PID" 2>/dev/null || true
  wait "$MODEL_PID" "$PROXY_PID" 2>/dev/null || true
}
trap cleanup TERM INT

while kill -0 "$MODEL_PID" 2>/dev/null && kill -0 "$PROXY_PID" 2>/dev/null; do
  sleep 1
done
cleanup