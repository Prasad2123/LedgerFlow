import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { useAuth } from '../../providers/AuthProvider';
import { useToast } from '../../providers/ToastProvider';
import { apiClient, ApiClientError } from '../../services/apiClient';
import type {
  Category,
  PaginatedData,
  Product,
  Supplier,
  Unit,
  Warehouse,
} from '../../types/api';
import { invalidateEntityQueries, mergeCreated } from '../../utils/queryInvalidation';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { Modal } from '../ui/Modal';
import { Select } from '../ui/Select';
import { Textarea } from '../ui/Textarea';
import { QuickAddCategoryModal } from './QuickAddCategoryModal';
import { QuickAddSupplierModal } from './QuickAddSupplierModal';
import { QuickAddUnitModal } from './QuickAddUnitModal';
import { QuickAddWarehouseModal } from './QuickAddWarehouseModal';

const optionalNonNegPrice = z.preprocess(
  (v) => {
    if (v === '' || v === null || v === undefined) return null;
    return v;
  },
  z.coerce.number().min(0, 'Must be >= 0').nullable(),
);

export const productFormSchema = z.object({
  name: z.string().trim().min(1, 'Product name is required'),
  sku: z.string().trim().min(1, 'SKU is required'),
  barcode: z.string().trim().optional(),
  hsnSac: z.string().trim().optional(),
  description: z.string().trim().optional(),
  categoryId: z.string().optional(),
  preferredSupplierId: z.string().optional(),
  warehouseId: z.string().optional(),
  unitId: z.string().uuid('Select a unit'),
  purchasePrice: z.coerce.number().min(0, 'Must be >= 0'),
  sellingPrice: optionalNonNegPrice.optional(),
  taxRate: z.coerce.number().min(0).max(100),
  isTaxExempt: z.boolean().default(false),
  trackBatches: z.boolean().default(false),
  openingStock: z.coerce.number().min(0).default(0),
  minStockLevel: z.coerce.number().min(0).default(0),
});

export type ProductFormValues = z.infer<typeof productFormSchema>;

function suggestSkuFromName(name: string): string {
  const prefix = name
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 12);
  if (!prefix) return '';
  const suffix = String(Math.floor(100 + Math.random() * 900));
  return `${prefix}-${suffix}`;
}

interface QuickAddProductModalProps {
  open: boolean;
  onClose: () => void;
  initialName?: string;
  editing?: Product | null;
  onCreated?: (product: Product) => void;
}

export function QuickAddProductModal({
  open,
  onClose,
  initialName = '',
  editing = null,
  onCreated,
}: QuickAddProductModalProps) {
  const { activeOrg, hasPermission } = useAuth();
  const { showToast } = useToast();
  const qc = useQueryClient();

  const [catQuickOpen, setCatQuickOpen] = useState(false);
  const [catInitial, setCatInitial] = useState('');
  const [unitQuickOpen, setUnitQuickOpen] = useState(false);
  const [unitInitial, setUnitInitial] = useState('');
  const [supQuickOpen, setSupQuickOpen] = useState(false);
  const [supInitial, setSupInitial] = useState('');
  const [whQuickOpen, setWhQuickOpen] = useState(false);
  const [whInitial, setWhInitial] = useState('');
  const [extraCats, setExtraCats] = useState<Category[]>([]);
  const [extraUnits, setExtraUnits] = useState<Unit[]>([]);
  const [extraSuppliers, setExtraSuppliers] = useState<Supplier[]>([]);
  const [extraWarehouses, setExtraWarehouses] = useState<Warehouse[]>([]);

  const categoriesQ = useQuery({
    queryKey: ['categories', activeOrg?.organizationId],
    queryFn: () => apiClient.get<Category[]>('/categories'),
    enabled: open,
  });

  const unitsQ = useQuery({
    queryKey: ['units', activeOrg?.organizationId],
    queryFn: () => apiClient.get<Unit[]>('/units'),
    enabled: open,
  });

  const suppliersQ = useQuery({
    queryKey: ['suppliers-select', activeOrg?.organizationId],
    queryFn: () => apiClient.get<PaginatedData<Supplier>>('/suppliers?limit=100&status=active'),
    enabled: open && hasPermission('suppliers:manage'),
  });

  const warehousesQ = useQuery({
    queryKey: ['warehouses-select', activeOrg?.organizationId],
    queryFn: () => apiClient.get<Warehouse[]>('/warehouses'),
    enabled: open && hasPermission('inventory:view'),
  });

  const form = useForm<ProductFormValues>({
    resolver: zodResolver(productFormSchema),
    defaultValues: {
      taxRate: 18,
      isTaxExempt: false,
      trackBatches: false,
      openingStock: 0,
      minStockLevel: 5,
    },
  });

  useEffect(() => {
    if (!open) return;
    if (editing) {
      form.reset({
        name: editing.name,
        sku: editing.sku,
        barcode: editing.barcode || '',
        hsnSac: editing.hsnSac || '',
        description: editing.description || '',
        categoryId: editing.categoryId || '',
        preferredSupplierId: editing.preferredSupplierId || '',
        warehouseId: '',
        unitId: editing.unitId,
        purchasePrice: Number(editing.purchasePrice),
        sellingPrice:
          editing.sellingPrice !== null &&
          editing.sellingPrice !== undefined &&
          String(editing.sellingPrice).trim() !== ''
            ? Number(editing.sellingPrice)
            : ('' as unknown as null),
        taxRate: Number(editing.taxRate),
        isTaxExempt: editing.isTaxExempt,
        trackBatches: Boolean(editing.trackBatches),
        openingStock: Number(editing.openingStock),
        minStockLevel: Number(editing.minStockLevel),
      });
    } else {
      form.reset({
        name: initialName,
        sku: initialName ? suggestSkuFromName(initialName) : '',
        barcode: '',
        hsnSac: '',
        description: '',
        categoryId: '',
        preferredSupplierId: '',
        warehouseId: warehousesQ.data?.find((w) => w.isDefault)?.id ?? warehousesQ.data?.[0]?.id ?? '',
        unitId: unitsQ.data?.[0]?.id ?? '',
        purchasePrice: 0,
        sellingPrice: '' as unknown as null,
        taxRate: 18,
        isTaxExempt: false,
        trackBatches: false,
        openingStock: 0,
        minStockLevel: 5,
      });
    }
  }, [open, editing, initialName]);

  // Populate default unit once loaded on create
  useEffect(() => {
    if (open && !editing && !form.getValues('unitId') && unitsQ.data?.[0]?.id) {
      form.setValue('unitId', unitsQ.data[0].id);
    }
  }, [open, editing, unitsQ.data, form]);

  const saveMutation = useMutation({
    mutationFn: async (values: ProductFormValues) => {
      const payload = {
        ...values,
        categoryId: values.categoryId || null,
        preferredSupplierId: values.preferredSupplierId || null,
        warehouseId: values.warehouseId || undefined,
        barcode: values.barcode || null,
        hsnSac: values.hsnSac || null,
        description: values.description || null,
        sellingPrice:
          values.sellingPrice === undefined || values.sellingPrice === null
            ? null
            : values.sellingPrice,
      };
      if (editing) {
        const { openingStock: _omit, warehouseId: _omitWh, ...rest } = payload;
        return apiClient.put<Product>(`/products/${editing.id}`, rest);
      }
      return apiClient.post<Product>('/products', payload);
    },
    onSuccess: (saved) => {
      invalidateEntityQueries(qc, 'products');
      showToast('success', editing ? 'Product updated' : 'Product created');
      const unitMatch = unitsQ.data?.find((u) => u.id === saved.unitId);
      const enriched: Product = {
        ...saved,
        unitShortName: saved.unitShortName || unitMatch?.shortName || 'pcs',
        unitName: saved.unitName || unitMatch?.name || 'Pieces',
        currentStock: saved.currentStock ?? saved.openingStock ?? '0',
      };
      onCreated?.(enriched);
      onClose();
    },
    onError: (err) => {
      showToast('error', 'Failed to save product', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  const canCreateTaxonomy = hasPermission('products:create');
  const canCreateSupplier = hasPermission('suppliers:manage');
  const canCreateWarehouse = hasPermission('warehouses:manage');

  const categories = mergeCreated(categoriesQ.data, extraCats);
  const units = mergeCreated(unitsQ.data, extraUnits);
  const suppliers = mergeCreated(suppliersQ.data?.items, extraSuppliers);
  const warehouses = mergeCreated(warehousesQ.data, extraWarehouses);

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title={editing ? 'Edit Product' : 'Add New Product'}
        maxWidth="max-w-2xl"
      >
        <form
          onSubmit={(e) => {
            e.stopPropagation();
            void form.handleSubmit((vals) => saveMutation.mutate(vals))(e);
          }}
          className="space-y-4"
          noValidate
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="Product Name"
              required
              error={form.formState.errors.name?.message}
              {...form.register('name')}
            />
            <Input
              label="SKU"
              required
              error={form.formState.errors.sku?.message}
              {...form.register('sku')}
            />
            <Input label="Barcode" {...form.register('barcode')} />
            <Input label="HSN / SAC Code" placeholder="e.g. 8481" {...form.register('hsnSac')} />
            <Select
              label="Category"
              value={form.watch('categoryId') || ''}
              onChange={(e) => form.setValue('categoryId', e.target.value, { shouldDirty: true })}
              addNewLabel="Add New Category"
              onAddNew={
                canCreateTaxonomy
                  ? (q) => {
                      setCatInitial(q);
                      setCatQuickOpen(true);
                    }
                  : undefined
              }
            >
              <option value="">Uncategorized</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
            <Select
              label="Unit"
              required
              value={form.watch('unitId') || ''}
              onChange={(e) => form.setValue('unitId', e.target.value, { shouldValidate: true })}
              error={form.formState.errors.unitId?.message}
              addNewLabel="Add New Unit"
              onAddNew={
                canCreateTaxonomy
                  ? (q) => {
                      setUnitInitial(q);
                      setUnitQuickOpen(true);
                    }
                  : undefined
              }
            >
              <option value="">Select unit</option>
              {units.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} ({u.shortName})
                </option>
              ))}
            </Select>
            {canCreateSupplier && (
              <Select
                label="Supplier (Optional)"
                value={form.watch('preferredSupplierId') || ''}
                onChange={(e) =>
                  form.setValue('preferredSupplierId', e.target.value, { shouldDirty: true })
                }
                addNewLabel="Add New Supplier"
                onAddNew={(q) => {
                  setSupInitial(q);
                  setSupQuickOpen(true);
                }}
              >
                <option value="">No default supplier</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            )}
            <Input
              label="Purchase Price"
              type="number"
              step="0.01"
              required
              error={form.formState.errors.purchasePrice?.message}
              {...form.register('purchasePrice')}
            />
            <Input
              label="Selling Price (Optional)"
              type="number"
              step="0.01"
              placeholder="Leave blank to set during billing"
              error={form.formState.errors.sellingPrice?.message}
              {...form.register('sellingPrice')}
            />
            <Input
              label="Tax Rate (%)"
              type="number"
              step="0.01"
              disabled={form.watch('isTaxExempt')}
              error={form.formState.errors.taxRate?.message}
              {...form.register('taxRate')}
            />
            {!editing && (
              <>
                <Input
                  label="Opening Stock"
                  type="number"
                  step="0.01"
                  error={form.formState.errors.openingStock?.message}
                  {...form.register('openingStock')}
                />
                <Select
                  label="Opening Warehouse"
                  value={form.watch('warehouseId') || ''}
                  onChange={(e) => form.setValue('warehouseId', e.target.value)}
                  addNewLabel="Add New Warehouse"
                  onAddNew={
                    canCreateWarehouse
                      ? (q) => {
                          setWhInitial(q);
                          setWhQuickOpen(true);
                        }
                      : undefined
                  }
                >
                  <option value="">Default Warehouse</option>
                  {warehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name} ({w.code})
                    </option>
                  ))}
                </Select>
              </>
            )}
            <Input
              label="Minimum Stock Level"
              type="number"
              step="0.01"
              error={form.formState.errors.minStockLevel?.message}
              {...form.register('minStockLevel')}
            />
          </div>

          <div className="flex flex-wrap gap-5">
            <label className="inline-flex items-center gap-2 text-xs text-ink cursor-pointer">
              <input type="checkbox" {...form.register('isTaxExempt')} />
              <span>Tax-exempt item (0% GST)</span>
            </label>
            <label className="inline-flex items-center gap-2 text-xs text-ink cursor-pointer">
              <input type="checkbox" {...form.register('trackBatches')} />
              <span>Enable batch &amp; expiry tracking</span>
            </label>
          </div>

          <Textarea label="Description" {...form.register('description')} />

          <div className="flex justify-end gap-2 pt-3 border-t border-line">
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" isLoading={saveMutation.isPending}>
              {editing ? 'Save Changes' : 'Create Product'}
            </Button>
          </div>
        </form>
      </Modal>

      <QuickAddCategoryModal
        open={catQuickOpen}
        onClose={() => setCatQuickOpen(false)}
        initialName={catInitial}
        onCreated={(cat) => {
          setExtraCats((p) => [...p, cat]);
          form.setValue('categoryId', cat.id, { shouldDirty: true });
        }}
      />
      <QuickAddUnitModal
        open={unitQuickOpen}
        onClose={() => setUnitQuickOpen(false)}
        initialName={unitInitial}
        onCreated={(unit) => {
          setExtraUnits((p) => [...p, unit]);
          form.setValue('unitId', unit.id, { shouldValidate: true });
        }}
      />
      <QuickAddSupplierModal
        open={supQuickOpen}
        onClose={() => setSupQuickOpen(false)}
        initialName={supInitial}
        onCreated={(sup) => {
          setExtraSuppliers((p) => [...p, sup]);
          form.setValue('preferredSupplierId', sup.id, { shouldDirty: true });
        }}
      />
      <QuickAddWarehouseModal
        open={whQuickOpen}
        onClose={() => setWhQuickOpen(false)}
        initialName={whInitial}
        onCreated={(wh) => {
          setExtraWarehouses((p) => [...p, wh]);
          form.setValue('warehouseId', wh.id, { shouldDirty: true });
        }}
      />
    </>
  );
}
