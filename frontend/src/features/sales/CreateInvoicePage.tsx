import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Decimal } from 'decimal.js';
import { Barcode, Camera, Plus, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  QuickAddCustomerModal,
  QuickAddProductModal,
  QuickAddWarehouseModal,
} from '../../components/quick-add';
import { Button } from '../../components/ui/Button';
import { Card, PageHeader } from '../../components/ui/Card';
import { Input } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { Select } from '../../components/ui/Select';
import { Textarea } from '../../components/ui/Textarea';
import { syncEntity } from '../../lib/syncCache';
import { useAuth } from '../../providers/AuthProvider';
import { useToast } from '../../providers/ToastProvider';
import { apiClient, ApiClientError } from '../../services/apiClient';
import type { Customer, PaginatedData, Product, Warehouse } from '../../types/api';
import { formatCurrency, formatNumber, hasSellingPrice, todayIso } from '../../utils/format';
import { mergeCreated } from '../../utils/queryInvalidation';

interface InvoiceLine {
  productId: string;
  variantId?: string | null;
  description: string;
  hsnSac?: string | null;
  quantity: string;
  unitPrice: string;
  discountPercent: string;
  taxRate: string;
  isTaxExempt: boolean;
}

export function CreateInvoicePage() {
  const { activeOrg, hasPermission } = useAuth();
  const { showToast } = useToast();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const currency = activeOrg?.currency || 'INR';

  const [custQuickOpen, setCustQuickOpen] = useState(false);
  const [custInitialName, setCustInitialName] = useState('');
  const [whQuickOpen, setWhQuickOpen] = useState(false);
  const [whInitialName, setWhInitialName] = useState('');
  const [prodQuickOpen, setProdQuickOpen] = useState(false);
  const [prodInitialName, setProdInitialName] = useState('');
  const [pendingProdLineIdx, setPendingProdLineIdx] = useState<number | null>(null);
  const [extraCustomers, setExtraCustomers] = useState<Customer[]>([]);
  const [extraProducts, setExtraProducts] = useState<Product[]>([]);
  const [extraWarehouses, setExtraWarehouses] = useState<Warehouse[]>([]);

  const [customerId, setCustomerId] = useState('');
  const [walkInCustomerName, setWalkInCustomerName] = useState('Walk-in Customer');
  const [warehouseId, setWarehouseId] = useState('');
  const [invoiceDate, setInvoiceDate] = useState(todayIso());
  const [dueDate, setDueDate] = useState('');
  const [customerPoNumber, setCustomerPoNumber] = useState('');
  const [paymentTerms, setPaymentTerms] = useState('Due on Receipt');
  const [placeOfSupply, setPlaceOfSupply] = useState(activeOrg?.state || '');
  const [taxInclusive, setTaxInclusive] = useState(false);
  const [extraDiscount, setExtraDiscount] = useState('0');
  const [shippingCharges, setShippingCharges] = useState('0');
  const [packagingCharges, setPackagingCharges] = useState('0');
  const [additionalCharges, setAdditionalCharges] = useState('0');
  const [notes, setNotes] = useState('');
  const [termsAndConditions, setTermsAndConditions] = useState('');
  const [internalRemarks, setInternalRemarks] = useState('');
  const [barcodeInput, setBarcodeInput] = useState('');
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const videoRef = useRef<HTMLVideoElement>(null);

  const warehousesQ = useQuery({
    queryKey: ['warehouses-billing', activeOrg?.organizationId],
    queryFn: () => apiClient.get<Warehouse[]>('/warehouses'),
  });

  const [paymentMode, setPaymentMode] = useState<'full' | 'partial' | 'credit'>('full');
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'upi' | 'card' | 'bank_transfer'>('cash');
  const [partialAmount, setPartialAmount] = useState('0');
  const [paymentRef, setPaymentRef] = useState('');

  const [lines, setLines] = useState<InvoiceLine[]>([
    {
      productId: '',
      description: '',
      quantity: '1',
      unitPrice: '0',
      discountPercent: '0',
      taxRate: '0',
      isTaxExempt: false,
    },
  ]);

  const customersQ = useQuery({
    queryKey: ['customers-billing', activeOrg?.organizationId],
    queryFn: () => apiClient.get<PaginatedData<Customer>>('/customers?limit=100&status=active'),
  });

  const productsQ = useQuery({
    queryKey: ['products-billing', activeOrg?.organizationId],
    queryFn: () => apiClient.get<PaginatedData<Product>>('/products?limit=100&status=active'),
  });

  const productsList = mergeCreated(productsQ.data?.items, extraProducts);
  const customersList = mergeCreated(customersQ.data?.items, extraCustomers);
  const warehousesList = mergeCreated(warehousesQ.data, extraWarehouses);

  const canAddCustomer = hasPermission('customers:manage');
  const canAddProduct = hasPermission('products:create');
  const canAddWarehouse = hasPermission('warehouses:manage');

  const gstEnabled = Boolean(activeOrg?.gstRegistered);
  const isInterState = Boolean(
    gstEnabled &&
      activeOrg?.state &&
      placeOfSupply &&
      activeOrg.state.trim().toLowerCase() !== placeOfSupply.trim().toLowerCase(),
  );

  const handleCustomerChange = (id: string, overrideCust?: Customer) => {
    setCustomerId(id);
    const cust = overrideCust ?? customersList.find((c) => c.id === id);
    if (cust?.state) {
      setPlaceOfSupply(cust.state);
    }
  };

  const applyProductToLine = (index: number, prod: Product) => {
    setLines((prev) =>
      prev.map((l, idx) =>
        idx === index
          ? {
              ...l,
              productId: prod.id,
              description: prod.description || '',
              unitPrice: hasSellingPrice(prod.sellingPrice) ? String(Number(prod.sellingPrice)) : '',
              taxRate: String(Number(prod.taxRate)),
              isTaxExempt: prod.isTaxExempt ?? false,
            }
          : l,
      ),
    );
  };

  const handleProductSelect = (index: number, productId: string) => {
    const prod = productsList.find((p) => p.id === productId);
    if (!prod) {
      setLines((prev) =>
        prev.map((l, idx) =>
          idx === index
            ? { ...l, productId: '', description: '', unitPrice: '', taxRate: '0', isTaxExempt: false }
            : l,
        ),
      );
      return;
    }
    applyProductToLine(index, prod);
  };

  const addMatchedItem = (item: {
    productId: string;
    variantId?: string | null;
    description?: string | null;
    hsnSac?: string | null;
    sellingPrice: string | null;
    taxRate: string;
    isTaxExempt: boolean;
  }) => {
    setLines((prev) => {
      const existingIdx = prev.findIndex(
        (l) => l.productId === item.productId && (l.variantId ?? null) === (item.variantId ?? null),
      );
      if (existingIdx >= 0) {
        return prev.map((l, i) =>
          i === existingIdx ? { ...l, quantity: String(Number(l.quantity || 0) + 1) } : l,
        );
      }
      const emptyIdx = prev.findIndex((l) => !l.productId);
      const newLine: InvoiceLine = {
        productId: item.productId,
        variantId: item.variantId ?? null,
        description: item.description || '',
        hsnSac: item.hsnSac ?? null,
        quantity: '1',
        unitPrice: hasSellingPrice(item.sellingPrice) ? String(Number(item.sellingPrice)) : '',
        discountPercent: '0',
        taxRate: String(Number(item.taxRate)),
        isTaxExempt: item.isTaxExempt,
      };
      if (emptyIdx >= 0) {
        return prev.map((l, i) => (i === emptyIdx ? newLine : l));
      }
      return [...prev, newLine];
    });
  };

  const lookupCode = async (rawCode: string) => {
    const trimmed = rawCode.trim();
    if (!trimmed) return;
    const local = productsList.find(
      (p) =>
        p.barcode?.toLowerCase() === trimmed.toLowerCase() ||
        p.sku.toLowerCase() === trimmed.toLowerCase(),
    );
    if (local) {
      addMatchedItem({
        productId: local.id,
        description: local.description,
        hsnSac: local.hsnSac,
        sellingPrice: local.sellingPrice,
        taxRate: local.taxRate,
        isTaxExempt: local.isTaxExempt,
      });
      setBarcodeInput('');
      return;
    }
    try {
      const remote = await apiClient.get<{
        productId: string;
        variantId: string | null;
        name: string;
        hsnSac: string | null;
        sellingPrice: string | null;
        taxRate: string;
        isTaxExempt: boolean;
      }>(`/products/lookup?code=${encodeURIComponent(trimmed)}`);
      addMatchedItem({
        productId: remote.productId,
        variantId: remote.variantId,
        description: remote.name,
        hsnSac: remote.hsnSac,
        sellingPrice: remote.sellingPrice,
        taxRate: remote.taxRate,
        isTaxExempt: remote.isTaxExempt,
      });
      setBarcodeInput('');
    } catch {
      showToast('error', 'Product not found', `No active product or variant matches "${trimmed}"`);
    }
  };

  const handleBarcodeScan = async (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    await lookupCode(barcodeInput);
  };

  useEffect(() => {
    if (!cameraOpen) return;
    setCameraError('');
    let stream: MediaStream | null = null;
    let rafId = 0;
    let cancelled = false;

    const startCamera = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('Camera access is not supported on this device or browser. Use keyboard barcode scanner or type SKU.');
        return;
      }
      const BarcodeDetectorCtor = (window as unknown as { BarcodeDetector?: new () => { detect: (src: HTMLVideoElement) => Promise<Array<{ rawValue: string }>> } }).BarcodeDetector;
      if (!BarcodeDetectorCtor) {
        setCameraError('Browser BarcodeDetector API is unavailable here. Use USB scanner input or type barcode/SKU manually.');
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (cancelled || !videoRef.current) return;
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        const detector = new BarcodeDetectorCtor();
        const scanLoop = async () => {
          if (cancelled || !videoRef.current) return;
          try {
            const codes = await detector.detect(videoRef.current);
            if (codes.length > 0 && codes[0].rawValue) {
              await lookupCode(codes[0].rawValue);
              setCameraOpen(false);
              return;
            }
          } catch {
            // ignore frame decode error
          }
          rafId = requestAnimationFrame(scanLoop);
        };
        rafId = requestAnimationFrame(scanLoop);
      } catch {
        setCameraError('Could not access camera. Ensure camera permission is granted or use keyboard scanner.');
      }
    };

    startCamera();
    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [cameraOpen]);

  const updateLine = (idx: number, patch: Partial<InvoiceLine>) => {
    setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, ...patch } : l)));
  };

  // Preview calculation matching backend decimal logic
  const preview = lines.reduce(
    (acc, line) => {
      const qty = new Decimal(line.quantity || 0);
      const price = new Decimal(line.unitPrice || 0);
      const discPct = new Decimal(line.discountPercent || 0);
      const effTax = !gstEnabled || line.isTaxExempt ? new Decimal(0) : new Decimal(line.taxRate || 0);

      const gross = qty.mul(price);
      const disc = gross.mul(discPct).div(100);
      const net = gross.minus(disc);

      let taxable = net;
      let tax = new Decimal(0);
      if (effTax.gt(0)) {
        if (taxInclusive) {
          taxable = net.div(new Decimal(1).plus(effTax.div(100)));
          tax = net.minus(taxable);
        } else {
          tax = taxable.mul(effTax).div(100);
        }
      }

      return {
        subtotal: acc.subtotal.plus(gross),
        lineDiscount: acc.lineDiscount.plus(disc),
        taxable: acc.taxable.plus(taxable),
        tax: acc.tax.plus(tax),
        total: acc.total.plus(taxable).plus(tax),
      };
    },
    {
      subtotal: new Decimal(0),
      lineDiscount: new Decimal(0),
      taxable: new Decimal(0),
      tax: new Decimal(0),
      total: new Decimal(0),
    },
  );

  const extraDiscDec = new Decimal(extraDiscount || 0);
  const chargesTotal = new Decimal(shippingCharges || 0)
    .plus(new Decimal(packagingCharges || 0))
    .plus(new Decimal(additionalCharges || 0));
  const grandTotal = Decimal.max(0, preview.total.minus(extraDiscDec).plus(chargesTotal));
  const amountPaidNum =
    paymentMode === 'full'
      ? Number(grandTotal.toFixed(2))
      : paymentMode === 'partial'
        ? Number(partialAmount || 0)
        : 0;
  const balanceDue = Decimal.max(0, grandTotal.minus(new Decimal(amountPaidNum || 0)));

  const saveMutation = useMutation({
    mutationFn: (finalizeImmediately: boolean) => {
      const validLines = lines.filter((l) => l.productId && Number(l.quantity) > 0);
      if (validLines.length === 0) {
        throw new Error('Add at least one product to the invoice');
      }

      return apiClient.post<{ invoice: { id: string } }>('/sales/invoices', {
        customerId: customerId || null,
        walkInCustomerName: !customerId ? walkInCustomerName : undefined,
        warehouseId: warehouseId || undefined,
        invoiceDate,
        dueDate: dueDate || undefined,
        customerPoNumber: customerPoNumber || undefined,
        paymentTerms: paymentTerms || undefined,
        placeOfSupply: placeOfSupply || undefined,
        taxInclusive,
        discountAmount: Number(extraDiscount || 0),
        shippingCharges: Number(shippingCharges || 0),
        packagingCharges: Number(packagingCharges || 0),
        additionalCharges: Number(additionalCharges || 0),
        notes: notes || undefined,
        termsAndConditions: termsAndConditions || undefined,
        internalRemarks: internalRemarks || undefined,
        finalizeImmediately,
        initialPayment:
          finalizeImmediately && amountPaidNum > 0
            ? {
                amount: amountPaidNum,
                paymentMethod,
                referenceNumber: paymentRef || undefined,
              }
            : undefined,
        items: validLines.map((l) => ({
          productId: l.productId,
          variantId: l.variantId ?? null,
          hsnSac: l.hsnSac ?? null,
          description: l.description || undefined,
          quantity: Number(l.quantity),
          unitPrice: Number(l.unitPrice || 0),
          discountPercent: Number(l.discountPercent || 0),
          taxRate: Number(l.taxRate || 0),
          isTaxExempt: l.isTaxExempt,
        })),
      });
    },
    onSuccess: (res, finalizeImmediately) => {
      syncEntity(qc, 'invoices', { businessId: activeOrg?.organizationId });
      showToast('success', finalizeImmediately ? 'Invoice finalized' : 'Draft invoice saved');
      navigate(`/sales/invoices/${res.invoice.id}`);
    },
    onError: (err) => {
      const msg = err instanceof ApiClientError ? err.message : (err as Error).message;
      showToast('error', 'Could not create invoice', msg);
    },
  });

  return (
    <div className="space-y-5">
      <PageHeader
        title="Create Sales Invoice"
        subtitle="Fast billing with automatic GST calculation and atomic stock updates"
      />

      <Card className="p-5 space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <Select
            label="Customer"
            value={customerId}
            onChange={(e) => handleCustomerChange(e.target.value)}
            addNewLabel="Add New Customer"
            onAddNew={
              canAddCustomer
                ? (q) => {
                    setCustInitialName(q);
                    setCustQuickOpen(true);
                  }
                : undefined
            }
          >
            <option value="">Walk-in Customer</option>
            {customersList.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} {c.phone ? `(${c.phone})` : ''}
              </option>
            ))}
          </Select>

          {!customerId && (
            <Input
              label="Walk-in Name"
              value={walkInCustomerName}
              onChange={(e) => setWalkInCustomerName(e.target.value)}
            />
          )}

          <Select
            label="Dispatch Warehouse"
            value={warehouseId}
            onChange={(e) => setWarehouseId(e.target.value)}
            addNewLabel="Add New Warehouse"
            onAddNew={
              canAddWarehouse
                ? (q) => {
                    setWhInitialName(q);
                    setWhQuickOpen(true);
                  }
                : undefined
            }
          >
            <option value="">Default Warehouse</option>
            {warehousesList.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name} ({w.code}){w.isShared ? ' [Shared]' : ''}
              </option>
            ))}
          </Select>

          <Input
            label="Invoice Date"
            type="date"
            value={invoiceDate}
            onChange={(e) => setInvoiceDate(e.target.value)}
          />
          <Input
            label="Due Date"
            type="date"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
          />
          <Input
            label="Customer PO / Ref #"
            placeholder="Optional PO #"
            value={customerPoNumber}
            onChange={(e) => setCustomerPoNumber(e.target.value)}
          />
          <Input
            label="Payment Terms"
            value={paymentTerms}
            onChange={(e) => setPaymentTerms(e.target.value)}
          />
          <Input
            label="Place of Supply (State)"
            value={placeOfSupply}
            onChange={(e) => setPlaceOfSupply(e.target.value)}
            description={
              gstEnabled
                ? isInterState
                  ? 'Inter-state supply: IGST applies'
                  : 'Intra-state supply: CGST + SGST applies'
                : 'GST not enabled on business profile'
            }
          />
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-surface-bg p-3 rounded-md border border-line">
          <div className="flex items-center gap-2 flex-1 max-w-lg">
            <div className="relative flex-1">
              <Barcode className="h-4 w-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={barcodeInput}
                onChange={(e) => setBarcodeInput(e.target.value)}
                onKeyDown={handleBarcodeScan}
                placeholder="Scan barcode or type SKU and press Enter..."
                className="w-full h-9 pl-9 pr-3 rounded-md border border-line-strong bg-surface text-sm text-ink"
              />
            </div>
            <Button type="button" variant="secondary" size="sm" onClick={() => setCameraOpen(true)}>
              <Camera className="h-3.5 w-3.5" />
              Camera
            </Button>
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-medium text-ink cursor-pointer">
            <input
              type="checkbox"
              checked={taxInclusive}
              onChange={(e) => setTaxInclusive(e.target.checked)}
            />
            Prices are tax-inclusive
          </label>
        </div>

        <div className="overflow-x-auto border border-line rounded-md">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-surface-bg border-b border-line text-xs font-semibold text-ink-secondary">
                <th className="p-2.5 min-w-[230px]">Product</th>
                <th className="p-2.5 w-24">Qty</th>
                <th className="p-2.5 w-28">Rate</th>
                <th className="p-2.5 w-24">Disc %</th>
                <th className="p-2.5 w-24">Tax %</th>
                <th className="p-2.5 w-28 text-right">Amount</th>
                <th className="p-2.5 w-10"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {lines.map((line, idx) => {
                const prod = productsList.find((p) => p.id === line.productId);
                const qty = new Decimal(line.quantity || 0);
                const price = new Decimal(line.unitPrice || 0);
                const discPct = new Decimal(line.discountPercent || 0);
                const effTax = !gstEnabled || line.isTaxExempt ? new Decimal(0) : new Decimal(line.taxRate || 0);
                const net = qty.mul(price).mul(new Decimal(1).minus(discPct.div(100)));
                const lineTotal = taxInclusive ? net : net.plus(net.mul(effTax).div(100));

                return (
                  <tr key={idx}>
                    <td className="p-2">
                      <Select
                        searchable
                        aria-label={`Product line ${idx + 1}`}
                        value={line.productId}
                        onChange={(e) => handleProductSelect(idx, e.target.value)}
                        addNewLabel="Add New Product"
                        onAddNew={
                          canAddProduct
                            ? (q) => {
                                setProdInitialName(q);
                                setPendingProdLineIdx(idx);
                                setProdQuickOpen(true);
                              }
                            : undefined
                        }
                      >
                        <option value="">Select Product</option>
                        {productsList.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({p.sku}) | Stock: {formatNumber(p.currentStock)} {p.unitShortName}
                          </option>
                        ))}
                      </Select>
                      {prod && (
                        <p className="text-[11px] text-ink-secondary mt-1">
                          Available: {formatNumber(prod.currentStock)} {prod.unitShortName}
                        </p>
                      )}
                    </td>
                    <td className="p-2 align-top">
                      <input
                        type="number"
                        min="0.01"
                        step="0.01"
                        value={line.quantity}
                        onChange={(e) => updateLine(idx, { quantity: e.target.value })}
                        className="w-full h-9 px-2.5 rounded-md border border-line-strong bg-surface text-ink text-sm focus:outline-none focus:ring-2 focus:ring-brand/20 focus:border-brand"
                      />
                    </td>
                    <td className="p-2 align-top">
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        placeholder="Enter rate"
                        value={line.unitPrice}
                        onChange={(e) => updateLine(idx, { unitPrice: e.target.value })}
                        className="w-full h-9 px-2.5 rounded-md border border-line-strong bg-surface text-ink text-sm placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-brand/20 focus:border-brand"
                      />
                    </td>
                    <td className="p-2 align-top">
                      <input
                        type="number"
                        min="0"
                        max="100"
                        step="0.01"
                        value={line.discountPercent}
                        onChange={(e) => updateLine(idx, { discountPercent: e.target.value })}
                        className="w-full h-9 px-2.5 rounded-md border border-line-strong bg-surface text-ink text-sm focus:outline-none focus:ring-2 focus:ring-brand/20 focus:border-brand"
                      />
                    </td>
                    <td className="p-2 align-top">
                      <input
                        type="number"
                        min="0"
                        max="100"
                        step="0.01"
                        disabled={!gstEnabled || line.isTaxExempt}
                        value={line.isTaxExempt ? '0' : line.taxRate}
                        onChange={(e) => updateLine(idx, { taxRate: e.target.value })}
                        className="w-full h-9 px-2.5 rounded-md border border-line-strong bg-surface text-ink text-sm focus:outline-none focus:ring-2 focus:ring-brand/20 focus:border-brand disabled:bg-surface-subtle disabled:text-ink-secondary disabled:cursor-not-allowed"
                      />
                    </td>
                    <td className="p-2 align-top text-right text-sm font-medium pt-3.5">
                      {formatCurrency(lineTotal.toFixed(2), currency)}
                    </td>
                    <td className="p-2 align-top text-center pt-3">
                      {lines.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-ink-muted hover:text-status-errorText"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() =>
            setLines((prev) => [
              ...prev,
              {
                productId: '',
                description: '',
                quantity: '1',
                unitPrice: '0',
                discountPercent: '0',
                taxRate: '0',
                isTaxExempt: false,
              },
            ])
          }
        >
          <Plus className="h-3.5 w-3.5" />
          Add Item
        </Button>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-3 border-t border-line">
          <div className="space-y-4">
            <div className="p-4 bg-surface-bg border border-line rounded-md space-y-3">
              <p className="text-xs font-semibold uppercase tracking-wider text-ink-secondary">
                Payment Details (on Finalize)
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <Select
                  label="Payment Status"
                  value={paymentMode}
                  onChange={(e) => setPaymentMode(e.target.value as typeof paymentMode)}
                >
                  <option value="full">Full Payment</option>
                  <option value="partial">Partial Payment</option>
                  <option value="credit">Credit / Unpaid</option>
                </Select>

                {paymentMode !== 'credit' && (
                  <Select
                    label="Method"
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value as typeof paymentMethod)}
                  >
                    <option value="cash">Cash</option>
                    <option value="upi">UPI</option>
                    <option value="card">Card</option>
                    <option value="bank_transfer">Bank Transfer</option>
                  </Select>
                )}

                {paymentMode === 'partial' && (
                  <Input
                    label="Amount Received"
                    type="number"
                    min="0"
                    step="0.01"
                    value={partialAmount}
                    onChange={(e) => setPartialAmount(e.target.value)}
                  />
                )}

                {paymentMode !== 'credit' && (
                  <Input
                    label="Reference #"
                    value={paymentRef}
                    onChange={(e) => setPaymentRef(e.target.value)}
                    placeholder="UPI / Txn ID"
                  />
                )}
              </div>
            </div>

            <Textarea
              label="Invoice Notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Thank you for your business"
            />
            <Textarea
              label="Terms & Conditions (Printed)"
              value={termsAndConditions}
              onChange={(e) => setTermsAndConditions(e.target.value)}
              placeholder="Goods once sold will not be taken back unless defective."
            />
            <Input
              label="Internal Remarks (Not Printed)"
              value={internalRemarks}
              onChange={(e) => setInternalRemarks(e.target.value)}
              placeholder="Internal dispatch or salesperson note"
            />
          </div>

          <div className="bg-surface-bg border border-line rounded-md p-4 space-y-2 h-fit">
            <div className="flex justify-between text-sm">
              <span className="text-ink-secondary">Subtotal</span>
              <span>{formatCurrency(preview.subtotal.toFixed(2), currency)}</span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-ink-secondary">Item Discounts</span>
              <span>-{formatCurrency(preview.lineDiscount.toFixed(2), currency)}</span>
            </div>
            <div className="flex justify-between items-center text-sm">
              <span className="text-ink-secondary">Additional Discount</span>
              <input
                type="number"
                min="0"
                step="0.01"
                value={extraDiscount}
                onChange={(e) => setExtraDiscount(e.target.value)}
                className="w-28 h-9 px-2.5 text-right rounded-md border border-line-strong bg-surface text-sm text-ink focus:outline-none focus:ring-2 focus:ring-brand/20 focus:border-brand"
              />
            </div>
            <div className="flex justify-between items-center text-sm">
              <span className="text-ink-secondary">Shipping Charges</span>
              <input
                type="number"
                min="0"
                step="0.01"
                value={shippingCharges}
                onChange={(e) => setShippingCharges(e.target.value)}
                className="w-28 h-9 px-2.5 text-right rounded-md border border-line-strong bg-surface text-sm text-ink focus:outline-none focus:ring-2 focus:ring-brand/20 focus:border-brand"
              />
            </div>
            <div className="flex justify-between items-center text-sm">
              <span className="text-ink-secondary">Packaging Charges</span>
              <input
                type="number"
                min="0"
                step="0.01"
                value={packagingCharges}
                onChange={(e) => setPackagingCharges(e.target.value)}
                className="w-28 h-9 px-2.5 text-right rounded-md border border-line-strong bg-surface text-sm text-ink focus:outline-none focus:ring-2 focus:ring-brand/20 focus:border-brand"
              />
            </div>
            <div className="flex justify-between items-center text-sm">
              <span className="text-ink-secondary">Additional Charges</span>
              <input
                type="number"
                min="0"
                step="0.01"
                value={additionalCharges}
                onChange={(e) => setAdditionalCharges(e.target.value)}
                className="w-28 h-9 px-2.5 text-right rounded-md border border-line-strong bg-surface text-sm text-ink focus:outline-none focus:ring-2 focus:ring-brand/20 focus:border-brand"
              />
            </div>
            {gstEnabled && (
              isInterState ? (
                <div className="flex justify-between text-sm">
                  <span className="text-ink-secondary">IGST</span>
                  <span>{formatCurrency(preview.tax.toFixed(2), currency)}</span>
                </div>
              ) : (
                <>
                  <div className="flex justify-between text-sm">
                    <span className="text-ink-secondary">CGST</span>
                    <span>{formatCurrency(preview.tax.div(2).toFixed(2), currency)}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-ink-secondary">SGST</span>
                    <span>{formatCurrency(preview.tax.div(2).toFixed(2), currency)}</span>
                  </div>
                </>
              )
            )}
            <div className="flex justify-between text-base font-semibold border-t border-line pt-2">
              <span>Grand Total</span>
              <span>{formatCurrency(grandTotal.toFixed(2), currency)}</span>
            </div>
            <div className="flex justify-between text-sm text-status-successText">
              <span>Amount Paid</span>
              <span>{formatCurrency(amountPaidNum, currency)}</span>
            </div>
            <div className="flex justify-between text-sm font-medium text-status-warningText">
              <span>Balance Due</span>
              <span>{formatCurrency(balanceDue.toFixed(2), currency)}</span>
            </div>

            <div className="pt-3 flex flex-wrap justify-end gap-2">
              <Button
                variant="secondary"
                onClick={() => saveMutation.mutate(false)}
                isLoading={saveMutation.isPending}
              >
                Save as Draft
              </Button>
              <Button
                onClick={() => saveMutation.mutate(true)}
                isLoading={saveMutation.isPending}
              >
                Generate &amp; Finalize Invoice
              </Button>
            </div>
          </div>
        </div>
      </Card>

      <Modal open={cameraOpen} onClose={() => setCameraOpen(false)} title="Camera Barcode Scanner">
        <div className="space-y-3">
          {cameraError ? (
            <div className="p-3 rounded bg-status-warningBg border border-status-warningBorder text-xs text-status-warningText">
              {cameraError}
            </div>
          ) : (
            <div className="rounded overflow-hidden border border-line bg-black aspect-video">
              <video ref={videoRef} className="w-full h-full object-cover" muted playsInline />
            </div>
          )}
          <div className="flex items-center gap-2">
            <Input
              placeholder="Or type barcode / SKU manually..."
              value={barcodeInput}
              onChange={(e) => setBarcodeInput(e.target.value)}
            />
            <Button
              type="button"
              onClick={async () => {
                await lookupCode(barcodeInput);
                setCameraOpen(false);
              }}
            >
              Add Item
            </Button>
          </div>
        </div>
      </Modal>
      <QuickAddCustomerModal
        open={custQuickOpen}
        onClose={() => setCustQuickOpen(false)}
        initialName={custInitialName}
        onCreated={(cust) => {
          setExtraCustomers((p) => [...p, cust]);
          handleCustomerChange(cust.id, cust);
        }}
      />
      <QuickAddWarehouseModal
        open={whQuickOpen}
        onClose={() => setWhQuickOpen(false)}
        initialName={whInitialName}
        onCreated={(wh) => {
          setExtraWarehouses((p) => [...p, wh]);
          setWarehouseId(wh.id);
        }}
      />
      <QuickAddProductModal
        open={prodQuickOpen}
        onClose={() => {
          setProdQuickOpen(false);
          setPendingProdLineIdx(null);
        }}
        initialName={prodInitialName}
        onCreated={(prod) => {
          setExtraProducts((p) => [...p, prod]);
          if (pendingProdLineIdx !== null) {
            applyProductToLine(pendingProdLineIdx, prod);
          } else {
            addMatchedItem({
              productId: prod.id,
              description: prod.description,
              hsnSac: prod.hsnSac,
              sellingPrice: prod.sellingPrice,
              taxRate: prod.taxRate,
              isTaxExempt: prod.isTaxExempt,
            });
          }
          setPendingProdLineIdx(null);
        }}
      />
    </div>
  );
}
