FROM python:3.12-slim

# The deployed release is laya-serve 0.6.0, which implements the Jev
# /v1/systemone wire protocol that apps/api/src/services/laya-judge.ts calls.
# Pinned so the image and the proxy entrypoint are reproducible.
RUN pip install --no-cache-dir "laya[serve]==0.6.0"

# The model binds IPv4 0.0.0.0:8000 for Fly's IPv4 health check. entrypoint.sh
# also starts an IPv6-only proxy on [::]:8000 (IPV6_V6ONLY) that forwards to
# 127.0.0.1:8000, so the API can use the .internal IPv6 address on the same port.
ENV LAYA_HOST=0.0.0.0
ENV LAYA_PORT=8000
# Answer /health before weights load; the first inference warms the model.
ENV LAYA_PRELOAD=0
# One checkpoint only. multilingual covers Arabic/Hebrew/English; switch to
# english only if the judge never sees non-English text.
ENV LAYA_MODELS=multilingual
ENV LAYA_DEFAULT_MODEL=multilingual
# Keep exactly one checkpoint resident, so a language switch cannot OOM the VM.
ENV LAYA_MAX_LOADED=1
# Keep the model resident after warmup: a cold reload would exceed the API's
# 2.5 s client timeout and open the circuit breaker.
ENV LAYA_IDLE_UNLOAD_SECONDS=0

EXPOSE 8000

COPY entrypoint.sh laya-proxy.py /
RUN chmod +x /entrypoint.sh
ENTRYPOINT ["/entrypoint.sh"]