# 03 — Business, Security & Validation Rules

## 1. Inventory & Transaction Rules

1. **Draft Purchases**: Creating or editing a draft purchase MUST NOT modify `stock_balances` or `stock_movements`.
2. **Purchase Receipt**: Receiving a purchase (`POST /purchases/:id/receive`) transitions status to `received` and atomically increases `stock_balances` and appends `purchase_received` rows to `stock_movements`. A purchase cannot be received twice.
3. **Draft Invoices**: Creating a draft sales invoice MUST NOT deduct stock.
4. **Invoice Finalization**: Finalizing an invoice (`POST /sales/invoices/:id/finalize` or `finalizeImmediately: true`) atomically:
   - Locks `invoice_number_sequences` row (`FOR UPDATE`) to issue a unique FY-aware invoice number.
   - Locks `stock_balances` rows (`FOR UPDATE`) and checks available stock against `organization_settings.allow_negative_stock`.
   - Appends `sales_dispatched` movements and updates `stock_balances`.
   - Snapshots customer details, item prices, tax breakdown, and `cost_price_snapshot` for gross profit estimation.
   - Records optional initial payment (full or partial) inside the same transaction.
5. **Immutable Financial History**: Finalized invoices are never deleted. Cancellation (`POST /sales/invoices/:id/cancel`) requires `sales:cancel`, records `cancellation_reason`, sets `balance_due = 0`, reverses stock via `sale_cancelled` movements, and writes an `audit_logs` record.
6. **Decimal Arithmetic**: All monetary and quantity calculations use `decimal.js` (`ROUND_HALF_UP`) in TypeScript and `NUMERIC` columns in PostgreSQL—never JavaScript IEEE-754 floating-point math.
7. **Inventory Valuation (Phase 1)**: Gross profit in reports is estimated using the product's `purchase_price` snapshotted onto `sales_invoice_items.cost_price_snapshot` at finalization time.
8. **Idempotency**: `POST /payments` and `POST /sales/invoices` support `idempotencyKey` (or `Idempotency-Key` header) backed by `idempotency_keys` to prevent duplicate submissions.

## 2. GST & Tax Rules

- GST is applied only when `organizations.gst_registered = true` and the item is not marked `is_tax_exempt`.
- Supply type is determined by comparing `organizations.state` with `place_of_supply` (from invoice input, customer state, or org state):
  - Same state -> **CGST (rate/2) + SGST (rate/2)**
  - Different state -> **IGST (full rate)**
- Supports both tax-exclusive and tax-inclusive unit pricing.
- GSTIN validation verifies the 15-character syntactic pattern only and does not represent official GSTN portal verification.

## 3. Security & Tenant Isolation Rules

- Every protected route requires a verified auth session (`401` otherwise).
- Every business route requires an active `organization_memberships` record (`403` otherwise).
- Supplying an unauthorized `X-Organization-Id` returns `403 Forbidden` immediately.
- Every endpoint enforces `requirePermission(...)` independently of frontend UI visibility.
- Image uploads enforce JPEG/PNG magic bytes, 5 MB limit, EXIF/metadata stripping, and random UUID filenames.
