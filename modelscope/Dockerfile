# syntax=docker/dockerfile:1
#
# ModelScope Studio (Docker SDK) image for hongguo-web.
#   - Port is fixed to 7860 by the platform; keep ms_deploy.json in sync.
#   - State lives in /mnt/workspace (persistent across restarts, not across studio moves).
#   - Node BFF serves apps/web/dist + /api/* and spawns the Python decoder over stdio.

ARG NODE_IMAGE=node:24-bookworm-slim

# ---------- builder: install workspace deps and compile every package ----------
FROM ${NODE_IMAGE} AS builder

WORKDIR /app

RUN npm install -g pnpm@12.15.0

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/server/package.json apps/server/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/core/package.json packages/core/package.json
COPY packages/schema/package.json packages/schema/package.json
COPY packages/client/package.json packages/client/package.json
COPY packages/signing/package.json packages/signing/package.json

RUN pnpm install --frozen-lockfile

COPY . .
RUN pnpm run build

# ---------- runtime: Node + Python 3.11, non-root, writable /mnt/workspace ----------
FROM ${NODE_IMAGE} AS runtime

ENV NODE_ENV=production \
    PORT=7860 \
    HOST=0.0.0.0 \
    TZ=Asia/Shanghai \
    CACHE_DB=/mnt/workspace/cache.sqlite \
    USER_DB=/mnt/workspace/user.sqlite \
    COMMUNITY_DB=/mnt/workspace/community.sqlite \
    PYTHON_DECODER_CACHE_DIR=/mnt/workspace/python-decoder \
    PYTHON_BIN=/opt/python-decoder/bin/python \
    PYTHONDONTWRITEBYTECODE=1 \
    LOG_LEVEL=info \
    SIGNED_PLAYBACK_ENABLED=true \
    PYTHON_DECODER_ENABLED=true \
    PLAY_RETRY_ENABLED=true \
    AUTH_ENABLED=true \
    ALLOW_REGISTRATION=true \
    ALLOWED_ORIGINS=

# ModelScope builds in China: use domestic mirrors by default.
ARG APT_MIRROR=1
RUN if [ -n "$APT_MIRROR" ]; then \
      rm -f /etc/apt/sources.list.d/debian.sources; \
      printf 'deb [trusted=yes] http://mirrors.aliyun.com/debian/ bookworm main contrib non-free non-free-firmware\
' > /etc/apt/sources.list; \
      printf 'deb [trusted=yes] http://mirrors.aliyun.com/debian/ bookworm-updates main contrib non-free non-free-firmware\
' >> /etc/apt/sources.list; \
      printf 'deb [trusted=yes] http://mirrors.aliyun.com/debian-security/ bookworm-security main contrib non-free non-free-firmware\
' >> /etc/apt/sources.list; \
    fi \
  && apt-get update \
  && apt-get install -y --no-install-recommends \
    ca-certificates \
    passwd \
    python3 \
    python3-venv \
  && rm -rf /var/lib/apt/lists/*

ARG PIP_MIRROR=1
COPY services/python-decoder/requirements.txt /tmp/python-requirements.txt
RUN if [ -n "$PIP_MIRROR" ]; then \
      printf '[global]\ntimeout = 60\nindex-url = https://pypi.tuna.tsinghua.edu.cn/simple\nextra-index-url = https://mirrors.aliyun.com/pypi/simple/\n' > /etc/pip.conf; \
    fi \
  && python3 -m venv /opt/python-decoder \
  && /opt/python-decoder/bin/pip install --no-cache-dir --upgrade pip \
  && /opt/python-decoder/bin/pip install --no-cache-dir -r /tmp/python-requirements.txt \
  && rm -f /tmp/python-requirements.txt \
  && rm -f /etc/pip.conf

WORKDIR /app
COPY --from=builder /app /app

RUN groupadd --gid 10001 app \
  && useradd --uid 10001 --gid app --no-create-home --shell /usr/sbin/nologin app \
  && mkdir -p /mnt/workspace/python-decoder \
  && chown -R app:app /mnt/workspace

USER app

EXPOSE 7860

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||7860)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "apps/server/node_modules/tsx/dist/cli.mjs", "apps/server/src/index.ts"]
