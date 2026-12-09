import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { requirePermission } from '../../middleware/requirePermission.js';
import type { DatabaseProvider } from '../../providers/interfaces.js';
import { paginationQuerySchema } from '../../utils/pagination.js';
import { AnalyticsService, type AnalyticsRange } from './analytics.service.js';
import { ReportsService, toCsv } from './reports.service.js';

const reportQuerySchema = paginationQuerySchema.extend({
  fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  warehouseId: z.string().uuid().optional(),
  days: z.coerce.number().int().min(1).max(730).optional(),
  format: z.enum(['json', 'csv']).optional().default('json'),
});

export function createReportsRouter(dbProvider: DatabaseProvider): Router {
  const router = Router();
  const service = new ReportsService(dbProvider);
  const analyticsService = new AnalyticsService(dbProvider);

  router.get('/analytics', requirePermission('reports:view'), async (req: Request, res: Response, next) => {
    try {
      const q = z
        .object({
          range: z.enum(['7d', '30d', '90d', 'fy', 'custom']).optional().default('30d'),
          startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
          endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        })
        .parse(req.query);
      const data = await analyticsService.getBusinessAnalytics(req.tenant!.organizationId, {
        range: q.range as AnalyticsRange,
        startDate: q.startDate,
        endDate: q.endDate,
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  });

  router.get('/sales', requirePermission('reports:view'), async (req: Request, res: Response, next) => {
    try {
      const q = reportQuerySchema.parse(req.query);
      const data = await service.salesReport(req.tenant!.organizationId, {
        ...q,
        exportAll: q.format === 'csv',
      });
      if (q.format === 'csv') {
        const csv = toCsv(
          [
            'Invoice Number',
            'Date',
            'Customer',
            'Status',
            'Taxable Amount',
            'Tax Amount',
            'Grand Total',
            'Paid Amount',
            'Balance Due',
            'Est. Gross Profit',
          ],
          data.items.map((r) => [
            r.invoiceNumber,
            r.invoiceDate,
            r.customerNameSnapshot,
            r.status,
            r.taxableAmount,
            r.taxAmount,
            r.grandTotal,
            r.paidAmount,
            r.balanceDue,
            r.estimatedGrossProfit,
          ]),
        );
        res.setHeader('Content-Type', 'text/csv');
        res.setHeader('Content-Disposition', 'attachment; filename="sales-report.csv"');
        res.send(csv);
        return;
      }
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  });

  router.get(
    '/product-sales',
    requirePermission('reports:view'),
    async (req: Request, res: Response, next) => {
      try {
        const q = reportQuerySchema.parse(req.query);
        const data = await service.productSalesReport(req.tenant!.organizationId, {
          ...q,
          exportAll: q.format === 'csv',
        });
        if (q.format === 'csv') {
          const csv = toCsv(
            ['SKU', 'Product', 'Qty Sold', 'Taxable Amount', 'Tax', 'Revenue', 'COGS', 'Gross Profit'],
            data.items.map((r) => [
              r.sku,
              r.productName,
              r.quantitySold,
              r.taxableAmount,
              r.taxAmount,
              r.revenue,
              r.cogs,
              r.grossProfit,
            ]),
          );
          res.setHeader('Content-Type', 'text/csv');
          res.setHeader('Content-Disposition', 'attachment; filename="product-sales-report.csv"');
          res.send(csv);
          return;
        }
        res.json({ success: true, data });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/customer-sales',
    requirePermission('reports:view'),
    async (req: Request, res: Response, next) => {
      try {
        const q = reportQuerySchema.parse(req.query);
        const data = await service.customerSalesReport(req.tenant!.organizationId, {
          ...q,
          exportAll: q.format === 'csv',
        });
        if (q.format === 'csv') {
          const csv = toCsv(
            ['Customer', 'Invoices', 'Taxable Amount', 'Tax Amount', 'Total Invoiced', 'Paid', 'Balance Due'],
            data.items.map((r) => [
              r.customerName,
              r.invoiceCount,
              r.taxableAmount,
              r.taxAmount,
              r.totalInvoiced,
              r.totalPaid,
              r.balanceDue,
            ]),
          );
          res.setHeader('Content-Type', 'text/csv');
          res.setHeader('Content-Disposition', 'attachment; filename="customer-sales-report.csv"');
          res.send(csv);
          return;
        }
        res.json({ success: true, data });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/purchases',
    requirePermission('reports:view'),
    async (req: Request, res: Response, next) => {
      try {
        const q = reportQuerySchema.parse(req.query);
        const data = await service.purchaseReport(req.tenant!.organizationId, {
          ...q,
          exportAll: q.format === 'csv',
        });
        if (q.format === 'csv') {
          const csv = toCsv(
            [
              'Purchase Number',
              'Date',
              'Supplier',
              'Status',
              'Tax Amount',
              'Grand Total',
              'Paid Amount',
              'Balance Due',
            ],
            data.items.map((r) => [
              r.purchaseNumber,
              r.purchaseDate,
              r.supplierNameSnapshot,
              r.status,
              r.taxAmount,
              r.grandTotal,
              r.paidAmount,
              r.balanceDue,
            ]),
          );
          res.setHeader('Content-Type', 'text/csv');
          res.setHeader('Content-Disposition', 'attachment; filename="purchase-report.csv"');
          res.send(csv);
          return;
        }
        res.json({ success: true, data });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get('/stock', requirePermission('reports:view'), async (req: Request, res: Response, next) => {
    try {
      const q = reportQuerySchema.parse(req.query);
      const data = await service.stockReport(
        req.tenant!.organizationId,
        { ...q, exportAll: q.format === 'csv' },
        false,
      );
      if (q.format === 'csv') {
        const csv = toCsv(
          [
            'SKU',
            'Product',
            'HSN/SAC',
            'Category',
            'Unit',
            'Current Stock',
            'Min Stock',
            'Weighted Avg Cost',
            'Stock Value',
          ],
          data.items.map((r) => [
            r.sku,
            r.name,
            r.hsnSac,
            r.categoryName,
            r.unitShortName,
            r.currentStock,
            r.minStockLevel,
            r.avgCost,
            r.stockValue,
          ]),
        );
        res.setHeader('Content-Type', 'text/csv');
        res.setHeader('Content-Disposition', 'attachment; filename="stock-report.csv"');
        res.send(csv);
        return;
      }
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  });

  router.get(
    '/warehouse-stock',
    requirePermission('reports:view'),
    async (req: Request, res: Response, next) => {
      try {
        const data = await service.warehouseStockReport(req.tenant!.organizationId);
        res.json({ success: true, data });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/dead-stock',
    requirePermission('reports:view'),
    async (req: Request, res: Response, next) => {
      try {
        const q = reportQuerySchema.parse(req.query);
        const data = await service.deadAndSlowMovingReport(
          req.tenant!.organizationId,
          q.days ?? 60,
        );
        res.json({ success: true, data });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/near-expiry',
    requirePermission('reports:view'),
    async (req: Request, res: Response, next) => {
      try {
        const q = reportQuerySchema.parse(req.query);
        const data = await service.nearExpiryReport(req.tenant!.organizationId, q.days ?? 45);
        res.json({ success: true, data });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/tax-summary',
    requirePermission('reports:view'),
    async (req: Request, res: Response, next) => {
      try {
        const q = reportQuerySchema.parse(req.query);
        const data = await service.taxSummaryReport(req.tenant!.organizationId, q);
        if (q.format === 'csv') {
          const csv = toCsv(
            ['Tax Rate %', 'Exempt', 'Taxable Amount', 'CGST', 'SGST', 'IGST', 'Total Tax'],
            (data.byRate as Array<Record<string, unknown>>).map((r) => [
              String(r.tax_rate ?? ''),
              Boolean(r.is_tax_exempt),
              String(r.taxable_amount ?? 0),
              String(r.cgst_amount ?? 0),
              String(r.sgst_amount ?? 0),
              String(r.igst_amount ?? 0),
              String(r.total_tax ?? 0),
            ]),
          );
          res.setHeader('Content-Type', 'text/csv');
          res.setHeader('Content-Disposition', 'attachment; filename="gst-tax-summary.csv"');
          res.send(csv);
          return;
        }
        res.json({ success: true, data });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/profit-loss',
    requirePermission('reports:view'),
    async (req: Request, res: Response, next) => {
      try {
        const q = reportQuerySchema.parse(req.query);
        const data = await service.profitLossReport(req.tenant!.organizationId, q);
        res.json({ success: true, data });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/low-stock',
    requirePermission('reports:view'),
    async (req: Request, res: Response, next) => {
      try {
        const q = reportQuerySchema.parse(req.query);
        const data = await service.stockReport(
          req.tenant!.organizationId,
          { ...q, exportAll: q.format === 'csv' },
          true,
        );
        res.json({ success: true, data });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/products',
    requirePermission('reports:view'),
    async (req: Request, res: Response, next) => {
      try {
        const q = reportQuerySchema.parse(req.query);
        const data = await service.stockReport(
          req.tenant!.organizationId,
          { ...q, exportAll: q.format === 'csv' },
          false,
        );
        res.json({ success: true, data });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/customer-outstanding',
    requirePermission('reports:view'),
    async (req: Request, res: Response, next) => {
      try {
        const q = reportQuerySchema.parse(req.query);
        const data = await service.customerOutstandingReport(req.tenant!.organizationId, {
          ...q,
          exportAll: q.format === 'csv',
        });
        if (q.format === 'csv') {
          const csv = toCsv(
            ['Customer', 'Phone', 'Opening', 'Invoiced', 'Paid', 'Invoice Due', 'Total Outstanding'],
            data.items.map((r) => [
              r.name,
              r.phone,
              r.openingBalance,
              r.invoicedTotal,
              r.paidTotal,
              r.invoiceDue,
              r.totalOutstanding,
            ]),
          );
          res.setHeader('Content-Type', 'text/csv');
          res.setHeader('Content-Disposition', 'attachment; filename="customer-outstanding.csv"');
          res.send(csv);
          return;
        }
        res.json({ success: true, data });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/supplier-outstanding',
    requirePermission('reports:view'),
    async (req: Request, res: Response, next) => {
      try {
        const q = reportQuerySchema.parse(req.query);
        const data = await service.supplierOutstandingReport(req.tenant!.organizationId, {
          ...q,
          exportAll: q.format === 'csv',
        });
        if (q.format === 'csv') {
          const csv = toCsv(
            ['Supplier', 'Phone', 'Opening', 'Purchased', 'Paid', 'Bill Due', 'Total Outstanding'],
            data.items.map((r) => [
              r.name,
              r.phone,
              r.openingBalance,
              r.purchasedTotal,
              r.paidTotal,
              r.purchaseDue,
              r.totalOutstanding,
            ]),
          );
          res.setHeader('Content-Type', 'text/csv');
          res.setHeader('Content-Disposition', 'attachment; filename="supplier-outstanding.csv"');
          res.send(csv);
          return;
        }
        res.json({ success: true, data });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/payments',
    requirePermission('reports:view'),
    async (req: Request, res: Response, next) => {
      try {
        const q = reportQuerySchema.parse(req.query);
        const data = await service.paymentReport(req.tenant!.organizationId, {
          ...q,
          exportAll: q.format === 'csv',
        });
        if (q.format === 'csv') {
          const csv = toCsv(
            ['Payment Number', 'Date', 'Direction', 'Party', 'Method', 'Amount', 'Reference'],
            data.items.map((r) => [
              r.paymentNumber,
              r.paymentDate,
              r.direction,
              r.partyName,
              r.paymentMethod,
              r.amount,
              r.referenceNumber,
            ]),
          );
          res.setHeader('Content-Type', 'text/csv');
          res.setHeader('Content-Disposition', 'attachment; filename="payment-report.csv"');
          res.send(csv);
          return;
        }
        res.json({ success: true, data });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/stock-movements',
    requirePermission('reports:view'),
    async (req: Request, res: Response, next) => {
      try {
        const q = reportQuerySchema.parse(req.query);
        const data = await service.stockMovementsReport(req.tenant!.organizationId, {
          ...q,
          exportAll: q.format === 'csv',
        });
        res.json({ success: true, data });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
