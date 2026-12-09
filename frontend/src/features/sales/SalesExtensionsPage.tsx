import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  Download,
  FileCheck,
  PauseCircle,
  Play,
  Plus,
  RefreshCw,
} from 'lucide-react';
import { useState } from 'react';
import {
  QuickAddCustomerModal,
  QuickAddProductModal,
  QuickAddSupplierModal,
} from '../../components/quick-add';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, PageHeader, StatusBadge } from '../../components/ui/Card';
import { Input } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { Select } from '../../components/ui/Select';
import { useAuth } from '../../providers/AuthProvider';
import { useToast } from '../../providers/ToastProvider';
import { apiClient, ApiClientError } from '../../services/apiClient';
import type { Customer, PaginatedData, Product, SalesInvoice, Supplier } from '../../types/api';
import { formatCurrency, formatDate, todayIso } from '../../utils/format';
import { mergeCreated } from '../../utils/queryInvalidation';

export type SalesExtensionSection = 'auto-billing' | 'job-work' | 'e-invoice';

interface RecurringItem {
  schedule: {
    id: string;
    scheduleName: string;
    frequency: string;
    nextRunDate: string;
    status: string;
    runCount: number;
  };
  customerName: string | null;
}

interface JobWorkOrder {
  id: string;
  jobNumber: string;
  direction: string;
  partyNameSnapshot: string;
  challanRef: string | null;
  issueDate: string;
  expectedReturnDate: string | null;
  processType: string | null;
  status: string;
  totalValue: string;
}

interface EInvoiceRow extends SalesInvoice {
  itemCount: number;
  validationErrors: string[];
  isEligibleValid: boolean;
}

export function SalesExtensionsPage({ section }: { section: SalesExtensionSection }) {
  const { activeOrg, hasPermission } = useAuth();
  const { showToast } = useToast();
  const qc = useQueryClient();
  const currency = activeOrg?.currency || 'INR';

  const [modalOpen, setModalOpen] = useState(false);
  const [custQuickOpen, setCustQuickOpen] = useState(false);
  const [custInitialName, setCustInitialName] = useState('');
  const [supQuickOpen, setSupQuickOpen] = useState(false);
  const [supInitialName, setSupInitialName] = useState('');
  const [prodQuickOpen, setProdQuickOpen] = useState(false);
  const [prodInitialName, setProdInitialName] = useState('');
  const [extraCustomers, setExtraCustomers] = useState<Customer[]>([]);
  const [extraSuppliers, setExtraSuppliers] = useState<Supplier[]>([]);
  const [extraProducts, setExtraProducts] = useState<Product[]>([]);

  // Auto-billing state
  const [schedName, setSchedName] = useState('');
  const [schedCustId, setSchedCustId] = useState('');
  const [schedFreq, setSchedFreq] = useState<'weekly' | 'monthly' | 'quarterly' | 'yearly'>('monthly');
  const [schedStart, setSchedStart] = useState(todayIso());
  const [schedProdId, setSchedProdId] = useState('');
  const [schedQty, setSchedQty] = useState('1');

  // Job Work state
  const [jwDirection, setJwDirection] = useState<'outward' | 'inward'>('outward');
  const [jwPartyType, setJwPartyType] = useState<'supplier' | 'customer'>('supplier');
  const [jwPartyId, setJwPartyId] = useState('');
  const [jwChallan, setJwChallan] = useState('');
  const [jwProcess, setJwProcess] = useState('');
  const [jwReturnDate, setJwReturnDate] = useState('');
  const [jwItemName, setJwItemName] = useState('');
  const [jwQty, setJwQty] = useState('1');
  const [jwCost, setJwCost] = useState('0');

  const recurringQ = useQuery({
    queryKey: ['sales-recurring', activeOrg?.organizationId],
    queryFn: () => apiClient.get<{ items: RecurringItem[] }>('/sales-ext/recurring'),
    enabled: section === 'auto-billing',
  });

  const jobWorkQ = useQuery({
    queryKey: ['sales-job-work', activeOrg?.organizationId],
    queryFn: () => apiClient.get<{ items: JobWorkOrder[] }>('/sales-ext/job-work'),
    enabled: section === 'job-work',
  });

  const einvQ = useQuery({
    queryKey: ['sales-einvoice', activeOrg?.organizationId],
    queryFn: () => apiClient.get<{ items: EInvoiceRow[] }>('/sales-ext/e-invoice'),
    enabled: section === 'e-invoice',
  });

  const customersQ = useQuery({
    queryKey: ['customers-ext', activeOrg?.organizationId],
    queryFn: () => apiClient.get<PaginatedData<Customer>>('/customers?limit=100'),
    enabled: modalOpen,
  });

  const suppliersQ = useQuery({
    queryKey: ['suppliers-ext', activeOrg?.organizationId],
    queryFn: () => apiClient.get<PaginatedData<Supplier>>('/suppliers?limit=100'),
    enabled: modalOpen && section === 'job-work',
  });

  const productsQ = useQuery({
    queryKey: ['products-ext', activeOrg?.organizationId],
    queryFn: () => apiClient.get<PaginatedData<Product>>('/products?limit=100'),
    enabled: modalOpen && section === 'auto-billing',
  });

  const createSchedMutation = useMutation({
    mutationFn: () =>
      apiClient.post('/sales-ext/recurring', {
        scheduleName: schedName,
        customerId: schedCustId || null,
        frequency: schedFreq,
        startDate: schedStart,
        autoFinalize: true,
        templatePayload: {
          items: [{ productId: schedProdId, quantity: Number(schedQty) }],
        },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['sales-recurring'] });
      showToast('success', 'Recurring schedule created');
      setModalOpen(false);
    },
    onError: (e) => showToast('error', 'Failed', e instanceof ApiClientError ? e.message : undefined),
  });

  const runSchedMutation = useMutation({
    mutationFn: (id: string) => apiClient.post(`/sales-ext/recurring/${id}/run`, {}),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['sales-recurring'] });
      showToast('success', 'Invoice generated from recurring schedule');
    },
    onError: (e) => showToast('error', 'Run failed', e instanceof ApiClientError ? e.message : undefined),
  });

  const toggleSchedMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'active' | 'paused' }) =>
      apiClient.patch(`/sales-ext/recurring/${id}`, { status }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['sales-recurring'] }),
  });

  const createJwMutation = useMutation({
    mutationFn: () =>
      apiClient.post('/sales-ext/job-work', {
        direction: jwDirection,
        partyType: jwPartyType,
        supplierId: jwPartyType === 'supplier' ? jwPartyId || null : null,
        customerId: jwPartyType === 'customer' ? jwPartyId || null : null,
        challanRef: jwChallan,
        processType: jwProcess,
        expectedReturnDate: jwReturnDate || undefined,
        items: [{ itemName: jwItemName, quantity: Number(jwQty), unitCost: Number(jwCost) }],
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['sales-job-work'] });
      showToast('success', 'Job work order recorded');
      setModalOpen(false);
    },
    onError: (e) => showToast('error', 'Failed', e instanceof ApiClientError ? e.message : undefined),
  });

  const updateJwMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'in_process' | 'completed' | 'cancelled' }) =>
      apiClient.patch(`/sales-ext/job-work/${id}`, { status }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['sales-job-work'] });
      showToast('success', 'Job work status updated');
    },
  });

  const genIrnMutation = useMutation({
    mutationFn: (id: string) => apiClient.post(`/sales-ext/e-invoice/${id}/irn`, {}),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['sales-einvoice'] });
      showToast('success', 'IRN, Ack No. & Signed QR saved');
    },
    onError: (e) => showToast('error', 'Failed', e instanceof ApiClientError ? e.message : undefined),
  });

  const downloadNicJson = async (inv: EInvoiceRow) => {
    const json = await apiClient.get<Record<string, unknown>>(`/sales-ext/e-invoice/${inv.id}/json`);
    const blob = new Blob([JSON.stringify(json, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `einvoice-${inv.invoiceNumber.replace(/[^a-zA-Z0-9_-]/g, '_')}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      {section === 'auto-billing' && (
        <>
          <PageHeader
            title="Auto-Billing"
            subtitle="Recurring Weekly / Monthly / Quarterly invoice schedules with instant Run Now trigger"
            actions={
              <Button onClick={() => setModalOpen(true)}>
                <Plus className="h-4 w-4" />
                New Schedule
              </Button>
            }
          />
          <Card className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-surface-subtle border-b border-line text-left">
                <tr>
                  <th className="px-4 py-3 font-medium">Schedule</th>
                  <th className="px-4 py-3 font-medium">Customer</th>
                  <th className="px-4 py-3 font-medium">Frequency</th>
                  <th className="px-4 py-3 font-medium">Next Run</th>
                  <th className="px-4 py-3 font-medium">Runs</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {(recurringQ.data?.items ?? []).map(({ schedule: s, customerName }) => (
                  <tr key={s.id}>
                    <td className="px-4 py-3 font-medium text-ink">{s.scheduleName}</td>
                    <td className="px-4 py-3">{customerName || 'Walk-in'}</td>
                    <td className="px-4 py-3 uppercase text-xs">{s.frequency}</td>
                    <td className="px-4 py-3">{formatDate(s.nextRunDate)}</td>
                    <td className="px-4 py-3">{s.runCount}</td>
                    <td className="px-4 py-3"><StatusBadge status={s.status} /></td>
                    <td className="px-4 py-3 text-right space-x-1.5">
                      <Button
                        size="sm"
                        onClick={() => runSchedMutation.mutate(s.id)}
                        isLoading={runSchedMutation.isPending}
                      >
                        <Play className="h-3.5 w-3.5" />
                        Run Now
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() =>
                          toggleSchedMutation.mutate({
                            id: s.id,
                            status: s.status === 'active' ? 'paused' : 'active',
                          })
                        }
                      >
                        {s.status === 'active' ? <PauseCircle className="h-3.5 w-3.5" /> : <RefreshCw className="h-3.5 w-3.5" />}
                        {s.status === 'active' ? 'Pause' : 'Resume'}
                      </Button>
                    </td>
                  </tr>
                ))}
                {(recurringQ.data?.items ?? []).length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-ink-secondary">
                      No recurring auto-billing schedules configured yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </Card>

          <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Create Auto-Billing Schedule">
            <div className="space-y-3">
              <Input label="Schedule Name" value={schedName} onChange={(e) => setSchedName(e.target.value)} />
              <Select
                label="Customer"
                value={schedCustId}
                onChange={(e) => setSchedCustId(e.target.value)}
                addNewLabel="Add New Customer"
                onAddNew={
                  hasPermission('customers:manage')
                    ? (q) => {
                        setCustInitialName(q);
                        setCustQuickOpen(true);
                      }
                    : undefined
                }
              >
                <option value="">Select Customer...</option>
                {mergeCreated(customersQ.data?.items, extraCustomers).map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </Select>
              <div className="grid grid-cols-2 gap-3">
                <Select label="Frequency" value={schedFreq} onChange={(e) => setSchedFreq(e.target.value as 'weekly' | 'monthly' | 'quarterly' | 'yearly')}>
                  <option value="weekly">Weekly</option>
                  <option value="monthly">Monthly</option>
                  <option value="quarterly">Quarterly</option>
                  <option value="yearly">Yearly</option>
                </Select>
                <Input label="Start / Next Date" type="date" value={schedStart} onChange={(e) => setSchedStart(e.target.value)} />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <Select
                    label="Recurring Item"
                    value={schedProdId}
                    onChange={(e) => setSchedProdId(e.target.value)}
                    addNewLabel="Add New Product"
                    onAddNew={
                      hasPermission('products:create')
                        ? (q) => {
                            setProdInitialName(q);
                            setProdQuickOpen(true);
                          }
                        : undefined
                    }
                  >
                    <option value="">Select Product...</option>
                    {mergeCreated(productsQ.data?.items, extraProducts).map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </Select>
                </div>
                <Input label="Qty" type="number" min="1" value={schedQty} onChange={(e) => setSchedQty(e.target.value)} />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button variant="secondary" onClick={() => setModalOpen(false)}>Cancel</Button>
                <Button
                  disabled={!schedName || !schedProdId}
                  isLoading={createSchedMutation.isPending}
                  onClick={() => createSchedMutation.mutate()}
                >
                  Save Schedule
                </Button>
              </div>
            </div>
          </Modal>
        </>
      )}

      {section === 'job-work' && (
        <>
          <PageHeader
            title="Job Work Orders"
            subtitle="Track material sent out or received for processing with challan references & return dates"
            actions={
              <Button onClick={() => setModalOpen(true)}>
                <Plus className="h-4 w-4" />
                New Job Work Order
              </Button>
            }
          />
          <Card className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-surface-subtle border-b border-line text-left">
                <tr>
                  <th className="px-4 py-3 font-medium">Job #</th>
                  <th className="px-4 py-3 font-medium">Direction</th>
                  <th className="px-4 py-3 font-medium">Party</th>
                  <th className="px-4 py-3 font-medium">Challan / Process</th>
                  <th className="px-4 py-3 font-medium">Expected Return</th>
                  <th className="px-4 py-3 font-medium">Value</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {(jobWorkQ.data?.items ?? []).map((j) => (
                  <tr key={j.id}>
                    <td className="px-4 py-3 font-medium">{j.jobNumber}</td>
                    <td className="px-4 py-3 uppercase text-xs">{j.direction}</td>
                    <td className="px-4 py-3">{j.partyNameSnapshot}</td>
                    <td className="px-4 py-3">{j.challanRef || j.processType || '—'}</td>
                    <td className="px-4 py-3">{j.expectedReturnDate ? formatDate(j.expectedReturnDate) : '—'}</td>
                    <td className="px-4 py-3 font-medium">{formatCurrency(j.totalValue, currency)}</td>
                    <td className="px-4 py-3"><StatusBadge status={j.status} /></td>
                    <td className="px-4 py-3 text-right space-x-1.5">
                      {j.status === 'open' && (
                        <Button size="sm" variant="secondary" onClick={() => updateJwMutation.mutate({ id: j.id, status: 'in_process' })}>
                          Mark In-Process
                        </Button>
                      )}
                      {j.status !== 'completed' && j.status !== 'cancelled' && (
                        <Button size="sm" onClick={() => updateJwMutation.mutate({ id: j.id, status: 'completed' })}>
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Complete
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
                {(jobWorkQ.data?.items ?? []).length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-ink-secondary">
                      No job work orders created yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </Card>

          <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Create Job Work Order">
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <Select label="Direction" value={jwDirection} onChange={(e) => setJwDirection(e.target.value as 'outward' | 'inward')}>
                  <option value="outward">Outward (Material Sent)</option>
                  <option value="inward">Inward (Material Received)</option>
                </Select>
                <Select label="Party Type" value={jwPartyType} onChange={(e) => setJwPartyType(e.target.value as 'supplier' | 'customer')}>
                  <option value="supplier">Supplier / Subcontractor</option>
                  <option value="customer">Customer</option>
                </Select>
              </div>
              <Select
                label="Party"
                value={jwPartyId}
                onChange={(e) => setJwPartyId(e.target.value)}
                addNewLabel={jwPartyType === 'supplier' ? 'Add New Supplier' : 'Add New Customer'}
                onAddNew={
                  jwPartyType === 'supplier'
                    ? hasPermission('suppliers:manage')
                      ? (q) => {
                          setSupInitialName(q);
                          setSupQuickOpen(true);
                        }
                      : undefined
                    : hasPermission('customers:manage')
                      ? (q) => {
                          setCustInitialName(q);
                          setCustQuickOpen(true);
                        }
                      : undefined
                }
              >
                <option value="">Select Party...</option>
                {(jwPartyType === 'supplier'
                  ? mergeCreated(suppliersQ.data?.items, extraSuppliers)
                  : mergeCreated(customersQ.data?.items, extraCustomers)
                ).map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </Select>
              <div className="grid grid-cols-3 gap-3">
                <Input label="Challan Ref" value={jwChallan} onChange={(e) => setJwChallan(e.target.value)} />
                <Input label="Process" value={jwProcess} onChange={(e) => setJwProcess(e.target.value)} placeholder="e.g. Finishing" />
                <Input label="Expected Return" type="date" value={jwReturnDate} onChange={(e) => setJwReturnDate(e.target.value)} />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-1">
                  <Input label="Material / Item" value={jwItemName} onChange={(e) => setJwItemName(e.target.value)} />
                </div>
                <Input label="Qty" type="number" min="1" value={jwQty} onChange={(e) => setJwQty(e.target.value)} />
                <Input label="Unit Value" type="number" min="0" value={jwCost} onChange={(e) => setJwCost(e.target.value)} />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button variant="secondary" onClick={() => setModalOpen(false)}>Cancel</Button>
                <Button disabled={!jwItemName} isLoading={createJwMutation.isPending} onClick={() => createJwMutation.mutate()}>
                  Save Job Work Order
                </Button>
              </div>
            </div>
          </Modal>
        </>
      )}

      {section === 'e-invoice' && (
        <>
          <PageHeader
            title="E-Invoice Hub"
            subtitle="Validate GSTIN/HSN/State compliance, export NIC e-Invoice JSON, and store IRN & Signed QR"
          />
          <Card className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-surface-subtle border-b border-line text-left">
                <tr>
                  <th className="px-4 py-3 font-medium">Invoice #</th>
                  <th className="px-4 py-3 font-medium">Buyer / GSTIN</th>
                  <th className="px-4 py-3 font-medium">Total</th>
                  <th className="px-4 py-3 font-medium">NIC Validation</th>
                  <th className="px-4 py-3 font-medium">IRN / Ack No.</th>
                  <th className="px-4 py-3 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {(einvQ.data?.items ?? []).map((inv) => (
                  <tr key={inv.id}>
                    <td className="px-4 py-3 font-medium">
                      <div>{inv.invoiceNumber}</div>
                      <div className="text-xs text-ink-secondary">{formatDate(inv.invoiceDate)}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div>{inv.customerNameSnapshot}</div>
                      <div className="text-xs text-ink-secondary">{inv.customerGstinSnapshot || 'URP'}</div>
                    </td>
                    <td className="px-4 py-3 font-medium">{formatCurrency(inv.grandTotal, currency)}</td>
                    <td className="px-4 py-3">
                      {inv.isEligibleValid ? (
                        <Badge variant="success">Ready for NIC</Badge>
                      ) : (
                        <div className="space-y-0.5">
                          {inv.validationErrors.map((e) => (
                            <div key={e} className="text-xs text-amber-600 dark:text-amber-400">• {e}</div>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {inv.irn ? (
                        <div>
                          <Badge variant="success">IRN Generated</Badge>
                          <div className="font-mono mt-1 text-[11px] truncate max-w-[180px]" title={inv.irn}>
                            {inv.irn}
                          </div>
                          <div className="text-ink-secondary">Ack: {inv.ackNumber}</div>
                        </div>
                      ) : (
                        <Badge variant="neutral">Pending IRN</Badge>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right space-x-1.5">
                      <Button size="sm" variant="secondary" onClick={() => downloadNicJson(inv)}>
                        <Download className="h-3.5 w-3.5" />
                        NIC JSON
                      </Button>
                      {!inv.irn && (
                        <Button
                          size="sm"
                          onClick={() => genIrnMutation.mutate(inv.id)}
                          isLoading={genIrnMutation.isPending}
                        >
                          <FileCheck className="h-3.5 w-3.5" />
                          Generate IRN
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
                {(einvQ.data?.items ?? []).length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-ink-secondary">
                      No finalized GST invoices available in the E-Invoice Hub yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </Card>
        </>
      )}

      <QuickAddCustomerModal
        open={custQuickOpen}
        onClose={() => setCustQuickOpen(false)}
        initialName={custInitialName}
        onCreated={(cust) => {
          setExtraCustomers((p) => [...p, cust]);
          if (section === 'auto-billing') setSchedCustId(cust.id);
          if (section === 'job-work' && jwPartyType === 'customer') setJwPartyId(cust.id);
        }}
      />
      <QuickAddSupplierModal
        open={supQuickOpen}
        onClose={() => setSupQuickOpen(false)}
        initialName={supInitialName}
        onCreated={(sup) => {
          setExtraSuppliers((p) => [...p, sup]);
          if (section === 'job-work' && jwPartyType === 'supplier') setJwPartyId(sup.id);
        }}
      />
      <QuickAddProductModal
        open={prodQuickOpen}
        onClose={() => setProdQuickOpen(false)}
        initialName={prodInitialName}
        onCreated={(prod) => {
          setExtraProducts((p) => [...p, prod]);
          setSchedProdId(prod.id);
        }}
      />
    </div>
  );
}
