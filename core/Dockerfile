# ビルドの範囲(context)は、リポジトリの根(compose.yaml の core.build を参照)。
# 段: gui-build(画面をビルド)→ core-only(コアだけ。開発用)→ app(コア+ビルドした画面。本番。**最後の段に置くこと**。compose の core は target を指定せず、最後の段をビルドする。tts は、その手前に置く)

# --- 画面のビルド。pnpm と node_modules は、この段だけにあり、本番の箱には入らない ---
FROM node:24-slim AS gui-build
# pnpm は corepack で入れる(版は gui/package.json の packageManager が決める)
RUN corepack enable
WORKDIR /work/gui
COPY gui/package.json gui/pnpm-lock.yaml gui/pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY gui/ ./
# 型の検査(tsc)が、コアの型を読むので、コアのソースも置く
COPY core/src /work/core/src
# 試験が落ちる画面は、本番の箱にしない(試験は node --test だけで動く。依存は増えない)
RUN pnpm test && pnpm run build

# --- コアだけ。Node 24 は TypeScript を直接実行できる(変換の道具は要らない) ---
FROM node:24-slim AS core-only
WORKDIR /app
COPY core/package.json ./
COPY core/src ./src
COPY core/dev ./dev
COPY core/config ./config
USER node
CMD ["node", "src/main.ts"]

# --- 声の箱: irodori-cpu(Irodori-TTS を CPU だけで動かす単体バイナリ)+ 入口(tts-server.ts) ---
# 版とチェックサムで固定する(更新するときは、両方を書き換える。SHA256SUMS は、同じ配布元のリリースにある)。
# x86-64 / glibc 2.34 以上のみ。node:24-slim は glibc 2.36。AVX-512 の無い CPU でも動くが、数倍遅い。
FROM node:24-slim AS tts
ARG IRODORI_CPU_VERSION=0.1.7
ARG IRODORI_CPU_SHA256=edf5b7e482b5418febef9d350380153f8a1b48ac2f6c01405d2634bde5868169
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates \
    && rm -rf /var/lib/apt/lists/*
RUN curl -fsSL -o /tmp/irodori-cpu.tgz "https://github.com/nyosegawa/irodori-cpu/releases/download/v${IRODORI_CPU_VERSION}/irodori-cpu-${IRODORI_CPU_VERSION}-linux-x64.tar.gz" \
    && echo "${IRODORI_CPU_SHA256}  /tmp/irodori-cpu.tgz" | sha256sum -c - \
    && mkdir -p /opt/irodori-cpu && tar -xzf /tmp/irodori-cpu.tgz -C /opt/irodori-cpu --strip-components=1 && ln -s /opt/irodori-cpu/irodori-cpu /usr/local/bin/irodori-cpu && rm /tmp/irodori-cpu.tgz
WORKDIR /app
COPY core/package.json ./
COPY core/src/tts-server.ts core/src/tts-worker.ts core/src/http-util.ts ./src/
# モデルは初回に取得して、この HOME の下に置かれる(volume にして、作り直しても取り直さない)
ENV HOME=/home/node
USER node
CMD ["node", "src/tts-server.ts"]

# --- 本番: コア + ビルドした画面(GUI_DIR の既定は /app/gui-dist) ---
FROM core-only AS app
COPY --from=gui-build /work/gui/dist /app/gui-dist
