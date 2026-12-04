# 08 — REST API Reference (`/api/v1`)

All endpoints return `{ "success": true, "data": ... }` or `{ "success": false, "error": { "code", "message", "requestId", "details" } }`. Validation errors return HTTP `422`.

## Health & Readiness
- `GET /health` | `GET /health/ready` — Reports `backend`, `database`, `authProvider`, and `storageProvider` status (`200` when ready, `503` when degraded)

## Public Website & Partner Enquiries
- `GET /public/config` — Public contact details (only if configured in env) and transparent pricing mode (`custom_contact`)
- `POST /public/partner-inquiries` — Validated, sanitized, rate-limited & 24h-deduplicated partnership enquiry persistence

## Auth & Onboarding
- `GET /auth/config` — Public auth mode flags (`emailVerificationRequired`, `authProvider`)
- `POST /auth/register` | `POST /auth/login` (accepts normalized email OR `EMP-XXXX` Employee ID + optional `organizationName`) | `POST /auth/refresh` | `POST /auth/logout`
- `POST /auth/forgot-password` | `POST /auth/reset-password` | `POST /auth/resend-verification`
- `GET /auth/me` — Restore current user, memberships, active org, and permissions
- `POST /auth/change-initial-password` — Complete mandatory first-login/temp password change (`mustChangePassword`)
- `POST /auth/onboarding/complete` | `POST /auth/switch-organization`

## Organizations, Staff, Preferences & Data Import
- `GET /organizations/current` | `PUT /organizations/current` | `POST /organizations/current/logo`
- `PUT /organizations/settings` — Operational (`allowNegativeStock`, `blockExpiredSales`, `discountApprovalThreshold`, `valuationMethod`), GST tax, `employeeIdPrefix`, and invoice layout (`footerText`, `signatureLabel`, `showSignature`) settings (`settings:manage`)
- `GET /organizations/preferences` | `PUT /organizations/preferences` — Per-user theme (`light`/`dark`/`system`) and display preferences
- `GET /organizations/staff` | `POST /organizations/staff` (`passwordMode`: `auto` | `manual` | `invite`) | `PUT /organizations/staff/:membershipId` (`staff:manage`)
- `POST /organizations/staff/:membershipId/reset-password` — Owner-only employee credential reset with temporary password (`staff:manage` + Owner role)
- `GET /organizations/roles` | `PUT /organizations/roles/:roleId/permissions` (`staff:manage`)
- `POST /imports/preview` | `POST /imports/commit` — CSV validation preview & transactional bulk import (`products`, `customers`, `suppliers`, `opening_stock`) (`settings:manage`)

## Products, Variants, Warehouses, Batches, Transfers & Stock Counts
- `GET /products` | `POST /products` | `GET /products/:id` | `PUT /products/:id` | `DELETE /products/:id` | `POST /products/:id/image`
- `GET /products/lookup?code=...` — Barcode / SKU / Variant quick lookup for billing
- `POST /products/:id/generate-barcode` — Generate internal EAN-13 barcode
- `GET /products/:id/variants` | `POST /products/:id/variants` | `PUT /products/:id/variants/:variantId`
- `GET /categories` | `POST /categories` | `PUT /categories/:id` | `DELETE /categories/:id`
- `GET /units` | `POST /units` | `PUT /units/:id`
- `GET /warehouses` | `POST /warehouses` | `PUT /warehouses/:id` | `DELETE /warehouses/:id` | `GET /warehouses/:id/stock`
- `GET /inventory` | `GET /inventory/movements` | `POST /inventory/adjustments` | `GET /inventory/batches` | `POST /inventory/batches`
- `GET /transfers` | `POST /transfers` | `GET /transfers/:id` | `POST /transfers/:id/dispatch` | `POST /transfers/:id/receive` | `POST /transfers/:id/cancel`
- `GET /stock-counts` | `POST /stock-counts` | `GET /stock-counts/:id` | `PUT /stock-counts/:id/items` | `POST /stock-counts/:id/submit` | `POST /stock-counts/:id/approve` | `POST /stock-counts/:id/reject`

## Contacts, Price Lists & Ageing
- `GET /customers` | `POST /customers` | `GET /customers/:id` (includes ledger & credit notes) | `PUT /customers/:id` | `DELETE /customers/:id` | `GET /customers/ageing`
- `GET /suppliers` | `POST /suppliers` | `GET /suppliers/:id` (includes ledger & debit notes) | `PUT /suppliers/:id` | `DELETE /suppliers/:id` | `GET /suppliers/ageing`
- `GET /price-lists` | `POST /price-lists` | `GET /price-lists/:id` | `PUT /price-lists/:id`

## Quotations, Sales Orders, Invoices, Returns & Credit Notes
- `GET /quotations` | `POST /quotations` | `GET /quotations/:id` | `POST /quotations/:id/status` | `POST /quotations/:id/duplicate` | `POST /quotations/:id/convert-to-invoice` | `POST /quotations/:id/convert-to-order`
- `GET /sales-orders` | `POST /sales-orders` | `GET /sales-orders/:id` | `POST /sales-orders/:id/status` | `POST /sales-orders/:id/convert-to-invoice`
- `GET /sales/invoices` | `POST /sales/invoices` | `GET /sales/invoices/:id` | `POST /sales/invoices/:id/finalize` | `POST /sales/invoices/:id/cancel`
- `GET /sales-returns` | `POST /sales-returns` | `GET /sales-returns/:id`
- `GET /credit-notes` | `POST /credit-notes/:id/apply`

## Purchase Orders, GRNs, Bills, Returns & Debit Notes
- `GET /purchase-orders` | `POST /purchase-orders` | `GET /purchase-orders/:id` | `POST /purchase-orders/:id/status`
- `GET /goods-receipts` | `POST /goods-receipts` | `GET /goods-receipts/:id` | `POST /goods-receipts/:id/create-bill`
- `GET /purchases` | `POST /purchases` | `GET /purchases/:id` | `PUT /purchases/:id` | `POST /purchases/:id/receive`
- `GET /purchase-returns` | `POST /purchase-returns` | `GET /purchase-returns/:id`
- `GET /debit-notes` | `POST /debit-notes/:id/apply`

## Finance, Expenses, Approvals & Notifications
- `GET /payments` | `POST /payments` (supports `idempotencyKey` / `Idempotency-Key`)
- `GET /expenses/categories` | `POST /expenses/categories` | `GET /expenses/summary` | `GET /expenses` | `POST /expenses` | `POST /expenses/:id/approve` | `POST /expenses/:id/pay` | `POST /expenses/:id/cancel`
- `GET /approvals` | `POST /approvals/:id/approve` | `POST /approvals/:id/reject`
- `GET /notifications` | `POST /notifications/refresh` | `POST /notifications/:id/read` | `POST /notifications/mark-all-read`

## Dashboard & Reports
- `GET /dashboard/summary?preset=...` | `GET /dashboard/recent-activity` | `GET /dashboard/sales-chart` | `GET /dashboard/search?q=...`
- `GET /reports/sales` | `GET /reports/product-sales` | `GET /reports/customer-sales` | `GET /reports/purchases` | `GET /reports/stock` | `GET /reports/warehouse-stock` | `GET /reports/dead-stock` | `GET /reports/near-expiry` | `GET /reports/tax-summary` | `GET /reports/profit-loss` | `GET /reports/low-stock` | `GET /reports/products` | `GET /reports/customer-outstanding` | `GET /reports/supplier-outstanding` | `GET /reports/payments` | `GET /reports/stock-movements`
