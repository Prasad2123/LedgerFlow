import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { useAuth } from '../../providers/AuthProvider';
import { useToast } from '../../providers/ToastProvider';
import { apiClient, ApiClientError } from '../../services/apiClient';
import type { Supplier } from '../../types/api';
import { invalidateEntityQueries } from '../../utils/queryInvalidation';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { Modal } from '../ui/Modal';
import { Textarea } from '../ui/Textarea';

export const supplierFormSchema = z.object({
  name: z.string().trim().min(1, 'Supplier name is required'),
  contactPerson: z.string().trim().optional(),
  phone: z.string().trim().optional(),
  email: z.string().trim().email('Invalid email').optional().or(z.literal('')),
  address: z.string().trim().optional(),
  gstin: z.string().trim().toUpperCase().optional(),
  state: z.string().trim().optional(),
  pinCode: z.string().trim().optional(),
  openingBalance: z.coerce.number().min(0).default(0),
  creditLimit: z.coerce.number().min(0).default(0),
  paymentTerms: z.string().trim().optional(),
  notes: z.string().trim().optional(),
});

export type SupplierFormValues = z.infer<typeof supplierFormSchema>;

interface QuickAddSupplierModalProps {
  open: boolean;
  onClose: () => void;
  initialName?: string;
  editing?: Supplier | null;
  onCreated?: (supplier: Supplier) => void;
}

export function QuickAddSupplierModal({
  open,
  onClose,
  initialName = '',
  editing = null,
  onCreated,
}: QuickAddSupplierModalProps) {
  const { activeOrg } = useAuth();
  const { showToast } = useToast();
  const qc = useQueryClient();

  const form = useForm<SupplierFormValues>({
    resolver: zodResolver(supplierFormSchema),
    defaultValues: { openingBalance: 0, creditLimit: 0, paymentTerms: 'Due on Receipt' },
  });

  useEffect(() => {
    if (!open) return;
    if (editing) {
      form.reset({
        name: editing.name,
        contactPerson: editing.contactPerson || '',
        phone: editing.phone || '',
        email: editing.email || '',
        address: editing.address || '',
        gstin: editing.gstin || '',
        state: editing.state || '',
        pinCode: editing.pinCode || '',
        openingBalance: Number(editing.openingBalance),
        creditLimit: Number(editing.creditLimit ?? 0),
        paymentTerms: editing.paymentTerms || 'Due on Receipt',
        notes: editing.notes || '',
      });
    } else {
      form.reset({
        name: initialName,
        contactPerson: '',
        phone: '',
        email: '',
        address: '',
        gstin: '',
        state: activeOrg?.state || '',
        pinCode: '',
        openingBalance: 0,
        creditLimit: 0,
        paymentTerms: 'Due on Receipt',
        notes: '',
      });
    }
  }, [open, editing, initialName, activeOrg?.state, form]);

  const saveMutation = useMutation({
    mutationFn: (vals: SupplierFormValues) =>
      editing
        ? apiClient.put<Supplier>(`/suppliers/${editing.id}`, vals)
        : apiClient.post<Supplier>('/suppliers', vals),
    onSuccess: (saved) => {
      invalidateEntityQueries(qc, 'suppliers');
      showToast('success', editing ? 'Supplier updated' : 'Supplier created');
      onCreated?.(saved);
      onClose();
    },
    onError: (err) => {
      showToast('error', 'Failed to save supplier', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? 'Edit Supplier' : 'Add New Supplier'}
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
            label="Supplier Name"
            required
            error={form.formState.errors.name?.message}
            {...form.register('name')}
          />
          <Input label="Contact Person" {...form.register('contactPerson')} />
          <Input label="Phone" {...form.register('phone')} />
          <Input
            label="Email"
            type="email"
            error={form.formState.errors.email?.message}
            {...form.register('email')}
          />
          <Input label="GSTIN" placeholder="29ABCDE1234F1Z5" {...form.register('gstin')} />
          <Input label="State" {...form.register('state')} />
          <Input label="PIN Code" {...form.register('pinCode')} />
          <Input label="Opening Balance" type="number" step="0.01" {...form.register('openingBalance')} />
          <Input label="Credit Limit" type="number" step="0.01" {...form.register('creditLimit')} />
          <Input label="Payment Terms" placeholder="Net 30 / Due on Receipt" {...form.register('paymentTerms')} />
        </div>
        <Textarea label="Address" {...form.register('address')} />
        <Textarea label="Notes" {...form.register('notes')} />
        <div className="flex justify-end gap-2 pt-3 border-t border-line">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" isLoading={saveMutation.isPending}>
            {editing ? 'Save Changes' : 'Create Supplier'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
