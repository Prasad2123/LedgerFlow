import { and, eq, isNull, sql } from 'drizzle-orm';
import {
  customers,
  productCategories,
  products,
  stockBalances,
  suppliers,
  units,
  warehouses,
} from '../../database/schema.js';
import type { DatabaseProvider } from '../../providers/interfaces.js';
import { writeAuditLog } from '../../utils/audit.js';
import { BadRequestError } from '../../utils/errors.js';
import { dec, round2, round4 } from '../../utils/money.js';
import { InventoryService } from '../inventory/inventory.service.js';

export type ImportEntityType = 'products' | 'customers' | 'suppliers' | 'opening_stock';

export interface ImportErrorRow {
  rowNumber: number;
  raw: Record<string, string>;
  error: string;
}

export function parseCsvText(csvText: string): Array<Record<string, string>> {
  const lines: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i++) {
    const ch = csvText[i];
    if (ch === '"') {
      if (inQuotes && csvText[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if ((ch === '\n' || ch === '\r') && !inQuotes) {
      if (ch === '\r' && csvText[i + 1] === '\n') i++;
      if (current.trim().length > 0) lines.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim().length > 0) lines.push(current);

  if (lines.length < 2) return [];

  const splitRow = (line: string): string[] => {
    const cells: string[] = [];
    let cell = '';
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (quoted && line[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          quoted = !quoted;
        }
      } else if (ch === ',' && !quoted) {
        cells.push(cell.trim());
        cell = '';
      } else {
        cell += ch;
      }
    }
    cells.push(cell.trim());
    return cells;
  };

  const headers = splitRow(lines[0]).map((h) =>
    h
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, ''),
  );

  return lines.slice(1).map((line) => {
    const values = splitRow(line);
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      if (h) obj[h] = values[idx] ?? '';
    });
    return obj;
  });
}

export class ImportService {
  private readonly inventoryService: InventoryService;

  constructor(private readonly dbProvider: DatabaseProvider) {
    this.inventoryService = new InventoryService(dbProvider);
  }

  async previewImport(
    organizationId: string,
    entityType: ImportEntityType,
    rowsInput: Array<Record<string, string>> | string,
  ) {
    const rows = typeof rowsInput === 'string' ? parseCsvText(rowsInput) : rowsInput;
    if (!rows.length) {
      throw new BadRequestError('CSV contains no data rows (header + at least 1 row required)');
    }

    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const validRows: Array<{ rowNumber: number; normalized: Record<string, unknown> }> = [];
      const errors: ImportErrorRow[] = [];

      if (entityType === 'products') {
        const existingSkus = new Set(
          (
            await tx
              .select({ sku: products.sku })
              .from(products)
              .where(and(eq(products.organizationId, organizationId), isNull(products.deletedAt)))
          ).map((r) => r.sku.toLowerCase()),
        );
        const unitRows = await tx
          .select()
          .from(units)
          .where(eq(units.organizationId, organizationId));
        const unitMap = new Map<string, string>();
        for (const u of unitRows) {
          unitMap.set(u.shortName.toLowerCase(), u.id);
          unitMap.set(u.name.toLowerCase(), u.id);
        }
        const defaultUnitId = unitRows[0]?.id;

        const catRows = await tx
          .select()
          .from(productCategories)
          .where(
            and(
              eq(productCategories.organizationId, organizationId),
              isNull(productCategories.deletedAt),
            ),
          );
        const catMap = new Map(catRows.map((c) => [c.name.toLowerCase(), c.id]));

        const seenSkus = new Set<string>();
        rows.forEach((raw, idx) => {
          const rowNumber = idx + 2;
          const name = (raw.name || raw.product_name || '').trim();
          const sku = (raw.sku || '').trim();
          const purchasePrice = Number(raw.purchase_price ?? raw.cost_price ?? 0);
          const rawSelling = (raw.selling_price ?? raw.price ?? '').toString().trim();
          const sellingPrice = rawSelling === '' ? null : Number(rawSelling);
          const taxRate = Number(raw.tax_rate ?? raw.gst_rate ?? 0);
          const minStockLevel = Number(raw.min_stock_level ?? raw.reorder_level ?? 0);
          const openingStock = Number(raw.opening_stock ?? 0);

          if (!name || !sku) {
            errors.push({ rowNumber, raw, error: 'Missing required name or sku' });
            return;
          }
          if (seenSkus.has(sku.toLowerCase())) {
            errors.push({ rowNumber, raw, error: `Duplicate SKU "${sku}" inside CSV` });
            return;
          }
          if (existingSkus.has(sku.toLowerCase())) {
            errors.push({ rowNumber, raw, error: `SKU "${sku}" already exists` });
            return;
          }
          if (
            Number.isNaN(purchasePrice) ||
            purchasePrice < 0 ||
            (sellingPrice !== null && (Number.isNaN(sellingPrice) || sellingPrice < 0))
          ) {
            errors.push({ rowNumber, raw, error: 'Invalid purchase_price or selling_price' });
            return;
          }

          const unitKey = (raw.unit || raw.unit_short_name || '').trim().toLowerCase();
          const unitId = (unitKey && unitMap.get(unitKey)) || defaultUnitId;
          if (!unitId) {
            errors.push({ rowNumber, raw, error: 'No valid unit available' });
            return;
          }

          const catKey = (raw.category || raw.category_name || '').trim().toLowerCase();
          const categoryId = catKey ? catMap.get(catKey) ?? null : null;

          seenSkus.add(sku.toLowerCase());
          validRows.push({
            rowNumber,
            normalized: {
              name,
              sku,
              barcode: (raw.barcode || '').trim() || null,
              hsnSac: (raw.hsn_sac || raw.hsn || '').trim() || null,
              categoryId,
              unitId,
              purchasePrice,
              sellingPrice,
              taxRate: Number.isNaN(taxRate) ? 0 : taxRate,
              minStockLevel: Number.isNaN(minStockLevel) ? 0 : minStockLevel,
              openingStock: Number.isNaN(openingStock) ? 0 : Math.max(0, openingStock),
            },
          });
        });
      } else if (entityType === 'customers') {
        rows.forEach((raw, idx) => {
          const rowNumber = idx + 2;
          const name = (raw.name || raw.customer_name || '').trim();
          if (!name) {
            errors.push({ rowNumber, raw, error: 'Missing customer name' });
            return;
          }
          const openingBalance = Number(raw.opening_balance ?? 0);
          const creditLimit = Number(raw.credit_limit ?? 0);
          validRows.push({
            rowNumber,
            normalized: {
              name,
              customerType: (raw.customer_type || 'retail').trim().toLowerCase() || 'retail',
              phone: (raw.phone || '').trim() || null,
              email: (raw.email || '').trim() || null,
              gstin: (raw.gstin || '').trim().toUpperCase() || null,
              state: (raw.state || '').trim() || null,
              billingAddress: (raw.billing_address || raw.address || '').trim() || null,
              openingBalance: Number.isNaN(openingBalance) ? 0 : openingBalance,
              creditLimit: Number.isNaN(creditLimit) ? 0 : creditLimit,
            },
          });
        });
      } else if (entityType === 'suppliers') {
        rows.forEach((raw, idx) => {
          const rowNumber = idx + 2;
          const name = (raw.name || raw.supplier_name || '').trim();
          if (!name) {
            errors.push({ rowNumber, raw, error: 'Missing supplier name' });
            return;
          }
          const openingBalance = Number(raw.opening_balance ?? 0);
          validRows.push({
            rowNumber,
            normalized: {
              name,
              contactPerson: (raw.contact_person || '').trim() || null,
              phone: (raw.phone || '').trim() || null,
              email: (raw.email || '').trim() || null,
              gstin: (raw.gstin || '').trim().toUpperCase() || null,
              state: (raw.state || '').trim() || null,
              address: (raw.address || '').trim() || null,
              openingBalance: Number.isNaN(openingBalance) ? 0 : openingBalance,
            },
          });
        });
      } else if (entityType === 'opening_stock') {
        const prodRows = await tx
          .select({ id: products.id, sku: products.sku, purchasePrice: products.purchasePrice })
          .from(products)
          .where(and(eq(products.organizationId, organizationId), isNull(products.deletedAt)));
        const prodBySku = new Map(prodRows.map((p) => [p.sku.toLowerCase(), p]));

        const whRows = await tx
          .select()
          .from(warehouses)
          .where(and(eq(warehouses.organizationId, organizationId), eq(warehouses.isActive, true)));
        const whByCode = new Map(whRows.map((w) => [w.code.toLowerCase(), w.id]));
        const defaultWhId = whRows.find((w) => w.isDefault)?.id ?? whRows[0]?.id;

        rows.forEach((raw, idx) => {
          const rowNumber = idx + 2;
          const sku = (raw.sku || '').trim();
          const qty = Number(raw.quantity ?? raw.opening_stock ?? 0);
          const prod = sku ? prodBySku.get(sku.toLowerCase()) : undefined;
          if (!prod) {
            errors.push({ rowNumber, raw, error: `Unknown SKU "${sku}"` });
            return;
          }
          if (Number.isNaN(qty) || qty <= 0) {
            errors.push({ rowNumber, raw, error: 'Quantity must be positive' });
            return;
          }
          const whCode = (raw.warehouse_code || '').trim().toLowerCase();
          const warehouseId = (whCode && whByCode.get(whCode)) || defaultWhId;
          if (!warehouseId) {
            errors.push({ rowNumber, raw, error: `Invalid warehouse code "${raw.warehouse_code}"` });
            return;
          }
          const unitCost =
            raw.unit_cost !== undefined && raw.unit_cost !== ''
              ? Number(raw.unit_cost)
              : Number(prod.purchasePrice);

          validRows.push({
            rowNumber,
            normalized: {
              productId: prod.id,
              sku: prod.sku,
              warehouseId,
              quantity: qty,
              unitCost: Number.isNaN(unitCost) ? Number(prod.purchasePrice) : unitCost,
            },
          });
        });
      }

      return {
        entityType,
        totalRows: rows.length,
        validCount: validRows.length,
        errorCount: errors.length,
        validRows,
        errors,
      };
    });
  }

  async commitImport(
    organizationId: string,
    userId: string,
    entityType: ImportEntityType,
    rowsInput: Array<Record<string, string>> | string,
  ) {
    const preview = await this.previewImport(organizationId, entityType, rowsInput);
    if (preview.validCount === 0) {
      throw new BadRequestError('No valid rows found to import');
    }

    return this.dbProvider.withTenant(organizationId, async (tx) => {
      let importedCount = 0;
      const defaultWhId = await this.inventoryService.getDefaultWarehouseId(tx, organizationId);

      if (entityType === 'products') {
        for (const item of preview.validRows) {
          const d = item.normalized as {
            name: string;
            sku: string;
            barcode: string | null;
            hsnSac: string | null;
            categoryId: string | null;
            unitId: string;
            purchasePrice: number;
            sellingPrice: number | null;
            taxRate: number;
            minStockLevel: number;
            openingStock: number;
          };
          const [created] = await tx
            .insert(products)
            .values({
              organizationId,
              name: d.name,
              sku: d.sku,
              barcode: d.barcode,
              hsnSac: d.hsnSac,
              categoryId: d.categoryId,
              unitId: d.unitId,
              purchasePrice: round4(d.purchasePrice),
              sellingPrice: d.sellingPrice !== null ? round4(d.sellingPrice) : null,
              taxRate: round4(d.taxRate),
              openingStock: round4(d.openingStock),
              minStockLevel: round4(d.minStockLevel),
              createdBy: userId,
            })
            .returning();

          if (d.openingStock > 0) {
            await this.inventoryService.recordMovementInTx(tx, {
              organizationId,
              productId: created.id,
              warehouseId: defaultWhId,
              movementType: 'opening_stock',
              quantityDelta: dec(d.openingStock),
              unitCost: d.purchasePrice,
              referenceType: 'csv_import',
              referenceId: created.id,
              referenceNumber: created.sku,
              remarks: 'Opening stock via CSV import',
              userId,
            });
          } else {
            await tx
              .insert(stockBalances)
              .values({
                organizationId,
                productId: created.id,
                variantId: null,
                warehouseId: defaultWhId,
                quantity: '0.0000',
                avgCost: round4(d.purchasePrice),
              })
              .onConflictDoNothing();
          }
          importedCount += 1;
        }
      } else if (entityType === 'customers') {
        for (const item of preview.validRows) {
          const d = item.normalized as {
            name: string;
            customerType: string;
            phone: string | null;
            email: string | null;
            gstin: string | null;
            state: string | null;
            billingAddress: string | null;
            openingBalance: number;
            creditLimit: number;
          };
          await tx.insert(customers).values({
            organizationId,
            name: d.name,
            customerType: ['retail', 'wholesale', 'business', 'walk_in'].includes(d.customerType)
              ? d.customerType
              : 'retail',
            phone: d.phone,
            email: d.email,
            gstin: d.gstin,
            state: d.state,
            billingAddress: d.billingAddress,
            openingBalance: round2(d.openingBalance),
            creditLimit: round2(d.creditLimit),
          });
          importedCount += 1;
        }
      } else if (entityType === 'suppliers') {
        for (const item of preview.validRows) {
          const d = item.normalized as {
            name: string;
            contactPerson: string | null;
            phone: string | null;
            email: string | null;
            gstin: string | null;
            state: string | null;
            address: string | null;
            openingBalance: number;
          };
          await tx.insert(suppliers).values({
            organizationId,
            name: d.name,
            contactPerson: d.contactPerson,
            phone: d.phone,
            email: d.email,
            gstin: d.gstin,
            state: d.state,
            address: d.address,
            openingBalance: round2(d.openingBalance),
          });
          importedCount += 1;
        }
      } else if (entityType === 'opening_stock') {
        for (const item of preview.validRows) {
          const d = item.normalized as {
            productId: string;
            sku: string;
            warehouseId: string;
            quantity: number;
            unitCost: number;
          };
          await this.inventoryService.recordMovementInTx(tx, {
            organizationId,
            productId: d.productId,
            warehouseId: d.warehouseId,
            movementType: 'opening_stock',
            quantityDelta: dec(d.quantity),
            unitCost: d.unitCost,
            referenceType: 'csv_import',
            referenceNumber: d.sku,
            remarks: 'Opening stock via CSV import',
            userId,
          });
          importedCount += 1;
        }
      }

      await writeAuditLog(tx, {
        organizationId,
        userId,
        action: 'data.csv_imported',
        entityType,
        metadata: {
          importedCount,
          skippedErrorCount: preview.errorCount,
        },
      });

      return {
        entityType,
        importedCount,
        skippedErrorCount: preview.errorCount,
        errors: preview.errors,
      };
    });
  }
}

export { sql };
