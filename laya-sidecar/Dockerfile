FROM python:3.12-slim

# The deployed release is laya-serve 0.6.0, which implements the Jev
# /v1/systemone wire protocol that apps/api/src/services/laya-judge.ts calls.
RUN pip install --no-cache-dir "laya[serve]"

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
CMD ["laya-serve"]