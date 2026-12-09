import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useToast } from '../../providers/ToastProvider';
import { apiClient, ApiClientError } from '../../services/apiClient';
import type { Unit } from '../../types/api';
import { invalidateEntityQueries } from '../../utils/queryInvalidation';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { Modal } from '../ui/Modal';

interface QuickAddUnitModalProps {
  open: boolean;
  onClose: () => void;
  initialName?: string;
  onCreated?: (unit: Unit) => void;
}

function suggestShortCode(name: string): string {
  const clean = name.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  return clean.slice(0, 4);
}

export function QuickAddUnitModal({
  open,
  onClose,
  initialName = '',
  onCreated,
}: QuickAddUnitModalProps) {
  const qc = useQueryClient();
  const { showToast } = useToast();
  const [name, setName] = useState('');
  const [shortName, setShortName] = useState('');
  const [shortEdited, setShortEdited] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(initialName);
    setShortName(initialName ? suggestShortCode(initialName) : '');
    setShortEdited(false);
  }, [open, initialName]);

  const saveMutation = useMutation({
    mutationFn: () =>
      apiClient.post<Unit>('/units', {
        name: name.trim(),
        shortName: shortName.trim(),
      }),
    onSuccess: (created) => {
      invalidateEntityQueries(qc, 'units');
      showToast('success', 'Unit created');
      onCreated?.(created);
      onClose();
    },
    onError: (err) => {
      showToast('error', 'Failed to create unit', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  return (
    <Modal open={open} onClose={onClose} title="Add New Unit" maxWidth="max-w-md">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (!name.trim() || !shortName.trim()) return;
          saveMutation.mutate();
        }}
      >
        <Input
          label="Unit Name"
          required
          placeholder="e.g. Carton"
          value={name}
          onChange={(e) => {
            const v = e.target.value;
            setName(v);
            if (!shortEdited) {
              setShortName(suggestShortCode(v));
            }
          }}
          autoFocus
        />
        <Input
          label="Short Code"
          required
          placeholder="e.g. CTN"
          value={shortName}
          onChange={(e) => {
            setShortEdited(true);
            setShortName(e.target.value);
          }}
        />
        <div className="flex justify-end gap-2 pt-3 border-t border-line">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            isLoading={saveMutation.isPending}
            disabled={!name.trim() || !shortName.trim()}
          >
            Create Unit
          </Button>
        </div>
      </form>
    </Modal>
  );
}
