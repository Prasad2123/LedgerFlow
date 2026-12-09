import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Edit2, Plus, Tag, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { QuickAddCustomerModal, QuickAddProductModal } from '../../components/quick-add';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, PageHeader } from '../../components/ui/Card';
import { DataTable, type ColumnDef } from '../../components/ui/DataTable';
import { Input } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { Select } from '../../components/ui/Select';
import { useAuth } from '../../providers/AuthProvider';
import { useToast } from '../../providers/ToastProvider';
import { apiClient, ApiClientError } from '../../services/apiClient';
import type { Customer, PaginatedData, Product } from '../../types/api';
import { formatSellingPrice } from '../../utils/format';
import { mergeCreated } from '../../utils/queryInvalidation';

interface PriceListSummary {
  id: string;
  name: string;
  customerId: string | null;
  customerName: string | null;
  isActive: boolean;
  itemCount: number;
}

interface PriceListDetail extends PriceListSummary {
  items: Array<{
    id: string;
    productId: string;
    productName: string;
    sku: string;
    standardPrice: string;
    minQuantity: string;
    customPrice: string | null;
    discountPercent: string;
  }>;
}

interface RuleDraft {
  productId: string;
  minQuantity: string;
  customPrice: string;
  discountPercent: string;
}

export function PriceListsPage() {
  const { activeOrg, hasPermission } = useAuth();
  const { showToast } = useToast();
  const qc = useQueryClient();
  const canManage = hasPermission('customers:manage');
  const currency = activeOrg?.currency || 'INR';

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [rules, setRules] = useState<RuleDraft[]>([
    { productId: '', minQuantity: '1', customPrice: '', discountPercent: '0' },
  ]);
  const [custQuickOpen, setCustQuickOpen] = useState(false);
  const [custInitialName, setCustInitialName] = useState('');
  const [prodQuickOpen, setProdQuickOpen] = useState(false);
  const [prodInitialName, setProdInitialName] = useState('');
  const [pendingRuleIdx, setPendingRuleIdx] = useState<number | null>(null);
  const [extraCustomers, setExtraCustomers] = useState<Customer[]>([]);
  const [extraProducts, setExtraProducts] = useState<Product[]>([]);

  const listQ = useQuery({
    queryKey: ['price-lists'],
    queryFn: () => apiClient.get<PriceListSummary[]>('/price-lists'),
  });

  const customersQ = useQuery({
    queryKey: ['customers-lookup-pl'],
    enabled: modalOpen,
    queryFn: () => apiClient.get<PaginatedData<Customer>>('/customers?limit=200'),
  });

  const productsQ = useQuery({
    queryKey: ['products-lookup-pl'],
    enabled: modalOpen,
    queryFn: () => apiClient.get<PaginatedData<Product>>('/products?limit=200&status=active'),
  });

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload = {
        name,
        customerId: customerId || null,
        items: rules
          .filter((r) => r.productId)
          .map((r) => ({
            productId: r.productId,
            minQuantity: Number(r.minQuantity || 1),
            customPrice: r.customPrice ? Number(r.customPrice) : null,
            discountPercent: Number(r.discountPercent || 0),
          })),
      };
      return editingId
        ? apiClient.put(`/price-lists/${editingId}`, payload)
        : apiClient.post('/price-lists', payload);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['price-lists'] });
      setModalOpen(false);
      showToast('success', editingId ? 'Price list updated' : 'Price list created');
    },
    onError: (err) => {
      showToast('error', 'Save failed', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  const openCreate = () => {
    setEditingId(null);
    setName('');
    setCustomerId('');
    setRules([{ productId: '', minQuantity: '1', customPrice: '', discountPercent: '0' }]);
    setModalOpen(true);
  };

  const openEdit = async (id: string) => {
    try {
      const detail = await apiClient.get<PriceListDetail>(`/price-lists/${id}`);
      setEditingId(id);
      setName(detail.name);
      setCustomerId(detail.customerId ?? '');
      setRules(
        detail.items.length > 0
          ? detail.items.map((it) => ({
              productId: it.productId,
              minQuantity: it.minQuantity,
              customPrice: it.customPrice ?? '',
              discountPercent: it.discountPercent,
            }))
          : [{ productId: '', minQuantity: '1', customPrice: '', discountPercent: '0' }],
      );
      setModalOpen(true);
    } catch (err) {
      showToast('error', 'Could not load price list', err instanceof ApiClientError ? err.message : undefined);
    }
  };

  const columns: ColumnDef<PriceListSummary>[] = [
    {
      key: 'name',
      header: 'Price List Name',
      render: (p) => (
        <div className="flex items-center gap-2">
          <Tag className="w-4 h-4 text-brand" />
          <span className="font-medium text-ink">{p.name}</span>
        </div>
      ),
    },
    {
      key: 'customerName',
      header: 'Assigned Customer',
      render: (p) => p.customerName || <span className="text-xs text-ink-muted">General / Unassigned</span>,
    },
    { key: 'itemCount', header: 'Product Rules', align: 'right', render: (p) => String(p.itemCount) },
    {
      key: 'isActive',
      header: 'Status',
      render: (p) => <Badge variant={p.isActive ? 'success' : 'neutral'}>{p.isActive ? 'Active' : 'Inactive'}</Badge>,
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (p) =>
        canManage ? (
          <Button size="sm" variant="ghost" onClick={() => openEdit(p.id)}>
            <Edit2 className="w-3.5 h-3.5 mr-1" />
            Edit Rules
          </Button>
        ) : null,
    },
  ];

  const products = productsQ.data?.items ?? [];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Customer Price Lists"
        subtitle="Configure custom product pricing and tier discounts applied automatically during invoicing"
        actions={
          canManage ? (
            <Button onClick={openCreate}>
              <Plus className="w-4 h-4 mr-1.5" />
              New Price List
            </Button>
          ) : undefined
        }
      />

      <Card className="p-0 overflow-hidden">
        <DataTable
          columns={columns}
          data={listQ.data ?? []}
          rowKey={(p) => p.id}
          isLoading={listQ.isLoading}
          emptyTitle="No custom price lists configured"
        />
      </Card>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingId ? 'Edit Customer Price List' : 'Create Customer Price List'}
        maxWidth="max-w-3xl"
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            saveMutation.mutate();
          }}
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Price List Name"
              required
              placeholder="e.g. Wholesale Tier A"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <Select
              label="Assign Customer (Optional)"
              value={customerId}
              onChange={(e) => setCustomerId(e.target.value)}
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
              <option value="">Any / Shared List</option>
              {mergeCreated(customersQ.data?.items, extraCustomers).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-ink">Product Pricing Rules</label>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() =>
                  setRules((p) => [
                    ...p,
                    { productId: '', minQuantity: '1', customPrice: '', discountPercent: '0' },
                  ])
                }
              >
                + Add Product
              </Button>
            </div>
            {rules.map((r, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-end">
                <div className="col-span-5">
                  <Select
                    value={r.productId}
                    onChange={(e) =>
                      setRules((p) =>
                        p.map((x, i) => (i === idx ? { ...x, productId: e.target.value } : x)),
                      )
                    }
                    addNewLabel="Add New Product"
                    onAddNew={
                      hasPermission('products:create')
                        ? (q) => {
                            setProdInitialName(q);
                            setPendingRuleIdx(idx);
                            setProdQuickOpen(true);
                          }
                        : undefined
                    }
                  >
                    <option value="">Select product...</option>
                    {mergeCreated(products, extraProducts).map((pr) => (
                      <option key={pr.id} value={pr.id}>
                        {pr.name} ({formatSellingPrice(pr.sellingPrice, currency)})
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="col-span-2">
                  <Input
                    label={idx === 0 ? 'Min Qty' : undefined}
                    type="number"
                    min="1"
                    step="0.01"
                    value={r.minQuantity}
                    onChange={(e) =>
                      setRules((p) =>
                        p.map((x, i) => (i === idx ? { ...x, minQuantity: e.target.value } : x)),
                      )
                    }
                  />
                </div>
                <div className="col-span-2">
                  <Input
                    label={idx === 0 ? 'Custom Rate' : undefined}
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="Fixed ₹"
                    value={r.customPrice}
                    onChange={(e) =>
                      setRules((p) =>
                        p.map((x, i) => (i === idx ? { ...x, customPrice: e.target.value } : x)),
                      )
                    }
                  />
                </div>
                <div className="col-span-2">
                  <Input
                    label={idx === 0 ? 'Disc %' : undefined}
                    type="number"
                    min="0"
                    max="100"
                    step="0.01"
                    value={r.discountPercent}
                    onChange={(e) =>
                      setRules((p) =>
                        p.map((x, i) => (i === idx ? { ...x, discountPercent: e.target.value } : x)),
                      )
                    }
                  />
                </div>
                <div className="col-span-1 flex justify-end">
                  {rules.length > 1 && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => setRules((p) => p.filter((_, i) => i !== idx))}
                    >
                      <Trash2 className="w-4 h-4 text-status-danger" />
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" isLoading={saveMutation.isPending}>
              {editingId ? 'Save Changes' : 'Create Price List'}
            </Button>
          </div>
        </form>
      </Modal>

      <QuickAddCustomerModal
        open={custQuickOpen}
        onClose={() => setCustQuickOpen(false)}
        initialName={custInitialName}
        onCreated={(cust) => {
          setExtraCustomers((p) => [...p, cust]);
          setCustomerId(cust.id);
        }}
      />
      <QuickAddProductModal
        open={prodQuickOpen}
        onClose={() => {
          setProdQuickOpen(false);
          setPendingRuleIdx(null);
        }}
        initialName={prodInitialName}
        onCreated={(prod) => {
          setExtraProducts((p) => [...p, prod]);
          if (pendingRuleIdx !== null) {
            setRules((prev) =>
              prev.map((x, i) => (i === pendingRuleIdx ? { ...x, productId: prod.id } : x)),
            );
          }
          setPendingRuleIdx(null);
        }}
      />
    </div>
  );
}
