FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
COPY vendor/peranto-sdk/ vendor/peranto-sdk/
RUN npm ci --include=dev
COPY . .
RUN npm run build:web && chmod +x scripts/railway-start.sh
ENV NODE_ENV=production
EXPOSE 8787
CMD ["./scripts/railway-start.sh"]
