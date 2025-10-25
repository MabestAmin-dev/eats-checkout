# Eats-style Checkout (starter)

TypeScript/Node microservice with idempotent checkout, PostgreSQL persistence, OpenTelemetry tracing, and Pact contract tests.

## Run (dev)
```bash
npm install
npm run dev
```

## Test
```bash
npm test
```

## Docker (with Postgres)
```bash
docker compose up --build
```

Environment:
- `DATABASE_URL=postgres://postgres:postgres@localhost:5432/checkout`
- `OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318` (optional)