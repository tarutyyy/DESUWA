# Node 24 は TypeScript を直接実行できる(変換の道具は要らない)。
FROM node:24-slim
WORKDIR /app
COPY package.json ./
COPY src ./src
COPY dev ./dev
COPY config ./config
USER node
CMD ["node", "src/main.ts"]
