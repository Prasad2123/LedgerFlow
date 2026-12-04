import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BellRing, Merge, PenTool, RotateCcw, Save } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, PageHeader } from '../../components/ui/Card';
import { Input } from '../../components/ui/Input';
import { Select } from '../../components/ui/Select';
import { Textarea } from '../../components/ui/Textarea';
import { useAuth } from '../../providers/AuthProvider';
import { useToast } from '../../providers/ToastProvider';
import { apiClient, ApiClientError } from '../../services/apiClient';
import { formatCurrency, formatDate } from '../../utils/format';

// ---------------------------------------------------------------------------
// 1. DOCUMENT DESIGNER
// ---------------------------------------------------------------------------

export function DocumentDesignerPage() {
  const { activeOrg } = useAuth();
  const { showToast } = useToast();
  const qc = useQueryClient();

  const orgQ = useQuery({
    queryKey: ['org-doc-designer', activeOrg?.organizationId],
    queryFn: () =>
      apiClient.get<{
        invoiceSettings: {
          printTemplate?: string;
          paperSize?: string;
          visibleFields?: Record<string, boolean>;
        };
      }>('/organizations/current'),
  });

  const [printTemplate, setPrintTemplate] = useState<'classic' | 'compact' | 'modern' | 'detailed'>('classic');
  const [paperSize, setPaperSize] = useState<'A4' | 'A5' | 'thermal_80mm'>('A4');
  const [fields, setFields] = useState<Record<string, boolean>>({
    hsn: true,
    discount: true,
    batch: true,
    upiQr: true,
    bankDetails: true,
  });

  useEffect(() => {
    const s = orgQ.data?.invoiceSettings;
    if (s) {
      if (s.printTemplate) setPrintTemplate(s.printTemplate as typeof printTemplate);
      if (s.paperSize) setPaperSize(s.paperSize as typeof paperSize);
      if (s.visibleFields) setFields((p) => ({ ...p, ...s.visibleFields }));
    }
  }, [orgQ.data]);

  const saveMutation = useMutation({
    mutationFn: () =>
      apiClient.put('/organizations/settings', {
        printTemplate,
        paperSize,
        visibleFields: fields,
        showBankDetails: Boolean(fields.bankDetails),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['org-doc-designer'] });
      qc.invalidateQueries({ queryKey: ['org-current'] });
      showToast('success', 'Document Designer layout saved');
    },
    onError: (e) => showToast('error', 'Failed', e instanceof ApiClientError ? e.message : undefined),
  });

  return (
    <div className="space-y-5 max-w-4xl">
      <PageHeader
        title="Document Designer"
        subtitle="Configure default print layout, paper size, and visible fields across generated bills and receipts"
      />
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <Card className="p-5 space-y-4">
          <Select label="Print Template" value={printTemplate} onChange={(e) => setPrintTemplate(e.target.value as typeof printTemplate)}>
            <option value="classic">Classic Enterprise</option>
            <option value="compact">Compact Grid</option>
            <option value="modern">Modern Header Accent</option>
            <option value="detailed">Detailed GST Tax Breakdown</option>
          </Select>

          <Select label="Paper Size" value={paperSize} onChange={(e) => setPaperSize(e.target.value as typeof paperSize)}>
            <option value="A4">A4 Standard Sheet</option>
            <option value="A5">A5 Half Sheet</option>
            <option value="thermal_80mm">Thermal 80mm POS Receipt</option>
          </Select>

          <div className="space-y-2 pt-1">
            <p className="text-xs font-semibold uppercase text-ink-secondary">Visible Invoice Columns &amp; Blocks</p>
            {(
              [
                ['hsn', 'Show HSN / SAC Column'],
                ['discount', 'Show Discount Column'],
                ['batch', 'Show Batch / Expiry Details'],
                ['upiQr', 'Show Payment UPI QR Block'],
                ['bankDetails', 'Show Business Bank Details'],
              ] as const
            ).map(([k, label]) => (
              <label key={k} className="flex items-center gap-2 text-sm text-ink cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(fields[k])}
                  onChange={(e) => setFields((prev) => ({ ...prev, [k]: e.target.checked }))}
                />
                <span>{label}</span>
              </label>
            ))}
          </div>

          <Button onClick={() => saveMutation.mutate()} isLoading={saveMutation.isPending}>
            <Save className="h-4 w-4" />
            Save Print Layout
          </Button>
        </Card>

        <Card className="p-5 space-y-3 bg-surface-subtle">
          <div className="text-xs font-semibold uppercase text-ink-secondary">
            Live Layout Preview ({paperSize} · {printTemplate})
          </div>
          <div
            className={`bg-surface border border-line rounded p-4 text-xs space-y-3 mx-auto ${
              paperSize === 'thermal_80mm' ? 'max-w-[260px]' : paperSize === 'A5' ? 'max-w-xs' : 'w-full'
            }`}
          >
            <div className={`border-b border-line pb-2 ${printTemplate === 'modern' ? 'bg-surface-subtle -m-4 p-4 mb-2 rounded-t' : ''}`}>
              <div className="font-bold text-sm text-ink">{activeOrg?.organizationName || 'LedgerFlow Business'}</div>
              <div className="text-ink-secondary">Tax Invoice · INV/26-27/0001</div>
            </div>
            <div className="flex justify-between text-ink-secondary border-b border-line pb-1.5">
              <span>Item {fields.hsn ? '(HSN)' : ''}</span>
              <span>{fields.discount ? 'Disc · ' : ''}Total</span>
            </div>
            <div className="flex justify-between text-ink">
              <span>Sample SKU {fields.batch ? '· B-04' : ''}</span>
              <span className="font-semibold">₹1,180.00</span>
            </div>
            {fields.bankDetails && (
              <div className="text-[11px] text-ink-secondary border-t border-line pt-2">
                Bank: Current Account · IFSC
              </div>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 2. AUTHORIZED SIGNATORY (DRAW + UPLOAD)
// ---------------------------------------------------------------------------

export function AuthorizedSignatoryPage() {
  const { activeOrg } = useAuth();
  const { showToast } = useToast();
  const qc = useQueryClient();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawingRef = useRef(false);

  const orgQ = useQuery({
    queryKey: ['org-signatory', activeOrg?.organizationId],
    queryFn: () =>
      apiClient.get<{
        invoiceSettings: {
          signatureLabel?: string | null;
          showSignature?: boolean;
          signatureImageUrl?: string | null;
          stampImageUrl?: string | null;
        };
      }>('/organizations/current'),
  });

  const [signatureLabel, setSignatureLabel] = useState('Authorized Signatory');
  const [showSignature, setShowSignature] = useState(true);
  const [sigUrl, setSigUrl] = useState<string | null>(null);
  const [stampUrl, setStampUrl] = useState<string | null>(null);

  useEffect(() => {
    const s = orgQ.data?.invoiceSettings;
    if (s) {
      if (s.signatureLabel) setSignatureLabel(s.signatureLabel);
      if (s.showSignature !== undefined) setShowSignature(s.showSignature);
      if (s.signatureImageUrl !== undefined) setSigUrl(s.signatureImageUrl ?? null);
      if (s.stampImageUrl !== undefined) setStampUrl(s.stampImageUrl ?? null);
    }
  }, [orgQ.data]);

  const handleFile = (file: File | null, target: 'sig' | 'stamp') => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        if (target === 'sig') setSigUrl(reader.result);
        else setStampUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const startDraw = (x: number, y: number) => {
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    drawingRef.current = true;
    ctx.beginPath();
    ctx.moveTo(x, y);
  };

  const moveDraw = (x: number, y: number) => {
    if (!drawingRef.current) return;
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#183B56';
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const endDraw = () => {
    if (!drawingRef.current || !canvasRef.current) return;
    drawingRef.current = false;
    setSigUrl(canvasRef.current.toDataURL('image/png'));
  };

  const saveMutation = useMutation({
    mutationFn: () =>
      apiClient.put('/organizations/settings', {
        signatureLabel,
        showSignature,
        signatureImageUrl: sigUrl,
        stampImageUrl: stampUrl,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['org-signatory'] });
      showToast('success', 'Authorized signatory saved');
    },
    onError: (e) => showToast('error', 'Failed', e instanceof ApiClientError ? e.message : undefined),
  });

  return (
    <div className="space-y-5 max-w-3xl">
      <PageHeader
        title="Authorized Signatory"
        subtitle="Draw or upload a signature and company stamp to auto-place on generated PDFs"
      />
      <Card className="p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input label="Signatory Caption" value={signatureLabel} onChange={(e) => setSignatureLabel(e.target.value)} />
          <label className="flex items-center gap-2 text-sm text-ink pt-6 cursor-pointer">
            <input type="checkbox" checked={showSignature} onChange={(e) => setShowSignature(e.target.checked)} />
            <span>Auto-place signature on all PDFs</span>
          </label>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-ink flex items-center gap-1.5">
              <PenTool className="h-3.5 w-3.5" /> Draw Signature Pad
            </span>
            <button
              type="button"
              onClick={() => {
                const c = canvasRef.current;
                c?.getContext('2d')?.clearRect(0, 0, c.width, c.height);
                setSigUrl(null);
              }}
              className="text-xs text-red-600 hover:underline"
            >
              Clear Signature
            </button>
          </div>
          <canvas
            ref={canvasRef}
            width={440}
            height={140}
            onMouseDown={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              startDraw(e.clientX - r.left, e.clientY - r.top);
            }}
            onMouseMove={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              moveDraw(e.clientX - r.left, e.clientY - r.top);
            }}
            onMouseUp={endDraw}
            onMouseLeave={endDraw}
            className="border border-line-strong rounded-md bg-white cursor-crosshair max-w-full"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
          <div>
            <label className="block text-xs font-medium text-ink mb-1">Or Upload Signature Image</label>
            <input type="file" accept="image/*" onChange={(e) => handleFile(e.target.files?.[0] ?? null, 'sig')} className="text-xs" />
            {sigUrl && <img src={sigUrl} alt="Signature preview" className="h-14 mt-2 border border-line rounded p-1 bg-white" />}
          </div>
          <div>
            <label className="block text-xs font-medium text-ink mb-1">Upload Company Stamp (Optional)</label>
            <input type="file" accept="image/*" onChange={(e) => handleFile(e.target.files?.[0] ?? null, 'stamp')} className="text-xs" />
            {stampUrl && <img src={stampUrl} alt="Stamp preview" className="h-14 mt-2 border border-line rounded p-1 bg-white" />}
          </div>
        </div>

        <div className="flex justify-end">
          <Button onClick={() => saveMutation.mutate()} isLoading={saveMutation.isPending}>
            Save Signatory Settings
          </Button>
        </div>
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 3. NUMBERING & SERIES
// ---------------------------------------------------------------------------

const SERIES_ROWS = [
  { key: 'tax_invoice', label: 'Tax Invoices', defaultPrefix: 'INV' },
  { key: 'pos_bill', label: 'Counter POS Bills', defaultPrefix: 'POS' },
  { key: 'proforma', label: 'Proforma Bills', defaultPrefix: 'PF' },
  { key: 'dispatch_challan', label: 'Dispatch Challans', defaultPrefix: 'DC' },
  { key: 'export_tax', label: 'Export Invoices', defaultPrefix: 'EXP' },
  { key: 'sales_adjustment', label: 'Sales Adjustments', defaultPrefix: 'ADJ' },
];

export function NumberingSeriesPage() {
  const { activeOrg } = useAuth();
  const { showToast } = useToast();
  const qc = useQueryClient();

  const orgQ = useQuery({
    queryKey: ['org-series', activeOrg?.organizationId],
    queryFn: () =>
      apiClient.get<{
        invoiceSettings: {
          invoicePrefix: string;
          purchasePrefix: string;
          seriesConfig?: Record<string, { prefix?: string; fyReset?: boolean }>;
        };
      }>('/organizations/current'),
  });

  const [series, setSeries] = useState<Record<string, { prefix: string; fyReset: boolean }>>({});
  const [purchasePrefix, setPurchasePrefix] = useState('PUR');

  useEffect(() => {
    const s = orgQ.data?.invoiceSettings;
    if (s) {
      setPurchasePrefix(s.purchasePrefix || 'PUR');
      const init: Record<string, { prefix: string; fyReset: boolean }> = {};
      for (const row of SERIES_ROWS) {
        const cfg = s.seriesConfig?.[row.key];
        init[row.key] = {
          prefix: cfg?.prefix || (row.key === 'tax_invoice' ? s.invoicePrefix : row.defaultPrefix),
          fyReset: cfg?.fyReset ?? true,
        };
      }
      setSeries(init);
    }
  }, [orgQ.data]);

  const saveMutation = useMutation({
    mutationFn: () =>
      apiClient.put('/organizations/settings', {
        invoicePrefix: series.tax_invoice?.prefix || 'INV',
        purchasePrefix,
        seriesConfig: series,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['org-series'] });
      showToast('success', 'Document numbering series updated');
    },
    onError: (e) => showToast('error', 'Failed', e instanceof ApiClientError ? e.message : undefined),
  });

  return (
    <div className="space-y-5 max-w-3xl">
      <PageHeader
        title="Numbering & Series"
        subtitle="Customize prefixes per document type and control financial-year sequence resets"
      />
      <Card className="p-5 space-y-4">
        {SERIES_ROWS.map((row) => (
          <div key={row.key} className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center border-b border-line pb-3">
            <div className="font-medium text-sm text-ink">{row.label}</div>
            <Input
              value={series[row.key]?.prefix ?? row.defaultPrefix}
              onChange={(e) =>
                setSeries((p) => ({
                  ...p,
                  [row.key]: { prefix: e.target.value.toUpperCase(), fyReset: p[row.key]?.fyReset ?? true },
                }))
              }
            />
            <label className="flex items-center gap-2 text-xs text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={series[row.key]?.fyReset ?? true}
                onChange={(e) =>
                  setSeries((p) => ({
                    ...p,
                    [row.key]: { prefix: p[row.key]?.prefix ?? row.defaultPrefix, fyReset: e.target.checked },
                  }))
                }
              />
              <span>Reset annually on FY start</span>
            </label>
          </div>
        ))}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
          <div className="font-medium text-sm text-ink">Purchase Bills</div>
          <Input value={purchasePrefix} onChange={(e) => setPurchasePrefix(e.target.value.toUpperCase())} />
          <span className="text-xs text-ink-secondary">FY reset enabled</span>
        </div>
        <div className="flex justify-end pt-2">
          <Button onClick={() => saveMutation.mutate()} isLoading={saveMutation.isPending}>
            Save Series Rules
          </Button>
        </div>
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 4. MODULE PREFERENCES
// ---------------------------------------------------------------------------

export function ModulePreferencesPage() {
  const { activeOrg } = useAuth();
  const { showToast } = useToast();
  const qc = useQueryClient();

  const orgQ = useQuery({
    queryKey: ['org-mod-prefs', activeOrg?.organizationId],
    queryFn: () =>
      apiClient.get<{
        organization: { businessType: string };
        settings: {
          allowNegativeStock: boolean;
          taxInclusivePricing: boolean;
          blockExpiredSales?: boolean;
          modulePreferences?: Record<string, unknown>;
        };
        invoiceSettings: { defaultPaymentTerms: string | null };
      }>('/organizations/current'),
  });

  const [businessType, setBusinessType] = useState('retail');
  const [taxInclusive, setTaxInclusive] = useState(false);
  const [allowNeg, setAllowNeg] = useState(false);
  const [blockExp, setBlockExp] = useState(true);
  const [paymentTerms, setPaymentTerms] = useState('Due on Receipt');
  const [trackBatches, setTrackBatches] = useState(true);

  useEffect(() => {
    if (orgQ.data) {
      setBusinessType(orgQ.data.organization.businessType);
      setTaxInclusive(orgQ.data.settings.taxInclusivePricing);
      setAllowNeg(orgQ.data.settings.allowNegativeStock);
      setBlockExp(orgQ.data.settings.blockExpiredSales ?? true);
      setPaymentTerms(orgQ.data.invoiceSettings.defaultPaymentTerms || 'Due on Receipt');
      setTrackBatches(Boolean((orgQ.data.settings.modulePreferences?.trackBatches as boolean | undefined) ?? true));
    }
  }, [orgQ.data]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      await apiClient.put('/organizations/current', { businessType });
      await apiClient.put('/organizations/settings', {
        allowNegativeStock: allowNeg,
        taxInclusivePricing: taxInclusive,
        blockExpiredSales: blockExp,
        defaultPaymentTerms: paymentTerms,
        modulePreferences: { trackBatches },
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['org-mod-prefs'] });
      showToast('success', 'Module preferences updated');
    },
    onError: (e) => showToast('error', 'Failed', e instanceof ApiClientError ? e.message : undefined),
  });

  return (
    <div className="space-y-5 max-w-3xl">
      <PageHeader
        title="Module Preferences"
        subtitle="Industry type, default GST mode, payment terms, negative stock behavior & batch controls"
      />
      <Card className="p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Select label="Business Industry Vertical" value={businessType} onChange={(e) => setBusinessType(e.target.value)}>
            <option value="retail">Retail Store</option>
            <option value="wholesale">Wholesale Business</option>
            <option value="distributor">Distributor</option>
            <option value="manufacturing">Manufacturing</option>
            <option value="hardware">Hardware &amp; Sanitary</option>
            <option value="electronics">Electronics &amp; Mobile</option>
            <option value="garments">Garments &amp; Textiles</option>
          </Select>
          <Input label="Default Payment Terms" value={paymentTerms} onChange={(e) => setPaymentTerms(e.target.value)} />
        </div>
        <div className="space-y-2.5 pt-2">
          <label className="flex items-center gap-2 text-sm text-ink cursor-pointer">
            <input type="checkbox" checked={taxInclusive} onChange={(e) => setTaxInclusive(e.target.checked)} />
            <span>Default GST mode to Tax-Inclusive pricing</span>
          </label>
          <label className="flex items-center gap-2 text-sm text-ink cursor-pointer">
            <input type="checkbox" checked={!allowNeg} onChange={(e) => setAllowNeg(!e.target.checked)} />
            <span>Strictly block negative stock during billing &amp; dispatch</span>
          </label>
          <label className="flex items-center gap-2 text-sm text-ink cursor-pointer">
            <input type="checkbox" checked={blockExp} onChange={(e) => setBlockExp(e.target.checked)} />
            <span>Block billing from expired product batches</span>
          </label>
          <label className="flex items-center gap-2 text-sm text-ink cursor-pointer">
            <input type="checkbox" checked={trackBatches} onChange={(e) => setTrackBatches(e.target.checked)} />
            <span>Enable batch &amp; expiry tracking workflows across modules</span>
          </label>
        </div>
        <div className="flex justify-end">
          <Button onClick={() => saveMutation.mutate()} isLoading={saveMutation.isPending}>
            Save Module Preferences
          </Button>
        </div>
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 5. PAYMENT FOLLOW-UPS
// ---------------------------------------------------------------------------

export function PaymentFollowupsPage() {
  const { activeOrg } = useAuth();
  const { showToast } = useToast();
  const qc = useQueryClient();
  const currency = activeOrg?.currency || 'INR';

  const q = useQuery({
    queryKey: ['payment-followups', activeOrg?.organizationId],
    queryFn: () =>
      apiClient.get<{
        rules: Array<{
          id: string;
          name: string;
          triggerType: 'before_due' | 'on_due' | 'after_due';
          daysOffset: number;
          channel: 'email' | 'whatsapp' | 'both';
          subjectTemplate: string;
          messageTemplate: string;
          isActive: boolean;
        }>;
        invoices: Array<{
          id: string;
          invoice_number: string;
          due_date: string | null;
          customer_name: string;
          customer_phone: string | null;
          customer_email: string | null;
          balance_due: string;
        }>;
      }>('/compliance/followups'),
  });

  const [editingRuleId, setEditingRuleId] = useState<string>('');
  const activeRule = q.data?.rules.find((r) => r.id === editingRuleId) ?? q.data?.rules[0];
  const [messageTemplate, setMessageTemplate] = useState('');
  const [subjectTemplate, setSubjectTemplate] = useState('');

  useEffect(() => {
    if (activeRule) {
      setMessageTemplate(activeRule.messageTemplate);
      setSubjectTemplate(activeRule.subjectTemplate);
    }
  }, [activeRule?.id]);

  const saveRuleMutation = useMutation({
    mutationFn: () =>
      apiClient.post('/compliance/followups', {
        id: activeRule?.id,
        name: activeRule?.name || 'Reminder',
        triggerType: activeRule?.triggerType || 'on_due',
        daysOffset: activeRule?.daysOffset ?? 0,
        channel: activeRule?.channel || 'both',
        subjectTemplate,
        messageTemplate,
        isActive: activeRule?.isActive ?? true,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['payment-followups'] });
      showToast('success', 'Follow-up template saved');
    },
    onError: (e) => showToast('error', 'Failed', e instanceof ApiClientError ? e.message : undefined),
  });

  const buildMsg = (inv: { invoice_number: string; customer_name: string; balance_due: string; due_date: string | null }) =>
    (messageTemplate || '')
      .replace(/\{\{customerName\}\}/g, inv.customer_name)
      .replace(/\{\{invoiceNumber\}\}/g, inv.invoice_number)
      .replace(/\{\{amount\}\}/g, formatCurrency(inv.balance_due, currency))
      .replace(/\{\{dueDate\}\}/g, inv.due_date ? formatDate(inv.due_date) : 'Immediately');

  return (
    <div className="space-y-5">
      <PageHeader
        title="Payment Follow-ups"
        subtitle="Configure automated due-date reminder schedules and launch Email/WhatsApp follow-ups"
      />
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <Card className="lg:col-span-5 p-4 space-y-3">
          <h3 className="text-sm font-semibold text-ink flex items-center gap-1.5">
            <BellRing className="h-4 w-4 text-brand" /> Reminder Schedule &amp; Template
          </h3>
          <Select value={activeRule?.id ?? ''} onChange={(e) => setEditingRuleId(e.target.value)}>
            {(q.data?.rules ?? []).map((r) => (
              <option key={r.id} value={r.id}>{r.name} ({r.channel})</option>
            ))}
          </Select>
          <Input label="Email Subject" value={subjectTemplate} onChange={(e) => setSubjectTemplate(e.target.value)} />
          <Textarea label="Message Template" value={messageTemplate} onChange={(e) => setMessageTemplate(e.target.value)} rows={4} />
          <Button onClick={() => saveRuleMutation.mutate()} isLoading={saveRuleMutation.isPending}>
            Save Template
          </Button>
        </Card>

        <Card className="lg:col-span-7 overflow-x-auto">
          <div className="px-4 py-3 border-b border-line font-semibold text-sm text-ink">
            Open &amp; Overdue Customer Invoices
          </div>
          <table className="w-full text-sm">
            <thead className="bg-surface-subtle border-b border-line text-left">
              <tr>
                <th className="px-4 py-2.5 font-medium">Invoice #</th>
                <th className="px-4 py-2.5 font-medium">Customer</th>
                <th className="px-4 py-2.5 font-medium">Due Date</th>
                <th className="px-4 py-2.5 font-medium text-right">Balance Due</th>
                <th className="px-4 py-2.5 font-medium text-right">Share Reminder</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {(q.data?.invoices ?? []).map((inv) => {
                const text = encodeURIComponent(buildMsg(inv));
                const phone = (inv.customer_phone || '').replace(/\D/g, '');
                return (
                  <tr key={inv.id}>
                    <td className="px-4 py-2.5 font-medium">{inv.invoice_number}</td>
                    <td className="px-4 py-2.5">{inv.customer_name}</td>
                    <td className="px-4 py-2.5">{inv.due_date ? formatDate(inv.due_date) : '—'}</td>
                    <td className="px-4 py-2.5 text-right font-semibold">{formatCurrency(inv.balance_due, currency)}</td>
                    <td className="px-4 py-2.5 text-right space-x-2">
                      {phone && (
                        <a
                          href={`https://wa.me/${phone}?text=${text}`}
                          target="_blank"
                          rel="noreferrer"
                          className="text-xs font-medium text-brand hover:underline"
                        >
                          WhatsApp
                        </a>
                      )}
                      {inv.customer_email && (
                        <a
                          href={`mailto:${inv.customer_email}?subject=${encodeURIComponent(subjectTemplate)}&body=${text}`}
                          className="text-xs font-medium text-brand hover:underline"
                        >
                          Email
                        </a>
                      )}
                    </td>
                  </tr>
                );
              })}
              {(q.data?.invoices ?? []).length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-ink-secondary">
                    All finalized invoices are settled!
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </Card>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 6. DATA CLEANUP (MERGE DUPLICATES)
// ---------------------------------------------------------------------------

export function DataCleanupPage() {
  const { activeOrg } = useAuth();
  const { showToast } = useToast();
  const qc = useQueryClient();

  const [tab, setTab] = useState<'products' | 'customers' | 'suppliers'>('products');
  const [sourceId, setSourceId] = useState('');
  const [targetId, setTargetId] = useState('');

  const dupQ = useQuery({
    queryKey: ['cleanup-duplicates', tab, activeOrg?.organizationId],
    queryFn: () =>
      apiClient.get<{
        records: Array<{ id: string; name: string; sku?: string; gstin?: string | null }>;
        suggestedGroups: Array<Array<{ id: string; name: string; sku?: string }>>;
      }>(`/cleanup/duplicates?type=${tab}`),
  });

  const mergeMutation = useMutation({
    mutationFn: () => apiClient.post('/cleanup/merge', { type: tab, sourceId, targetId }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['cleanup-duplicates'] });
      showToast('success', 'Records merged cleanly and linked history preserved');
      setSourceId('');
      setTargetId('');
    },
    onError: (e) => showToast('error', 'Merge failed', e instanceof ApiClientError ? e.message : undefined),
  });

  return (
    <div className="space-y-5 max-w-4xl">
      <PageHeader
        title="Data Cleanup"
        subtitle="Merge duplicate Products, Customers, or Suppliers while preserving linked invoices and stock history"
      />

      <div className="flex gap-2 border-b border-line pb-2">
        {(
          [
            { id: 'products', label: 'Merge Products' },
            { id: 'customers', label: 'Merge Customers' },
            { id: 'suppliers', label: 'Merge Suppliers' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => {
              setTab(t.id);
              setSourceId('');
              setTargetId('');
            }}
            className={`px-4 py-2 rounded-md text-sm font-medium ${
              tab === t.id ? 'bg-brand text-white' : 'bg-surface border border-line text-ink'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <Card className="p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Select label="Duplicate Record (Will Archive)" value={sourceId} onChange={(e) => setSourceId(e.target.value)}>
            <option value="">Select duplicate to remove...</option>
            {(dupQ.data?.records ?? []).map((r) => (
              <option key={r.id} value={r.id}>{r.name} {r.sku ? `(${r.sku})` : r.gstin ? `(${r.gstin})` : ''}</option>
            ))}
          </Select>
          <Select label="Master Target Record (Will Keep)" value={targetId} onChange={(e) => setTargetId(e.target.value)}>
            <option value="">Select target master record...</option>
            {(dupQ.data?.records ?? []).map((r) => (
              <option key={r.id} value={r.id}>{r.name} {r.sku ? `(${r.sku})` : r.gstin ? `(${r.gstin})` : ''}</option>
            ))}
          </Select>
        </div>
        <Button
          disabled={!sourceId || !targetId || sourceId === targetId}
          isLoading={mergeMutation.isPending}
          onClick={() => mergeMutation.mutate()}
        >
          <Merge className="h-4 w-4" />
          Merge &amp; Reassign History
        </Button>

        {(dupQ.data?.suggestedGroups ?? []).length > 0 && (
          <div className="border-t border-line pt-4 space-y-2">
            <h4 className="text-xs font-semibold uppercase text-ink-secondary">Detected Possible Duplicates</h4>
            {dupQ.data!.suggestedGroups.map((grp, idx) => (
              <div key={idx} className="p-2.5 rounded border border-line bg-surface-subtle flex flex-wrap items-center justify-between gap-2 text-xs">
                <span>{grp.map((g) => g.name).join(' ↔ ')}</span>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setSourceId(grp[1].id);
                    setTargetId(grp[0].id);
                  }}
                >
                  Select Pair
                </Button>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 7. TRASH & RECOVERY
// ---------------------------------------------------------------------------

export function TrashRecoveryPage() {
  const { activeOrg } = useAuth();
  const { showToast } = useToast();
  const qc = useQueryClient();
  const currency = activeOrg?.currency || 'INR';

  const trashQ = useQuery({
    queryKey: ['trash-items', activeOrg?.organizationId],
    queryFn: () =>
      apiClient.get<{
        items: Array<{
          entityType: string;
          entityLabel: string;
          id: string;
          documentNumber: string;
          partyOrDescription: string;
          documentDate: string;
          amount: string;
          status: string;
          deletedAt: string;
        }>;
      }>('/trash'),
  });

  const restoreMutation = useMutation({
    mutationFn: ({ entityType, entityId }: { entityType: string; entityId: string }) =>
      apiClient.post('/trash/restore', { entityType, entityId }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['trash-items'] });
      showToast('success', 'Document restored in 1 click');
    },
    onError: (e) => showToast('error', 'Restore failed', e instanceof ApiClientError ? e.message : undefined),
  });

  return (
    <div className="space-y-5">
      <PageHeader
        title="Trash & Recovery"
        subtitle="Recover soft-deleted invoices, challans, purchases, payments, expenses, and vouchers"
      />
      <Card className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-surface-subtle border-b border-line text-left">
            <tr>
              <th className="px-4 py-3 font-medium">Module</th>
              <th className="px-4 py-3 font-medium">Document #</th>
              <th className="px-4 py-3 font-medium">Party / Narration</th>
              <th className="px-4 py-3 font-medium">Doc Date</th>
              <th className="px-4 py-3 font-medium text-right">Amount</th>
              <th className="px-4 py-3 font-medium">Deleted</th>
              <th className="px-4 py-3 font-medium text-right">Restore</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {(trashQ.data?.items ?? []).map((item) => (
              <tr key={`${item.entityType}-${item.id}`}>
                <td className="px-4 py-3"><Badge variant="neutral">{item.entityLabel}</Badge></td>
                <td className="px-4 py-3 font-medium">{item.documentNumber}</td>
                <td className="px-4 py-3">{item.partyOrDescription}</td>
                <td className="px-4 py-3">{formatDate(item.documentDate)}</td>
                <td className="px-4 py-3 text-right">{formatCurrency(item.amount, currency)}</td>
                <td className="px-4 py-3 text-xs text-ink-secondary">{formatDate(item.deletedAt)}</td>
                <td className="px-4 py-3 text-right">
                  <Button
                    size="sm"
                    onClick={() => restoreMutation.mutate({ entityType: item.entityType, entityId: item.id })}
                    isLoading={restoreMutation.isPending}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Restore
                  </Button>
                </td>
              </tr>
            ))}
            {(trashQ.data?.items ?? []).length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-ink-secondary">
                  Trash is empty. Soft-deleted documents appear here for instant recovery.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
