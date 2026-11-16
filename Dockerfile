ARG GIT_SHA=unknown
ARG VERSION=0.1.0

FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
COPY src/dashboard/package*.json ./src/dashboard/
RUN npm ci
COPY tsconfig.json tsconfig.app.json ./
COPY src ./src
COPY src/dashboard ./src/dashboard
COPY drizzle ./drizzle
RUN npm run build

FROM node:22-alpine
ARG GIT_SHA=unknown
ARG VERSION=0.1.0
LABEL org.opencontainers.image.revision="${GIT_SHA}" \
      org.opencontainers.image.version="${VERSION}" \
      org.opencontainers.image.title="ouro" \
      org.opencontainers.image.description="Ouro control plane application and worker"
WORKDIR /app
ENV NODE_ENV=production
ENV OURO_API_URL=http://127.0.0.1:3001
ENV OURO_DASHBOARD_ORIGIN=http://127.0.0.1:26925
ENV DASHBOARD_ORIGIN=http://127.0.0.1:26925
COPY package*.json ./
COPY src/dashboard/package*.json ./src/dashboard/
RUN npm ci --omit=dev
COPY --from=build /app/dist ./dist
COPY --from=build /app/src/dashboard ./src/dashboard
COPY --from=build /app/drizzle ./drizzle
COPY infrastructure ./infrastructure
ENV HOST=0.0.0.0 PORT=3000
CMD ["sh", "-c", "if [ -z \"$CSRF_TOKEN\" ]; then export CSRF_TOKEN=$(node -e \"console.log(require('crypto').randomBytes(32).toString('hex'))\"); fi; export OURO_CSRF_TOKEN=$CSRF_TOKEN; sleep 6; export PORT=3001; export HOST=127.0.0.1; node dist/src/app/api.js >/tmp/api.log 2>&1 & sleep 2; export PORT=3000; export HOST=0.0.0.0; cd /app/src/dashboard && /app/node_modules/.bin/next start -p 3000 -H 0.0.0.0"]
