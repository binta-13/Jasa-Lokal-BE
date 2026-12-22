FROM node:20-alpine
RUN apk add --no-cache openssl
RUN corepack enable
WORKDIR /repo
COPY . .
RUN corepack pnpm install --frozen-lockfile
RUN corepack pnpm build:shared
ENV NOTIFICATION_DATABASE_URL=postgresql://build:build@localhost:5432/jasakita_notification
RUN corepack pnpm --filter @jasakita/notification-service db:generate
RUN corepack pnpm --filter @jasakita/notification-service build
WORKDIR /repo/apps/services/notification-service
EXPOSE 4107
CMD ["node", "dist/index.js"]
