FROM node:22-bookworm-slim

RUN apt-get update \
    && apt-get install --yes --no-install-recommends postgresql-client rclone ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev

COPY . .

RUN mkdir -p backups \
    && chown -R node:node /app

USER node

EXPOSE 3000

CMD ["npm", "start"]
