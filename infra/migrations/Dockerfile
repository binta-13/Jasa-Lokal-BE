FROM node:20-alpine

# Migration job only. It reuses the monorepo workspace to run `prisma migrate
# deploy` for every service that owns a schema, then exits. Application images
# never run migrations at startup.
RUN apk add --no-cache openssl && corepack enable
WORKDIR /repo
COPY . .
RUN corepack pnpm install --frozen-lockfile
CMD ["corepack", "pnpm", "db:deploy"]
