# 05 — Design System & UI Standards

## 1. Semantic Theme & Color Tokens (`frontend/src/styles/tokens.css`)
LedgerFlow supports user-selectable **Light**, **Dark**, and **System** theme modes persisted per user in `user_preferences.theme` (and cached in `localStorage` with a pre-paint bootstrap script in `frontend/index.html` to eliminate flash-of-wrong-theme).

### Light Mode Tokens
- **Primary Brand**: `#183B56` (hover `#122D42`, tint `#EDF2F7`, on-brand `#FFFFFF`)
- **Surfaces**: Canvas `#F5F7FA`, Card/Surface `#FFFFFF`, Subtle `#F1F3F5`
- **Typography**: Primary Text `#18212B`, Secondary Text `#52606D`, Muted `#7B8794`
- **Borders**: `#E2E8F0` (default), `#CBD5E1` (input controls)

### Dark Mode Tokens (`html.dark`)
- **Primary Brand**: `#3B82A6` / `#8FB5CF` accent, readable slate-navy contrast
- **Surfaces**: Canvas `#0F1720`, Card/Surface `#16212B`, Subtle `#1E2B38`
- **Typography**: Primary Text `#F1F5F9`, Secondary Text `#CBD5E1`, Muted `#94A3B8`
- **Borders**: `#263545` (default), `#33475C` (input controls)

### Semantic Status & Print Guarantees
- **Semantic Status**: Theme-calibrated `Success`, `Warning`, and `Error` bg/text/border variables.
- **Print Override (`@media print`)**: Automatically enforces crisp black-on-white invoice styling regardless of active screen dark mode.

## 2. Strict Visual Rules
- Calm, flat enterprise operational clarity: zero gradients, glassmorphism, floating decorative blobs, rainbow palettes, or emoji UI icons.
- Consistent `Inter` sans-serif typeface (`tabular-nums` for ledger/currency alignment) and `lucide-react` SVG icons (`strokeWidth={1.75}`).
- Standard control height `38px`, table/compact controls `32px–36px`, crisp `1px` borders, restrained shadows (`--shadow-card`).

## 3. Shared Component Primitives (`frontend/src/components/ui/`)
- `Button`, `Input`, `Select`, `Textarea`, `Card`, `StatCard`, `StatusBadge`, `Badge`, `PageHeader`, `Modal`, `DataTable`, `ErrorBoundary`, and `ToastProvider`.
