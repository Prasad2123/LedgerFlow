import {
  ArrowLeftRight,
  Banknote,
  BarChart3,
  Bell,
  BellRing,
  BookOpen,
  Boxes,
  Briefcase,
  Building2,
  CalendarClock,
  CheckSquare,
  ClipboardCheck,
  ClipboardList,
  CreditCard,
  Factory,
  FileBadge,
  FileCheck2,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  Globe,
  Hash,
  History,
  Landmark,
  LayoutDashboard,
  ListTree,
  Lock,
  Merge,
  Package,
  Palette,
  PenTool,
  PlusCircle,
  QrCode,
  Receipt,
  Repeat,
  RotateCcw,
  Settings,
  Shield,
  Shirt,
  ShoppingBag,
  Sliders,
  Smartphone,
  Store,
  Tags,
  Trash2,
  Truck,
  Upload,
  UserCheck,
  Users,
  Wallet,
  Warehouse,
  Wrench,
} from 'lucide-react';
import type { ElementType } from 'react';

export interface FeatureCatalogItem {
  label: string;
  to: string;
  icon: ElementType;
}

export interface FeatureCatalogGroup {
  heading: string;
  sectionId: string;
  summary: string;
  items: FeatureCatalogItem[];
}

export const FEATURES_MEGA_GROUPS: FeatureCatalogGroup[] = [
  {
    heading: 'INVENTORY MANAGEMENT',
    sectionId: 'inventory',
    summary: 'Real-time item tracking, variants, batches, warehouses, and physical audits.',
    items: [
      { label: 'Products & Variants', to: '/features#inventory', icon: Package },
      { label: 'Categories & Units', to: '/features#inventory', icon: Tags },
      { label: 'Warehouses', to: '/features#warehouses', icon: Warehouse },
      { label: 'Stock Transfers', to: '/features#warehouses', icon: ArrowLeftRight },
      { label: 'Batches & Expiry', to: '/features#inventory', icon: CalendarClock },
      { label: 'Stock Counts', to: '/features#inventory', icon: ClipboardCheck },
      { label: 'Stock Overview', to: '/features#inventory', icon: Boxes },
      { label: 'Stock History', to: '/features#inventory', icon: History },
      { label: 'Data Import Wizard', to: '/features#reports', icon: Upload },
    ],
  },
  {
    heading: 'SALES & BILLING',
    sectionId: 'billing',
    summary: 'Counter POS, Proforma, Dispatch Challans, GST invoicing, Exports & E-Invoice.',
    items: [
      { label: 'Counter POS', to: '/features#billing', icon: Store },
      { label: 'Create Invoice', to: '/features#billing', icon: FilePlus2 },
      { label: 'Proforma Bills', to: '/features#billing', icon: FileSpreadsheet },
      { label: 'Dispatch Challans', to: '/features#billing', icon: Truck },
      { label: 'Quotations', to: '/features#billing', icon: FileSpreadsheet },
      { label: 'Sales Orders', to: '/features#billing', icon: ClipboardList },
      { label: 'All Invoices', to: '/features#billing', icon: FileText },
      { label: 'Auto-Billing', to: '/features#billing', icon: Repeat },
      { label: 'Export Billing', to: '/features#billing', icon: Globe },
      { label: 'Job Work Orders', to: '/features#billing', icon: Briefcase },
      { label: 'Sales Adjustments', to: '/features#billing', icon: FileBadge },
      { label: 'Returns & Credits', to: '/features#billing', icon: RotateCcw },
      { label: 'Customer Receipts & Refunds', to: '/features#billing', icon: Wallet },
      { label: 'Price Lists', to: '/features#billing', icon: Tags },
      { label: 'E-Invoice Hub', to: '/features#billing', icon: QrCode },
    ],
  },
  {
    heading: 'PURCHASE MANAGEMENT',
    sectionId: 'purchases',
    summary: 'Purchase Orders, GRNs, supplier bills, payouts, refunds, and debit notes.',
    items: [
      { label: 'Purchase Orders', to: '/features#purchases', icon: ClipboardList },
      { label: 'Goods Receipts', to: '/features#purchases', icon: FileCheck2 },
      { label: 'Purchase Bills', to: '/features#purchases', icon: ShoppingBag },
      { label: 'New Purchase Bill', to: '/features#purchases', icon: PlusCircle },
      { label: 'Supplier Payouts', to: '/features#purchases', icon: Banknote },
      { label: 'Supplier Refunds', to: '/features#purchases', icon: RotateCcw },
      { label: 'Returns & Debits', to: '/features#purchases', icon: RotateCcw },
      { label: 'Suppliers', to: '/features#purchases', icon: Truck },
    ],
  },
  {
    heading: 'FINANCE & REPORTING',
    sectionId: 'reports',
    summary: 'Ledgers, Bank reconciliation, Journal Vouchers, GST Compliance, and Statements.',
    items: [
      { label: 'Party & Cash Ledgers', to: '/features#reports', icon: BookOpen },
      { label: 'Payments', to: '/features#reports', icon: CreditCard },
      { label: 'Bank Accounts', to: '/features#reports', icon: Landmark },
      { label: 'Account Directory', to: '/features#reports', icon: ListTree },
      { label: 'Journal Vouchers', to: '/features#reports', icon: FileText },
      { label: 'Expenses', to: '/features#reports', icon: Receipt },
      { label: 'Ageing & Overdue', to: '/features#reports', icon: CalendarClock },
      { label: 'Financial Statements', to: '/features#reports', icon: BookOpen },
      { label: 'Reports Center', to: '/features#reports', icon: BarChart3 },
      { label: 'Tax & GST Summary', to: '/features#reports', icon: FileText },
      { label: 'Stock & Valuation', to: '/features#reports', icon: Boxes },
      { label: 'Purchases & Payments', to: '/features#reports', icon: CreditCard },
      { label: 'E-Way Dispatch', to: '/features#reports', icon: Truck },
      { label: 'GST Compliance', to: '/features#reports', icon: FileCheck2 },
    ],
  },
  {
    heading: 'TEAM & BUSINESS',
    sectionId: 'team',
    summary: 'Staff access, RBAC roles, Document Designer, Period Lock, and Data Utilities.',
    items: [
      { label: 'Dashboard', to: '/features#reports', icon: LayoutDashboard },
      { label: 'Customers', to: '/features#team', icon: UserCheck },
      { label: 'Staff', to: '/features#team', icon: Users },
      { label: 'Roles & Permissions', to: '/features#team', icon: Shield },
      { label: 'Approvals Queue', to: '/features#team', icon: CheckSquare },
      { label: 'Notifications', to: '/features#team', icon: Bell },
      { label: 'Period Lock', to: '/features#team', icon: Lock },
      { label: 'Business Profile', to: '/features#team', icon: Building2 },
      { label: 'Invoice & Operations', to: '/features#team', icon: FileText },
      { label: 'Document Designer', to: '/features#team', icon: Palette },
      { label: 'Authorized Signatory', to: '/features#team', icon: PenTool },
      { label: 'Numbering & Series', to: '/features#team', icon: Hash },
      { label: 'Module Preferences', to: '/features#team', icon: Sliders },
      { label: 'Payment Follow-ups', to: '/features#team', icon: BellRing },
      { label: 'Data Cleanup', to: '/features#team', icon: Merge },
      { label: 'Trash & Recovery', to: '/features#team', icon: Trash2 },
      { label: 'Preferences', to: '/features#team', icon: Settings },
    ],
  },
];

export interface IndustryCatalogItem {
  label: string;
  description: string;
  to: string;
  icon: ElementType;
}

export interface IndustryCatalogGroup {
  heading: string;
  items: IndustryCatalogItem[];
}

export const INDUSTRIES_MEGA_GROUPS: IndustryCatalogGroup[] = [
  {
    heading: 'COMMERCE & DISTRIBUTION',
    items: [
      {
        label: 'Retail Stores',
        description: 'Fast counter POS billing, barcode scanning, and multi-terminal stock sync.',
        to: '/industries#retail',
        icon: Store,
      },
      {
        label: 'Wholesale Businesses',
        description: 'Bulk pricing tiers, credit limits, and GST tax invoicing.',
        to: '/industries#wholesale',
        icon: Boxes,
      },
      {
        label: 'Distributors',
        description: 'Multi-warehouse transfers, dispatch challans, and route tracking.',
        to: '/industries#distributors',
        icon: Truck,
      },
      {
        label: 'Manufacturing',
        description: 'Raw material control, batch/expiry tracking, and purchase GRNs.',
        to: '/industries#manufacturing',
        icon: Factory,
      },
    ],
  },
  {
    heading: 'SPECIALIZED VERTICALS',
    items: [
      {
        label: 'Hardware & Sanitary',
        description: 'Variant and unit conversions, HSN-coded bills, and party ledgers.',
        to: '/industries#hardware',
        icon: Wrench,
      },
      {
        label: 'Electronics & Mobile Retailers',
        description: 'Serial/batch tracking, warranty logs, and stock audits.',
        to: '/industries#electronics',
        icon: Smartphone,
      },
      {
        label: 'Garments & Textiles',
        description: 'Size/color variants, seasonal stock counts, and fast reorders.',
        to: '/industries#garments',
        icon: Shirt,
      },
    ],
  },
];
