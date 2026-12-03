FROM node:22-bookworm-slim AS node-runtime

FROM python:3.12-slim

COPY --from=node-runtime /usr/local/bin/node /usr/local/bin/node

RUN pip install --no-cache-dir --disable-pip-version-check \
    numpy==2.2.6 \
    matplotlib==3.10.3

RUN node --version && python --version
