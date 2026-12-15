import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, Download, FileSpreadsheet, Upload } from 'lucide-react';
import { useState, type ChangeEvent } from 'react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, PageHeader } from '../../components/ui/Card';
import { Select } from '../../components/ui/Select';
import { Textarea } from '../../components/ui/Textarea';
import { syncEntity } from '../../lib/syncCache';
import { useToast } from '../../providers/ToastProvider';
import { apiClient, ApiClientError } from '../../services/apiClient';

type EntityType = 'products' | 'customers' | 'suppliers' | 'opening_stock';

interface PreviewResult {
  entityType: EntityType;
  totalRows: number;
  validCount: number;
  errorCount: number;
  validRows: Array<{ rowNumber: number; normalized: Record<string, unknown> }>;
  errors: Array<{ rowNumber: number; raw: Record<string, string>; error: string }>;
}

interface CommitResult {
  entityType: EntityType;
  importedCount: number;
  skippedErrorCount: number;
}

const TEMPLATES: Record<EntityType, string> = {
  products:
    'name,sku,unit,category,hsn_sac,purchase_price,selling_price,tax_rate,min_stock_level,opening_stock\nSample Paper A4 500 Sheets,PAP-A4-500,pcs,Stationery,4802,210,280,12,20,50',
  customers:
    'name,customer_type,phone,email,gstin,state,opening_balance,credit_limit\nApex Traders Pvt Ltd,business,9876543210,accounts@apextraders.in,27AAAAA0000A1Z5,Maharashtra,0,100000',
  suppliers:
    'name,contact_person,phone,email,gstin,state,opening_balance\nMetro Paper Distributors,Ramesh Gupta,9820012345,sales@metropaper.in,27BBBBB1111B1Z2,Maharashtra,0',
  opening_stock:
    'sku,quantity,warehouse_code,unit_cost\nPAP-A4-500,100,MAIN,210',
};

export function ImportWizardPage() {
  const { showToast } = useToast();
  const qc = useQueryClient();

  const [entityType, setEntityType] = useState<EntityType>('products');
  const [csvText, setCsvText] = useState(TEMPLATES.products);
  const [preview, setPreview] = useState<PreviewResult | null>(null);
  const [commitResult, setCommitResult] = useState<CommitResult | null>(null);

  const previewMutation = useMutation({
    mutationFn: () =>
      apiClient.post<PreviewResult>('/imports/preview', {
        entityType,
        csvText,
      }),
    onSuccess: (data) => {
      setPreview(data);
      setCommitResult(null);
      showToast(
        data.errorCount > 0 ? 'info' : 'success',
        `Preview ready: ${data.validCount} valid, ${data.errorCount} errors`,
      );
    },
    onError: (err) => {
      showToast('error', 'Preview failed', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  const commitMutation = useMutation({
    mutationFn: () =>
      apiClient.post<CommitResult>('/imports/commit', {
        entityType,
        csvText,
      }),
    onSuccess: (data) => {
      setCommitResult(data);
      const target =
        data.entityType === 'customers'
          ? 'customers'
          : data.entityType === 'suppliers'
            ? 'suppliers'
            : data.entityType === 'opening_stock'
              ? 'inventories'
              : 'products';
      syncEntity(qc, target);
      showToast('success', `Imported ${data.importedCount} rows successfully`);
    },
    onError: (err) => {
      showToast('error', 'Import failed', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  const handleFileUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCsvText(reader.result);
        setPreview(null);
        setCommitResult(null);
      }
    };
    reader.readAsText(file);
  };

  const downloadSample = () => {
    const blob = new Blob([TEMPLATES[entityType]], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ledgerflow-${entityType}-template.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5 max-w-5xl">
      <PageHeader
        title="CSV Data Import Wizard"
        subtitle="Validate, preview errors, and bulk import products, customers, suppliers, or opening stock"
        actions={
          <Button variant="secondary" size="sm" onClick={downloadSample}>
            <Download className="w-4 h-4 mr-1.5" />
            Download Sample Template
          </Button>
        }
      />

      <Card className="p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
          <Select
            label="Import Entity Type"
            value={entityType}
            onChange={(e) => {
              const next = e.target.value as EntityType;
              setEntityType(next);
              setCsvText(TEMPLATES[next]);
              setPreview(null);
              setCommitResult(null);
            }}
          >
            <option value="products">Products Catalog (+ Opening Stock)</option>
            <option value="customers">Customers Directory</option>
            <option value="suppliers">Suppliers Directory</option>
            <option value="opening_stock">Warehouse Opening Stock Adjustments</option>
          </Select>

          <div>
            <label className="block text-xs font-medium text-ink-secondary mb-1.5">
              Upload `.csv` File (or paste CSV text below)
            </label>
            <label className="inline-flex items-center gap-2 px-3 py-2 rounded-md border border-line-strong bg-surface text-xs font-medium text-ink cursor-pointer hover:bg-canvas">
              <Upload className="w-3.5 h-3.5 text-brand" />
              <span>Choose CSV File</span>
              <input type="file" accept=".csv,text/csv" className="hidden" onChange={handleFileUpload} />
            </label>
          </div>
        </div>

        <Textarea
          label="CSV Content (Header Row + Data Rows)"
          rows={8}
          className="font-mono text-xs"
          value={csvText}
          onChange={(e) => {
            setCsvText(e.target.value);
            setPreview(null);
          }}
        />

        <div className="flex flex-wrap justify-end gap-2">
          <Button
            variant="secondary"
            onClick={() => previewMutation.mutate()}
            isLoading={previewMutation.isPending}
          >
            <FileSpreadsheet className="w-4 h-4 mr-1.5" />
            1. Validate &amp; Preview
          </Button>
          {preview && preview.validCount > 0 && (
            <Button
              onClick={() => commitMutation.mutate()}
              isLoading={commitMutation.isPending}
            >
              <CheckCircle2 className="w-4 h-4 mr-1.5" />
              2. Commit {preview.validCount} Valid Rows
            </Button>
          )}
        </div>
      </Card>

      {commitResult && (
        <Card className="p-4 border-l-4 border-l-status-success flex items-center justify-between">
          <div>
            <p className="font-semibold text-ink">
              Import Completed: {commitResult.importedCount} rows imported
            </p>
            <p className="text-xs text-ink-secondary">
              Skipped {commitResult.skippedErrorCount} invalid rows. Audit log entry recorded.
            </p>
          </div>
          <Badge variant="success">Committed</Badge>
        </Card>
      )}

      {preview && (
        <Card className="p-5 space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <Badge variant="neutral">Total Rows: {preview.totalRows}</Badge>
            <Badge variant="success">Valid: {preview.validCount}</Badge>
            <Badge variant={preview.errorCount > 0 ? 'danger' : 'neutral'}>
              Errors: {preview.errorCount}
            </Badge>
          </div>

          {preview.errors.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-sm font-semibold text-status-danger flex items-center gap-1.5">
                <AlertCircle className="w-4 h-4" />
                Row Validation Errors (Will be skipped on commit)
              </h3>
              <div className="border border-line rounded-md overflow-hidden max-h-60 overflow-y-auto">
                <table className="w-full text-xs">
                  <thead className="bg-canvas text-ink-secondary uppercase">
                    <tr>
                      <th className="px-3 py-2 text-left">Row #</th>
                      <th className="px-3 py-2 text-left">Error</th>
                      <th className="px-3 py-2 text-left">Raw Input</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {preview.errors.map((err) => (
                      <tr key={err.rowNumber}>
                        <td className="px-3 py-2 font-mono">{err.rowNumber}</td>
                        <td className="px-3 py-2 text-status-danger font-medium">{err.error}</td>
                        <td className="px-3 py-2 font-mono text-ink-muted truncate max-w-md">
                          {JSON.stringify(err.raw)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
