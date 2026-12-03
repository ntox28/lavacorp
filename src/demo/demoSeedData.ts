import type {
  CategoryData,
  CustomerData,
  EmployeeData,
  ExpenseItem,
  ExpenseMetadata,
  FinishingData,
  NotificationSettings,
  PaymentMethod,
  ProductCostMeta,
  ProductData,
  ReceivableItem,
  SavedOrder,
  StoreInfo,
  SupplierData,
  ThemeSettings,
  UserLevel,
} from '../../types';
import {
  DEMO_DEFAULT_OWNER_NAME,
  DEMO_DEFAULT_STORE_NAME,
  DEMO_MENU_PERMISSIONS,
  DEMO_TENANT_ID,
  DEMO_USER_UUID,
  type DemoSessionRecord,
} from './demoSessionManager';

export interface DemoAppSettingRow {
  tenant_id: string;
  key: string;
  value: unknown;
}

export interface DemoAppSequenceRow {
  tenant_id: string;
  name: string;
  prefix: string;
  current_value: number;
}

export interface DemoProfileRow {
  id: number;
  uuid: string;
  tenant_id: string;
  branch_id: string | null;
  name: string;
  level: UserLevel;
  position: string | null;
  email: string;
}

export interface DemoTenantRow {
  id: string;
  name: string;
  plan: string;
  status: string;
  trial_ends_at: string | null;
  current_period_end: string | null;
  past_due_since: string | null;
  grace_period_ends_at: string | null;
  max_users: number;
  max_branches: number;
  auto_renew: boolean;
  cancelled_at: string | null;
  cancel_at_period_end: boolean;
  created_at: string;
}

export interface DemoProductCostMetaRow extends ProductCostMeta {
  tenant_id: string;
  productId: number;
}

export interface DemoExpenseMetaRow extends ExpenseMetadata {
  tenant_id: string;
  expenseId: number;
}

export interface DemoDatabaseState {
  // Tabel aktif untuk menu demo
  orders: SavedOrder[];
  receivables: ReceivableItem[];
  products: ProductData[];
  categories: CategoryData[];
  finishings: FinishingData[];
  customers: CustomerData[];
  suppliers: SupplierData[];
  employees: EmployeeData[];
  expenses: ExpenseItem[];
  expense_metadata: DemoExpenseMetaRow[];
  product_cost_metadata: DemoProductCostMetaRow[];
  profiles: DemoProfileRow[];
  tenants: DemoTenantRow[];
  app_settings: DemoAppSettingRow[];
  app_sequences: DemoAppSequenceRow[];

  // Tabel menu terkunci — tetap disediakan sebagai array kosong agar fetchAllData konsisten
  salaries: Record<string, unknown>[];
  attendance: Record<string, unknown>[];
  payroll_records: Record<string, unknown>[];
  inventory: Record<string, unknown>[];
  inventory_metadata: Record<string, unknown>[];
  legacy_data: Record<string, unknown>[];
  legacy_expense: Record<string, unknown>[];
  legacy_receivables: Record<string, unknown>[];
  assets: Record<string, unknown>[];
  debts: Record<string, unknown>[];
  purchases: Record<string, unknown>[];
  supplier_bills: Record<string, unknown>[];
  owner_transactions: Record<string, unknown>[];
  cash_drawer_logs: Record<string, unknown>[];
  cash_transfers: Record<string, unknown>[];
  private_expenses: Record<string, unknown>[];
}

const getDateOffsetIso = (daysOffset: number): string => {
  const date = new Date();
  date.setDate(date.getDate() + daysOffset);
  return date.toISOString().substring(0, 10);
};

const getTimestampOffsetIso = (daysOffset: number): string => {
  const date = new Date();
  date.setDate(date.getDate() + daysOffset);
  return date.toISOString();
};

export const createDemoSeedData = (
  session?: Partial<DemoSessionRecord> | null
): DemoDatabaseState => {
  const tenantId = session?.tenantId || DEMO_TENANT_ID;
  const userId = session?.userId || DEMO_USER_UUID;
  const ownerName = session?.ownerName || DEMO_DEFAULT_OWNER_NAME;
  const storeName = session?.storeName || DEMO_DEFAULT_STORE_NAME;
  const ownerEmail = session?.email || 'demo@ujicepat.demo';
  const nowIso = new Date().toISOString();
  const today = getDateOffsetIso(0);
  const yesterday = getDateOffsetIso(-1);
  const twoDaysAgo = getDateOffsetIso(-2);
  const threeDaysAgo = getDateOffsetIso(-3);
  const expiresIso = session?.expiresAt
    ? new Date(session.expiresAt).toISOString()
    : new Date(Date.now() + 60 * 60 * 1000).toISOString();

  const categories: CategoryData[] = [
    { id: 1, name: 'Outdoor / Spanduk', unitType: 'Per Luas' },
    { id: 2, name: 'Indoor / Stiker', unitType: 'Per Luas' },
    { id: 3, name: 'A3+ & Brosur', unitType: 'Per Buah' },
    { id: 4, name: 'Display & Merchandise', unitType: 'Per Buah' },
  ];

  const finishings: FinishingData[] = [
    { id: 1, name: 'Tanpa Finishing', price: 0, categoryIds: [1, 2, 3, 4] },
    { id: 2, name: 'Mata Ayam + Lipat Pinggir', price: 5000, categoryIds: [1] },
    { id: 3, name: 'Laminasi Glossy', price: 10000, categoryIds: [2, 3] },
    { id: 4, name: 'Laminasi Doff', price: 12000, categoryIds: [2, 3] },
    { id: 5, name: 'Kiss Cut / Potong Pola', price: 8000, categoryIds: [2, 3] },
  ];

  const products: ProductData[] = [
    {
      id: 1,
      name: 'Flexi China 280gr',
      category: 'Outdoor / Spanduk',
      price: {
        endCustomer: 25000,
        retail: 22000,
        grosir: 19000,
        reseller: 18000,
        corporate: 21000,
      },
    },
    {
      id: 2,
      name: 'Flexi Korea 440gr',
      category: 'Outdoor / Spanduk',
      price: {
        endCustomer: 45000,
        retail: 40000,
        grosir: 36000,
        reseller: 34000,
        corporate: 38000,
      },
    },
    {
      id: 3,
      name: 'Stiker Vinyl Ritrama',
      category: 'Indoor / Stiker',
      price: {
        endCustomer: 75000,
        retail: 68000,
        grosir: 60000,
        reseller: 58000,
        corporate: 65000,
      },
    },
    {
      id: 4,
      name: 'Art Carton 260gr A3+',
      category: 'A3+ & Brosur',
      price: {
        endCustomer: 6500,
        retail: 5500,
        grosir: 4500,
        reseller: 4000,
        corporate: 5000,
      },
    },
    {
      id: 5,
      name: 'X-Banner 60x160 + Rangka',
      category: 'Display & Merchandise',
      price: {
        endCustomer: 95000,
        retail: 85000,
        grosir: 78000,
        reseller: 75000,
        corporate: 82000,
      },
    },
    {
      id: 6,
      name: 'Kartu Nama 1 Box (100 pcs)',
      category: 'A3+ & Brosur',
      price: {
        endCustomer: 45000,
        retail: 40000,
        grosir: 35000,
        reseller: 32000,
        corporate: 38000,
      },
    },
  ];

  const product_cost_metadata: DemoProductCostMetaRow[] = [
    { tenant_id: tenantId, productId: 1, costPrice: 11000, updatedAt: nowIso, updatedBy: ownerName },
    { tenant_id: tenantId, productId: 2, costPrice: 21000, updatedAt: nowIso, updatedBy: ownerName },
    { tenant_id: tenantId, productId: 3, costPrice: 34000, updatedAt: nowIso, updatedBy: ownerName },
    { tenant_id: tenantId, productId: 4, costPrice: 2200, updatedAt: nowIso, updatedBy: ownerName },
    { tenant_id: tenantId, productId: 5, costPrice: 48000, updatedAt: nowIso, updatedBy: ownerName },
    { tenant_id: tenantId, productId: 6, costPrice: 16000, updatedAt: nowIso, updatedBy: ownerName },
  ];

  const customers: CustomerData[] = [
    {
      id: 1,
      name: 'Kopi Senja Nusantara',
      contact: '0812-3400-1122',
      level: 'Retail',
      joinDate: getTimestampOffsetIso(-45),
    },
    {
      id: 2,
      name: 'CV Maju Jaya Advertising',
      contact: '0813-9900-4455',
      level: 'Reseller',
      joinDate: getTimestampOffsetIso(-90),
    },
    {
      id: 3,
      name: 'Toko Roti Harum Bakery',
      contact: '0856-7788-2211',
      level: 'Grosir',
      joinDate: getTimestampOffsetIso(-30),
    },
    {
      id: 4,
      name: 'PT Sinar Abadi Properti',
      contact: '0811-2233-8899',
      level: 'Corporate',
      joinDate: getTimestampOffsetIso(-60),
    },
    {
      id: 5,
      name: 'Rina Lestari',
      contact: '0878-5511-3344',
      level: 'End Customer',
      joinDate: getTimestampOffsetIso(-7),
    },
  ];

  const suppliers: SupplierData[] = [
    {
      id: 1,
      name: 'PT Media Print Nusantara',
      contactPerson: 'Hendra Wijaya',
      phone: '0812-8800-9911',
      specialty: 'Bahan Flexi Outdoor & Banner',
    },
    {
      id: 2,
      name: 'CV Warna Ink Mandiri',
      contactPerson: 'Sinta Dewi',
      phone: '0813-7711-2200',
      specialty: 'Tinta Eco-Solvent & Stiker Vinyl',
    },
    {
      id: 3,
      name: 'Kertas Jaya Sentosa',
      contactPerson: 'Bambang Pratama',
      phone: '0815-6622-3311',
      specialty: 'Kertas A3+, Art Carton & Laminasi',
    },
  ];

  const employees: EmployeeData[] = [
    {
      id: 1,
      name: 'Nadia Putri',
      contact: '0812-4400-1001',
      division: 'Kasir',
      joinDate: getTimestampOffsetIso(-180),
    },
    {
      id: 2,
      name: 'Rizky Ramadhan',
      contact: '0812-4400-1002',
      division: 'Produksi',
      joinDate: getTimestampOffsetIso(-150),
    },
    {
      id: 3,
      name: 'Dian Pratama',
      contact: '0812-4400-1003',
      division: 'Office',
      joinDate: getTimestampOffsetIso(-120),
    },
  ];

  const paymentMethods: PaymentMethod[] = [
    {
      id: 'cash-default',
      name: 'Tunai',
      type: 'Tunai',
      details: 'Pembayaran tunai di kasir',
    },
    {
      id: 'demo-bca',
      name: 'Transfer Bank BCA',
      type: 'Transfer Bank',
      details: 'BCA 8820-1234-56 a.n. Cetak Cepat Demo',
    },
    {
      id: 'demo-qris',
      name: 'QRIS Toko',
      type: 'QRIS',
      details: 'Scan QRIS kasir (Semua E-Wallet & M-Banking)',
    },
  ];

  const orders: SavedOrder[] = [
    {
      id: 'DEMO-00001',
      customer: 'Kopi Senja Nusantara',
      orderDate: threeDaysAgo,
      details: 'Flexi Korea 440gr (3x1 m, 2 pcs) + Mata Ayam + Lipat Pinggir',
      totalPrice: 250000,
      orderItems: [
        {
          id: 101,
          productId: 2,
          finishing: 'Mata Ayam + Lipat Pinggir',
          description: 'Spanduk Promo Grand Opening',
          length: '3',
          width: '1',
          qty: 2,
          unitPriceSnapshot: 40000,
          finishingPriceSnapshot: 5000,
          lineTotalSnapshot: 250000,
          priceLockedAt: getTimestampOffsetIso(-3),
          costUnitSnapshot: 21000,
          costSnapshotSource: 'manual',
          costSnapshotAt: getTimestampOffsetIso(-3),
        },
      ],
    },
    {
      id: 'DEMO-00002',
      customer: 'CV Maju Jaya Advertising',
      orderDate: twoDaysAgo,
      details: 'Stiker Vinyl Ritrama (1x2 m, 3 pcs) + Laminasi Glossy',
      totalPrice: 378000,
      orderItems: [
        {
          id: 102,
          productId: 3,
          finishing: 'Laminasi Glossy',
          description: 'Stiker Branding Mobil Box',
          length: '1',
          width: '2',
          qty: 3,
          unitPriceSnapshot: 58000,
          finishingPriceSnapshot: 10000,
          lineTotalSnapshot: 378000,
          priceLockedAt: getTimestampOffsetIso(-2),
          costUnitSnapshot: 34000,
          costSnapshotSource: 'manual',
          costSnapshotAt: getTimestampOffsetIso(-2),
        },
      ],
    },
    {
      id: 'DEMO-00003',
      customer: 'Toko Roti Harum Bakery',
      orderDate: yesterday,
      details: 'Art Carton 260gr A3+ (40 pcs) + Laminasi Doff',
      totalPrice: 660000,
      orderItems: [
        {
          id: 103,
          productId: 4,
          finishing: 'Laminasi Doff',
          description: 'Menu Meja & Brosur Paket Lebaran',
          length: '',
          width: '',
          qty: 40,
          unitPriceSnapshot: 4500,
          finishingPriceSnapshot: 12000,
          lineTotalSnapshot: 660000,
          priceLockedAt: getTimestampOffsetIso(-1),
          costUnitSnapshot: 2200,
          costSnapshotSource: 'manual',
          costSnapshotAt: getTimestampOffsetIso(-1),
        },
      ],
    },
    {
      id: 'DEMO-00004',
      customer: 'PT Sinar Abadi Properti',
      orderDate: today,
      details: 'X-Banner 60x160 + Rangka (4 pcs) • Kartu Nama 1 Box (3 pcs)',
      totalPrice: 442000,
      orderItems: [
        {
          id: 104,
          productId: 5,
          finishing: 'Tanpa Finishing',
          description: 'X-Banner Pameran Perumahan',
          length: '',
          width: '',
          qty: 4,
          unitPriceSnapshot: 82000,
          finishingPriceSnapshot: 0,
          lineTotalSnapshot: 328000,
          priceLockedAt: nowIso,
          costUnitSnapshot: 48000,
          costSnapshotSource: 'manual',
          costSnapshotAt: nowIso,
        },
        {
          id: 105,
          productId: 6,
          finishing: 'Tanpa Finishing',
          description: 'Kartu Nama Tim Marketing',
          length: '',
          width: '',
          qty: 3,
          unitPriceSnapshot: 38000,
          finishingPriceSnapshot: 0,
          lineTotalSnapshot: 114000,
          priceLockedAt: nowIso,
          costUnitSnapshot: 16000,
          costSnapshotSource: 'manual',
          costSnapshotAt: nowIso,
        },
      ],
    },
    {
      id: 'DEMO-00005',
      customer: 'Rina Lestari',
      orderDate: today,
      details: 'Flexi China 280gr (2x1.5 m, 1 pcs) + Mata Ayam + Lipat Pinggir',
      totalPrice: 80000,
      orderItems: [
        {
          id: 106,
          productId: 1,
          finishing: 'Mata Ayam + Lipat Pinggir',
          description: 'Spanduk Ulang Tahun Anak',
          length: '2',
          width: '1.5',
          qty: 1,
          unitPriceSnapshot: 25000,
          finishingPriceSnapshot: 5000,
          lineTotalSnapshot: 80000,
          priceLockedAt: nowIso,
          costUnitSnapshot: 11000,
          costSnapshotSource: 'manual',
          costSnapshotAt: nowIso,
        },
      ],
    },
  ];

  // DEMO-00005 sengaja dibiarkan belum masuk receivables agar tampil di daftar Order belum diproses
  const receivables: ReceivableItem[] = [
    {
      id: 'DEMO-00001',
      customer: 'Kopi Senja Nusantara',
      amount: 250000,
      due: getDateOffsetIso(4),
      paymentStatus: 'Lunas',
      productionStatus: 'Telah Dikirim',
      deliveryDate: twoDaysAgo,
      deliveryNote: 'Diambil langsung oleh kurir toko',
      payments: [
        {
          amount: 250000,
          date: threeDaysAgo,
          methodId: 'demo-qris',
          methodName: 'QRIS Toko',
        },
      ],
      discount: 0,
    },
    {
      id: 'DEMO-00002',
      customer: 'CV Maju Jaya Advertising',
      amount: 378000,
      due: getDateOffsetIso(5),
      paymentStatus: 'Belum Lunas',
      productionStatus: 'Siap Ambil',
      payments: [
        {
          amount: 200000,
          date: twoDaysAgo,
          methodId: 'demo-bca',
          methodName: 'Transfer Bank BCA',
        },
      ],
      discount: 0,
    },
    {
      id: 'DEMO-00003',
      customer: 'Toko Roti Harum Bakery',
      amount: 660000,
      due: getDateOffsetIso(6),
      paymentStatus: 'Belum Lunas',
      productionStatus: 'Proses Cetak',
      payments: [
        {
          amount: 300000,
          date: yesterday,
          methodId: 'cash-default',
          methodName: 'Tunai',
        },
      ],
      discount: 0,
    },
    {
      id: 'DEMO-00004',
      customer: 'PT Sinar Abadi Properti',
      amount: 442000,
      due: getDateOffsetIso(7),
      paymentStatus: 'Belum Lunas',
      productionStatus: 'Dalam Antrian',
      payments: [],
      discount: 0,
    },
  ];

  const expenses: ExpenseItem[] = [
    {
      id: 1,
      name: 'Pembelian Tinta Cyan & Magenta 1 Liter',
      category: 'Bahan Produksi',
      amount: 280000,
      date: twoDaysAgo,
    },
    {
      id: 2,
      name: 'Token Listrik & Internet Studio',
      category: 'Listrik & Utilitas',
      amount: 350000,
      date: yesterday,
    },
    {
      id: 3,
      name: 'Ongkir Kirim Bahan Flexi',
      category: 'Transportasi & Kurir',
      amount: 45000,
      date: today,
    },
    {
      id: 4,
      name: 'Konsumsi Lembur Tim Produksi',
      category: 'Operasional Harian',
      amount: 65000,
      date: today,
    },
  ];

  const expense_metadata: DemoExpenseMetaRow[] = [
    {
      tenant_id: tenantId,
      expenseId: 1,
      fundingSource: 'Transfer Bank',
      fundingAccountId: 'demo-bca',
      fundingAccountName: 'Transfer Bank BCA',
      notes: 'Restock tinta eco-solvent',
      createdBy: ownerName,
    },
    {
      tenant_id: tenantId,
      expenseId: 2,
      fundingSource: 'Transfer Bank',
      fundingAccountId: 'demo-bca',
      fundingAccountName: 'Transfer Bank BCA',
      notes: 'Tagihan rutin studio',
      createdBy: ownerName,
    },
    {
      tenant_id: tenantId,
      expenseId: 3,
      fundingSource: 'Kas Laci',
      fundingAccountId: 'cash-default',
      fundingAccountName: 'Tunai',
      createdBy: 'Nadia Putri',
    },
    {
      tenant_id: tenantId,
      expenseId: 4,
      fundingSource: 'Kas Laci',
      fundingAccountId: 'cash-default',
      fundingAccountName: 'Tunai',
      createdBy: 'Nadia Putri',
    },
  ];

  const storeInfo: StoreInfo = {
    name: storeName,
    shortTitle: 'Cetak Cepat Demo',
    slogan: 'Solusi Digital Printing Cepat & Presisi (Mode Uji Cepat)',
    logoUrl: '',
    address: 'Jl. Merdeka Digital No. 88, Kota Demo',
    phone: '0812-0000-1234',
    email: ownerEmail,
    openHours: 'Senin - Sabtu, 08:30 - 20:00 WIB',
  };

  const notificationSettings: NotificationSettings = {
    lowStockAlert: false,
    lowStockThreshold: 10,
    receivableDueSoonAlert: true,
    receivableDueSoonDays: 3,
    receivableOverdueAlert: true,
    newOrderInQueueAlert: true,
    defaultDueDateDays: 7,
  };

  const themeSettings: ThemeSettings = {
    primaryHex: '#db2777',
    presetId: 'magenta',
  };

  const app_settings: DemoAppSettingRow[] = [
    { tenant_id: tenantId, key: 'storeInfo', value: storeInfo },
    { tenant_id: tenantId, key: 'paymentMethods', value: paymentMethods },
    { tenant_id: tenantId, key: 'notificationSettings', value: notificationSettings },
    { tenant_id: tenantId, key: 'menuPermissions', value: DEMO_MENU_PERMISSIONS },
    { tenant_id: tenantId, key: 'themeSettings', value: themeSettings },
    { tenant_id: tenantId, key: 'initialCash', value: 500000 },
    {
      tenant_id: tenantId,
      key: 'cashDrawerState',
      value: {
        periodStartDate: today,
        periodStartAt: nowIso,
        openingCash: 500000,
        settledCashInOnStartDate: 0,
        settledCashOutOnStartDate: 0,
        settledCashTransferInOnStartDate: 0,
        settledCashTransferOutOnStartDate: 0,
      },
    },
  ];

  const app_sequences: DemoAppSequenceRow[] = [
    {
      tenant_id: tenantId,
      name: 'order_nota',
      prefix: 'DEMO-',
      current_value: 6,
    },
  ];

  const profiles: DemoProfileRow[] = [
    {
      id: 1,
      uuid: userId,
      tenant_id: tenantId,
      branch_id: null,
      name: ownerName,
      level: 'Admin',
      position: 'Owner (Demo 1 Jam)',
      email: ownerEmail,
    },
  ];

  const tenants: DemoTenantRow[] = [
    {
      id: tenantId,
      name: storeName,
      plan: 'demo_quick_1h',
      status: 'trial',
      trial_ends_at: expiresIso,
      current_period_end: expiresIso,
      past_due_since: null,
      grace_period_ends_at: null,
      max_users: 1,
      max_branches: 1,
      auto_renew: false,
      cancelled_at: null,
      cancel_at_period_end: false,
      created_at: nowIso,
    },
  ];

  return {
    orders,
    receivables,
    products,
    categories,
    finishings,
    customers,
    suppliers,
    employees,
    expenses,
    expense_metadata,
    product_cost_metadata,
    profiles,
    tenants,
    app_settings,
    app_sequences,
    salaries: [],
    attendance: [],
    payroll_records: [],
    inventory: [],
    inventory_metadata: [],
    legacy_data: [],
    legacy_expense: [],
    legacy_receivables: [],
    assets: [],
    debts: [],
    purchases: [],
    supplier_bills: [],
    owner_transactions: [],
    cash_drawer_logs: [],
    cash_transfers: [],
    private_expenses: [],
  };
};
