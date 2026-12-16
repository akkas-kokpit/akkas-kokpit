FROM node:22-bookworm-slim

WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl \
    && rm -rf /var/lib/apt/lists/*

COPY package*.json ./
# İndirme önbelleği imajda kalmasın (~120 MB)
RUN npm ci && npm cache clean --force

COPY . .

# Sadece build için sahte adres; gerçek adres compose'dan gelir
ENV DATABASE_URL=postgresql://build:build@database:5432/build
RUN npx prisma generate
RUN npm run build

ENV NODE_ENV=production
ENV PORT=4001
EXPOSE 4001

CMD ["sh", "-c", "npx prisma migrate deploy && npm start"]