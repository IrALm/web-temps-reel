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
 && npm run build --workspace=backend \
 && cd /app && for d in node_modules backend/node_modules; do \
      rm -rf $d/@angular $d/@angular-devkit $d/three $d/@dimforge $d/jsdom \
             $d/typescript $d/@types $d/@rolldown $d/rolldown $d/vite $d/vitest \
             $d/@vitest $d/oxlint $d/@oxlint $d/prettier $d/@babel \
             $d/@nestjs/cli $d/@nestjs/schematics $d/@nestjs/testing \
             $d/lightningcss $d/lightningcss-* $d/cssstyle $d/css-tree $d/mdn-data \
             $d/tough-cookie $d/tldts $d/tldts-core $d/istanbul-lib-* $d/istanbul-reports; \
    done \
 && rm -rf frontend backend/src shared/src

FROM node:22-alpine AS backend
WORKDIR /app
RUN apk add --no-cache openssl
ENV NODE_ENV=production
COPY --from=backend-build /app /app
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
