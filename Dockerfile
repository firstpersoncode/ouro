FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY tsconfig.json tsconfig.app.json ./
COPY src ./src
COPY dashboard ./dashboard
COPY vite.config.ts ./
RUN npm run build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package*.json ./
RUN npm ci --omit=dev
COPY --from=build /app/dist ./dist
COPY infrastructure ./infrastructure
ENV HOST=0.0.0.0 PORT=3000
CMD ["node", "dist/src/app/api.js"]
