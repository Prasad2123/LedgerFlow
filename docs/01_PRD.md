# 01 — Product Requirements Document (PRD)

## 1. Product Vision

LedgerFlow is a multi-tenant Inventory Management and Billing SaaS platform designed for small and medium businesses (retail stores, wholesalers, general trade) with an architecture engineered to scale toward enterprise operations.

## 2. Primary Actors

- **Business Owner**: Full control over business profile, settings, staff, inventory, purchases, billing, payments, and reports.
- **Business Admin**: Manages business configuration and staff memberships/roles.
- **Manager**: Oversees daily operations across products, stock adjustments, purchases, billing, and reports.
- **Accountant**: Manages financial records, purchases, customer/supplier ledgers, payments, and reports.
- **Cashier**: Creates sales invoices, selects customers, and records customer payments.
- **Stock Manager**: Manages products, categories, units, purchases, and inventory adjustments.

## 3. Core Functional Scope (Phase 1)

1. **Authentication & Business Onboarding**: Register, verify email, login, forgot/reset password, session restoration, business setup (owner, address, GSTIN status, INR/Asia/Kolkata defaults).
2. **Multi-Tenancy**: Users can belong to and switch between multiple organizations; data across businesses is strictly isolated.
3. **Products & Inventory**: Product CRUD, SKU uniqueness per org, categories, default & custom units, atomic stock ledger (`stock_movements` + `stock_balances`), manual adjustments, low stock indicators.
4. **Contacts**: Customer and supplier CRUD with transaction history and computed outstanding balances.
5. **Purchases**: Draft purchases (no stock impact), receiving goods (atomic stock increase), partial/full supplier payments.
6. **Sales & Billing**: Fast billing screen with SKU/barcode lookup, CGST/SGST vs IGST calculation, inclusive/exclusive tax, discounts, sequential FY invoice numbering, full/partial/credit payments, print-ready invoices, and audited cancellations with stock reversal.
7. **Live Dashboard & Reports**: Real-time database KPIs, trend charts, and 9 reports (Sales, Purchases, Stock, Low Stock, Products, Customer Outstanding, Supplier Outstanding, Payments, Stock Movements) with CSV export.

## 4. Acceptance Criteria

All 28 Phase 1 acceptance criteria from Master Prompt 01 apply, with full backend persistence and automated verification.
