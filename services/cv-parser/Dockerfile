# Dedicated parser image. Deploy as a private-only Railway service; never pass application credentials.
FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY scripts/cv-parser-service.ts ./scripts/cv-parser-service.ts
COPY src/lib/cv/extract-text.ts ./src/lib/cv/extract-text.ts
USER node
ENV NODE_ENV=production CV_PARSER_HOST=0.0.0.0 CV_PARSER_PORT=8081
EXPOSE 8081
CMD ["node", "--import", "tsx", "scripts/cv-parser-service.ts"]
