# syntax=docker/dockerfile:1
#
# Single-image deployment for hongguo-web:
#   Node BFF (serves apps/web/dist + /api/*) spawns the Python decoder over stdio.
#   The decoder never listens on a port, so only 8787 is exposed.
#
# Build:  docker build --build-arg APT_MIRROR=1 --build-arg PIP_MIRROR=1 -t hongguo-web:latest .
# Run:    docker run --rm -p 8787:8787 -v hongguo-data:/data hongguo-web:latest
#
# 国内加速：设置 APT_MIRROR=1 / PIP_MIRROR=1 开关，分别使用阿里云 debian 源、清华+阿里 PyPI 源。

ARG NODE_IMAGE=node:24-bookworm-slim

# ---------- builder: install workspace deps and compile every package ----------
FROM ${NODE_IMAGE} AS builder

WORKDIR /app

# pnpm is pinned to the version in package.json (`packageManager`) so the
# lockfile is read with the same settings as local development.
RUN npm install -g pnpm@12.15.0

# Copy only the manifests first to keep the dependency layer cacheable.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/server/package.json apps/server/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/core/package.json packages/core/package.json
COPY packages/schema/package.json packages/schema/package.json
COPY packages/client/package.json packages/client/package.json
COPY packages/signing/package.json packages/signing/package.json

RUN pnpm install --frozen-lockfile

# Full source, then the standard monorepo build
# (packages -> server typecheck -> web vite build).
COPY . .
RUN pnpm run build

# ---------- runtime: Node + Python 3.11, non-root, writable /data only ----------
FROM ${NODE_IMAGE} AS runtime

ENV NODE_ENV=production \
    PORT=8787 \
    HOST=0.0.0.0 \
    CACHE_DB=/data/cache.sqlite \
    PYTHON_DECODER_CACHE_DIR=/data/python-decoder \
    PYTHON_BIN=/opt/python-decoder/bin/python \
    PYTHONDONTWRITEBYTECODE=1

# 国内加速：在构建时通过 APT_MIRROR arg 控制是否使用阿里云 debian 镜像。
#   docker build --build-arg APT_MIRROR=1 -t hongguo-web:latest .
#   不传 APT_MIRROR 则保持官方源（保持默认不变）。
ARG APT_MIRROR=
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

# 国内加速：通过 PIP_MIRROR arg 控制是否使用 pip 国内镜像。
ARG PIP_MIRROR=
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

# Workspace deps (including tsx, which runs the BFF) and build output.
COPY --from=builder /app /app

# Unprivileged user; `/data` is the only writable location and is meant to be a volume.
RUN groupadd --gid 10001 app \
  && useradd --uid 10001 --gid app --no-create-home --shell /usr/sbin/nologin app \
  && mkdir -p /data \
  && chown -R app:app /data

USER app

EXPOSE 8787

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8787)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# The server runs through tsx, so start from the workspace entry directly
# instead of the launcher script (which is Windows/dev oriented).
CMD ["node", "apps/server/node_modules/tsx/dist/cli.mjs", "apps/server/src/index.ts"]
