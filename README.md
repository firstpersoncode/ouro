# Ouro

Autonomous Project Delivery Organization. Controller API, background worker, and Next.js dashboard.

## Running the application

```bash
npm install
npm test
npm run build
node dist/src/cli.js setup --environment local
set -a; source .ouro-local/config/compose.env; set +a
docker compose -f infrastructure/compose/docker-compose.yaml --profile local-db --profile app up -d --build
```

Dashboard: `http://127.0.0.1:26925`
Health: `http://127.0.0.1:26925/health`

The dashboard is served by Next.js and proxies `/api/*` to the Node backend. Backend CORS/CSRF are controlled by `OURO_DASHBOARD_ORIGIN` and `OURO_CSRF_TOKEN` (or `CSRF_TOKEN`).
