import { CheckCircle2, FileText, Layers, Package, ShieldCheck, Users, Warehouse } from 'lucide-react';
import { LedgerFlowLogo } from '../ui/Logo';

export function ProductPreview() {
  return (
    <div className="bg-surface border border-line-strong rounded-xl shadow-modal overflow-hidden text-left">
      {/* Application Top Chrome */}
      <div className="px-4 py-3 bg-surface-subtle border-b border-line flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <LedgerFlowLogo size="sm" />
          <div className="min-w-0">
            <p className="text-xs font-semibold text-ink truncate">LedgerFlow Workspace</p>
            <p className="text-[10px] text-ink-secondary truncate">
              Illustrative Multi-Warehouse Preview
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded bg-status-successBg text-status-successText border border-status-successBorder shrink-0">
          <span className="h-2 w-2 rounded-full bg-status-successText animate-pulse" aria-hidden="true" />
          Live Stock Sync
        </span>
      </div>

      {/* KPI Row */}
      <div className="p-4 sm:p-5 space-y-4">
        <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
          <div className="p-3 rounded-lg border border-line bg-surface-bg">
            <div className="flex items-center justify-between text-ink-secondary mb-1">
              <span className="text-[11px] font-medium">Active Catalog</span>
              <Package className="h-3.5 w-3.5 text-brand" strokeWidth={1.75} />
            </div>
            <p className="text-base sm:text-lg font-semibold text-ink">248 SKUs</p>
            <p className="text-[10px] text-ink-muted truncate">Barcodes &amp; batches</p>
          </div>

          <div className="p-3 rounded-lg border border-line bg-surface-bg">
            <div className="flex items-center justify-between text-ink-secondary mb-1">
              <span className="text-[11px] font-medium">Warehouses</span>
              <Warehouse className="h-3.5 w-3.5 text-brand" strokeWidth={1.75} />
            </div>
            <p className="text-base sm:text-lg font-semibold text-ink">Main + Store</p>
            <p className="text-[10px] text-ink-muted truncate">Transfer tracking</p>
          </div>

          <div className="p-3 rounded-lg border border-line bg-surface-bg">
            <div className="flex items-center justify-between text-ink-secondary mb-1">
              <span className="text-[11px] font-medium">Team Access</span>
              <Users className="h-3.5 w-3.5 text-brand" strokeWidth={1.75} />
            </div>
            <p className="text-base sm:text-lg font-semibold text-ink">EMP-0002</p>
            <p className="text-[10px] text-ink-muted truncate">Role-scoped permissions</p>
          </div>
        </div>

        {/* Split Operations Feed & Tax Snapshot */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
          <div className="sm:col-span-7 border border-line rounded-lg overflow-hidden">
            <div className="px-3 py-2 bg-surface-subtle border-b border-line flex items-center justify-between text-[11px] font-semibold text-ink">
              <span className="inline-flex items-center gap-1.5">
                <Layers className="h-3.5 w-3.5 text-brand" strokeWidth={1.75} />
                Stock &amp; Billing Movements
              </span>
              <span className="text-ink-muted font-normal">Connected</span>
            </div>
            <div className="divide-y divide-line text-xs">
              <div className="px-3 py-2.5 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-medium text-ink truncate">INV-2026-0142 Finalized</p>
                  <p className="text-[11px] text-ink-secondary truncate">
                    Stock deducted from Main Warehouse
                  </p>
                </div>
                <span className="inline-flex items-center gap-1 text-[11px] text-status-successText font-medium shrink-0">
                  <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} />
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
                <span className="text-[11px] font-semibold text-ink shrink-0">+24 PCS</span>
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

          <div className="sm:col-span-5 border border-line rounded-lg p-3 bg-surface-bg flex flex-col justify-between space-y-3">
            <div>
              <div className="flex items-center justify-between text-xs font-semibold text-ink mb-2">
                <span className="inline-flex items-center gap-1.5">
                  <FileText className="h-3.5 w-3.5 text-brand" strokeWidth={1.75} />
                  Tax &amp; Role Guard
                </span>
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

            <div className="p-2 rounded bg-brand-light border border-line flex items-start gap-2">
              <ShieldCheck className="h-3.5 w-3.5 text-brand shrink-0 mt-0.5" strokeWidth={1.75} />
              <p className="text-[10px] text-ink leading-snug">
                Staff access shared inventory with cost &amp; owner profit protected server-side.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
