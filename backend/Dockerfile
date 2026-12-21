# Papillon Xule API image.
# Build:  docker build -t papillon-api ./backend   (from the repo root)
# Run:    see the environment variables in the README ("Hosting the API").

# Stage 1: install everything, compile TypeScript to dist/.
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json nest-cli.json ./
COPY src ./src
RUN npm run build

# Stage 2: production dependencies and the compiled code only.
FROM node:22-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
# Receipts and other uploads are written here. Mount a persistent volume on it in production.
RUN mkdir -p /app/storage && chown -R node:node /app/storage
ENV UPLOAD_DIR=/app/storage
USER node
EXPOSE 3000
CMD ["node", "dist/main.js"]
