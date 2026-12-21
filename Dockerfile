FROM node:24.24.0-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev
FROM node:24.24.0-bookworm-slim
WORKDIR /app
COPY --from=build --chown=node:node /app /app
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=4s CMD node -e "fetch('http://localhost:3000/api/status').then(r=>r.json()).then(x=>process.exit(x.ageMs<9000?0:1))"
CMD ["sh","-c","npm run migrate && exec node src/server.ts"]
