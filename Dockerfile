FROM node:22-slim

ENV NODE_ENV=production

WORKDIR /app

# Prisma v6 membutuhkan OpenSSL di image Debian slim
RUN apt-get update && \
    apt-get install -y --no-install-recommends openssl ca-certificates && \
    rm -rf /var/lib/apt/lists/*

COPY package*.json ./
COPY prisma ./prisma

RUN npm ci --omit=dev && \
    npx prisma generate

COPY src ./src

EXPOSE 3000

CMD ["npm", "start"]
