# Build stage
FROM node:24-slim AS builder
WORKDIR /app

COPY client/package*.json ./client/
RUN npm --prefix client ci

COPY server/package*.json ./server/
RUN npm --prefix server ci

COPY client ./client
COPY server ./server

RUN npm --prefix client run build
RUN npm --prefix server run build

# Production stage
FROM node:24-slim
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3001
ENV DEV_MODE=false

COPY server/package*.json ./server/
RUN npm --prefix server ci --omit=dev

COPY --from=builder /app/server/dist ./server/dist
COPY --from=builder /app/server/uploads/seed ./server/uploads/seed
COPY --from=builder /app/server/uploads/covers ./server/uploads/covers
COPY --from=builder /app/client/dist ./client/dist

EXPOSE 3001
WORKDIR /app/server
CMD ["node", "dist/index.js"]
