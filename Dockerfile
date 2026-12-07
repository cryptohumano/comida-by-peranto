FROM node:22-bookworm-slim
WORKDIR /app
ARG APP_COMMIT=""
ENV APP_COMMIT=$APP_COMMIT
COPY package.json package-lock.json ./
COPY vendor/peranto-sdk/ vendor/peranto-sdk/
RUN npm ci --include=dev
COPY . .
RUN npm run build:web && chmod +x scripts/*.sh
ENV NODE_ENV=production
EXPOSE 8787
CMD ["./scripts/start.sh"]
