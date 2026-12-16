#!/usr/bin/env bash
# 示范模式建置并在背景开预览（http://localhost:4173）；预览常会停掉，重跑这支就好。
set -e
cd "$(dirname "$0")/../.."
VITE_DEMO=1 npx vite build >/tmp/build.log 2>&1 || { tail -20 /tmp/build.log; exit 1; }
pkill -f "vite preview" 2>/dev/null || true
(setsid nohup npx vite preview --port 4173 >/tmp/preview.log 2>&1 &)
for i in $(seq 1 20); do curl -sf http://localhost:4173 >/dev/null && { echo "preview ready: http://localhost:4173"; exit 0; }; sleep 0.5; done
echo "preview did not start"; tail -20 /tmp/preview.log; exit 1
