import crypto from 'node:crypto';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { env, isPlaceholderValue } from './config/env.js';
import { logger } from './config/logger.js';
import { realtimeBus, type RealtimeAction, type RealtimeEntity } from './lib/realtimeBus.js';
import { normalizeCorsOrigins } from './utils/cookies.js';
import { createAuthenticateMiddleware } from './middleware/authenticate.js';
import { errorHandler } from './middleware/errorHandler.js';
import { apiRateLimiter } from './middleware/rateLimiters.js';
import { createResolveOrganizationMiddleware } from './middleware/resolveOrganization.js';
import { requireSuperAdmin } from './middleware/requireSuperAdmin.js';
import { createAdminRouter } from './modules/admin/admin.routes.js';
import { createApprovalRouter } from './modules/approvals/approval.routes.js';
import { createAuthRouter } from './modules/auth/auth.routes.js';
import { createBooksRouter } from './modules/books/books.routes.js';
import { createCleanupRouter } from './modules/cleanup/cleanup.routes.js';
import { createComplianceRouter } from './modules/compliance/compliance.routes.js';
import { createCustomerRouter } from './modules/customers/customer.routes.js';
import { createDashboardRouter } from './modules/dashboard/dashboard.routes.js';
import { createDocumentShareRouter } from './modules/documents/documentShare.routes.js';
import { createExpenseRouter } from './modules/expenses/expense.routes.js';
import { createGoodsReceiptRouter } from './modules/goodsReceipts/goodsReceipt.routes.js';
import { createImportRouter } from './modules/imports/import.routes.js';
import { createInventoryRouter } from './modules/inventory/inventory.routes.js';
import { createNotificationRouter } from './modules/notifications/notification.routes.js';
import { createOrganizationRouter } from './modules/organizations/organization.routes.js';
import { createPaymentRouter } from './modules/payments/payment.routes.js';
import { createPublicRouter } from './modules/public/public.routes.js';
import { createPriceListRouter } from './modules/priceLists/priceList.routes.js';
import { createCategoryRouter } from './modules/products/category.routes.js';
import { createProductRouter } from './modules/products/product.routes.js';
import { createUnitRouter } from './modules/products/unit.routes.js';
import { createPurchaseOrderRouter } from './modules/purchaseOrders/purchaseOrder.routes.js';
import {
  createDebitNoteRouter,
  createPurchaseReturnRouter,
} from './modules/purchaseReturns/purchaseReturn.routes.js';
import { createPurchaseRouter } from './modules/purchases/purchase.routes.js';
import { createQuotationRouter } from './modules/quotations/quotation.routes.js';
import { createRealtimeRouter } from './modules/realtime/realtime.routes.js';
import { createReportsRouter } from './modules/reports/reports.routes.js';
import { createSalesRouter } from './modules/sales/sales.routes.js';
import { createSalesExtensionsRouter } from './modules/salesExtensions/salesExtensions.routes.js';
import { createSalesOrderRouter } from './modules/salesOrders/salesOrder.routes.js';
import {
  createCreditNoteRouter,
  createSalesReturnRouter,
} from './modules/salesReturns/salesReturn.routes.js';
import { createStockCountRouter } from './modules/stockCounts/stockCount.routes.js';
import { createSupplierRouter } from './modules/suppliers/supplier.routes.js';
import { createTransferRouter } from './modules/transfers/transfer.routes.js';
import { createTrashRouter } from './modules/trash/trash.routes.js';
import { createWarehouseRouter } from './modules/warehouses/warehouse.routes.js';
import type {
  AuthProvider,
  DatabaseProvider,
  FileStorageProvider,
  NotificationProvider,
} from './providers/interfaces.js';

export interface AppDependencies {
  dbProvider: DatabaseProvider;
  authProvider: AuthProvider;
  storageProvider: FileStorageProvider;
  notificationProvider: NotificationProvider;
}

export function createApp(deps: AppDependencies): Express {
  const app = express();
  app.set('trust proxy', 1);

  const allowedOrigins = normalizeCorsOrigins(env.FRONTEND_URL, env.CORS_ORIGINS);

  app.use(helmet());
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        const cleanOrigin = origin.replace(/\/+$/, '');
        if (allowedOrigins.includes(cleanOrigin)) {
          return callback(null, true);
        }
        return callback(new Error(`Origin ${origin} not allowed by CORS`));
      },
      credentials: true,
      allowedHeaders: [
        'Content-Type',
        'Authorization',
        'X-Organization-Id',
        'X-Business-Id',
        'Idempotency-Key',
      ],
    }),
  );
  app.use(express.json({ limit: '2mb' }));
  app.use(cookieParser());
  app.use((req, res, next) => {
    if (req.path === '/api/v1/realtime/events') return next();
    return apiRateLimiter(req, res, next);
  });

  app.use((req, res, next) => {
    const requestId =
      typeof req.headers['x-request-id'] === 'string' && req.headers['x-request-id'].trim()
        ? req.headers['x-request-id'].trim()
        : crypto.randomUUID();
    req.requestId = requestId;
    res.setHeader('X-Request-Id', requestId);

    const start = Date.now();
    res.on('finish', () => {
      logger.info(
        {
          requestId,
          method: req.method,
          path: req.originalUrl,
          statusCode: res.statusCode,
          durationMs: Date.now() - start,
        },
        'HTTP request',
      );
    });
    next();
  });

  const handleHealth = async (req: express.Request, res: express.Response) => {
    const dbOk = await deps.dbProvider.healthCheck(req.requestId);
    const authConfigured =
      deps.authProvider.providerName !== 'supabase' ||
      (!isPlaceholderValue(env.SUPABASE_URL) && !isPlaceholderValue(env.SUPABASE_ANON_KEY));
    const storageConfigured =
      env.STORAGE_PROVIDER === 'local' ||
      (!isPlaceholderValue(env.SUPABASE_URL) && !isPlaceholderValue(env.SUPABASE_SERVICE_ROLE_KEY));

    const ready = dbOk && authConfigured;
    res.status(ready ? 200 : 503).json({
      success: ready,
      data: {
        status: ready ? 'ok' : 'degraded',
        requestId: req.requestId,
        backend: 'ok',
        database: dbOk ? 'connected' : 'disconnected',
        authProvider: {
          provider: deps.authProvider.providerName,
          configured: authConfigured,
        },
        storageProvider: {
          provider: env.STORAGE_PROVIDER,
          configured: storageConfigured,
        },
      },
    });
  };

  app.get('/api/v1/health', handleHealth);
  app.get('/api/v1/health/ready', handleHealth);

  const authenticate = createAuthenticateMiddleware(deps.authProvider, deps.dbProvider);
  const resolveOrganization = createResolveOrganizationMiddleware(deps.dbProvider);

  const v1 = express.Router();

  // Public marketing website & contact inquiry routes
  v1.use('/public', createPublicRouter(deps.dbProvider));

  // Auth routes
  v1.use('/auth', createAuthRouter(deps.authProvider, deps.dbProvider));

  // Platform Super Admin Bird's-Eye View routes (strictly excluded from tenant ERP workspace)
  v1.use('/admin', authenticate, requireSuperAdmin, createAdminRouter(deps.dbProvider));

  // Real-time SSE hub (strictly tenant-isolated via resolveOrganization)
  v1.use('/realtime', authenticate, resolveOrganization, createRealtimeRouter());

  // Publish tenant-scoped realtime sync events whenever a mutation succeeds
  v1.use((req, res, next) => {
    if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
      return next();
    }

    const resolveEntityFromPath = (
      path: string,
      method: string,
      body: Record<string, unknown> | undefined,
    ): { entity: RealtimeEntity; action: RealtimeAction } | null => {
      if (path.startsWith('/documents/share-link') || path.startsWith('/imports/preview')) {
        return null;
      }
      const action: RealtimeAction =
        method === 'DELETE' ? 'deleted' : method === 'POST' ? 'created' : 'updated';

      if (path.startsWith('/products')) return { entity: 'products', action };
      if (path.startsWith('/categories')) return { entity: 'categories', action };
      if (path.startsWith('/units')) return { entity: 'units', action };
      if (path.startsWith('/inventory') || path.startsWith('/stock-counts')) {
        return { entity: 'inventories', action };
      }
      if (path.startsWith('/warehouses')) {
        return {
          entity: path.includes('/links') ? 'inventories' : 'warehouses',
          action,
        };
      }
      if (path.startsWith('/transfers')) return { entity: 'transfers', action };
      if (path.startsWith('/customers')) return { entity: 'customers', action };
      if (path.startsWith('/suppliers')) return { entity: 'suppliers', action };
      if (path.startsWith('/purchase-orders')) return { entity: 'purchaseOrders', action };
      if (path.startsWith('/goods-receipts') || path.startsWith('/purchases') || path.startsWith('/purchase-returns') || path.startsWith('/debit-notes')) {
        return { entity: 'purchases', action };
      }
      if (path.startsWith('/quotations')) return { entity: 'quotations', action };
      if (path.startsWith('/sales-orders')) return { entity: 'salesOrders', action };
      if (path.startsWith('/sales-returns')) return { entity: 'salesReturns', action };
      if (path.startsWith('/credit-notes')) return { entity: 'creditNotes', action };
      if (path.startsWith('/sales')) return { entity: 'invoices', action };
      if (path.startsWith('/payments')) return { entity: 'payments', action };
      if (path.startsWith('/expenses')) return { entity: 'expenses', action };
      if (path.startsWith('/organizations/businesses')) return { entity: 'businesses', action };
      if (path.startsWith('/organizations')) return { entity: 'settings', action };
      if (path.startsWith('/approvals')) return { entity: 'expenses', action };
      if (path.startsWith('/imports/commit')) {
        const t = String(body?.entityType ?? '');
        if (t === 'customers') return { entity: 'customers', action: 'created' };
        if (t === 'suppliers') return { entity: 'suppliers', action: 'created' };
        return { entity: 'products', action: 'created' };
      }
      if (path.startsWith('/trash') || path.startsWith('/cleanup')) {
        return { entity: 'inventories', action: 'updated' };
      }
      return null;
    };

    const routePath = (req.originalUrl || '').split('?')[0].replace(/^\/api\/v1/, '') || req.path;

    res.on('finish', () => {
      if (res.statusCode < 200 || res.statusCode >= 400) return;
      const orgId = req.tenant?.organizationId;
      if (!orgId) return;
      const mapped = resolveEntityFromPath(
        routePath,
        req.method,
        req.body as Record<string, unknown> | undefined,
      );
      if (mapped) {
        realtimeBus.emit(orgId, mapped.entity, mapped.action);
      }
    });
    next();
  });

  // Tenant-scoped routes (require authenticated user + active organization membership)
  v1.use(
    '/organizations',
    authenticate,
    resolveOrganization,
    createOrganizationRouter(deps.dbProvider, deps.authProvider, deps.storageProvider),
  );
  v1.use('/products', authenticate, resolveOrganization, createProductRouter(deps.dbProvider, deps.storageProvider));
  v1.use('/categories', authenticate, resolveOrganization, createCategoryRouter(deps.dbProvider));
  v1.use('/units', authenticate, resolveOrganization, createUnitRouter(deps.dbProvider));
  v1.use('/inventory', authenticate, resolveOrganization, createInventoryRouter(deps.dbProvider));
  v1.use('/warehouses', authenticate, resolveOrganization, createWarehouseRouter(deps.dbProvider));
  v1.use('/transfers', authenticate, resolveOrganization, createTransferRouter(deps.dbProvider));
  v1.use('/stock-counts', authenticate, resolveOrganization, createStockCountRouter(deps.dbProvider));
  v1.use('/customers', authenticate, resolveOrganization, createCustomerRouter(deps.dbProvider));
  v1.use('/price-lists', authenticate, resolveOrganization, createPriceListRouter(deps.dbProvider));
  v1.use('/suppliers', authenticate, resolveOrganization, createSupplierRouter(deps.dbProvider));
  v1.use('/purchase-orders', authenticate, resolveOrganization, createPurchaseOrderRouter(deps.dbProvider));
  v1.use('/goods-receipts', authenticate, resolveOrganization, createGoodsReceiptRouter(deps.dbProvider));
  v1.use('/purchases', authenticate, resolveOrganization, createPurchaseRouter(deps.dbProvider));
  v1.use('/purchase-returns', authenticate, resolveOrganization, createPurchaseReturnRouter(deps.dbProvider));
  v1.use('/debit-notes', authenticate, resolveOrganization, createDebitNoteRouter(deps.dbProvider));
  v1.use('/quotations', authenticate, resolveOrganization, createQuotationRouter(deps.dbProvider));
  v1.use('/sales-orders', authenticate, resolveOrganization, createSalesOrderRouter(deps.dbProvider));
  v1.use('/sales', authenticate, resolveOrganization, createSalesRouter(deps.dbProvider));
  v1.use('/sales-ext', authenticate, resolveOrganization, createSalesExtensionsRouter(deps.dbProvider));
  v1.use('/sales-returns', authenticate, resolveOrganization, createSalesReturnRouter(deps.dbProvider));
  v1.use('/credit-notes', authenticate, resolveOrganization, createCreditNoteRouter(deps.dbProvider));
  v1.use('/documents', authenticate, resolveOrganization, createDocumentShareRouter(deps.dbProvider));
  v1.use('/payments', authenticate, resolveOrganization, createPaymentRouter(deps.dbProvider));
  v1.use('/expenses', authenticate, resolveOrganization, createExpenseRouter(deps.dbProvider));
  v1.use('/books', authenticate, resolveOrganization, createBooksRouter(deps.dbProvider));
  v1.use('/compliance', authenticate, resolveOrganization, createComplianceRouter(deps.dbProvider));
  v1.use('/trash', authenticate, resolveOrganization, createTrashRouter(deps.dbProvider));
  v1.use('/cleanup', authenticate, resolveOrganization, createCleanupRouter(deps.dbProvider));
  v1.use('/approvals', authenticate, resolveOrganization, createApprovalRouter(deps.dbProvider));
  v1.use('/notifications', authenticate, resolveOrganization, createNotificationRouter(deps.dbProvider));
  v1.use('/imports', authenticate, resolveOrganization, createImportRouter(deps.dbProvider));
  v1.use('/dashboard', authenticate, resolveOrganization, createDashboardRouter(deps.dbProvider));
  v1.use('/reports', authenticate, resolveOrganization, createReportsRouter(deps.dbProvider));

  app.use('/api/v1', v1);

  app.use((_req, res) => {
    res.status(404).json({
      success: false,
      error: {
        code: 'NOT_FOUND',
        message: 'API route not found',
      },
    });
  });

  app.use(errorHandler);

  return app;
}
