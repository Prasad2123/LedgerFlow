import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { useAuth } from '../../providers/AuthProvider';
import { useToast } from '../../providers/ToastProvider';
import { apiClient, ApiClientError } from '../../services/apiClient';
import type { Customer } from '../../types/api';
import { invalidateEntityQueries } from '../../utils/queryInvalidation';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { Modal } from '../ui/Modal';
import { Select } from '../ui/Select';
import { Textarea } from '../ui/Textarea';

export const customerFormSchema = z.object({
  name: z.string().trim().min(1, 'Customer name is required'),
  customerType: z.enum(['retail', 'wholesale', 'business', 'walk_in']).default('retail'),
  phone: z.string().trim().optional(),
  email: z.string().trim().email('Invalid email').optional().or(z.literal('')),
  billingAddress: z.string().trim().optional(),
  shippingAddress: z.string().trim().optional(),
  gstin: z.string().trim().toUpperCase().optional(),
  state: z.string().trim().optional(),
  pinCode: z.string().trim().optional(),
  openingBalance: z.coerce.number().min(0).default(0),
  creditLimit: z.coerce.number().min(0).default(0),
  paymentTerms: z.string().trim().optional(),
  notes: z.string().trim().optional(),
});

export type CustomerFormValues = z.infer<typeof customerFormSchema>;

interface QuickAddCustomerModalProps {
  open: boolean;
  onClose: () => void;
  initialName?: string;
  editing?: Customer | null;
  onCreated?: (customer: Customer) => void;
}

export function QuickAddCustomerModal({
  open,
  onClose,
  initialName = '',
  editing = null,
  onCreated,
}: QuickAddCustomerModalProps) {
  const { activeOrg } = useAuth();
  const { showToast } = useToast();
  const qc = useQueryClient();

  const form = useForm<CustomerFormValues>({
    resolver: zodResolver(customerFormSchema),
    defaultValues: { customerType: 'retail', openingBalance: 0, creditLimit: 0 },
  });

  useEffect(() => {
    if (!open) return;
    if (editing) {
      form.reset({
        name: editing.name,
        customerType: (editing.customerType as CustomerFormValues['customerType']) || 'retail',
        phone: editing.phone || '',
        email: editing.email || '',
        billingAddress: editing.billingAddress || '',
        shippingAddress: editing.shippingAddress || '',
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
        customerType: 'retail',
        phone: '',
        email: '',
        billingAddress: '',
        shippingAddress: '',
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
    mutationFn: (vals: CustomerFormValues) =>
      editing
        ? apiClient.put<Customer>(`/customers/${editing.id}`, vals)
        : apiClient.post<Customer>('/customers', vals),
    onSuccess: (saved) => {
      invalidateEntityQueries(qc, 'customers');
      showToast('success', editing ? 'Customer updated' : 'Customer created');
      onCreated?.(saved);
      onClose();
    },
    onError: (err) => {
      showToast('error', 'Failed to save customer', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? 'Edit Customer' : 'Add New Customer'}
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
            label="Customer Name"
            required
            error={form.formState.errors.name?.message}
            {...form.register('name')}
          />
          <Select label="Customer Type" {...form.register('customerType')}>
            <option value="retail">Retail</option>
            <option value="wholesale">Wholesale</option>
            <option value="business">Business (B2B)</option>
            <option value="walk_in">Walk-in</option>
          </Select>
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
        <Textarea label="Billing Address" {...form.register('billingAddress')} />
        <Textarea label="Shipping Address" {...form.register('shippingAddress')} />
        <Textarea label="Notes" {...form.register('notes')} />
        <div className="flex justify-end gap-2 pt-3 border-t border-line">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" isLoading={saveMutation.isPending}>
            {editing ? 'Save Changes' : 'Create Customer'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
