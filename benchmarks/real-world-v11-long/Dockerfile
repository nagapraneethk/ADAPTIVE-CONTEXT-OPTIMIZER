# syntax=docker/dockerfile:1.7
ARG BUN_IMAGE=oven/bun:1.2.22
FROM ${BUN_IMAGE} AS base
RUN test "$(bun --version)" = 1.2.22

FROM base AS codex-amd64
ADD --checksum=sha256:2cb8bcc392ab7d5a18e767bbd7350fbd88d499ada25d6ba7baaf33dc10b70cb2 https://github.com/openai/codex/releases/download/rust-v0.180.0/codex-package-x86_64-unknown-linux-musl.tar.gz /tmp/codex.tar.gz

FROM base AS codex-arm64
ADD --checksum=sha256:bb96fb69894e0047233cb116a231cb14048c48245dd3a78cc4133925e5c580d8 https://github.com/openai/codex/releases/download/rust-v0.180.0/codex-package-aarch64-unknown-linux-musl.tar.gz /tmp/codex.tar.gz

FROM codex-${TARGETARCH} AS runtime
RUN mkdir -p /opt/codex /work /session /aco \
    && tar -xzf /tmp/codex.tar.gz -C /opt/codex \
    && rm /tmp/codex.tar.gz \
    && codex_path="$(find /opt/codex -type f -path '*/bin/codex')" \
    && test -x "$codex_path" \
    && ln -s "$codex_path" /usr/local/bin/codex \
    && test "$(codex --version)" = "codex-cli 0.180.0"
