import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, Edit2, Plus } from 'lucide-react';
import { useState } from 'react';
import { Button } from '../../components/ui/Button';
import { Card, PageHeader, StatusBadge } from '../../components/ui/Card';
import { Input } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { syncEntity } from '../../lib/syncCache';
import { useAuth } from '../../providers/AuthProvider';
import { useToast } from '../../providers/ToastProvider';
import { apiClient, ApiClientError } from '../../services/apiClient';
import type { Category, Unit } from '../../types/api';

export function CategoriesUnitsPage() {
  const { activeOrg, hasPermission } = useAuth();
  const { showToast } = useToast();
  const qc = useQueryClient();

  const [catModal, setCatModal] = useState(false);
  const [editingCat, setEditingCat] = useState<Category | null>(null);
  const [catName, setCatName] = useState('');
  const [catDesc, setCatDesc] = useState('');

  const [unitModal, setUnitModal] = useState(false);
  const [unitName, setUnitName] = useState('');
  const [unitShort, setUnitShort] = useState('');

  const categoriesQ = useQuery({
    queryKey: ['categories', activeOrg?.organizationId],
    queryFn: () => apiClient.get<Category[]>('/categories'),
  });

  const unitsQ = useQuery({
    queryKey: ['units', activeOrg?.organizationId],
    queryFn: () => apiClient.get<Unit[]>('/units'),
  });

  const saveCat = useMutation({
    mutationFn: () =>
      editingCat
        ? apiClient.put(`/categories/${editingCat.id}`, { name: catName, description: catDesc })
        : apiClient.post('/categories', { name: catName, description: catDesc }),
    onSuccess: () => {
      syncEntity(qc, 'categories', { businessId: activeOrg?.organizationId });
      showToast('success', editingCat ? 'Category updated' : 'Category created');
      setCatModal(false);
    },
    onError: (err) => {
      showToast('error', 'Failed', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  const archiveCat = useMutation({
    mutationFn: (id: string) => apiClient.delete(`/categories/${id}`),
    onSuccess: () => {
      syncEntity(qc, 'categories', { businessId: activeOrg?.organizationId });
      showToast('success', 'Category archived');
    },
  });

  const saveUnit = useMutation({
    mutationFn: () => apiClient.post('/units', { name: unitName, shortName: unitShort }),
    onSuccess: () => {
      syncEntity(qc, 'units', { businessId: activeOrg?.organizationId });
      showToast('success', 'Custom unit created');
      setUnitModal(false);
      setUnitName('');
      setUnitShort('');
    },
    onError: (err) => {
      showToast('error', 'Failed', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Categories &amp; Units"
        subtitle="Organize your product catalog and measurement units"
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-ink">Product Categories</h2>
            {hasPermission('products:create') && (
              <Button
                size="sm"
                onClick={() => {
                  setEditingCat(null);
                  setCatName('');
                  setCatDesc('');
                  setCatModal(true);
                }}
              >
                <Plus className="h-3.5 w-3.5" />
                Add Category
              </Button>
            )}
          </div>
          <div className="divide-y divide-line">
            {categoriesQ.data?.length ? (
              categoriesQ.data.map((c) => (
                <div key={c.id} className="py-3 flex items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-medium text-ink">{c.name}</p>
                    {c.description && <p className="text-xs text-ink-secondary">{c.description}</p>}
                  </div>
                  {hasPermission('products:update') && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingCat(c);
                          setCatName(c.name);
                          setCatDesc(c.description || '');
                          setCatModal(true);
                        }}
                        className="p-1.5 rounded text-ink-secondary hover:bg-surface-bg"
                      >
                        <Edit2 className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => archiveCat.mutate(c.id)}
                        className="p-1.5 rounded text-ink-secondary hover:bg-status-errorBg hover:text-status-errorText"
                      >
                        <Archive className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </div>
              ))
            ) : (
              <p className="text-xs text-ink-secondary py-6 text-center">No categories added yet</p>
            )}
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-ink">Units of Measurement</h2>
            {hasPermission('products:create') && (
              <Button size="sm" onClick={() => setUnitModal(true)}>
                <Plus className="h-3.5 w-3.5" />
                Custom Unit
              </Button>
            )}
          </div>
          <div className="divide-y divide-line">
            {unitsQ.data?.map((u) => (
              <div key={u.id} className="py-2.5 flex items-center justify-between">
                <div>
                  <span className="text-sm font-medium text-ink">{u.name}</span>
                  <span className="ml-2 text-xs text-ink-secondary">({u.shortName})</span>
                </div>
                <StatusBadge status={u.isSystem ? 'system' : 'custom'} />
              </div>
            ))}
          </div>
        </Card>
      </div>

      <Modal
        open={catModal}
        onClose={() => setCatModal(false)}
        title={editingCat ? 'Edit Category' : 'New Category'}
      >
        <div className="space-y-4">
          <Input
            label="Category Name"
            required
            value={catName}
            onChange={(e) => setCatName(e.target.value)}
          />
          <Input
            label="Description"
            value={catDesc}
            onChange={(e) => setCatDesc(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setCatModal(false)}>
              Cancel
            </Button>
            <Button onClick={() => saveCat.mutate()} isLoading={saveCat.isPending}>
              Save
            </Button>
          </div>
        </div>
      </Modal>

      <Modal open={unitModal} onClose={() => setUnitModal(false)} title="Create Custom Unit">
        <div className="space-y-4">
          <Input
            label="Unit Name"
            required
            placeholder="Carton"
            value={unitName}
            onChange={(e) => setUnitName(e.target.value)}
          />
          <Input
            label="Short Code"
            required
            placeholder="CTN"
            value={unitShort}
            onChange={(e) => setUnitShort(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setUnitModal(false)}>
              Cancel
            </Button>
            <Button onClick={() => saveUnit.mutate()} isLoading={saveUnit.isPending}>
              Create Unit
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
