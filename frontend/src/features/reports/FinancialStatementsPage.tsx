import { useQuery } from '@tanstack/react-query';
import { BarChart3, DollarSign, Printer, Receipt, TrendingUp } from 'lucide-react';
import { useState } from 'react';
import { Button } from '../../components/ui/Button';
import { Card, PageHeader, StatCard } from '../../components/ui/Card';
import { Input } from '../../components/ui/Input';
import { useAuth } from '../../providers/AuthProvider';
import { apiClient } from '../../services/apiClient';
import { formatCurrency, todayIso } from '../../utils/format';

interface StatementsResponse {
  dateRange: { fromDate: string; toDate: string };
  trialBalance: {
    rows: Array<{ code: string; name: string; group: string; debit: string; credit: string }>;
    totalDebit: string;
    totalCredit: string;
  };
  profitAndLoss: {
    revenue: string;
    cogs: string;
    grossProfit: string;
    operatingExpenses: string;
    netProfit: string;
  };
  balanceSheet: {
    assets: Array<{ label: string; amount: string }>;
    totalAssets: string;
    liabilities: Array<{ label: string; amount: string }>;
    totalLiabilities: string;
    equity: Array<{ label: string; amount: string }>;
    totalEquity: string;
    totalLiabilitiesAndEquity: string;
  };
}

export function FinancialStatementsPage() {
  const { activeOrg } = useAuth();
  const currency = activeOrg?.currency || 'INR';

  const [tab, setTab] = useState<'tb' | 'pl' | 'bs'>('tb');
  const [fromDate, setFromDate] = useState(`${todayIso().slice(0, 4)}-04-01`);
  const [toDate, setToDate] = useState(todayIso());

  const q = useQuery({
    queryKey: ['financial-statements', fromDate, toDate, activeOrg?.organizationId],
    queryFn: () =>
      apiClient.get<StatementsResponse>(
        `/books/financial-statements?fromDate=${fromDate}&toDate=${toDate}`,
      ),
  });

  const data = q.data;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Financial Statements"
        subtitle="Live Trial Balance, Profit & Loss, and Balance Sheet computed from recorded transactions"
        actions={
          <div className="flex flex-wrap items-end gap-2 no-print">
            <div className="w-40">
              <Input label="From" type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
            </div>
            <div className="w-40">
              <Input label="As Of / To" type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} />
            </div>
            <Button variant="secondary" onClick={() => window.print()}>
              <Printer className="h-4 w-4" />
              Print / PDF
            </Button>
          </div>
        }
      />

      <div className="flex flex-wrap gap-2 border-b border-line pb-2 no-print">
        {(
          [
            { id: 'tb', label: 'Trial Balance' },
            { id: 'pl', label: 'Profit & Loss' },
            { id: 'bs', label: 'Balance Sheet' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-4 py-2 rounded-md text-sm font-medium ${
              tab === t.id ? 'bg-brand text-white' : 'bg-surface border border-line text-ink'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {data && tab === 'tb' && (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-surface-subtle border-b border-line text-left">
              <tr>
                <th className="px-4 py-3 font-medium">Code</th>
                <th className="px-4 py-3 font-medium">Account Ledger</th>
                <th className="px-4 py-3 font-medium">Group</th>
                <th className="px-4 py-3 font-medium text-right">Debit</th>
                <th className="px-4 py-3 font-medium text-right">Credit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {data.trialBalance.rows.map((r, i) => (
                <tr key={`${r.code}-${i}`}>
                  <td className="px-4 py-2.5 font-mono text-xs">{r.code}</td>
                  <td className="px-4 py-2.5 font-medium">{r.name}</td>
                  <td className="px-4 py-2.5 uppercase text-xs text-ink-secondary">{r.group}</td>
                  <td className="px-4 py-2.5 text-right">{Number(r.debit) > 0 ? formatCurrency(r.debit, currency) : '—'}</td>
                  <td className="px-4 py-2.5 text-right">{Number(r.credit) > 0 ? formatCurrency(r.credit, currency) : '—'}</td>
                </tr>
              ))}
              <tr className="bg-surface-subtle font-bold">
                <td colSpan={3} className="px-4 py-3">TOTAL TRIAL BALANCE</td>
                <td className="px-4 py-3 text-right">{formatCurrency(data.trialBalance.totalDebit, currency)}</td>
                <td className="px-4 py-3 text-right">{formatCurrency(data.trialBalance.totalCredit, currency)}</td>
              </tr>
            </tbody>
          </table>
        </Card>
      )}

      {data && tab === 'pl' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <StatCard label="Revenue (Excl. Tax)" value={formatCurrency(data.profitAndLoss.revenue, currency)} icon={TrendingUp} />
            <StatCard label="Cost of Goods Sold" value={formatCurrency(data.profitAndLoss.cogs, currency)} icon={BarChart3} />
            <StatCard label="Operating Expenses" value={formatCurrency(data.profitAndLoss.operatingExpenses, currency)} icon={Receipt} />
            <StatCard label="Net Profit / (Loss)" value={formatCurrency(data.profitAndLoss.netProfit, currency)} icon={DollarSign} />
          </div>
          <Card className="p-5 space-y-3 max-w-2xl">
            <div className="flex justify-between py-1.5 border-b border-line text-sm">
              <span>Sales Revenue (Net of Tax)</span>
              <span className="font-semibold">{formatCurrency(data.profitAndLoss.revenue, currency)}</span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-line text-sm">
              <span>Less: Cost of Goods Sold (COGS)</span>
              <span>-{formatCurrency(data.profitAndLoss.cogs, currency)}</span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-line text-sm font-semibold">
              <span>Gross Profit</span>
              <span>{formatCurrency(data.profitAndLoss.grossProfit, currency)}</span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-line text-sm">
              <span>Less: Operating &amp; Admin Expenses</span>
              <span>-{formatCurrency(data.profitAndLoss.operatingExpenses, currency)}</span>
            </div>
            <div className="flex justify-between pt-2 text-base font-bold text-brand">
              <span>Net Profit / (Loss)</span>
              <span>{formatCurrency(data.profitAndLoss.netProfit, currency)}</span>
            </div>
          </Card>
        </div>
      )}

      {data && tab === 'bs' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <Card className="p-5 space-y-3">
            <h3 className="font-semibold text-base border-b border-line pb-2">Assets</h3>
            {data.balanceSheet.assets.map((a) => (
              <div key={a.label} className="flex justify-between text-sm py-1 border-b border-line/50">
                <span>{a.label}</span>
                <span className="font-medium">{formatCurrency(a.amount, currency)}</span>
              </div>
            ))}
            <div className="flex justify-between pt-2 font-bold text-base">
              <span>Total Assets</span>
              <span>{formatCurrency(data.balanceSheet.totalAssets, currency)}</span>
            </div>
          </Card>

          <Card className="p-5 space-y-3">
            <h3 className="font-semibold text-base border-b border-line pb-2">Liabilities &amp; Equity</h3>
            {data.balanceSheet.liabilities.map((l) => (
              <div key={l.label} className="flex justify-between text-sm py-1 border-b border-line/50">
                <span>{l.label}</span>
                <span className="font-medium">{formatCurrency(l.amount, currency)}</span>
              </div>
            ))}
            {data.balanceSheet.equity.map((eq) => (
              <div key={eq.label} className="flex justify-between text-sm py-1 border-b border-line/50">
                <span>{eq.label}</span>
                <span className="font-medium">{formatCurrency(eq.amount, currency)}</span>
              </div>
            ))}
            <div className="flex justify-between pt-2 font-bold text-base">
              <span>Total Liabilities &amp; Equity</span>
              <span>{formatCurrency(data.balanceSheet.totalLiabilitiesAndEquity, currency)}</span>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
