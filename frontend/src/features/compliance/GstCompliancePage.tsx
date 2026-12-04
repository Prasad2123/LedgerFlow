import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { IndianRupee, Receipt, TrendingUp, Upload } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, PageHeader, StatCard } from '../../components/ui/Card';
import { Input } from '../../components/ui/Input';
import { Textarea } from '../../components/ui/Textarea';
import { useAuth } from '../../providers/AuthProvider';
import { useToast } from '../../providers/ToastProvider';
import { apiClient, ApiClientError } from '../../services/apiClient';
import { formatCurrency, formatDate, todayIso } from '../../utils/format';

export function GstCompliancePage() {
  const { activeOrg } = useAuth();
  const { showToast } = useToast();
  const qc = useQueryClient();
  const currency = activeOrg?.currency || 'INR';

  const [tab, setTab] = useState<'overview' | '2a' | '2b' | 'itc'>('overview');
  const [period, setPeriod] = useState(todayIso().slice(0, 7));
  const [itcReturnType, setItcReturnType] = useState<'2A' | '2B'>('2B');
  const [rawImport, setRawImport] = useState(
    'supplierGstin,supplierName,invoiceNumber,invoiceDate,taxableAmount,totalTax,invoiceTotal\n29ABCDE1234F1Z5,Sample Supplier,INV-101,' +
      todayIso() +
      ',10000,1800,11800',
  );

  const overviewQ = useQuery({
    queryKey: ['gst-overview', period, activeOrg?.organizationId],
    queryFn: () =>
      apiClient.get<{
        filingPeriod: string;
        outputTax: { taxableSales: string; cgst: string; sgst: string; igst: string; totalOutputTax: string };
        inputTaxCredit: { taxablePurchases: string; totalItc: string };
        netGstPayable: string;
      }>(`/compliance/gst-overview?month=${period}`),
  });

  const portalType = tab === '2a' ? '2A' : tab === '2b' ? '2B' : itcReturnType;
  const portalQ = useQuery({
    queryKey: ['gstr-portal', portalType, period, activeOrg?.organizationId],
    queryFn: () =>
      apiClient.get<{
        portalRecords: Array<{
          id: string;
          supplierGstin: string;
          supplierName: string | null;
          invoiceNumber: string;
          invoiceDate: string;
          taxableAmount: string;
          totalTax: string;
          invoiceTotal: string;
          matchStatus: string;
        }>;
        missingInPortal: Array<{
          id: string;
          supplierGstin: string;
          supplierName: string;
          invoiceNumber: string;
          invoiceDate: string;
          totalTax: string;
          invoiceTotal: string;
          matchStatus: 'missing_in_portal';
        }>;
      }>(`/compliance/gstr-portal?returnType=${portalType}&period=${period}`),
    enabled: tab !== 'overview',
  });

  const importMutation = useMutation({
    mutationFn: () => {
      let records: Array<Record<string, unknown>> = [];
      const trimmed = rawImport.trim();
      if (trimmed.startsWith('[')) {
        records = JSON.parse(trimmed) as Array<Record<string, unknown>>;
      } else {
        const lines = trimmed.split(/\r?\n/).filter(Boolean);
        const headers = lines[0].split(',').map((h) => h.trim());
        records = lines.slice(1).map((line) => {
          const cols = line.split(',').map((c) => c.trim());
          const obj: Record<string, unknown> = {};
          headers.forEach((h, i) => {
            obj[h] = cols[i] ?? '';
          });
          return obj;
        });
      }
      return apiClient.post<{ importedCount: number }>('/compliance/gstr-portal/import', {
        returnType: tab === '2a' ? '2A' : '2B',
        filingPeriod: period,
        records: records.map((r) => ({
          supplierGstin: String(r.supplierGstin || ''),
          supplierName: r.supplierName ? String(r.supplierName) : undefined,
          invoiceNumber: String(r.invoiceNumber || ''),
          invoiceDate: String(r.invoiceDate || todayIso()),
          taxableAmount: Number(r.taxableAmount || 0),
          totalTax: Number(r.totalTax || 0),
          invoiceTotal: Number(r.invoiceTotal || 0),
        })),
      });
    },
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['gstr-portal'] });
      showToast('success', `Imported ${res.importedCount} GSTR-${tab.toUpperCase()} rows`);
    },
    onError: (e) => showToast('error', 'Import failed', e instanceof ApiClientError ? e.message : 'Invalid CSV or JSON format'),
  });

  const renderMatchBadge = (status: string) => {
    if (status === 'matched') return <Badge variant="success">Matched</Badge>;
    if (status === 'mismatch') return <Badge variant="warning">Mismatch</Badge>;
    if (status === 'missing_in_portal') return <Badge variant="danger">Missing in Portal</Badge>;
    return <Badge variant="neutral">Missing in Books</Badge>;
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="GST Compliance"
        subtitle="Monthly Output GST vs Input Tax Credit, GSTR-2A/2B Portal Views, and ITC Reconciliation"
        actions={
          <div className="w-44">
            <Input label="Filing Period" type="month" value={period} onChange={(e) => setPeriod(e.target.value)} />
          </div>
        }
      />

      <div className="flex flex-wrap gap-2 border-b border-line pb-2">
        {(
          [
            { id: 'overview', label: 'GST Overview' },
            { id: '2a', label: 'GSTR-2A View' },
            { id: '2b', label: 'GSTR-2B View' },
            { id: 'itc', label: 'ITC Match' },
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

      {tab === 'overview' && overviewQ.data && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <StatCard
              label="Monthly Output Tax (Sales)"
              value={formatCurrency(overviewQ.data.outputTax.totalOutputTax, currency)}
              subtext={`Taxable Sales: ${formatCurrency(overviewQ.data.outputTax.taxableSales, currency)}`}
              icon={TrendingUp}
            />
            <StatCard
              label="Input Tax Credit (Purchases)"
              value={formatCurrency(overviewQ.data.inputTaxCredit.totalItc, currency)}
              subtext={`Taxable Purchases: ${formatCurrency(overviewQ.data.inputTaxCredit.taxablePurchases, currency)}`}
              icon={Receipt}
            />
            <StatCard
              label="Net GST Payable / (Credit)"
              value={formatCurrency(overviewQ.data.netGstPayable, currency)}
              subtext={`CGST ${formatCurrency(overviewQ.data.outputTax.cgst, currency)} · SGST ${formatCurrency(overviewQ.data.outputTax.sgst, currency)} · IGST ${formatCurrency(overviewQ.data.outputTax.igst, currency)}`}
              icon={IndianRupee}
            />
          </div>
        </div>
      )}

      {(tab === '2a' || tab === '2b') && (
        <div className="space-y-4">
          <Card className="p-4 space-y-3">
            <h3 className="text-sm font-semibold text-ink">
              Import GSTR-{tab.toUpperCase()} Portal Data (CSV or JSON)
            </h3>
            <Textarea value={rawImport} onChange={(e) => setRawImport(e.target.value)} rows={4} />
            <div className="flex justify-end">
              <Button isLoading={importMutation.isPending} onClick={() => importMutation.mutate()}>
                <Upload className="h-4 w-4" />
                Upload &amp; Reconcile GSTR-{tab.toUpperCase()}
              </Button>
            </div>
          </Card>

          <Card className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-surface-subtle border-b border-line text-left">
                <tr>
                  <th className="px-4 py-3 font-medium">Supplier GSTIN</th>
                  <th className="px-4 py-3 font-medium">Supplier</th>
                  <th className="px-4 py-3 font-medium">Invoice #</th>
                  <th className="px-4 py-3 font-medium">Date</th>
                  <th className="px-4 py-3 font-medium text-right">Taxable</th>
                  <th className="px-4 py-3 font-medium text-right">ITC Tax</th>
                  <th className="px-4 py-3 font-medium">Match Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {(portalQ.data?.portalRecords ?? []).map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-3 font-mono text-xs">{r.supplierGstin}</td>
                    <td className="px-4 py-3">{r.supplierName || '—'}</td>
                    <td className="px-4 py-3 font-medium">{r.invoiceNumber}</td>
                    <td className="px-4 py-3">{formatDate(r.invoiceDate)}</td>
                    <td className="px-4 py-3 text-right">{formatCurrency(r.taxableAmount, currency)}</td>
                    <td className="px-4 py-3 text-right font-semibold">{formatCurrency(r.totalTax, currency)}</td>
                    <td className="px-4 py-3">{renderMatchBadge(r.matchStatus)}</td>
                  </tr>
                ))}
                {(portalQ.data?.portalRecords ?? []).length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-ink-secondary">
                      No GSTR-{tab.toUpperCase()} records imported for {period}.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </Card>
        </div>
      )}

      {tab === 'itc' && (
        <div className="space-y-4">
          <div className="flex items-center gap-3">
            <span className="text-sm text-ink-secondary">Compare Purchase Bills against:</span>
            {(['2A', '2B'] as const).map((rt) => (
              <button
                key={rt}
                type="button"
                onClick={() => setItcReturnType(rt)}
                className={`px-3 py-1.5 rounded border text-xs font-semibold ${
                  itcReturnType === rt ? 'bg-brand text-white border-brand' : 'bg-surface border-line text-ink'
                }`}
              >
                GSTR-{rt}
              </button>
            ))}
          </div>

          <Card className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-surface-subtle border-b border-line text-left">
                <tr>
                  <th className="px-4 py-3 font-medium">Source</th>
                  <th className="px-4 py-3 font-medium">Supplier / GSTIN</th>
                  <th className="px-4 py-3 font-medium">Invoice #</th>
                  <th className="px-4 py-3 font-medium">Date</th>
                  <th className="px-4 py-3 font-medium text-right">Tax Amount</th>
                  <th className="px-4 py-3 font-medium text-right">Invoice Total</th>
                  <th className="px-4 py-3 font-medium">ITC Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {(portalQ.data?.portalRecords ?? []).map((r) => (
                  <tr key={`p-${r.id}`}>
                    <td className="px-4 py-3 text-xs font-semibold">Portal ({itcReturnType})</td>
                    <td className="px-4 py-3">
                      <div>{r.supplierName || 'Portal Supplier'}</div>
                      <div className="font-mono text-xs text-ink-secondary">{r.supplierGstin}</div>
                    </td>
                    <td className="px-4 py-3 font-medium">{r.invoiceNumber}</td>
                    <td className="px-4 py-3">{formatDate(r.invoiceDate)}</td>
                    <td className="px-4 py-3 text-right">{formatCurrency(r.totalTax, currency)}</td>
                    <td className="px-4 py-3 text-right">{formatCurrency(r.invoiceTotal, currency)}</td>
                    <td className="px-4 py-3">{renderMatchBadge(r.matchStatus)}</td>
                  </tr>
                ))}
                {(portalQ.data?.missingInPortal ?? []).map((b) => (
                  <tr key={`b-${b.id}`}>
                    <td className="px-4 py-3 text-xs font-semibold">Books (Purchase)</td>
                    <td className="px-4 py-3">
                      <div>{b.supplierName}</div>
                      <div className="font-mono text-xs text-ink-secondary">{b.supplierGstin}</div>
                    </td>
                    <td className="px-4 py-3 font-medium">{b.invoiceNumber}</td>
                    <td className="px-4 py-3">{formatDate(b.invoiceDate)}</td>
                    <td className="px-4 py-3 text-right">{formatCurrency(b.totalTax, currency)}</td>
                    <td className="px-4 py-3 text-right">{formatCurrency(b.invoiceTotal, currency)}</td>
                    <td className="px-4 py-3">{renderMatchBadge(b.matchStatus)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </div>
      )}
    </div>
  );
}
