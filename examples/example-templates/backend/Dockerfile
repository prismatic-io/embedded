# The Acme API. docker-compose.yml at the example-templates root builds and
# runs it behind the proxy; settings come from ../.env (env_file).

FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build

FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production \
    PORT=4000 \
    DATABASE_PATH=/data/acme.db
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
# SQLite lives on a volume at /data.
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 4000
CMD ["node", "--disable-warning=ExperimentalWarning", "dist/server.js"]
