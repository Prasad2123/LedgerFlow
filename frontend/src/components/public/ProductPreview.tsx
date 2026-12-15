import { LedgerFlowLogo } from '../ui/Logo';

export function ProductPreview() {
  return (
    <div className="bg-surface border border-line-strong rounded-md overflow-hidden text-left">
      {/* Architectural Header Strip */}
      <div className="px-4 py-2.5 bg-surface-subtle border-b border-line flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <LedgerFlowLogo size="sm" />
          <div className="min-w-0">
            <p className="text-xs font-semibold text-ink truncate">LedgerFlow Workspace</p>
            <p className="text-[11px] font-mono text-ink-secondary truncate">
              Multi-Warehouse View | Hardware Shop
            </p>
          </div>
        </div>
        <span className="inline-flex items-center text-[11px] font-mono uppercase tracking-wider px-2 py-0.5 border border-status-successBorder bg-status-successBg text-status-successText shrink-0">
          Live Stock Sync
        </span>
      </div>

      {/* KPI Strip */}
      <div className="p-4 sm:p-5 space-y-4">
        <div className="grid grid-cols-3 border border-line divide-x divide-line bg-surface-bg">
          <div className="p-3">
            <p className="text-[11px] font-mono uppercase tracking-wider text-ink-secondary mb-1">
              Active Catalog
            </p>
            <p className="text-base sm:text-lg font-semibold text-ink">248 SKUs</p>
            <p className="text-[11px] text-ink-muted truncate">Barcodes &amp; batches</p>
          </div>

          <div className="p-3">
            <p className="text-[11px] font-mono uppercase tracking-wider text-ink-secondary mb-1">
              Warehouses
            </p>
            <p className="text-base sm:text-lg font-semibold text-ink">Main + Store</p>
            <p className="text-[11px] text-ink-muted truncate">Transfer tracking</p>
          </div>

          <div className="p-3">
            <p className="text-[11px] font-mono uppercase tracking-wider text-ink-secondary mb-1">
              Team Access
            </p>
            <p className="text-base sm:text-lg font-semibold text-ink">EMP-0002</p>
            <p className="text-[11px] text-ink-muted truncate">Role-scoped access</p>
          </div>
        </div>

        {/* Split Operations Feed & Tax Snapshot */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
          <div className="sm:col-span-7 border border-line overflow-hidden">
            <div className="px-3 py-2 bg-surface-subtle border-b border-line flex items-center justify-between text-[11px] font-semibold text-ink">
              <span>Stock &amp; Billing Movements</span>
              <span className="text-ink-muted font-mono uppercase text-[10px]">Connected</span>
            </div>
            <div className="divide-y divide-line text-xs">
              <div className="px-3 py-2.5 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-medium text-ink truncate">INV-2026-0142 Finalized</p>
                  <p className="text-[11px] text-ink-secondary truncate">
                    Stock deducted from Main Warehouse
                  </p>
                </div>
                <span className="text-[11px] text-status-successText font-medium shrink-0">
                  Paid
                </span>
              </div>
              <div className="px-3 py-2.5 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-medium text-ink truncate">GRN Received (PO-008)</p>
                  <p className="text-[11px] text-ink-secondary truncate">
                    Weighted average cost recalculated
                  </p>
                </div>
                <span className="text-[11px] font-mono font-semibold text-ink shrink-0">+24 PCS</span>
              </div>
              <div className="px-3 py-2.5 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-medium text-ink truncate">Stock Transfer #TRF-12</p>
                  <p className="text-[11px] text-ink-secondary truncate">
                    Main Warehouse to Store Branch
                  </p>
                </div>
                <span className="text-[11px] text-brand font-medium shrink-0">Received</span>
              </div>
            </div>
          </div>

          <div className="sm:col-span-5 border border-line p-3 bg-surface-bg flex flex-col justify-between space-y-3">
            <div>
              <div className="flex items-center justify-between text-xs font-semibold text-ink pb-2 mb-2 border-b border-line">
                <span>Tax &amp; Role Guard</span>
              </div>
              <div className="space-y-1.5 text-[11px]">
                <div className="flex justify-between text-ink-secondary">
                  <span>CGST (9%)</span>
                  <span className="font-medium text-ink">₹1,620.00</span>
                </div>
                <div className="flex justify-between text-ink-secondary">
                  <span>SGST (9%)</span>
                  <span className="font-medium text-ink">₹1,620.00</span>
                </div>
                <div className="pt-1.5 border-t border-line flex justify-between font-semibold text-ink">
                  <span>Invoice Total</span>
                  <span>₹21,240.00</span>
                </div>
              </div>
            </div>

            <div className="pt-2 border-t border-line text-[11px] text-ink-secondary leading-snug">
              Staff access shared inventory with cost &amp; owner profit protected server-side.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
