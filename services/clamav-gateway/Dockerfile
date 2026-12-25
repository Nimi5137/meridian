FROM node:22-bookworm-slim

ENV NODE_ENV=production
ENV PORT=8080
WORKDIR /app

COPY --chown=node:node server.mjs ./server.mjs

USER node
EXPOSE 8080

CMD ["node", "server.mjs"]
