# Free Hugging Face Space Docker image for the Ilm Laya System-1 sidecar.
# Uses Debian (node:20-slim, glibc) so onnxruntime-node works cleanly.
# Hugging Face Spaces free CPU tier gives 16 GB RAM & 2 vCPU ($0/month).

FROM node:20-slim

WORKDIR /app

# Hugging Face Spaces runs containers as uid 1000 and expects port 7860.
ENV PORT=7860 \
    LAYA_HOST=0.0.0.0 \
    LAYA_CACHE=/tmp/receptron-laya \
    LAYA_MAX_CONCURRENT=2 \
    LAYA_PRELOAD=1

RUN npm init -y && npm install @receptron/laya@0.2.0 tsx

COPY laya-server.ts ./laya-server.ts

EXPOSE 7860

CMD ["npx", "tsx", "laya-server.ts"]
