import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useToast } from '../../providers/ToastProvider';
import { apiClient, ApiClientError } from '../../services/apiClient';
import type { Warehouse } from '../../types/api';
import { invalidateEntityQueries } from '../../utils/queryInvalidation';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { Modal } from '../ui/Modal';
import { Textarea } from '../ui/Textarea';

interface QuickAddWarehouseModalProps {
  open: boolean;
  onClose: () => void;
  initialName?: string;
  onCreated?: (warehouse: Warehouse) => void;
}

function suggestWarehouseCode(name: string): string {
  const cleaned = name
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9\s-]/g, '')
    .replace(/\s+/g, '-');
  return cleaned.slice(0, 12);
}

export function QuickAddWarehouseModal({
  open,
  onClose,
  initialName = '',
  onCreated,
}: QuickAddWarehouseModalProps) {
  const qc = useQueryClient();
  const { showToast } = useToast();
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [codeEdited, setCodeEdited] = useState(false);
  const [address, setAddress] = useState('');
  const [contactPerson, setContactPerson] = useState('');
  const [phone, setPhone] = useState('');
  const [isDefault, setIsDefault] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(initialName);
    setCode(initialName ? suggestWarehouseCode(initialName) : '');
    setCodeEdited(false);
    setAddress('');
    setContactPerson('');
    setPhone('');
    setIsDefault(false);
  }, [open, initialName]);

  const saveMutation = useMutation({
    mutationFn: () =>
      apiClient.post<Warehouse>('/warehouses', {
        name: name.trim(),
        code: code.trim().toUpperCase(),
        address: address.trim() || null,
        contactPerson: contactPerson.trim() || null,
        phone: phone.trim() || null,
        isDefault,
      }),
    onSuccess: (created) => {
      invalidateEntityQueries(qc, 'warehouses');
      showToast('success', 'Warehouse created');
      onCreated?.(created);
      onClose();
    },
    onError: (err) => {
      showToast('error', 'Failed to create warehouse', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  return (
    <Modal open={open} onClose={onClose} title="Add New Warehouse" maxWidth="max-w-lg">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (!name.trim() || !code.trim()) return;
          saveMutation.mutate();
        }}
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input
            label="Warehouse Name"
            required
            placeholder="e.g. City Annex"
            value={name}
            onChange={(e) => {
              const v = e.target.value;
              setName(v);
              if (!codeEdited) {
                setCode(suggestWarehouseCode(v));
              }
            }}
            autoFocus
          />
          <Input
            label="Code"
            required
            placeholder="e.g. ANNEX-01"
            value={code}
            onChange={(e) => {
              setCodeEdited(true);
              setCode(e.target.value.toUpperCase());
            }}
          />
          <Input
            label="Contact Person"
            value={contactPerson}
            onChange={(e) => setContactPerson(e.target.value)}
          />
          <Input
            label="Contact Number"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
        </div>
        <Textarea
          label="Address"
          rows={2}
          value={address}
          onChange={(e) => setAddress(e.target.value)}
        />
        <label className="flex items-center gap-2 text-xs text-ink cursor-pointer">
          <input
            type="checkbox"
            checked={isDefault}
            onChange={(e) => setIsDefault(e.target.checked)}
          />
          Set as default stock warehouse
        </label>
        <div className="flex justify-end gap-2 pt-3 border-t border-line">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            isLoading={saveMutation.isPending}
            disabled={!name.trim() || !code.trim()}
          >
            Create Warehouse
          </Button>
        </div>
      </form>
    </Modal>
  );
}
