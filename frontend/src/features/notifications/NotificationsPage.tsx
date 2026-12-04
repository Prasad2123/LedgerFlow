import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, PageHeader } from '../../components/ui/Card';
import { DataTable, type ColumnDef } from '../../components/ui/DataTable';
import { Select } from '../../components/ui/Select';
import { useToast } from '../../providers/ToastProvider';
import { apiClient, ApiClientError } from '../../services/apiClient';
import type { PaginatedData } from '../../types/api';
import { formatDate } from '../../utils/format';

interface NotificationRow {
  id: string;
  eventType: string;
  title: string;
  message: string;
  severity: string;
  isRead: boolean;
  createdAt: string;
}

export function NotificationsPage() {
  const { showToast } = useToast();
  const qc = useQueryClient();

  const [page, setPage] = useState(1);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [typeFilter, setTypeFilter] = useState('');

  const listQ = useQuery({
    queryKey: ['notifications-page', page, unreadOnly, typeFilter],
    queryFn: () => {
      const p = new URLSearchParams({
        page: String(page),
        limit: '20',
        unreadOnly: String(unreadOnly),
      });
      if (typeFilter) p.set('type', typeFilter);
      return apiClient.get<PaginatedData<NotificationRow> & { unreadCount: number }>(
        `/notifications?${p.toString()}`,
      );
    },
  });

  const refreshMutation = useMutation({
    mutationFn: () => apiClient.post('/notifications/refresh'),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['notifications-page'] });
      qc.invalidateQueries({ queryKey: ['notifications-bell'] });
      showToast('success', 'Operational alerts scanned & refreshed');
    },
    onError: (err) => {
      showToast('error', 'Refresh failed', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  const markReadMutation = useMutation({
    mutationFn: (id: string) => apiClient.post(`/notifications/${id}/read`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['notifications-page'] });
      qc.invalidateQueries({ queryKey: ['notifications-bell'] });
    },
  });

  const markAllMutation = useMutation({
    mutationFn: () => apiClient.post('/notifications/mark-all-read'),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['notifications-page'] });
      qc.invalidateQueries({ queryKey: ['notifications-bell'] });
      showToast('success', 'All notifications marked read');
    },
  });

  const columns: ColumnDef<NotificationRow>[] = [
    {
      key: 'title',
      header: 'Alert',
      render: (n) => (
        <div className="flex items-start gap-2.5">
          <Bell className={`w-4 h-4 mt-0.5 ${n.isRead ? 'text-ink-muted' : 'text-brand'}`} />
          <div>
            <p className={`text-sm ${n.isRead ? 'text-ink-secondary' : 'font-semibold text-ink'}`}>
              {n.title}
            </p>
            <p className="text-xs text-ink-muted mt-0.5">{n.message}</p>
          </div>
        </div>
      ),
    },
    {
      key: 'eventType',
      header: 'Category',
      render: (n) => (
        <Badge variant={n.severity === 'critical' || n.severity === 'danger' ? 'danger' : 'warning'}>
          {n.eventType.replace(/_/g, ' ')}
        </Badge>
      ),
    },
    { key: 'createdAt', header: 'Date', render: (n) => formatDate(n.createdAt) },
    {
      key: 'actions',
      header: 'Status',
      align: 'right',
      render: (n) =>
        n.isRead ? (
          <span className="text-xs text-ink-muted">Read</span>
        ) : (
          <Button size="sm" variant="secondary" onClick={() => markReadMutation.mutate(n.id)}>
            Mark Read
          </Button>
        ),
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Notifications & Operational Alerts"
        subtitle={`Unread alerts: ${listQ.data?.unreadCount ?? 0}`}
        actions={
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => refreshMutation.mutate()} isLoading={refreshMutation.isPending}>
              <RefreshCw className="w-4 h-4 mr-1.5" />
              Scan Alerts
            </Button>
            <Button onClick={() => markAllMutation.mutate()} isLoading={markAllMutation.isPending}>
              <CheckCheck className="w-4 h-4 mr-1.5" />
              Mark All Read
            </Button>
          </div>
        }
      />

      <Card className="p-0 overflow-hidden">
        <DataTable
          columns={columns}
          data={listQ.data?.items ?? []}
          rowKey={(n) => n.id}
          isLoading={listQ.isLoading}
          pagination={listQ.data?.pagination}
          onPageChange={setPage}
          emptyTitle="No notifications"
          emptyMessage="Click Scan Alerts to generate low-stock, near-expiry, and overdue invoice alerts."
          filters={
            <div className="flex flex-wrap items-center gap-3">
              <div className="w-44">
                <Select
                  value={typeFilter}
                  onChange={(e) => {
                    setTypeFilter(e.target.value);
                    setPage(1);
                  }}
                >
                  <option value="">All Categories</option>
                  <option value="low_stock">Low Stock</option>
                  <option value="expiry_warning">Expiry Warning</option>
                  <option value="overdue_invoice">Overdue Invoice</option>
                  <option value="overdue_purchase">Overdue Bill</option>
                  <option value="approval_pending">Approval Pending</option>
                </Select>
              </div>
              <label className="flex items-center gap-1.5 text-xs text-ink-secondary cursor-pointer">
                <input
                  type="checkbox"
                  checked={unreadOnly}
                  onChange={(e) => {
                    setUnreadOnly(e.target.checked);
                    setPage(1);
                  }}
                />
                Unread Only
              </label>
            </div>
          }
        />
      </Card>
    </div>
  );
}
