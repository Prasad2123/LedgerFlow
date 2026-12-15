import {
  Barcode,
  Boxes,
  CalendarClock,
  Cpu,
  Factory,
  Shirt,
  ShoppingCart,
  Sofa,
  Store,
  Truck,
  Warehouse,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { usePageSeo } from '../../utils/seo';

const INDUSTRY_LIST = [
  {
    id: 'retail',
    icon: Store,
    name: 'Retail Stores',
    description:
      'Walk-in and registered customer invoicing with fast SKU/barcode scanning, GST receipts, and Cashier access controls.',
  },
  {
    id: 'wholesale',
    icon: Boxes,
    name: 'Wholesale Businesses',
    description:
      'Manage customer-specific price lists, credit limits, partial invoice fulfillment, and receivables ageing.',
  },
  {
    id: 'distributors',
    icon: Truck,
    name: 'Distributors',
    description:
      'Track Main Warehouse and regional branch stock, in-transit transfers, quotations, and sales orders.',
  },
  {
    id: 'manufacturing',
    icon: Factory,
    name: 'Manufacturing & Trading',
    description:
      'Issue supplier purchase orders, log verified goods receipts with damaged exclusions, and monitor weighted average cost.',
  },
  {
    id: 'hardware',
    icon: Warehouse,
    name: 'Hardware & Sanitary',
    description:
      'Maintain large SKU catalogs with HSN/SAC tax details, branch counter transfers, and supplier payable ledgers.',
  },
  {
    id: 'electronics',
    icon: Cpu,
    name: 'Electronics & Appliances',
    description:
      'Track units, purchase costs, batch lots, returns, and role-scoped billing across staff accounts.',
  },
  {
    id: 'garments',
    icon: Shirt,
    name: 'Garments & Textiles',
    description:
      'Organize product variants for sizes and styles, seasonal price lists, and physical stock count reconciliation.',
  },
  {
    id: 'furniture',
    icon: Sofa,
    name: 'Furniture & Showrooms',
    description:
      'Convert approved customer quotations into sales orders and track staged invoice balances cleanly.',
  },
  {
    id: 'mobile',
    icon: Barcode,
    name: 'Mobile Retailers',
    description:
      'Speed up checkout with EAN-13 barcode lookup, return credit notes, and owner-controlled discount approvals.',
  },
  {
    id: 'pharma-general',
    icon: CalendarClock,
    name: 'Pharma & General Trading',
    description:
      'Track lot batch numbers, 30-day near-expiry alerts, and optional blocking of expired batch sales.',
  },
  {
    id: 'other',
    icon: ShoppingCart,
    name: 'Other Inventory Businesses',
    description:
      'Flexible units of measure, CSV master imports, expense categories, and custom role permissions.',
  },
];

export function IndustriesPage() {
  usePageSeo({
    title: 'Industries | LedgerFlow',
    description:
      'See how Retail Stores, Wholesalers, Distributors, Manufacturers, Hardware, Electronics, Garments, and General Traders use LedgerFlow.',
    canonicalPath: '/industries',
  });

  return (
    <div className="bg-surface-bg">
      <section className="bg-surface border-b border-line py-14">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <p className="border-l-2 border-brand pl-3 text-xs font-mono uppercase tracking-[0.14em] text-ink-secondary mb-3">
            Industries
          </p>
          <h1 className="text-3xl sm:text-4xl font-semibold text-ink tracking-tight">
            Built for Inventory-Driven Businesses
          </h1>
          <p className="mt-3 text-base text-ink-secondary max-w-2xl leading-relaxed">
            LedgerFlow adapts to retail counters, distributors, warehouses, and trading teams needing
            accurate stock counts, GST billing, and structured employee permissions.
          </p>
        </div>
      </section>

      <section className="py-12">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 grid grid-cols-1 md:grid-cols-2 border border-line bg-line gap-px">
          {INDUSTRY_LIST.map((ind, idx) => (
            <div
              key={ind.id}
              id={ind.id}
              className="scroll-mt-24 bg-surface p-6 space-y-2.5"
            >
              <p className="text-[11px] font-mono uppercase tracking-[0.14em] text-ink-muted">
                0{idx + 1} / Vertical
              </p>
              <h2 className="text-lg font-semibold text-ink">{ind.name}</h2>
              <p className="text-sm text-ink-secondary leading-relaxed">{ind.description}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="pb-16">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="bg-surface border border-line rounded-md p-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-xl font-semibold text-ink">
                Configure LedgerFlow for your store or warehouse
              </h2>
              <p className="text-sm text-ink-secondary mt-1">
                Start a free workspace or talk with us about onboarding multiple locations.
              </p>
            </div>
            <div className="flex flex-wrap gap-3 shrink-0">
              <Link
                to="/register"
                className="px-6 py-2.5 rounded-md bg-brand text-brand-on text-sm font-medium hover:bg-brand-hover"
              >
                Start Free Trial
              </Link>
              <Link
                to="/partners"
                className="px-5 py-2.5 rounded-md border border-line-strong bg-surface text-sm font-medium text-ink hover:bg-surface-subtle"
              >
                Partner With Us
              </Link>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
