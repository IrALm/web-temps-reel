# KitchUp : un seul Dockerfile, deux images (cibles `backend` et `frontend`).
# Les dépendances sont installées une seule fois, puis le backend et le
# frontend se construisent en parallèle.

# ---------------------------------------------------------------- Dépendances
FROM node:22-alpine AS deps
WORKDIR /app
# OpenSSL : utilisé par Prisma (apk est rapide, l'image reste légère).
RUN apk add --no-cache openssl
COPY package.json package-lock.json ./
COPY backend/package.json ./backend/
COPY frontend/package.json ./frontend/
COPY shared/package.json ./shared/
COPY backend/scripts ./backend/scripts
RUN --mount=type=cache,target=/root/.npm \
    npm ci --no-audit --no-fund --loglevel=error
COPY shared ./shared
RUN npm run build --workspace=shared

# ---------------------------------------------------------------- Backend
FROM deps AS backend-build
COPY backend ./backend
RUN npx prisma generate --schema=backend/prisma/schema.prisma \
 && npm run build --workspace=backend

# Dépendances de production du backend seulement (ni le frontend, ni les
# outils de build et de test du monorepo). Le CLI Prisma, qui applique les
# migrations au démarrage, est présent comme dépendance pair de @prisma/client.
FROM node:22-alpine AS backend-deps
WORKDIR /app
RUN apk add --no-cache openssl
COPY package.json package-lock.json ./
COPY backend/package.json ./backend/
COPY frontend/package.json ./frontend/
COPY shared/package.json ./shared/
COPY backend/scripts ./backend/scripts
COPY backend/prisma/schema.prisma ./backend/prisma/schema.prisma
RUN --mount=type=cache,target=/root/.npm \
    npm ci --omit=dev --workspace=backend --no-audit --no-fund --loglevel=error \
 && npx prisma generate --schema=backend/prisma/schema.prisma \
 && rm -rf node_modules/typescript node_modules/@types \
 && mkdir -p backend/node_modules

FROM node:22-alpine AS backend
WORKDIR /app
RUN apk add --no-cache openssl
ENV NODE_ENV=production
COPY --from=backend-deps /app/package.json ./
COPY --from=backend-deps /app/node_modules ./node_modules
COPY --from=backend-deps /app/backend/node_modules ./backend/node_modules
COPY --from=deps /app/shared/package.json ./shared/
COPY --from=deps /app/shared/dist ./shared/dist
COPY backend/package.json ./backend/
COPY backend/prisma ./backend/prisma
COPY --from=backend-build /app/backend/dist ./backend/dist
EXPOSE 3000
# Migrations, données de démo (les deux idempotents), puis l'API.
CMD ["sh", "-c", "cd backend && npx prisma migrate deploy && node prisma/seed.js && node dist/main"]

# ---------------------------------------------------------------- Frontend
FROM deps AS frontend-build
COPY frontend ./frontend
RUN npm run build --workspace=frontend

FROM nginx:alpine AS frontend
COPY --from=frontend-build /app/frontend/dist/frontend/browser /usr/share/nginx/html
COPY frontend/nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
