import { and, asc, eq, sql } from 'drizzle-orm';
import {
  customerPriceListItems,
  customerPriceLists,
  customers,
  products,
  productVariants,
} from '../../database/schema.js';
import type { AppDb, DatabaseProvider } from '../../providers/interfaces.js';
import { writeAuditLog } from '../../utils/audit.js';
import { ConflictError, NotFoundError } from '../../utils/errors.js';
import { round4 } from '../../utils/money.js';

export class PriceListService {
  constructor(private readonly dbProvider: DatabaseProvider) {}

  async listPriceLists(organizationId: string) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const lists = await tx
        .select({
          id: customerPriceLists.id,
          name: customerPriceLists.name,
          customerId: customerPriceLists.customerId,
          customerName: customers.name,
          isActive: customerPriceLists.isActive,
          createdAt: customerPriceLists.createdAt,
        })
        .from(customerPriceLists)
        .leftJoin(customers, eq(customers.id, customerPriceLists.customerId))
        .where(eq(customerPriceLists.organizationId, organizationId))
        .orderBy(asc(customerPriceLists.name));

      const itemCounts = await tx
        .select({
          priceListId: customerPriceListItems.priceListId,
          count: sql<number>`count(*)::int`,
        })
        .from(customerPriceListItems)
        .where(eq(customerPriceListItems.organizationId, organizationId))
        .groupBy(customerPriceListItems.priceListId);

      const countMap = new Map(itemCounts.map((c) => [c.priceListId, c.count]));

      return lists.map((l) => ({
        ...l,
        itemCount: countMap.get(l.id) ?? 0,
      }));
    });
  }

  private async getPriceListByIdInTx(tx: AppDb, organizationId: string, priceListId: string) {
    const [list] = await tx
      .select({
        id: customerPriceLists.id,
        name: customerPriceLists.name,
        customerId: customerPriceLists.customerId,
        customerName: customers.name,
        isActive: customerPriceLists.isActive,
        createdAt: customerPriceLists.createdAt,
      })
      .from(customerPriceLists)
      .leftJoin(customers, eq(customers.id, customerPriceLists.customerId))
      .where(
        and(
          eq(customerPriceLists.id, priceListId),
          eq(customerPriceLists.organizationId, organizationId),
        ),
      )
      .limit(1);
    if (!list) throw new NotFoundError('Price list not found');

    const items = await tx
      .select({
        id: customerPriceListItems.id,
        productId: customerPriceListItems.productId,
        productName: products.name,
        sku: products.sku,
        standardPrice: products.sellingPrice,
        variantId: customerPriceListItems.variantId,
        variantName: productVariants.name,
        minQuantity: customerPriceListItems.minQuantity,
        customPrice: customerPriceListItems.customPrice,
        discountPercent: customerPriceListItems.discountPercent,
      })
      .from(customerPriceListItems)
      .innerJoin(products, eq(products.id, customerPriceListItems.productId))
      .leftJoin(productVariants, eq(productVariants.id, customerPriceListItems.variantId))
      .where(eq(customerPriceListItems.priceListId, priceListId))
      .orderBy(asc(products.name));

    return { priceList: list, items };
  }

  async getPriceListById(organizationId: string, priceListId: string) {
    return this.dbProvider.withTenant(organizationId, (tx) =>
      this.getPriceListByIdInTx(tx, organizationId, priceListId),
    );
  }

  async createPriceList(
    organizationId: string,
    userId: string,
    input: {
      name: string;
      customerId?: string | null;
      items?: Array<{
        productId: string;
        variantId?: string | null;
        minQuantity?: number;
        customPrice?: number | null;
        discountPercent?: number;
      }>;
    },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const dup = await tx
        .select({ id: customerPriceLists.id })
        .from(customerPriceLists)
        .where(
          and(
            eq(customerPriceLists.organizationId, organizationId),
            sql`LOWER(${customerPriceLists.name}) = LOWER(${input.name})`,
          ),
        )
        .limit(1);
      if (dup.length > 0) {
        throw new ConflictError(`Price list "${input.name}" already exists`);
      }

      const [created] = await tx
        .insert(customerPriceLists)
        .values({
          organizationId,
          customerId: input.customerId || null,
          name: input.name,
        })
        .returning();

      if (input.items && input.items.length > 0) {
        await tx.insert(customerPriceListItems).values(
          input.items.map((item) => ({
            organizationId,
            priceListId: created.id,
            productId: item.productId,
            variantId: item.variantId ?? null,
            minQuantity: round4(item.minQuantity ?? 1),
            customPrice: item.customPrice !== undefined && item.customPrice !== null ? round4(item.customPrice) : null,
            discountPercent: round4(item.discountPercent ?? 0),
          })),
        );
      }

      await writeAuditLog(tx, {
        organizationId,
        userId,
        action: 'price_list.created',
        entityType: 'customer_price_list',
        entityId: created.id,
      });

      return this.getPriceListByIdInTx(tx, organizationId, created.id);
    });
  }

  async updatePriceList(
    organizationId: string,
    userId: string,
    priceListId: string,
    input: {
      name?: string;
      customerId?: string | null;
      isActive?: boolean;
      items?: Array<{
        productId: string;
        variantId?: string | null;
        minQuantity?: number;
        customPrice?: number | null;
        discountPercent?: number;
      }>;
    },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [existing] = await tx
        .select()
        .from(customerPriceLists)
        .where(
          and(
            eq(customerPriceLists.id, priceListId),
            eq(customerPriceLists.organizationId, organizationId),
          ),
        )
        .limit(1);
      if (!existing) throw new NotFoundError('Price list not found');

      const patch: Record<string, unknown> = {};
      if (input.name !== undefined) patch.name = input.name;
      if (input.customerId !== undefined) patch.customerId = input.customerId || null;
      if (input.isActive !== undefined) patch.isActive = input.isActive;

      if (Object.keys(patch).length > 0) {
        await tx.update(customerPriceLists).set(patch).where(eq(customerPriceLists.id, priceListId));
      }

      if (input.items) {
        await tx
          .delete(customerPriceListItems)
          .where(eq(customerPriceListItems.priceListId, priceListId));

        if (input.items.length > 0) {
          await tx.insert(customerPriceListItems).values(
            input.items.map((item) => ({
              organizationId,
              priceListId,
              productId: item.productId,
              variantId: item.variantId ?? null,
              minQuantity: round4(item.minQuantity ?? 1),
              customPrice: item.customPrice !== undefined && item.customPrice !== null ? round4(item.customPrice) : null,
              discountPercent: round4(item.discountPercent ?? 0),
            })),
          );
        }
      }

      await writeAuditLog(tx, {
        organizationId,
        userId,
        action: 'price_list.updated',
        entityType: 'customer_price_list',
        entityId: priceListId,
      });

      return this.getPriceListByIdInTx(tx, organizationId, priceListId);
    });
  }
}
