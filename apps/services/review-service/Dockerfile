FROM node:20-alpine
RUN apk add --no-cache openssl
RUN corepack enable
WORKDIR /repo
COPY . .
RUN corepack pnpm install --frozen-lockfile
RUN corepack pnpm build:shared
ENV REVIEW_DATABASE_URL=postgresql://build:build@localhost:5432/jasakita_review
RUN corepack pnpm --filter @jasakita/review-service db:generate
RUN corepack pnpm --filter @jasakita/review-service build
WORKDIR /repo/apps/services/review-service
EXPOSE 4108
CMD ["node", "dist/index.js"]
