# ビルドの範囲(context)は、リポジトリの根(compose.yaml の core.build を参照)。
# 段: gui-build(画面をビルド)→ core-only(コアだけ。開発用)→ app(コア+ビルドした画面。本番。最後の段)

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

# --- 本番: コア + ビルドした画面(GUI_DIR の既定は /app/gui-dist) ---
FROM core-only AS app
COPY --from=gui-build /work/gui/dist /app/gui-dist
