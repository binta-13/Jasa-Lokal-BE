FROM node:20-alpine
RUN apk add --no-cache openssl
RUN corepack enable
WORKDIR /repo
COPY . .
RUN corepack pnpm install --frozen-lockfile
RUN corepack pnpm build:shared
ENV AUTH_DATABASE_URL=postgresql://build:build@localhost:5432/jasakita_auth
RUN corepack pnpm --filter @jasakita/auth-service db:generate
RUN corepack pnpm --filter @jasakita/auth-service build
WORKDIR /repo/apps/services/auth-service
EXPOSE 4101
CMD ["node", "dist/index.js"]
