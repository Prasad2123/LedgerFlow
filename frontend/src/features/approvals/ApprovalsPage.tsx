import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ShieldCheck, X } from 'lucide-react';
import { useState } from 'react';
import { StatusBadge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, PageHeader } from '../../components/ui/Card';
import { DataTable, type ColumnDef } from '../../components/ui/DataTable';
import { Modal } from '../../components/ui/Modal';
import { Select } from '../../components/ui/Select';
import { Textarea } from '../../components/ui/Textarea';
import { useToast } from '../../providers/ToastProvider';
import { apiClient, ApiClientError } from '../../services/apiClient';
import type { ApprovalRequest, PaginatedData } from '../../types/api';
import { formatDate } from '../../utils/format';

export function ApprovalsPage() {
  const { showToast } = useToast();
  const qc = useQueryClient();

  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState('pending');
  const [typeFilter, setTypeFilter] = useState('');
  const [decisionTarget, setDecisionTarget] = useState<{
    req: ApprovalRequest;
    action: 'approve' | 'reject';
  } | null>(null);
  const [reviewNotes, setReviewNotes] = useState('');

  const listQ = useQuery({
    queryKey: ['approvals', page, statusFilter, typeFilter],
    queryFn: () => {
      const p = new URLSearchParams({ page: String(page), limit: '20' });
      if (statusFilter) p.set('status', statusFilter);
      if (typeFilter) p.set('requestType', typeFilter);
      return apiClient.get<PaginatedData<ApprovalRequest>>(`/approvals?${p.toString()}`);
    },
  });

  const decideMutation = useMutation({
    mutationFn: () =>
      apiClient.post(`/approvals/${decisionTarget!.req.id}/${decisionTarget!.action}`, {
        reviewNotes: reviewNotes || undefined,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['approvals'] });
      qc.invalidateQueries({ queryKey: ['stock-counts'] });
      qc.invalidateQueries({ queryKey: ['purchase-orders'] });
      qc.invalidateQueries({ queryKey: ['expenses'] });
      qc.invalidateQueries({ queryKey: ['dashboard-summary'] });
      setDecisionTarget(null);
      setReviewNotes('');
      showToast('success', 'Decision recorded');
    },
    onError: (err) => {
      showToast('error', 'Decision failed', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  const columns: ColumnDef<ApprovalRequest>[] = [
    {
      key: 'entityType',
      header: 'Type',
      render: (r) => (
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-brand" />
          <span className="capitalize font-medium text-ink">
            {String(r.entityType || r.requestType).replace(/_/g, ' ')}
          </span>
        </div>
      ),
    },
    {
      key: 'entityNumber',
      header: 'Reference #',
      render: (r) => <span className="font-mono text-xs">{r.entityNumber || r.entityId.slice(0, 8)}</span>,
    },
    { key: 'requestedByName', header: 'Requested By', render: (r) => r.requestedByName },
    { key: 'reason', header: 'Details / Reason', render: (r) => <span className="text-xs text-ink-secondary">{r.reason || 'Approval requested'}</span> },
    { key: 'createdAt', header: 'Submitted', render: (r) => formatDate(r.createdAt) },
    { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (r) =>
        r.status === 'pending' ? (
          <div className="flex justify-end gap-1.5">
            <Button
              size="sm"
              variant="primary"
              onClick={() => {
                setDecisionTarget({ req: r, action: 'approve' });
                setReviewNotes('');
              }}
            >
              <Check className="w-3.5 h-3.5 mr-1" />
              Approve
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setDecisionTarget({ req: r, action: 'reject' });
                setReviewNotes('');
              }}
            >
              <X className="w-3.5 h-3.5 text-status-danger" />
            </Button>
          </div>
        ) : (
          <span className="text-xs text-ink-muted">{r.reviewNotes || 'Reviewed'}</span>
        ),
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Approval Queue"
        subtitle="Review and authorize stock count variances, purchase orders, discounts, and expenses"
      />

      <Card className="p-0 overflow-hidden">
        <DataTable
          columns={columns}
          data={listQ.data?.items ?? []}
          rowKey={(r) => r.id}
          isLoading={listQ.isLoading}
          pagination={listQ.data?.pagination}
          onPageChange={setPage}
          emptyTitle="No approval requests"
          emptyMessage="Requests submitted by staff for POs, stock counts, or expenses appear here."
          filters={
            <div className="flex flex-wrap gap-2">
              <div className="w-40">
                <Select
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value);
                    setPage(1);
                  }}
                >
                  <option value="pending">Pending</option>
                  <option value="approved">Approved</option>
                  <option value="rejected">Rejected</option>
                  <option value="all">All Statuses</option>
                </Select>
              </div>
              <div className="w-44">
                <Select
                  value={typeFilter}
                  onChange={(e) => {
                    setTypeFilter(e.target.value);
                    setPage(1);
                  }}
                >
                  <option value="">All Types</option>
                  <option value="stock_count">Stock Count</option>
                  <option value="purchase_order">Purchase Order</option>
                  <option value="expense">Expense</option>
                  <option value="invoice_discount">Invoice Discount</option>
                </Select>
              </div>
            </div>
          }
        />
      </Card>

      <Modal
        open={Boolean(decisionTarget)}
        onClose={() => setDecisionTarget(null)}
        title={decisionTarget?.action === 'approve' ? 'Approve Request' : 'Reject Request'}
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            decideMutation.mutate();
          }}
        >
          <p className="text-sm text-ink-secondary">
            {decisionTarget?.action === 'approve'
              ? 'Approving this request will immediately apply the underlying workflow change (e.g. posting stock variances or authorizing PO/expense).'
              : 'Rejecting this request will notify the requester and return the item without applying changes.'}
          </p>
          <Textarea
            label="Review Notes (Optional)"
            rows={2}
            value={reviewNotes}
            onChange={(e) => setReviewNotes(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setDecisionTarget(null)}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant={decisionTarget?.action === 'reject' ? 'danger' : 'primary'}
              isLoading={decideMutation.isPending}
            >
              Confirm {decisionTarget?.action === 'approve' ? 'Approval' : 'Rejection'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
