# Eats Checkout Platform

TypeScript/Node checkout microservice with opinionated domain layers, advanced pricing (multi-currency, promotions, tax zones), inventory-aware ordering, Prometheus metrics, and OpenTelemetry tracing. Ships with seeded catalog data, admin APIs, and full contract/unit/integration coverage.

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

## Feature highlights
- **Idempotent checkout orchestration** with preview + commit flows and pessimistic locking.
- **Modular pricing engine** (shipping tiers, promotions, multi-currency conversion, geo-aware tax zones).
- **Inventory management** with reservation enforcement and SKU-level metrics.
- **Operational tooling**: Prometheus metrics at `/metrics`, structured logging, health endpoint with DB probe.
- **Admin APIs** to manage catalog, promotions, currency rates, and tax zones without redeploys.
- **Seed data** (sample catalog, tax zones, exchange rates) provisioned during migrations.
- **Test suite**: pricing unit specs + end-to-end checkout flow against in-memory Postgres.

## HTTP surface

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/health` | Liveness check with database status. |
| `GET` | `/metrics` | Prometheus metrics snapshot. |
| `POST` | `/checkout/preview` | Dry-run pricing preview (no side effects). |
| `POST` | `/checkout` | Execute checkout (requires `Idempotency-Key` header). |
| `GET` | `/orders/{orderId}` | Retrieve normalized order payload with line items. |
| `GET` | `/users/{userId}/orders` | List most recent orders for a user. |
| `PUT` | `/admin/catalog` | Upsert catalog SKUs (single object or array). |
| `PUT` | `/admin/promotions` | Upsert promotion rules. |
| `PUT` | `/admin/rates` | Upsert currency conversion rates (base currency defaults to `EUR`). |
| `PUT` | `/admin/taxes` | Upsert geo tax zones (`country`, optional `state`). |

## Example checkout

```bash
curl -X POST http://localhost:3000/checkout/preview \
	-H 'Content-Type: application/json' \
	-d '{
		"userId": "user-42",
		"items": [{"sku": "combo-meal", "qty": 2}],
		"currency": "USD",
		"shippingOption": "express",
		"shippingAddress": {"country": "US", "state": "CA"},
		"discountCode": "WELCOME10"
	}'

curl -X POST http://localhost:3000/checkout \
	-H 'Idempotency-Key: 7b1b5d2f-0a10-4a8b-91e1-ccda' \
	-H 'Content-Type: application/json' \
	-d '{
		"userId": "user-42",
		"items": [{"sku": "combo-meal", "qty": 2}],
		"currency": "USD",
		"shippingOption": "express",
		"shippingAddress": {"country": "US", "state": "CA"},
		"discountCode": "WELCOME10"
	}'
```

## Observability
- Metrics emitted via `prom-client` (`checkout_*` counters/histograms) and auto-collected Node runtime statistics.
- Structured logging powered by `pino` with pretty transport in development.
- OpenTelemetry auto-instrumentation remains opt-in via `OTEL_EXPORTER_OTLP_ENDPOINT`.

## Tests
```bash
npm test
```

Running tests exercises the pricing engine and end-to-end checkout workflow against an in-memory Postgres powered by `pg-mem`.