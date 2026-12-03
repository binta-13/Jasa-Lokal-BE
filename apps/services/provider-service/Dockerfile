FROM node:20-alpine
WORKDIR /app
COPY package.json tsconfig.json ./
COPY src ./src
COPY prisma ./prisma
RUN npm install --ignore-scripts
RUN npx prisma generate --schema prisma/schema.prisma
RUN npm run build
EXPOSE 4102
CMD ["npm", "start"]
