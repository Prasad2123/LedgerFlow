import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Download, Landmark, Lock, Plus, Printer, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, PageHeader } from '../../components/ui/Card';
import { Input } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { Select } from '../../components/ui/Select';
import { useAuth } from '../../providers/AuthProvider';
import { useToast } from '../../providers/ToastProvider';
import { apiClient, ApiClientError } from '../../services/apiClient';
import type { Customer, PaginatedData, Supplier } from '../../types/api';
import { formatCurrency, formatDate, todayIso } from '../../utils/format';

// ---------------------------------------------------------------------------
// 1. PARTY & CASH LEDGERS
// ---------------------------------------------------------------------------

export function PartyLedgersPage() {
  const { activeOrg } = useAuth();
  const currency = activeOrg?.currency || 'INR';

  const [partyType, setPartyType] = useState<'customer' | 'supplier' | 'cash' | 'bank'>('customer');
  const [partyId, setPartyId] = useState('');
  const [fromDate, setFromDate] = useState(`${todayIso().slice(0, 7)}-01`);
  const [toDate, setToDate] = useState(todayIso());

  const customersQ = useQuery({
    queryKey: ['ledger-customers', activeOrg?.organizationId],
    queryFn: () => apiClient.get<PaginatedData<Customer>>('/customers?limit=100'),
    enabled: partyType === 'customer',
  });

  const suppliersQ = useQuery({
    queryKey: ['ledger-suppliers', activeOrg?.organizationId],
    queryFn: () => apiClient.get<PaginatedData<Supplier>>('/suppliers?limit=100'),
    enabled: partyType === 'supplier',
  });

  const bankQ = useQuery({
    queryKey: ['ledger-banks', activeOrg?.organizationId],
    queryFn: () =>
      apiClient.get<{ items: Array<{ id: string; accountName: string; accountType: string }> }>('/books/bank-accounts'),
    enabled: partyType === 'cash' || partyType === 'bank',
  });

  useEffect(() => {
    setPartyId('');
  }, [partyType]);

  const canFetch = partyType === 'cash' || partyType === 'bank' || Boolean(partyId);
  const ledgerQ = useQuery({
    queryKey: ['party-ledger', partyType, partyId, fromDate, toDate, activeOrg?.organizationId],
    queryFn: () => {
      const p = new URLSearchParams({ partyType, fromDate, toDate });
      if (partyId) p.set('partyId', partyId);
      return apiClient.get<{
        partyName: string;
        openingBalance: string;
        openingType: 'Dr' | 'Cr';
        closingBalance: string;
        closingType: 'Dr' | 'Cr';
        rows: Array<{
          date: string;
          voucherNumber: string;
          type: string;
          particulars: string;
          debit: string;
          credit: string;
          balance: string;
          balanceType: 'Dr' | 'Cr';
        }>;
      }>(`/books/ledger?${p.toString()}`);
    },
    enabled: canFetch,
  });

  const downloadCsv = () => {
    if (!ledgerQ.data) return;
    const header = ['Date', 'Voucher #', 'Type', 'Particulars', 'Debit', 'Credit', 'Balance', 'Dr/Cr'];
    const rows = ledgerQ.data.rows.map((r) =>
      [r.date, r.voucherNumber, r.type, r.particulars, r.debit, r.credit, r.balance, r.balanceType].join(','),
    );
    const blob = new Blob([[header.join(','), ...rows].join('\n')], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ledger-${partyType}-${fromDate}-to-${toDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Party & Cash Ledgers"
        subtitle="Running debit/credit statement with opening & closing balances across Customers, Suppliers, Cash & Bank"
        actions={
          <div className="flex gap-2 no-print">
            <Button variant="secondary" disabled={!ledgerQ.data} onClick={downloadCsv}>
              <Download className="h-4 w-4" />
              Export CSV
            </Button>
            <Button variant="secondary" onClick={() => window.print()}>
              <Printer className="h-4 w-4" />
              Print / PDF
            </Button>
          </div>
        }
      />

      <Card className="p-4 grid grid-cols-1 sm:grid-cols-4 gap-3 no-print">
        <Select
          label="Ledger Type"
          value={partyType}
          onChange={(e) => setPartyType(e.target.value as 'customer' | 'supplier' | 'cash' | 'bank')}
        >
          <option value="customer">Customer Ledger</option>
          <option value="supplier">Supplier Ledger</option>
          <option value="cash">Cash Account</option>
          <option value="bank">Bank Account</option>
        </Select>

        <Select label="Select Account / Party" value={partyId} onChange={(e) => setPartyId(e.target.value)}>
          <option value="">{partyType === 'cash' || partyType === 'bank' ? 'Primary Account' : 'Select Party...'}</option>
          {partyType === 'customer' &&
            (customersQ.data?.items ?? []).map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          {partyType === 'supplier' &&
            (suppliersQ.data?.items ?? []).map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          {(partyType === 'cash' || partyType === 'bank') &&
            (bankQ.data?.items ?? [])
              .filter((b) => (partyType === 'cash' ? b.accountType === 'cash' : b.accountType !== 'cash'))
              .map((b) => (
                <option key={b.id} value={b.id}>{b.accountName}</option>
              ))}
        </Select>

        <Input label="From Date" type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
        <Input label="To Date" type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} />
      </Card>

      {ledgerQ.data ? (
        <Card className="p-5 space-y-4">
          <div className="flex flex-wrap justify-between items-center border-b border-line pb-3 gap-2">
            <div>
              <h2 className="text-base font-semibold text-ink">{ledgerQ.data.partyName}</h2>
              <p className="text-xs text-ink-secondary">
                Period: {formatDate(fromDate)} to {formatDate(toDate)}
              </p>
            </div>
            <div className="flex gap-6 text-sm">
              <div>
                <span className="text-ink-secondary">Opening: </span>
                <span className="font-semibold">
                  {formatCurrency(ledgerQ.data.openingBalance, currency)} {ledgerQ.data.openingType}
                </span>
              </div>
              <div>
                <span className="text-ink-secondary">Closing: </span>
                <span className="font-bold text-brand">
                  {formatCurrency(ledgerQ.data.closingBalance, currency)} {ledgerQ.data.closingType}
                </span>
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-surface-subtle border-b border-line text-left">
                <tr>
                  <th className="px-3 py-2.5 font-medium">Date</th>
                  <th className="px-3 py-2.5 font-medium">Voucher #</th>
                  <th className="px-3 py-2.5 font-medium">Type</th>
                  <th className="px-3 py-2.5 font-medium">Particulars</th>
                  <th className="px-3 py-2.5 font-medium text-right">Debit</th>
                  <th className="px-3 py-2.5 font-medium text-right">Credit</th>
                  <th className="px-3 py-2.5 font-medium text-right">Running Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {ledgerQ.data.rows.map((r, i) => (
                  <tr key={`${r.voucherNumber}-${i}`}>
                    <td className="px-3 py-2">{formatDate(r.date)}</td>
                    <td className="px-3 py-2 font-medium">{r.voucherNumber}</td>
                    <td className="px-3 py-2 text-xs uppercase">{r.type}</td>
                    <td className="px-3 py-2">{r.particulars}</td>
                    <td className="px-3 py-2 text-right">{Number(r.debit) > 0 ? formatCurrency(r.debit, currency) : '—'}</td>
                    <td className="px-3 py-2 text-right">{Number(r.credit) > 0 ? formatCurrency(r.credit, currency) : '—'}</td>
                    <td className="px-3 py-2 text-right font-semibold">
                      {formatCurrency(r.balance, currency)} {r.balanceType}
                    </td>
                  </tr>
                ))}
                {ledgerQ.data.rows.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-3 py-6 text-center text-ink-secondary">
                      No transactions in selected date window.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      ) : (
        <Card className="p-8 text-center text-sm text-ink-secondary">
          Select a Customer or Supplier above to view their statement.
        </Card>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// 2. BANK ACCOUNTS & RECONCILIATION
// ---------------------------------------------------------------------------

export function BankAccountsPage() {
  const { activeOrg } = useAuth();
  const { showToast } = useToast();
  const qc = useQueryClient();
  const currency = activeOrg?.currency || 'INR';

  const [selectedId, setSelectedId] = useState<string>('');
  const [modalOpen, setModalOpen] = useState(false);
  const [accountName, setAccountName] = useState('');
  const [accountType, setAccountType] = useState<'bank' | 'cash' | 'upi'>('bank');
  const [bankName, setBankName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [ifscCode, setIfscCode] = useState('');
  const [openingBalance, setOpeningBalance] = useState('0');

  const accountsQ = useQuery({
    queryKey: ['bank-accounts', activeOrg?.organizationId],
    queryFn: () =>
      apiClient.get<{
        items: Array<{
          id: string;
          accountName: string;
          accountType: string;
          bankName: string | null;
          accountNumber: string | null;
          ifscCode: string | null;
          openingBalance: string;
          currentBalance: string;
          isDefault: boolean;
        }>;
      }>('/books/bank-accounts'),
  });

  const activeId = selectedId || accountsQ.data?.items[0]?.id || '';

  const txQ = useQuery({
    queryKey: ['bank-tx', activeId],
    queryFn: () =>
      apiClient.get<{
        transactions: Array<{
          transaction_type: 'payment' | 'expense' | 'journal';
          transaction_id: string;
          reference_number: string;
          tx_date: string;
          debit_in: string;
          credit_out: string;
          mode: string;
          description: string;
          reconciled_at: string | null;
        }>;
      }>(`/books/bank-accounts/${activeId}/transactions`),
    enabled: Boolean(activeId),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiClient.post('/books/bank-accounts', {
        accountName,
        accountType,
        bankName,
        accountNumber,
        ifscCode,
        openingBalance: Number(openingBalance || 0),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['bank-accounts'] });
      showToast('success', 'Bank/Cash account added');
      setModalOpen(false);
    },
    onError: (e) => showToast('error', 'Failed', e instanceof ApiClientError ? e.message : undefined),
  });

  const reconcileMutation = useMutation({
    mutationFn: (tx: { type: 'payment' | 'expense' | 'journal'; id: string; reconciled: boolean }) =>
      apiClient.post('/books/bank-reconciliations', {
        bankAccountId: activeId,
        transactionType: tx.type,
        transactionId: tx.id,
        reconciled: tx.reconciled,
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['bank-tx', activeId] }),
  });

  return (
    <div className="space-y-5">
      <PageHeader
        title="Bank Accounts"
        subtitle="Manage bank, cash, and UPI accounts with linked transactions and 1-click reconciliation"
        actions={
          <Button onClick={() => setModalOpen(true)}>
            <Plus className="h-4 w-4" />
            Add Bank / Cash Account
          </Button>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {(accountsQ.data?.items ?? []).map((b) => (
          <button
            key={b.id}
            type="button"
            onClick={() => setSelectedId(b.id)}
            className={`text-left p-4 rounded-lg border transition-colors ${
              activeId === b.id
                ? 'border-brand bg-surface ring-1 ring-brand'
                : 'border-line bg-surface hover:bg-surface-subtle'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="font-semibold text-sm text-ink flex items-center gap-1.5">
                <Landmark className="h-4 w-4 text-brand" />
                {b.accountName}
              </span>
              <Badge variant="neutral">{b.accountType.toUpperCase()}</Badge>
            </div>
            <div className="text-xl font-bold text-ink mt-2">{formatCurrency(b.currentBalance, currency)}</div>
            <div className="text-xs text-ink-secondary mt-1">
              {b.bankName ? `${b.bankName} · ${b.accountNumber || ''}` : 'Opening: ' + formatCurrency(b.openingBalance, currency)}
            </div>
          </button>
        ))}
      </div>

      <Card className="overflow-x-auto">
        <div className="px-4 py-3 border-b border-line font-semibold text-sm text-ink">
          Linked Register &amp; Reconciliation
        </div>
        <table className="w-full text-sm">
          <thead className="bg-surface-subtle border-b border-line text-left">
            <tr>
              <th className="px-4 py-2.5 font-medium">Date</th>
              <th className="px-4 py-2.5 font-medium">Reference #</th>
              <th className="px-4 py-2.5 font-medium">Description</th>
              <th className="px-4 py-2.5 font-medium text-right">Deposit (+)</th>
              <th className="px-4 py-2.5 font-medium text-right">Withdrawal (-)</th>
              <th className="px-4 py-2.5 font-medium text-right">Reconcile</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {(txQ.data?.transactions ?? []).map((t) => {
              const isRec = Boolean(t.reconciled_at);
              return (
                <tr key={`${t.transaction_type}-${t.transaction_id}`}>
                  <td className="px-4 py-2.5">{formatDate(t.tx_date)}</td>
                  <td className="px-4 py-2.5 font-medium">{t.reference_number}</td>
                  <td className="px-4 py-2.5">{t.description}</td>
                  <td className="px-4 py-2.5 text-right text-emerald-600 dark:text-emerald-400">
                    {Number(t.debit_in) > 0 ? formatCurrency(t.debit_in, currency) : '—'}
                  </td>
                  <td className="px-4 py-2.5 text-right text-red-600 dark:text-red-400">
                    {Number(t.credit_out) > 0 ? formatCurrency(t.credit_out, currency) : '—'}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <Button
                      size="sm"
                      variant={isRec ? 'secondary' : 'primary'}
                      onClick={() =>
                        reconcileMutation.mutate({
                          type: t.transaction_type,
                          id: t.transaction_id,
                          reconciled: !isRec,
                        })
                      }
                    >
                      {isRec && <Check className="h-3.5 w-3.5" />}
                      {isRec ? 'Reconciled' : 'Mark Reconciled'}
                    </Button>
                  </td>
                </tr>
              );
            })}
            {(txQ.data?.transactions ?? []).length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-ink-secondary">
                  No linked bank/cash transactions found for this account.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Card>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Add Bank / Cash Account">
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <Input label="Account Name" value={accountName} onChange={(e) => setAccountName(e.target.value)} placeholder="HDFC Current A/c" />
            <Select label="Account Type" value={accountType} onChange={(e) => setAccountType(e.target.value as 'bank' | 'cash' | 'upi')}>
              <option value="bank">Bank Account</option>
              <option value="cash">Cash Account</option>
              <option value="upi">UPI Wallet</option>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input label="Bank Name" value={bankName} onChange={(e) => setBankName(e.target.value)} />
            <Input label="Account Number" value={accountNumber} onChange={(e) => setAccountNumber(e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input label="IFSC Code" value={ifscCode} onChange={(e) => setIfscCode(e.target.value.toUpperCase())} />
            <Input label="Opening Balance" type="number" step="0.01" value={openingBalance} onChange={(e) => setOpeningBalance(e.target.value)} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button disabled={!accountName} isLoading={createMutation.isPending} onClick={() => createMutation.mutate()}>
              Save Account
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 3. ACCOUNT DIRECTORY (CHART OF ACCOUNTS)
// ---------------------------------------------------------------------------

export function AccountDirectoryPage() {
  const { activeOrg } = useAuth();
  const { showToast } = useToast();
  const qc = useQueryClient();

  const [modalOpen, setModalOpen] = useState(false);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [accountGroup, setAccountGroup] = useState<'assets' | 'liabilities' | 'income' | 'expenses' | 'equity'>('expenses');
  const [subGroup, setSubGroup] = useState('');

  const accountsQ = useQuery({
    queryKey: ['coa-accounts', activeOrg?.organizationId],
    queryFn: () =>
      apiClient.get<{
        items: Array<{
          id: string;
          code: string;
          name: string;
          accountGroup: string;
          subGroup: string | null;
          normalBalance: string;
          isSystem: boolean;
        }>;
      }>('/books/accounts'),
  });

  const createMutation = useMutation({
    mutationFn: () => apiClient.post('/books/accounts', { code, name, accountGroup, subGroup }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['coa-accounts'] });
      showToast('success', 'Sub-account added');
      setModalOpen(false);
      setCode('');
      setName('');
    },
    onError: (e) => showToast('error', 'Failed', e instanceof ApiClientError ? e.message : undefined),
  });

  return (
    <div className="space-y-5">
      <PageHeader
        title="Account Directory"
        subtitle="Pre-seeded Indian Chart of Accounts (Assets, Liabilities, Income, Expenses, Equity) + custom sub-accounts"
        actions={
          <Button onClick={() => setModalOpen(true)}>
            <Plus className="h-4 w-4" />
            Add Sub-Account
          </Button>
        }
      />

      <Card className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-surface-subtle border-b border-line text-left">
            <tr>
              <th className="px-4 py-3 font-medium">Code</th>
              <th className="px-4 py-3 font-medium">Account Name</th>
              <th className="px-4 py-3 font-medium">Group</th>
              <th className="px-4 py-3 font-medium">Sub-Group</th>
              <th className="px-4 py-3 font-medium">Normal Balance</th>
              <th className="px-4 py-3 font-medium">Origin</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {(accountsQ.data?.items ?? []).map((a) => (
              <tr key={a.id}>
                <td className="px-4 py-3 font-mono font-semibold">{a.code}</td>
                <td className="px-4 py-3 font-medium text-ink">{a.name}</td>
                <td className="px-4 py-3 uppercase text-xs font-semibold">{a.accountGroup}</td>
                <td className="px-4 py-3 text-ink-secondary">{a.subGroup || '—'}</td>
                <td className="px-4 py-3 uppercase text-xs">{a.normalBalance}</td>
                <td className="px-4 py-3">
                  <Badge variant={a.isSystem ? 'neutral' : 'info'}>{a.isSystem ? 'Standard' : 'Custom'}</Badge>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Create Custom Sub-Account">
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-3">
            <Input label="Code" placeholder="5210" value={code} onChange={(e) => setCode(e.target.value)} />
            <div className="col-span-2">
              <Input label="Account Name" placeholder="Warehouse Electricity" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Select label="Account Group" value={accountGroup} onChange={(e) => setAccountGroup(e.target.value as typeof accountGroup)}>
              <option value="assets">Assets</option>
              <option value="liabilities">Liabilities</option>
              <option value="income">Income</option>
              <option value="expenses">Expenses</option>
              <option value="equity">Equity</option>
            </Select>
            <Input label="Sub-Group" placeholder="Utilities" value={subGroup} onChange={(e) => setSubGroup(e.target.value)} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button disabled={!code || !name} isLoading={createMutation.isPending} onClick={() => createMutation.mutate()}>
              Save Account
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 4. JOURNAL VOUCHERS (DOUBLE-ENTRY)
// ---------------------------------------------------------------------------

export function JournalVouchersPage() {
  const { activeOrg } = useAuth();
  const { showToast } = useToast();
  const qc = useQueryClient();
  const currency = activeOrg?.currency || 'INR';

  const [modalOpen, setModalOpen] = useState(false);
  const [voucherDate, setVoucherDate] = useState(todayIso());
  const [narration, setNarration] = useState('');
  const [lines, setLines] = useState([
    { accountId: '', debitAmount: '0', creditAmount: '0', description: '' },
    { accountId: '', debitAmount: '0', creditAmount: '0', description: '' },
  ]);

  const jvQ = useQuery({
    queryKey: ['journal-vouchers', activeOrg?.organizationId],
    queryFn: () =>
      apiClient.get<{
        items: Array<{
          id: string;
          voucherNumber: string;
          voucherDate: string;
          narration: string;
          totalDebit: string;
          totalCredit: string;
          lines: Array<{ id: string; accountCode: string; accountName: string; debitAmount: string; creditAmount: string }>;
        }>;
      }>('/books/journals'),
  });

  const coaQ = useQuery({
    queryKey: ['coa-jv', activeOrg?.organizationId],
    queryFn: () => apiClient.get<{ items: Array<{ id: string; code: string; name: string }> }>('/books/accounts'),
    enabled: modalOpen,
  });

  const totals = useMemo(() => {
    const dr = lines.reduce((s, l) => s + Number(l.debitAmount || 0), 0);
    const cr = lines.reduce((s, l) => s + Number(l.creditAmount || 0), 0);
    return { dr, cr, balanced: dr > 0 && Math.abs(dr - cr) < 0.005 };
  }, [lines]);

  const createMutation = useMutation({
    mutationFn: () =>
      apiClient.post('/books/journals', {
        voucherDate,
        narration,
        lines: lines.map((l) => ({
          accountId: l.accountId,
          debitAmount: Number(l.debitAmount || 0),
          creditAmount: Number(l.creditAmount || 0),
          description: l.description || undefined,
        })),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['journal-vouchers'] });
      showToast('success', 'Journal voucher posted');
      setModalOpen(false);
    },
    onError: (e) => showToast('error', 'Failed', e instanceof ApiClientError ? e.message : undefined),
  });

  return (
    <div className="space-y-5">
      <PageHeader
        title="Journal Vouchers"
        subtitle="Double-entry accounting vouchers enforcing Total Debit === Total Credit"
        actions={
          <Button onClick={() => setModalOpen(true)}>
            <Plus className="h-4 w-4" />
            New Journal Voucher
          </Button>
        }
      />

      <Card className="divide-y divide-line">
        {(jvQ.data?.items ?? []).map((jv) => (
          <div key={jv.id} className="p-4 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-semibold text-sm text-ink">
                {jv.voucherNumber} · {formatDate(jv.voucherDate)}
              </div>
              <div className="text-sm font-semibold text-brand">
                {formatCurrency(jv.totalDebit, currency)} Dr / Cr
              </div>
            </div>
            <p className="text-xs text-ink-secondary">{jv.narration}</p>
            <div className="text-xs bg-surface-subtle rounded border border-line p-2 space-y-1">
              {jv.lines.map((l) => (
                <div key={l.id} className="flex justify-between">
                  <span>{l.accountCode} · {l.accountName}</span>
                  <span className="font-mono">
                    {Number(l.debitAmount) > 0 ? `Dr ${formatCurrency(l.debitAmount, currency)}` : `Cr ${formatCurrency(l.creditAmount, currency)}`}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ))}
        {(jvQ.data?.items ?? []).length === 0 && (
          <div className="p-8 text-center text-sm text-ink-secondary">
            No journal vouchers posted yet.
          </div>
        )}
      </Card>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Post Double-Entry Journal Voucher" maxWidth="max-w-2xl">
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Input label="Voucher Date" type="date" value={voucherDate} onChange={(e) => setVoucherDate(e.target.value)} />
            <div className="sm:col-span-2">
              <Input label="Narration" value={narration} onChange={(e) => setNarration(e.target.value)} placeholder="Monthly depreciation / Accrual adjustment" />
            </div>
          </div>

          <div className="space-y-2 border-t border-line pt-3">
            {lines.map((l, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-end">
                <div className="col-span-6">
                  <Select
                    label={idx === 0 ? 'Account' : undefined}
                    value={l.accountId}
                    onChange={(e) =>
                      setLines((prev) => prev.map((r, i) => (i === idx ? { ...r, accountId: e.target.value } : r)))
                    }
                  >
                    <option value="">Select Account...</option>
                    {(coaQ.data?.items ?? []).map((a) => (
                      <option key={a.id} value={a.id}>{a.code} · {a.name}</option>
                    ))}
                  </Select>
                </div>
                <div className="col-span-2">
                  <Input
                    label={idx === 0 ? 'Debit' : undefined}
                    type="number"
                    min="0"
                    step="0.01"
                    value={l.debitAmount}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, debitAmount: e.target.value, creditAmount: Number(e.target.value) > 0 ? '0' : r.creditAmount } : r)),
                      )
                    }
                  />
                </div>
                <div className="col-span-3">
                  <Input
                    label={idx === 0 ? 'Credit' : undefined}
                    type="number"
                    min="0"
                    step="0.01"
                    value={l.creditAmount}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, creditAmount: e.target.value, debitAmount: Number(e.target.value) > 0 ? '0' : r.debitAmount } : r)),
                      )
                    }
                  />
                </div>
                <div className="col-span-1">
                  {lines.length > 2 && (
                    <button
                      type="button"
                      onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                      className="p-2 text-ink-muted hover:text-red-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setLines((p) => [...p, { accountId: '', debitAmount: '0', creditAmount: '0', description: '' }])}
            >
              + Add Line
            </Button>
          </div>

          <div className="flex items-center justify-between pt-3 border-t border-line text-sm">
            <div>
              Debit: <strong>{formatCurrency(totals.dr, currency)}</strong> · Credit: <strong>{formatCurrency(totals.cr, currency)}</strong>{' '}
              {totals.balanced ? (
                <Badge variant="success">Balanced</Badge>
              ) : (
                <Badge variant="danger">Must Balance</Badge>
              )}
            </div>
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => setModalOpen(false)}>Cancel</Button>
              <Button
                disabled={!totals.balanced || !narration || lines.some((l) => !l.accountId)}
                isLoading={createMutation.isPending}
                onClick={() => createMutation.mutate()}
              >
                Post Voucher
              </Button>
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 5. PERIOD LOCK
// ---------------------------------------------------------------------------

export function PeriodLockPage() {
  const { activeOrg } = useAuth();
  const { showToast } = useToast();
  const qc = useQueryClient();

  const orgQ = useQuery({
    queryKey: ['org-period-lock', activeOrg?.organizationId],
    queryFn: () =>
      apiClient.get<{ settings: { periodLockDate?: string | null } }>('/organizations/current'),
  });

  const [lockDate, setLockDate] = useState('');
  useEffect(() => {
    if (orgQ.data?.settings?.periodLockDate !== undefined) {
      setLockDate(orgQ.data.settings.periodLockDate || '');
    }
  }, [orgQ.data]);

  const saveMutation = useMutation({
    mutationFn: (dateVal: string | null) =>
      apiClient.put('/organizations/settings', { periodLockDate: dateVal }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['org-period-lock'] });
      showToast('success', 'Accounting period lock updated');
    },
    onError: (e) => showToast('error', 'Failed', e instanceof ApiClientError ? e.message : undefined),
  });

  return (
    <div className="space-y-5 max-w-2xl">
      <PageHeader
        title="Period Lock"
        subtitle="Protect closed GST months and financial years by blocking edits on or before the lock date"
      />
      <Card className="p-6 space-y-4">
        <div className="flex items-start gap-3 p-3 rounded-lg bg-surface-subtle border border-line text-xs text-ink-secondary">
          <Lock className="h-4 w-4 text-brand shrink-0 mt-0.5" />
          <span>
            When a lock date is active, creating, modifying, finalizing, or soft-deleting any Sales Invoice, Purchase Bill, Payment, Expense, or Journal Voucher dated on or before the lock date will be rejected automatically.
          </span>
        </div>
        <Input
          label="Lock Transactions On or Before Date"
          type="date"
          value={lockDate}
          onChange={(e) => setLockDate(e.target.value)}
        />
        <div className="flex justify-between gap-3 pt-2">
          <Button variant="secondary" onClick={() => saveMutation.mutate(null)} isLoading={saveMutation.isPending}>
            Clear Period Lock
          </Button>
          <Button disabled={!lockDate} onClick={() => saveMutation.mutate(lockDate)} isLoading={saveMutation.isPending}>
            <Lock className="h-4 w-4" />
            Enforce Period Lock
          </Button>
        </div>
      </Card>
    </div>
  );
}
