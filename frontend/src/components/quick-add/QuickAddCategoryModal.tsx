import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useToast } from '../../providers/ToastProvider';
import { apiClient, ApiClientError } from '../../services/apiClient';
import type { Category } from '../../types/api';
import { invalidateEntityQueries } from '../../utils/queryInvalidation';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { Modal } from '../ui/Modal';

interface QuickAddCategoryModalProps {
  open: boolean;
  onClose: () => void;
  initialName?: string;
  editing?: Category | null;
  onCreated?: (category: Category) => void;
}

export function QuickAddCategoryModal({
  open,
  onClose,
  initialName = '',
  editing = null,
  onCreated,
}: QuickAddCategoryModalProps) {
  const qc = useQueryClient();
  const { showToast } = useToast();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');

  useEffect(() => {
    if (!open) return;
    if (editing) {
      setName(editing.name);
      setDescription(editing.description || '');
    } else {
      setName(initialName);
      setDescription('');
    }
  }, [open, initialName, editing]);

  const saveMutation = useMutation({
    mutationFn: () =>
      editing
        ? apiClient.put<Category>(`/categories/${editing.id}`, {
            name: name.trim(),
            description: description.trim() || undefined,
          })
        : apiClient.post<Category>('/categories', {
            name: name.trim(),
            description: description.trim() || undefined,
          }),
    onSuccess: (saved) => {
      invalidateEntityQueries(qc, 'categories');
      showToast('success', editing ? 'Category updated' : 'Category created');
      onCreated?.(saved);
      onClose();
    },
    onError: (err) => {
      showToast('error', 'Failed to save category', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? 'Edit Category' : 'Add New Category'}
      maxWidth="max-w-md"
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (!name.trim()) return;
          saveMutation.mutate();
        }}
      >
        <Input
          label="Category Name"
          required
          placeholder="e.g. Hardware & Tools"
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoFocus
        />
        <Input
          label="Description (Optional)"
          placeholder="Brief description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
        <div className="flex justify-end gap-2 pt-3 border-t border-line">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" isLoading={saveMutation.isPending} disabled={!name.trim()}>
            {editing ? 'Save Changes' : 'Create Category'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
