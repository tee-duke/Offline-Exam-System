FROM node:20-bookworm-slim AS deps
RUN corepack enable && corepack prepare pnpm@10.26.0 --activate
WORKDIR /build
COPY offline-exam-backend/package.json offline-exam-backend/pnpm-lock.yaml ./backend/
COPY offline-exam-frontend/package.json offline-exam-frontend/pnpm-lock.yaml ./frontend/
RUN cd backend && pnpm install --frozen-lockfile
RUN cd frontend && pnpm install --frozen-lockfile
FROM deps AS build
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
COPY offline-exam-backend ./backend
COPY offline-exam-frontend ./frontend
RUN cd frontend && pnpm typecheck && pnpm exec vite build
RUN cp -r frontend/dist backend/public && cd backend && pnpm prisma:generate && pnpm build
FROM node:20-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
RUN corepack enable && corepack prepare pnpm@10.26.0 --activate
COPY --from=build /build/backend/dist ./dist
COPY --from=build /build/backend/public ./public
COPY --from=build /build/backend/prisma ./prisma
COPY --from=build /build/backend/scripts ./scripts
COPY --from=build /build/backend/node_modules ./node_modules
COPY --from=build /build/backend/package.json ./package.json
EXPOSE 5000
CMD ["sh","-c","pnpm migrate && pnpm seed && node dist/main.js"]
