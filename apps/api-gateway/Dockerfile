FROM node:20-alpine
RUN corepack enable
WORKDIR /repo
COPY . .
RUN corepack pnpm install --frozen-lockfile
RUN corepack pnpm build:shared
RUN corepack pnpm --filter @jasakita/api-gateway build
WORKDIR /repo/apps/api-gateway
EXPOSE 4000
CMD ["node", "dist/index.js"]
