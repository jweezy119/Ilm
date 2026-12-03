---
title: Ilm Laya Sidecar
emoji: ⚖️
colorFrom: green
colorTo: indigo
sdk: docker
app_port: 7860
---

# Ilm Laya System-1 Sidecar (Free 16 GB RAM CPU Hosting)

This folder packages Ilm's standalone **Laya (`@receptron/laya`)** HTTP sidecar for **Hugging Face Spaces** (free tier: 2 vCPU, 16 GB RAM, **$0/month**). It lets your 1 GB Fly.io `ilm-api` run full non-autoregressive System-1 inference (`choice` / `score` / `noul`) with **$0 spent on Jev** and zero RAM pressure on Fly.io.

## 3-Step Deploy ($0/month)

1. **Create a new Hugging Face Space** at <https://huggingface.co/new-space>:
   - **SDK:** Docker (Blank)
   - **Hardware:** CPU basic (2 vCPU, 16 GB RAM — Free)
   - **Visibility:** Public (required for free direct HTTP calls, protected by `LAYA_TOKEN` below)

2. **Push these 3 files to the Space repo:**
   ```bash
   cp apps/api/scripts/laya-server.ts deploy/hf-laya/laya-server.ts
   # Then upload/push deploy/hf-laya/{Dockerfile,README.md,laya-server.ts} to your Space
   ```
   In your Space **Settings → Variables and secrets**, add a secret:
   - `LAYA_TOKEN` = `<generate a long random string, e.g. openssl rand -hex 24>`

3. **Point `ilm-api` on Fly.io at your Space:**
   ```bash
   fly secrets set -a ilm-api \
     JUDGE_MODE=laya-only \
     LAYA_URL="https://<your-hf-username>-<your-space-name>.hf.space" \
     LAYA_TOKEN="<the-same-random-string>" \
     LOCAL_JUDGE_ENABLED=1
   ```

Verify at `https://ilm-api.fly.dev/health` — you should see `"laya": { "configured": true, "mode": "sidecar", "circuit": "closed" }`.
If the free Space ever sleeps, `LayaJudge`'s circuit breaker trips after 2 timeouts and fails fast in `0 ms` to the 23 MB in-process `LocalNeuralJudge` / `derived` fallback.
