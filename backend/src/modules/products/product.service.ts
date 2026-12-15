import crypto from 'node:crypto';
import { and, asc, desc, eq, ilike, isNull, ne, or, sql } from 'drizzle-orm';
import {
  businessInventories,
  productCategories,
  products,
  productVariants,
  stockBalances,
  suppliers,
  units,
  warehouses,
} from '../../database/schema.js';
import type { DatabaseProvider } from '../../providers/interfaces.js';
import { writeAuditLog } from '../../utils/audit.js';
import { BadRequestError, ConflictError, NotFoundError } from '../../utils/errors.js';
import { dec, round4 } from '../../utils/money.js';
import { buildPaginatedResult } from '../../utils/pagination.js';
import { InventoryService } from '../inventory/inventory.service.js';

export interface ProductInput {
  name: string;
  sku: string;
  barcode?: string | null;
  hsnSac?: string | null;
  description?: string | null;
  categoryId?: string | null;
  preferredSupplierId?: string | null;
  unitId: string;
  purchasePrice: number;
  sellingPrice?: number | null;
  taxRate: number;
  isTaxExempt?: boolean;
  openingStock?: number;
  minStockLevel?: number;
  hasVariants?: boolean;
  trackBatches?: boolean;
  warehouseId?: string;
}

export interface ProductVariantInput {
  variantName: string;
  sku: string;
  barcode?: string | null;
  attributes?: Record<string, string>;
  purchasePrice?: number | null;
  sellingPrice?: number | null;
  openingStock?: number;
  warehouseId?: string;
}

function generateAutoBarcode(): string {
  const digits = crypto.randomInt(100000000000, 999999999999).toString();
  // EAN-13 check digit
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    sum += Number(digits[i]) * (i % 2 === 0 ? 1 : 3);
  }
  const check = (10 - (sum % 10)) % 10;
  return `${digits}${check}`;
}

function accessibleProductFilter(organizationId: string) {
  return or(
    eq(products.organizationId, organizationId),
    sql`EXISTS (
      SELECT 1 FROM stock_balances sb
      INNER JOIN business_inventories bi ON bi.inventory_id = sb.warehouse_id
      WHERE sb.product_id = ${products.id} AND bi.business_id = ${organizationId}
    )`,
  )!;
}

export class ProductService {
  private readonly inventoryService: InventoryService;

  constructor(private readonly dbProvider: DatabaseProvider) {
    this.inventoryService = new InventoryService(dbProvider);
  }

  async listProducts(
    organizationId: string,
    query: {
      page: number;
      limit: number;
      search?: string;
      categoryId?: string;
      status?: string;
      lowStockOnly?: boolean;
      sortBy?: string;
      sortOrder?: 'asc' | 'desc';
    },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const stockAgg = tx
        .select({
          productId: stockBalances.productId,
          totalQty: sql<string>`COALESCE(SUM(${stockBalances.quantity}), 0)`.as('total_qty'),
        })
        .from(stockBalances)
        .innerJoin(
          businessInventories,
          and(
            eq(businessInventories.inventoryId, stockBalances.warehouseId),
            eq(businessInventories.businessId, organizationId),
          ),
        )
        .groupBy(stockBalances.productId)
        .as('prod_stock_agg');

      const conditions = [accessibleProductFilter(organizationId)];

      if (query.status === 'archived') {
        conditions.push(eq(products.status, 'archived'));
      } else if (query.status !== 'all') {
        conditions.push(eq(products.status, 'active'));
        conditions.push(isNull(products.deletedAt));
      }

      if (query.categoryId) {
        conditions.push(eq(products.categoryId, query.categoryId));
      }

      if (query.search) {
        const pattern = `%${query.search}%`;
        conditions.push(
          or(
            ilike(products.name, pattern),
            ilike(products.sku, pattern),
            ilike(products.barcode, pattern),
            ilike(products.hsnSac, pattern),
          )!,
        );
      }

      if (query.lowStockOnly) {
        conditions.push(sql`COALESCE(${stockAgg.totalQty}, 0) <= ${products.minStockLevel}`);
      }

      const whereClause = and(...conditions);

      const [{ count }] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(products)
        .leftJoin(stockAgg, eq(stockAgg.productId, products.id))
        .where(whereClause);

      const orderDir = query.sortOrder === 'asc' ? asc : desc;
      const orderColumn =
        query.sortBy === 'name'
          ? orderDir(products.name)
          : query.sortBy === 'sellingPrice'
            ? orderDir(products.sellingPrice)
            : query.sortBy === 'sku'
              ? orderDir(products.sku)
              : orderDir(products.createdAt);

      const rows = await tx
        .select({
          id: products.id,
          name: products.name,
          sku: products.sku,
          barcode: products.barcode,
          hsnSac: products.hsnSac,
          description: products.description,
          categoryId: products.categoryId,
          categoryName: productCategories.name,
          preferredSupplierId: products.preferredSupplierId,
          preferredSupplierName: suppliers.name,
          unitId: products.unitId,
          unitName: units.name,
          unitShortName: units.shortName,
          purchasePrice: products.purchasePrice,
          sellingPrice: products.sellingPrice,
          taxRate: products.taxRate,
          isTaxExempt: products.isTaxExempt,
          openingStock: products.openingStock,
          currentStock: sql<string>`COALESCE(${stockAgg.totalQty}, 0)`,
          minStockLevel: products.minStockLevel,
          hasVariants: products.hasVariants,
          trackBatches: products.trackBatches,
          imageUrl: products.imageUrl,
          status: products.status,
          createdAt: products.createdAt,
          updatedAt: products.updatedAt,
        })
        .from(products)
        .leftJoin(productCategories, eq(productCategories.id, products.categoryId))
        .leftJoin(suppliers, eq(suppliers.id, products.preferredSupplierId))
        .innerJoin(units, eq(units.id, products.unitId))
        .leftJoin(stockAgg, eq(stockAgg.productId, products.id))
        .where(whereClause)
        .orderBy(orderColumn)
        .limit(query.limit)
        .offset((query.page - 1) * query.limit);

      return buildPaginatedResult(rows, count, query.page, query.limit);
    });
  }

  async lookupByCode(organizationId: string, code: string) {
    const trimmed = code.trim();
    if (!trimmed) throw new BadRequestError('Code parameter is required');

    return this.dbProvider.withTenant(organizationId, async (tx) => {
      // First check variants by exact barcode or SKU
      const [variantMatch] = await tx
        .select({
          variantId: productVariants.id,
          variantName: productVariants.name,
          variantSku: productVariants.sku,
          variantBarcode: productVariants.barcode,
          attributes: productVariants.attributes,
          variantPurchasePrice: productVariants.purchasePrice,
          variantSellingPrice: productVariants.sellingPrice,
          productId: products.id,
          name: products.name,
          sku: products.sku,
          barcode: products.barcode,
          hsnSac: products.hsnSac,
          purchasePrice: products.purchasePrice,
          sellingPrice: products.sellingPrice,
          taxRate: products.taxRate,
          isTaxExempt: products.isTaxExempt,
          trackBatches: products.trackBatches,
          unitShortName: units.shortName,
        })
        .from(productVariants)
        .innerJoin(products, eq(products.id, productVariants.productId))
        .innerJoin(units, eq(units.id, products.unitId))
        .where(
          and(
            eq(productVariants.status, 'active'),
            isNull(products.deletedAt),
            accessibleProductFilter(organizationId),
            or(
              sql`LOWER(${productVariants.barcode}) = LOWER(${trimmed})`,
              sql`LOWER(${productVariants.sku}) = LOWER(${trimmed})`,
            ),
          ),
        )
        .limit(1);

      if (variantMatch) {
        const [{ stock }] = await tx
          .select({ stock: sql<string>`COALESCE(SUM(${stockBalances.quantity}), 0)` })
          .from(stockBalances)
          .innerJoin(
            businessInventories,
            and(
              eq(businessInventories.inventoryId, stockBalances.warehouseId),
              eq(businessInventories.businessId, organizationId),
            ),
          )
          .where(eq(stockBalances.variantId, variantMatch.variantId));

        return {
          matchType: 'variant' as const,
          productId: variantMatch.productId,
          variantId: variantMatch.variantId,
          name: `${variantMatch.name} (${variantMatch.variantName})`,
          sku: variantMatch.variantSku,
          barcode: variantMatch.variantBarcode || variantMatch.barcode,
          hsnSac: variantMatch.hsnSac,
          purchasePrice: variantMatch.variantPurchasePrice ?? variantMatch.purchasePrice,
          sellingPrice: variantMatch.variantSellingPrice ?? variantMatch.sellingPrice,
          taxRate: variantMatch.taxRate,
          isTaxExempt: variantMatch.isTaxExempt,
          trackBatches: variantMatch.trackBatches,
          unitShortName: variantMatch.unitShortName,
          currentStock: stock ?? '0',
        };
      }

      const [productMatch] = await tx
        .select({
          productId: products.id,
          name: products.name,
          sku: products.sku,
          barcode: products.barcode,
          hsnSac: products.hsnSac,
          purchasePrice: products.purchasePrice,
          sellingPrice: products.sellingPrice,
          taxRate: products.taxRate,
          isTaxExempt: products.isTaxExempt,
          hasVariants: products.hasVariants,
          trackBatches: products.trackBatches,
          unitShortName: units.shortName,
        })
        .from(products)
        .innerJoin(units, eq(units.id, products.unitId))
        .where(
          and(
            isNull(products.deletedAt),
            accessibleProductFilter(organizationId),
            or(
              sql`LOWER(${products.barcode}) = LOWER(${trimmed})`,
              sql`LOWER(${products.sku}) = LOWER(${trimmed})`,
            ),
          ),
        )
        .limit(1);

      if (!productMatch) {
        throw new NotFoundError(`No active product or variant found matching "${trimmed}"`);
      }

      const [{ stock }] = await tx
        .select({ stock: sql<string>`COALESCE(SUM(${stockBalances.quantity}), 0)` })
        .from(stockBalances)
        .innerJoin(
          businessInventories,
          and(
            eq(businessInventories.inventoryId, stockBalances.warehouseId),
            eq(businessInventories.businessId, organizationId),
          ),
        )
        .where(eq(stockBalances.productId, productMatch.productId));

      return {
        matchType: 'product' as const,
        variantId: null,
        ...productMatch,
        currentStock: stock ?? '0',
      };
    });
  }

  async getProductById(organizationId: string, productId: string) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const stockAgg = tx
        .select({
          productId: stockBalances.productId,
          totalQty: sql<string>`COALESCE(SUM(${stockBalances.quantity}), 0)`.as('total_qty'),
        })
        .from(stockBalances)
        .innerJoin(
          businessInventories,
          and(
            eq(businessInventories.inventoryId, stockBalances.warehouseId),
            eq(businessInventories.businessId, organizationId),
          ),
        )
        .groupBy(stockBalances.productId)
        .as('prod_detail_stock');

      const [row] = await tx
        .select({
          id: products.id,
          name: products.name,
          sku: products.sku,
          barcode: products.barcode,
          hsnSac: products.hsnSac,
          description: products.description,
          categoryId: products.categoryId,
          categoryName: productCategories.name,
          preferredSupplierId: products.preferredSupplierId,
          preferredSupplierName: suppliers.name,
          unitId: products.unitId,
          unitName: units.name,
          unitShortName: units.shortName,
          purchasePrice: products.purchasePrice,
          sellingPrice: products.sellingPrice,
          taxRate: products.taxRate,
          isTaxExempt: products.isTaxExempt,
          openingStock: products.openingStock,
          currentStock: sql<string>`COALESCE(${stockAgg.totalQty}, 0)`,
          minStockLevel: products.minStockLevel,
          hasVariants: products.hasVariants,
          trackBatches: products.trackBatches,
          imageUrl: products.imageUrl,
          status: products.status,
          createdAt: products.createdAt,
          updatedAt: products.updatedAt,
        })
        .from(products)
        .leftJoin(productCategories, eq(productCategories.id, products.categoryId))
        .leftJoin(suppliers, eq(suppliers.id, products.preferredSupplierId))
        .innerJoin(units, eq(units.id, products.unitId))
        .leftJoin(stockAgg, eq(stockAgg.productId, products.id))
        .where(and(eq(products.id, productId), accessibleProductFilter(organizationId)))
        .limit(1);

      if (!row) throw new NotFoundError('Product not found');

      const variants = await tx
        .select()
        .from(productVariants)
        .where(and(eq(productVariants.productId, productId), isNull(productVariants.deletedAt)))
        .orderBy(asc(productVariants.name));

      const warehouseStock = await tx
        .select({
          id: stockBalances.id,
          warehouseId: warehouses.id,
          warehouseName: warehouses.name,
          warehouseCode: warehouses.code,
          variantId: stockBalances.variantId,
          variantName: productVariants.name,
          quantity: stockBalances.quantity,
          inTransitQuantity: stockBalances.inTransitQuantity,
          avgCost: stockBalances.avgCost,
        })
        .from(stockBalances)
        .innerJoin(warehouses, eq(warehouses.id, stockBalances.warehouseId))
        .innerJoin(
          businessInventories,
          and(
            eq(businessInventories.inventoryId, warehouses.id),
            eq(businessInventories.businessId, organizationId),
          ),
        )
        .leftJoin(productVariants, eq(productVariants.id, stockBalances.variantId))
        .where(eq(stockBalances.productId, productId))
        .orderBy(asc(warehouses.name));

      return {
        ...row,
        variants,
        warehouseStock,
      };
    });
  }

  async createProduct(organizationId: string, userId: string, input: ProductInput) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const duplicate = await tx
        .select({ id: products.id })
        .from(products)
        .where(
          and(
            eq(products.organizationId, organizationId),
            sql`LOWER(${products.sku}) = LOWER(${input.sku})`,
            isNull(products.deletedAt),
          ),
        )
        .limit(1);

      if (duplicate.length > 0) {
        throw new ConflictError(`A product with SKU "${input.sku}" already exists`);
      }

      const [unitRow] = await tx
        .select()
        .from(units)
        .where(and(eq(units.id, input.unitId), eq(units.organizationId, organizationId)))
        .limit(1);
      if (!unitRow) throw new BadRequestError('Invalid unit selected');

      if (input.categoryId) {
        const [catRow] = await tx
          .select()
          .from(productCategories)
          .where(
            and(
              eq(productCategories.id, input.categoryId),
              eq(productCategories.organizationId, organizationId),
              isNull(productCategories.deletedAt),
            ),
          )
          .limit(1);
        if (!catRow) throw new BadRequestError('Invalid category selected');
      }

      if (input.preferredSupplierId) {
        const [supRow] = await tx
          .select({ id: suppliers.id })
          .from(suppliers)
          .where(
            and(
              eq(suppliers.id, input.preferredSupplierId),
              eq(suppliers.organizationId, organizationId),
              isNull(suppliers.deletedAt),
            ),
          )
          .limit(1);
        if (!supRow) throw new BadRequestError('Invalid supplier selected');
      }

      const openingQty = dec(input.openingStock ?? 0);

      const [created] = await tx
        .insert(products)
        .values({
          organizationId,
          categoryId: input.categoryId || null,
          preferredSupplierId: input.preferredSupplierId || null,
          unitId: input.unitId,
          name: input.name,
          sku: input.sku,
          barcode: input.barcode || null,
          hsnSac: input.hsnSac || null,
          description: input.description || null,
          purchasePrice: round4(input.purchasePrice),
          sellingPrice:
            input.sellingPrice !== undefined && input.sellingPrice !== null
              ? round4(input.sellingPrice)
              : null,
          taxRate: round4(input.isTaxExempt ? 0 : input.taxRate),
          isTaxExempt: Boolean(input.isTaxExempt),
          openingStock: round4(openingQty),
          minStockLevel: round4(input.minStockLevel ?? 0),
          hasVariants: Boolean(input.hasVariants),
          trackBatches: Boolean(input.trackBatches),
          createdBy: userId,
        })
        .returning();

      const warehouseId =
        input.warehouseId || (await this.inventoryService.getDefaultWarehouseId(tx, organizationId));
      await this.inventoryService.assertWarehouseAccess(tx, organizationId, warehouseId, 'write');

      if (openingQty.gt(0)) {
        await this.inventoryService.recordMovementInTx(tx, {
          organizationId,
          productId: created.id,
          warehouseId,
          movementType: 'opening_stock',
          quantityDelta: openingQty,
          unitCost: input.purchasePrice,
          referenceType: 'product',
          referenceId: created.id,
          referenceNumber: created.sku,
          remarks: 'Initial opening stock',
          userId,
        });
      } else {
        await tx
          .insert(stockBalances)
          .values({
            organizationId,
            productId: created.id,
            variantId: null,
            warehouseId,
            quantity: '0.0000',
            avgCost: round4(input.purchasePrice),
          })
          .onConflictDoNothing();
      }

      await writeAuditLog(tx, {
        organizationId,
        userId,
        action: 'product.created',
        entityType: 'product',
        entityId: created.id,
        metadata: { sku: created.sku, name: created.name, openingStock: round4(openingQty) },
      });

      return created;
    });
  }

  async updateProduct(
    organizationId: string,
    userId: string,
    productId: string,
    input: Partial<Omit<ProductInput, 'openingStock'>> & { imageUrl?: string | null },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [existing] = await tx
        .select()
        .from(products)
        .where(and(eq(products.id, productId), eq(products.organizationId, organizationId)))
        .limit(1);

      if (!existing) throw new NotFoundError('Product not found');

      if (input.sku && input.sku.toLowerCase() !== existing.sku.toLowerCase()) {
        const duplicate = await tx
          .select({ id: products.id })
          .from(products)
          .where(
            and(
              eq(products.organizationId, organizationId),
              sql`LOWER(${products.sku}) = LOWER(${input.sku})`,
              ne(products.id, productId),
              isNull(products.deletedAt),
            ),
          )
          .limit(1);
        if (duplicate.length > 0) {
          throw new ConflictError(`A product with SKU "${input.sku}" already exists`);
        }
      }

      if (input.preferredSupplierId) {
        const [supRow] = await tx
          .select({ id: suppliers.id })
          .from(suppliers)
          .where(
            and(
              eq(suppliers.id, input.preferredSupplierId),
              eq(suppliers.organizationId, organizationId),
              isNull(suppliers.deletedAt),
            ),
          )
          .limit(1);
        if (!supRow) throw new BadRequestError('Invalid supplier selected');
      }

      const patch: Record<string, unknown> = { updatedAt: new Date() };
      if (input.name !== undefined) patch.name = input.name;
      if (input.sku !== undefined) patch.sku = input.sku;
      if (input.barcode !== undefined) patch.barcode = input.barcode || null;
      if (input.hsnSac !== undefined) patch.hsnSac = input.hsnSac || null;
      if (input.description !== undefined) patch.description = input.description || null;
      if (input.categoryId !== undefined) patch.categoryId = input.categoryId || null;
      if (input.preferredSupplierId !== undefined) {
        patch.preferredSupplierId = input.preferredSupplierId || null;
      }
      if (input.unitId !== undefined) patch.unitId = input.unitId;
      if (input.purchasePrice !== undefined) patch.purchasePrice = round4(input.purchasePrice);
      if (input.sellingPrice !== undefined) {
        patch.sellingPrice = input.sellingPrice === null ? null : round4(input.sellingPrice);
      }
      if (input.isTaxExempt !== undefined) patch.isTaxExempt = input.isTaxExempt;
      if (input.taxRate !== undefined) {
        patch.taxRate = round4(input.isTaxExempt ? 0 : input.taxRate);
      }
      if (input.minStockLevel !== undefined) patch.minStockLevel = round4(input.minStockLevel);
      if (input.hasVariants !== undefined) patch.hasVariants = input.hasVariants;
      if (input.trackBatches !== undefined) patch.trackBatches = input.trackBatches;
      if (input.imageUrl !== undefined) patch.imageUrl = input.imageUrl;

      const [updated] = await tx
        .update(products)
        .set(patch)
        .where(and(eq(products.id, productId), eq(products.organizationId, organizationId)))
        .returning();

      await writeAuditLog(tx, {
        organizationId,
        userId,
        action: 'product.updated',
        entityType: 'product',
        entityId: productId,
      });

      return updated;
    });
  }

  async generateBarcodeForProduct(organizationId: string, userId: string, productId: string) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [existing] = await tx
        .select()
        .from(products)
        .where(and(eq(products.id, productId), eq(products.organizationId, organizationId)))
        .limit(1);
      if (!existing) throw new NotFoundError('Product not found');

      const barcode = generateAutoBarcode();
      const [updated] = await tx
        .update(products)
        .set({ barcode, updatedAt: new Date() })
        .where(and(eq(products.id, productId), accessibleProductFilter(organizationId)))
        .returning();

      await writeAuditLog(tx, {
        organizationId,
        userId,
        action: 'product.barcode_generated',
        entityType: 'product',
        entityId: productId,
        metadata: { barcode },
      });

      return updated;
    });
  }

  async archiveProduct(organizationId: string, userId: string, productId: string) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [updated] = await tx
        .update(products)
        .set({
          status: 'archived',
          deletedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(products.id, productId),
            eq(products.organizationId, organizationId),
            isNull(products.deletedAt),
          ),
        )
        .returning();

      if (!updated) throw new NotFoundError('Product not found');

      await writeAuditLog(tx, {
        organizationId,
        userId,
        action: 'product.archived',
        entityType: 'product',
        entityId: productId,
      });

      return updated;
    });
  }

  // Product Variants
  async listVariants(organizationId: string, productId: string) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const stockAgg = tx
        .select({
          variantId: stockBalances.variantId,
          totalQty: sql<string>`COALESCE(SUM(${stockBalances.quantity}), 0)`.as('var_qty'),
        })
        .from(stockBalances)
        .where(
          and(
            eq(stockBalances.organizationId, organizationId),
            eq(stockBalances.productId, productId),
          ),
        )
        .groupBy(stockBalances.variantId)
        .as('var_stock_agg');

      return tx
        .select({
          id: productVariants.id,
          productId: productVariants.productId,
          variantName: productVariants.name,
          sku: productVariants.sku,
          barcode: productVariants.barcode,
          attributes: productVariants.attributes,
          purchasePrice: productVariants.purchasePrice,
          sellingPrice: productVariants.sellingPrice,
          status: productVariants.status,
          currentStock: sql<string>`COALESCE(${stockAgg.totalQty}, 0)`,
          createdAt: productVariants.createdAt,
        })
        .from(productVariants)
        .leftJoin(stockAgg, eq(stockAgg.variantId, productVariants.id))
        .where(
          and(
            eq(productVariants.organizationId, organizationId),
            eq(productVariants.productId, productId),
            isNull(productVariants.deletedAt),
          ),
        )
        .orderBy(asc(productVariants.name));
    });
  }

  async createVariant(
    organizationId: string,
    userId: string,
    productId: string,
    input: ProductVariantInput,
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [prod] = await tx
        .select()
        .from(products)
        .where(
          and(
            eq(products.id, productId),
            eq(products.organizationId, organizationId),
            isNull(products.deletedAt),
          ),
        )
        .limit(1);
      if (!prod) throw new NotFoundError('Product not found');

      const dup = await tx
        .select({ id: productVariants.id })
        .from(productVariants)
        .where(
          and(
            eq(productVariants.organizationId, organizationId),
            sql`LOWER(${productVariants.sku}) = LOWER(${input.sku})`,
          ),
        )
        .limit(1);
      if (dup.length > 0) {
        throw new ConflictError(`A variant with SKU "${input.sku}" already exists`);
      }

      const [variant] = await tx
        .insert(productVariants)
        .values({
          organizationId,
          productId,
          name: input.variantName,
          sku: input.sku,
          barcode: input.barcode || null,
          attributes: input.attributes ?? {},
          purchasePrice: round4(input.purchasePrice ?? prod.purchasePrice),
          sellingPrice:
            input.sellingPrice !== undefined
              ? input.sellingPrice === null
                ? null
                : round4(input.sellingPrice)
              : prod.sellingPrice,
        })
        .returning();

      if (!prod.hasVariants) {
        await tx
          .update(products)
          .set({ hasVariants: true, updatedAt: new Date() })
          .where(and(eq(products.id, productId), accessibleProductFilter(organizationId)));
      }

      const warehouseId =
        input.warehouseId || (await this.inventoryService.getDefaultWarehouseId(tx, organizationId));
      await this.inventoryService.assertWarehouseAccess(tx, organizationId, warehouseId, 'write');
      const openingQty = dec(input.openingStock ?? 0);
      const effectiveCost = input.purchasePrice ?? Number(prod.purchasePrice);

      if (openingQty.gt(0)) {
        await this.inventoryService.recordMovementInTx(tx, {
          organizationId,
          productId,
          variantId: variant.id,
          warehouseId,
          movementType: 'opening_stock',
          quantityDelta: openingQty,
          unitCost: effectiveCost,
          referenceType: 'product_variant',
          referenceId: variant.id,
          referenceNumber: variant.sku,
          remarks: `Opening stock for variant ${variant.name}`,
          userId,
        });
      }

      await writeAuditLog(tx, {
        organizationId,
        userId,
        action: 'product.variant_created',
        entityType: 'product_variant',
        entityId: variant.id,
        metadata: { productId, sku: variant.sku, variantName: variant.name },
      });

      return variant;
    });
  }

  async updateVariant(
    organizationId: string,
    userId: string,
    productId: string,
    variantId: string,
    input: Partial<Omit<ProductVariantInput, 'openingStock' | 'warehouseId'>> & {
      isActive?: boolean;
    },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [existing] = await tx
        .select()
        .from(productVariants)
        .where(
          and(
            eq(productVariants.id, variantId),
            eq(productVariants.productId, productId),
            eq(productVariants.organizationId, organizationId),
          ),
        )
        .limit(1);
      if (!existing) throw new NotFoundError('Product variant not found');

      const patch: Record<string, unknown> = { updatedAt: new Date() };
      if (input.variantName !== undefined) patch.name = input.variantName;
      if (input.sku !== undefined) patch.sku = input.sku;
      if (input.barcode !== undefined) patch.barcode = input.barcode || null;
      if (input.attributes !== undefined) patch.attributes = input.attributes;
      if (input.purchasePrice !== undefined && input.purchasePrice !== null) {
        patch.purchasePrice = round4(input.purchasePrice);
      }
      if (input.sellingPrice !== undefined) {
        patch.sellingPrice = input.sellingPrice === null ? null : round4(input.sellingPrice);
      }
      if (input.isActive !== undefined) patch.status = input.isActive ? 'active' : 'inactive';

      const [updated] = await tx
        .update(productVariants)
        .set(patch)
        .where(eq(productVariants.id, variantId))
        .returning();

      await writeAuditLog(tx, {
        organizationId,
        userId,
        action: 'product.variant_updated',
        entityType: 'product_variant',
        entityId: variantId,
      });

      return updated;
    });
  }

  // Categories
  async listCategories(organizationId: string, includeArchived = false) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const conditions = [eq(productCategories.organizationId, organizationId)];
      if (!includeArchived) {
        conditions.push(isNull(productCategories.deletedAt));
      }
      return tx
        .select()
        .from(productCategories)
        .where(and(...conditions))
        .orderBy(asc(productCategories.name));
    });
  }

  async createCategory(
    organizationId: string,
    userId: string,
    input: { name: string; description?: string },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const existing = await tx
        .select()
        .from(productCategories)
        .where(
          and(
            eq(productCategories.organizationId, organizationId),
            sql`LOWER(${productCategories.name}) = LOWER(${input.name})`,
            isNull(productCategories.deletedAt),
          ),
        )
        .limit(1);
      if (existing.length > 0) {
        throw new ConflictError('Category already exists');
      }

      const [created] = await tx
        .insert(productCategories)
        .values({
          organizationId,
          name: input.name,
          description: input.description || null,
        })
        .returning();

      await writeAuditLog(tx, {
        organizationId,
        userId,
        action: 'category.created',
        entityType: 'product_category',
        entityId: created.id,
      });

      return created;
    });
  }

  async updateCategory(
    organizationId: string,
    categoryId: string,
    input: { name?: string; description?: string | null; isActive?: boolean },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [updated] = await tx
        .update(productCategories)
        .set({
          ...input,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(productCategories.id, categoryId),
            eq(productCategories.organizationId, organizationId),
          ),
        )
        .returning();
      if (!updated) throw new NotFoundError('Category not found');
      return updated;
    });
  }

  async archiveCategory(organizationId: string, categoryId: string) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [updated] = await tx
        .update(productCategories)
        .set({ isActive: false, deletedAt: new Date(), updatedAt: new Date() })
        .where(
          and(
            eq(productCategories.id, categoryId),
            eq(productCategories.organizationId, organizationId),
            isNull(productCategories.deletedAt),
          ),
        )
        .returning();
      if (!updated) throw new NotFoundError('Category not found');
      return updated;
    });
  }

  // Units
  async listUnits(organizationId: string) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      return tx
        .select()
        .from(units)
        .where(and(eq(units.organizationId, organizationId), eq(units.isActive, true)))
        .orderBy(asc(units.name));
    });
  }

  async createUnit(organizationId: string, input: { name: string; shortName: string }) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [created] = await tx
        .insert(units)
        .values({
          organizationId,
          name: input.name,
          shortName: input.shortName.toUpperCase(),
          isSystem: false,
        })
        .returning();
      return created;
    });
  }

  async updateUnit(
    organizationId: string,
    unitId: string,
    input: { name?: string; shortName?: string; isActive?: boolean },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [updated] = await tx
        .update(units)
        .set({
          ...input,
          shortName: input.shortName ? input.shortName.toUpperCase() : undefined,
          updatedAt: new Date(),
        })
        .where(and(eq(units.id, unitId), eq(units.organizationId, organizationId)))
        .returning();
      if (!updated) throw new NotFoundError('Unit not found');
      return updated;
    });
  }
}
