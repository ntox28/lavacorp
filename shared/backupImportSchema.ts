export type ImportLayerId = 1 | 2 | 3 | 4 | 5;

export type ColumnType =
  | 'text'
  | 'date'
  | 'timestamp'
  | 'number'
  | 'integer'
  | 'boolean'
  | 'jsonb';

export interface ColumnSpec {
  name: string;
  type: ColumnType;
  required?: boolean;
  nullable?: boolean;
  defaultValue?: unknown;
}

export interface BackupTableSpec {
  table: string;
  layer: ImportLayerId;
  layerLabel: string;
  displayName: string;
  sheetAliases: string[];
  pkMode: 'auto_id' | 'composite_text' | 'composite_int' | 'skip_profiles';
  compositePkCol?: string;
  needsIdMap?: boolean;
  columns: ColumnSpec[];
  notes?: string;
}

export const ACTIVE_APP_SETTINGS_KEYS = new Set<string>([
  'storeInfo',
  'themeSettings',
  'menuPermissions',
  'notificationSettings',
  'paymentMethods',
  'finishingSpaceRules',
  'inventoryCheckStatus',
  'stockOpnameLogs',
  'productCostGroups',
  'bankInstallments',
  'initialCash',
  'cashDrawerState',
  'accountBalancesMeta',
  'ownerFinanceConfig',
  'ownerMonthlyClosings',
  'finishingCostMetadata',
  'wasteRecords',
  'wasteItemProfiles',
  'payrollExpenseLinks',
]);

export const LEGACY_SKIPPED_APP_SETTINGS_KEYS = new Set<string>([
  'purchases',
  'supplierBills',
  'productCostMetadata',
  'inventoryMetadata',
  'expenseMetadata',
  'ownerTransactions',
  'cashDrawerLogs',
  'cashTransfers',
  'privateExpenses',
]);

export const BACKUP_TABLE_SPECS: BackupTableSpec[] = [
  // ================= LAYER 1: MASTER DATA =================
  {
    table: 'categories',
    layer: 1,
    layerLabel: 'Tahap 1: Master Data',
    displayName: 'Kategori',
    sheetAliases: ['Kategori', 'categories'],
    pkMode: 'auto_id',
    needsIdMap: true,
    columns: [
      { name: 'name', type: 'text', required: true, defaultValue: '' },
      { name: 'unitType', type: 'text', defaultValue: 'Per Buah' },
    ],
  },
  {
    table: 'products',
    layer: 1,
    layerLabel: 'Tahap 1: Master Data',
    displayName: 'Produk & Layanan',
    sheetAliases: ['Produk & Layanan', 'Produk', 'products'],
    pkMode: 'auto_id',
    needsIdMap: true,
    columns: [
      { name: 'name', type: 'text', required: true, defaultValue: '' },
      { name: 'category', type: 'text', defaultValue: '' },
      { name: 'price', type: 'jsonb', defaultValue: {} },
    ],
  },
  {
    table: 'finishings',
    layer: 1,
    layerLabel: 'Tahap 1: Master Data',
    displayName: 'Finishing',
    sheetAliases: ['Finishing', 'finishings'],
    pkMode: 'auto_id',
    needsIdMap: true,
    columns: [
      { name: 'name', type: 'text', required: true, defaultValue: '' },
      { name: 'price', type: 'number', defaultValue: 0 },
      { name: 'categoryIds', type: 'jsonb', nullable: true, defaultValue: null },
    ],
  },
  {
    table: 'product_cost_metadata',
    layer: 1,
    layerLabel: 'Tahap 1: Master Data',
    displayName: 'HPP Produk',
    sheetAliases: ['HPP Produk', 'product_cost_metadata'],
    pkMode: 'composite_int',
    compositePkCol: 'productId',
    columns: [
      { name: 'productId', type: 'integer', required: true },
      { name: 'costPrice', type: 'number', defaultValue: 0 },
      { name: 'costGroupId', type: 'text', nullable: true, defaultValue: null },
      { name: 'updatedAt', type: 'timestamp', nullable: true, defaultValue: null },
      { name: 'updatedBy', type: 'text', nullable: true, defaultValue: null },
    ],
  },
  {
    table: 'customers',
    layer: 1,
    layerLabel: 'Tahap 1: Master Data',
    displayName: 'Pelanggan',
    sheetAliases: ['Pelanggan', 'customers'],
    pkMode: 'auto_id',
    columns: [
      { name: 'name', type: 'text', required: true, defaultValue: '' },
      { name: 'contact', type: 'text', defaultValue: '' },
      { name: 'level', type: 'text', defaultValue: 'End Customer' },
      { name: 'joinDate', type: 'timestamp', defaultValue: '' },
    ],
  },
  {
    table: 'suppliers',
    layer: 1,
    layerLabel: 'Tahap 1: Master Data',
    displayName: 'Supplier',
    sheetAliases: ['Supplier', 'suppliers'],
    pkMode: 'auto_id',
    needsIdMap: true,
    columns: [
      { name: 'name', type: 'text', required: true, defaultValue: '' },
      { name: 'contactPerson', type: 'text', defaultValue: '' },
      { name: 'phone', type: 'text', defaultValue: '' },
      { name: 'specialty', type: 'text', defaultValue: '' },
    ],
  },
  {
    table: 'inventory',
    layer: 1,
    layerLabel: 'Tahap 1: Master Data',
    displayName: 'Stok & Inventaris',
    sheetAliases: ['Stok & Inventaris', 'Inventaris', 'inventory'],
    pkMode: 'auto_id',
    needsIdMap: true,
    columns: [
      { name: 'name', type: 'text', required: true, defaultValue: '' },
      { name: 'sku', type: 'text', defaultValue: '' },
      { name: 'stock', type: 'number', defaultValue: 0 },
      { name: 'unit', type: 'text', defaultValue: 'pcs' },
      { name: 'type', type: 'text', defaultValue: 'Bahan Baku' },
      { name: 'usageHistory', type: 'jsonb', nullable: true, defaultValue: [] },
    ],
  },
  {
    table: 'inventory_metadata',
    layer: 1,
    layerLabel: 'Tahap 1: Master Data',
    displayName: 'Metadata Inventaris',
    sheetAliases: ['Metadata Inventaris', 'inventory_metadata'],
    pkMode: 'composite_int',
    compositePkCol: 'inventoryId',
    columns: [
      { name: 'inventoryId', type: 'integer', required: true },
      { name: 'category', type: 'text', defaultValue: 'Bahan Baku' },
      { name: 'condition', type: 'text', nullable: true, defaultValue: null },
      { name: 'notes', type: 'text', nullable: true, defaultValue: null },
      { name: 'updatedAt', type: 'timestamp', nullable: true, defaultValue: null },
      { name: 'updatedBy', type: 'text', nullable: true, defaultValue: null },
    ],
  },
  {
    table: 'profiles',
    layer: 1,
    layerLabel: 'Tahap 1: Master Data',
    displayName: 'User & Profil',
    sheetAliases: ['User & Profil', 'Profil Pengguna', 'profiles'],
    pkMode: 'skip_profiles',
    columns: [
      { name: 'uuid', type: 'text', nullable: true },
      { name: 'name', type: 'text', defaultValue: '' },
      { name: 'level', type: 'text', defaultValue: 'Kasir' },
      { name: 'created_at', type: 'timestamp', nullable: true },
    ],
    notes:
      'Akun login tim tidak diimpor otomatis karena membutuhkan email & password baru sesuai aturan cabang/paket. Daftar user lama ditampilkan sebagai referensi.',
  },

  // ================= LAYER 2: SDM & PENGGAJIAN =================
  {
    table: 'employees',
    layer: 2,
    layerLabel: 'Tahap 2: SDM & Penggajian',
    displayName: 'Karyawan',
    sheetAliases: ['Karyawan', 'employees'],
    pkMode: 'auto_id',
    needsIdMap: true,
    columns: [
      { name: 'name', type: 'text', required: true, defaultValue: '' },
      { name: 'contact', type: 'text', defaultValue: '' },
      { name: 'division', type: 'text', defaultValue: 'Produksi' },
      { name: 'joinDate', type: 'timestamp', defaultValue: '' },
    ],
  },
  {
    table: 'salaries',
    layer: 2,
    layerLabel: 'Tahap 2: SDM & Penggajian',
    displayName: 'Tarif Gaji',
    sheetAliases: ['Tarif Gaji', 'salaries'],
    pkMode: 'auto_id',
    needsIdMap: true,
    columns: [
      { name: 'employeeId', type: 'integer', required: true },
      { name: 'division', type: 'text', defaultValue: 'Produksi' },
      { name: 'regularRate', type: 'number', defaultValue: 0 },
      { name: 'overtimeRate', type: 'number', defaultValue: 0 },
    ],
  },
  {
    table: 'attendance',
    layer: 2,
    layerLabel: 'Tahap 2: SDM & Penggajian',
    displayName: 'Absensi',
    sheetAliases: ['Absensi', 'attendance'],
    pkMode: 'auto_id',
    needsIdMap: true,
    columns: [
      { name: 'salaryId', type: 'integer', required: true },
      { name: 'date', type: 'date', defaultValue: '' },
      { name: 'shift', type: 'text', defaultValue: 'Pagi' },
      { name: 'clockIn', type: 'text', defaultValue: '' },
      { name: 'clockOut', type: 'text', defaultValue: '' },
      { name: 'isOvertime', type: 'boolean', defaultValue: false },
      { name: 'overtimeHours', type: 'number', nullable: true, defaultValue: 0 },
      { name: 'overtimeMinutes', type: 'number', nullable: true, defaultValue: 0 },
      { name: 'overtimeNotes', type: 'text', nullable: true, defaultValue: null },
    ],
  },
  {
    table: 'payroll_records',
    layer: 2,
    layerLabel: 'Tahap 2: SDM & Penggajian',
    displayName: 'Riwayat Penggajian',
    sheetAliases: ['Riwayat Penggajian', 'Penggajian', 'payroll_records'],
    pkMode: 'auto_id',
    needsIdMap: true,
    columns: [
      { name: 'employeeId', type: 'integer', required: true },
      { name: 'startDate', type: 'date', defaultValue: '' },
      { name: 'endDate', type: 'date', defaultValue: '' },
      { name: 'baseSalary', type: 'number', defaultValue: 0 },
      { name: 'overtimePay', type: 'number', defaultValue: 0 },
      { name: 'deductions', type: 'jsonb', defaultValue: [] },
      { name: 'bonuses', type: 'jsonb', defaultValue: [] },
      { name: 'totalSalary', type: 'number', defaultValue: 0 },
      { name: 'processedAttendance', type: 'jsonb', defaultValue: [] },
    ],
  },

  // ================= LAYER 3: PENJUALAN & PIUTANG =================
  {
    table: 'orders',
    layer: 3,
    layerLabel: 'Tahap 3: Orders & Piutang',
    displayName: 'Orders',
    sheetAliases: ['Orders', 'Pesanan', 'orders'],
    pkMode: 'composite_text',
    compositePkCol: 'id',
    columns: [
      { name: 'id', type: 'text', required: true },
      { name: 'customer', type: 'text', defaultValue: '' },
      { name: 'orderDate', type: 'date', defaultValue: '' },
      { name: 'orderItems', type: 'jsonb', defaultValue: [] },
      { name: 'details', type: 'text', defaultValue: '' },
      { name: 'totalPrice', type: 'number', defaultValue: 0 },
    ],
  },
  {
    table: 'receivables',
    layer: 3,
    layerLabel: 'Tahap 3: Orders & Piutang',
    displayName: 'Piutang & Pembayaran',
    sheetAliases: ['Piutang & Pembayaran', 'Piutang', 'receivables'],
    pkMode: 'composite_text',
    compositePkCol: 'id',
    columns: [
      { name: 'id', type: 'text', required: true },
      { name: 'customer', type: 'text', defaultValue: '' },
      { name: 'amount', type: 'number', defaultValue: 0 },
      { name: 'due', type: 'date', defaultValue: '' },
      { name: 'paymentStatus', type: 'text', defaultValue: 'Belum Lunas' },
      { name: 'productionStatus', type: 'text', defaultValue: 'Dalam Antrian' },
      { name: 'payments', type: 'jsonb', nullable: true, defaultValue: [] },
      { name: 'discount', type: 'number', nullable: true, defaultValue: 0 },
      { name: 'deliveryDate', type: 'date', nullable: true, defaultValue: null },
      { name: 'deliveryNote', type: 'text', nullable: true, defaultValue: null },
    ],
  },

  // ================= LAYER 4: PEMBELIAN, PENGELUARAN & KEUANGAN =================
  {
    table: 'expenses',
    layer: 4,
    layerLabel: 'Tahap 4: Keuangan & Pembelian',
    displayName: 'Pengeluaran Operasional',
    sheetAliases: ['Pengeluaran Operasional', 'Pengeluaran', 'expenses'],
    pkMode: 'auto_id',
    needsIdMap: true,
    columns: [
      { name: 'name', type: 'text', defaultValue: '' },
      { name: 'category', type: 'text', defaultValue: '' },
      { name: 'amount', type: 'number', defaultValue: 0 },
      { name: 'date', type: 'date', defaultValue: '' },
    ],
  },
  {
    table: 'expense_metadata',
    layer: 4,
    layerLabel: 'Tahap 4: Keuangan & Pembelian',
    displayName: 'Metadata Pengeluaran',
    sheetAliases: ['Metadata Pengeluaran', 'expense_metadata'],
    pkMode: 'composite_int',
    compositePkCol: 'expenseId',
    columns: [
      { name: 'expenseId', type: 'integer', required: true },
      { name: 'fundingSource', type: 'text', defaultValue: 'Kas Laci' },
      { name: 'fundingAccountId', type: 'text', nullable: true, defaultValue: null },
      { name: 'fundingAccountName', type: 'text', nullable: true, defaultValue: null },
      { name: 'purchaseId', type: 'text', nullable: true, defaultValue: null },
      { name: 'ownerTxId', type: 'text', nullable: true, defaultValue: null },
      { name: 'notes', type: 'text', nullable: true, defaultValue: null },
      { name: 'createdBy', type: 'text', nullable: true, defaultValue: null },
    ],
  },
  {
    table: 'purchases',
    layer: 4,
    layerLabel: 'Tahap 4: Keuangan & Pembelian',
    displayName: 'Pembelian Stok',
    sheetAliases: ['Pembelian Stok', 'Pembelian', 'purchases'],
    pkMode: 'composite_text',
    compositePkCol: 'id',
    columns: [
      { name: 'id', type: 'text', required: true },
      { name: 'invoiceNumber', type: 'text', defaultValue: '' },
      { name: 'date', type: 'date', defaultValue: '' },
      { name: 'supplierId', type: 'integer', defaultValue: 0 },
      { name: 'supplierName', type: 'text', defaultValue: '' },
      { name: 'items', type: 'jsonb', defaultValue: [] },
      { name: 'totalAmount', type: 'number', defaultValue: 0 },
      { name: 'paymentType', type: 'text', defaultValue: 'Lunas' },
      { name: 'fundingSource', type: 'text', nullable: true, defaultValue: null },
      { name: 'fundingAccountId', type: 'text', nullable: true, defaultValue: null },
      { name: 'fundingAccountName', type: 'text', nullable: true, defaultValue: null },
      { name: 'dpAmount', type: 'number', nullable: true, defaultValue: null },
      { name: 'dueDate', type: 'date', nullable: true, defaultValue: null },
      { name: 'expenseId', type: 'integer', nullable: true, defaultValue: null },
      { name: 'supplierBillId', type: 'text', nullable: true, defaultValue: null },
      { name: 'notes', type: 'text', nullable: true, defaultValue: null },
      { name: 'createdBy', type: 'text', nullable: true, defaultValue: null },
      { name: 'createdAt', type: 'timestamp', defaultValue: '' },
    ],
  },
  {
    table: 'supplier_bills',
    layer: 4,
    layerLabel: 'Tahap 4: Keuangan & Pembelian',
    displayName: 'Tagihan Supplier',
    sheetAliases: ['Tagihan Supplier', 'supplier_bills'],
    pkMode: 'composite_text',
    compositePkCol: 'id',
    columns: [
      { name: 'id', type: 'text', required: true },
      { name: 'purchaseId', type: 'text', nullable: true, defaultValue: null },
      { name: 'invoiceNumber', type: 'text', defaultValue: '' },
      { name: 'supplierId', type: 'integer', defaultValue: 0 },
      { name: 'supplierName', type: 'text', defaultValue: '' },
      { name: 'description', type: 'text', defaultValue: '' },
      { name: 'date', type: 'date', defaultValue: '' },
      { name: 'dueDate', type: 'date', defaultValue: '' },
      { name: 'totalAmount', type: 'number', defaultValue: 0 },
      { name: 'payments', type: 'jsonb', defaultValue: [] },
      { name: 'status', type: 'text', defaultValue: 'Belum Lunas' },
      { name: 'notes', type: 'text', nullable: true, defaultValue: null },
    ],
  },
  {
    table: 'private_expenses',
    layer: 4,
    layerLabel: 'Tahap 4: Keuangan & Pembelian',
    displayName: 'Pengeluaran Pribadi',
    sheetAliases: ['Pengeluaran Pribadi', 'private_expenses'],
    pkMode: 'composite_text',
    compositePkCol: 'id',
    columns: [
      { name: 'id', type: 'text', required: true },
      { name: 'name', type: 'text', defaultValue: '' },
      { name: 'category', type: 'text', defaultValue: '' },
      { name: 'amount', type: 'number', defaultValue: 0 },
      { name: 'date', type: 'date', defaultValue: '' },
      { name: 'fundingSource', type: 'text', defaultValue: 'Kas Laci' },
      { name: 'fundingAccountId', type: 'text', nullable: true, defaultValue: null },
      { name: 'fundingAccountName', type: 'text', nullable: true, defaultValue: null },
      { name: 'guestOrEvent', type: 'text', nullable: true, defaultValue: null },
      { name: 'needsReimburse', type: 'boolean', defaultValue: false },
      { name: 'reimbursed', type: 'boolean', defaultValue: false },
      { name: 'notes', type: 'text', nullable: true, defaultValue: null },
      { name: 'createdBy', type: 'text', nullable: true, defaultValue: null },
    ],
  },
  {
    table: 'owner_transactions',
    layer: 4,
    layerLabel: 'Tahap 4: Keuangan & Pembelian',
    displayName: 'Transaksi Owner',
    sheetAliases: ['Transaksi Owner', 'Keuangan Owner', 'owner_transactions'],
    pkMode: 'composite_text',
    compositePkCol: 'id',
    columns: [
      { name: 'id', type: 'text', required: true },
      { name: 'type', type: 'text', defaultValue: 'prive' },
      { name: 'bucket', type: 'text', nullable: true, defaultValue: null },
      { name: 'month', type: 'text', defaultValue: '' },
      { name: 'date', type: 'date', defaultValue: '' },
      { name: 'amount', type: 'number', defaultValue: 0 },
      { name: 'fundingSource', type: 'text', nullable: true, defaultValue: null },
      { name: 'fundingAccountId', type: 'text', nullable: true, defaultValue: null },
      { name: 'fundingAccountName', type: 'text', nullable: true, defaultValue: null },
      { name: 'linkedExpenseId', type: 'integer', nullable: true, defaultValue: null },
      { name: 'linkedTransferId', type: 'text', nullable: true, defaultValue: null },
      { name: 'notes', type: 'text', nullable: true, defaultValue: null },
      { name: 'createdBy', type: 'text', nullable: true, defaultValue: null },
      { name: 'createdAt', type: 'timestamp', defaultValue: '' },
    ],
  },
  {
    table: 'cash_drawer_logs',
    layer: 4,
    layerLabel: 'Tahap 4: Keuangan & Pembelian',
    displayName: 'Log Kas Laci',
    sheetAliases: ['Log Kas Laci', 'cash_drawer_logs'],
    pkMode: 'composite_text',
    compositePkCol: 'id',
    columns: [
      { name: 'id', type: 'text', required: true },
      { name: 'type', type: 'text', defaultValue: 'Setor' },
      { name: 'timestamp', type: 'timestamp', defaultValue: '' },
      { name: 'periodStartDate', type: 'date', defaultValue: '' },
      { name: 'periodEndDate', type: 'date', defaultValue: '' },
      { name: 'openingCash', type: 'number', defaultValue: 0 },
      { name: 'cashInTotal', type: 'number', defaultValue: 0 },
      { name: 'cashOutTotal', type: 'number', defaultValue: 0 },
      { name: 'nonCashTotal', type: 'number', defaultValue: 0 },
      { name: 'expectedCash', type: 'number', defaultValue: 0 },
      { name: 'physicalCash', type: 'number', nullable: true, defaultValue: null },
      { name: 'discrepancy', type: 'number', nullable: true, defaultValue: null },
      { name: 'depositAmount', type: 'number', defaultValue: 0 },
      { name: 'remainingCash', type: 'number', defaultValue: 0 },
      { name: 'recipient', type: 'text', nullable: true, defaultValue: null },
      { name: 'depositMode', type: 'text', nullable: true, defaultValue: null },
      { name: 'depositToAccountId', type: 'text', nullable: true, defaultValue: null },
      { name: 'depositToAccountName', type: 'text', nullable: true, defaultValue: null },
      { name: 'operator', type: 'text', nullable: true, defaultValue: null },
      { name: 'notes', type: 'text', nullable: true, defaultValue: null },
      { name: 'breakdownByMethod', type: 'jsonb', nullable: true, defaultValue: null },
      { name: 'previousState', type: 'jsonb', nullable: true, defaultValue: null },
    ],
  },
  {
    table: 'cash_transfers',
    layer: 4,
    layerLabel: 'Tahap 4: Keuangan & Pembelian',
    displayName: 'Mutasi Kas',
    sheetAliases: ['Mutasi Kas', 'cash_transfers'],
    pkMode: 'composite_text',
    compositePkCol: 'id',
    columns: [
      { name: 'id', type: 'text', required: true },
      { name: 'date', type: 'date', defaultValue: '' },
      { name: 'timestamp', type: 'timestamp', defaultValue: '' },
      { name: 'transferType', type: 'text', defaultValue: 'Pindah Akun' },
      { name: 'fromAccountId', type: 'text', nullable: true, defaultValue: null },
      { name: 'fromAccountName', type: 'text', nullable: true, defaultValue: null },
      { name: 'toAccountId', type: 'text', nullable: true, defaultValue: null },
      { name: 'toAccountName', type: 'text', nullable: true, defaultValue: null },
      { name: 'amount', type: 'number', defaultValue: 0 },
      { name: 'adminFee', type: 'number', nullable: true, defaultValue: null },
      { name: 'netAmount', type: 'number', defaultValue: 0 },
      { name: 'notes', type: 'text', nullable: true, defaultValue: null },
      { name: 'createdBy', type: 'text', nullable: true, defaultValue: null },
    ],
  },
  {
    table: 'assets',
    layer: 4,
    layerLabel: 'Tahap 4: Keuangan & Pembelian',
    displayName: 'Aset',
    sheetAliases: ['Aset', 'assets'],
    pkMode: 'auto_id',
    columns: [
      { name: 'name', type: 'text', defaultValue: '' },
      { name: 'value', type: 'number', defaultValue: 0 },
    ],
  },
  {
    table: 'debts',
    layer: 4,
    layerLabel: 'Tahap 4: Keuangan & Pembelian',
    displayName: 'Hutang',
    sheetAliases: ['Hutang', 'debts'],
    pkMode: 'auto_id',
    needsIdMap: true,
    columns: [
      { name: 'name', type: 'text', defaultValue: '' },
      { name: 'value', type: 'number', defaultValue: 0 },
    ],
  },
  {
    table: 'legacy_data',
    layer: 4,
    layerLabel: 'Tahap 4: Keuangan & Pembelian',
    displayName: 'Pemasukan Lama',
    sheetAliases: ['Pemasukan Lama', 'legacy_data'],
    pkMode: 'auto_id',
    columns: [
      { name: 'month_date', type: 'text', defaultValue: '' },
      { name: 'amount', type: 'number', defaultValue: 0 },
      { name: 'description', type: 'text', nullable: true, defaultValue: null },
    ],
  },
  {
    table: 'legacy_expense',
    layer: 4,
    layerLabel: 'Tahap 4: Keuangan & Pembelian',
    displayName: 'Pengeluaran Lama',
    sheetAliases: ['Pengeluaran Lama', 'legacy_expense'],
    pkMode: 'auto_id',
    columns: [
      { name: 'month_date', type: 'text', defaultValue: '' },
      { name: 'amount', type: 'number', defaultValue: 0 },
      { name: 'description', type: 'text', nullable: true, defaultValue: null },
    ],
  },
  {
    table: 'legacy_receivables',
    layer: 4,
    layerLabel: 'Tahap 4: Keuangan & Pembelian',
    displayName: 'Piutang Lama',
    sheetAliases: ['Piutang Lama', 'legacy_receivables'],
    pkMode: 'auto_id',
    columns: [
      { name: 'nota_id', type: 'text', defaultValue: '' },
      { name: 'customer', type: 'text', defaultValue: '' },
      { name: 'order_date', type: 'date', defaultValue: '' },
      { name: 'description', type: 'text', defaultValue: '' },
      { name: 'length', type: 'number', nullable: true, defaultValue: null },
      { name: 'width', type: 'number', nullable: true, defaultValue: null },
      { name: 'qty', type: 'number', defaultValue: 1 },
      { name: 'amount', type: 'number', defaultValue: 0 },
    ],
  },

  // ================= LAYER 5: PENGATURAN & SEQUENCE =================
  {
    table: 'app_settings',
    layer: 5,
    layerLabel: 'Tahap 5: Pengaturan & Sequence',
    displayName: 'Pengaturan Aplikasi',
    sheetAliases: ['Pengaturan Aplikasi', 'app_settings'],
    pkMode: 'composite_text',
    compositePkCol: 'key',
    columns: [
      { name: 'key', type: 'text', required: true },
      { name: 'value', type: 'jsonb', nullable: true, defaultValue: null },
    ],
  },
  {
    table: 'app_sequences',
    layer: 5,
    layerLabel: 'Tahap 5: Pengaturan & Sequence',
    displayName: 'Nomor Urut Nota',
    sheetAliases: ['Nomor Urut Nota', 'app_sequences'],
    pkMode: 'composite_text',
    compositePkCol: 'name',
    columns: [
      { name: 'name', type: 'text', required: true },
      { name: 'current_value', type: 'integer', defaultValue: 1 },
      { name: 'prefix', type: 'text', defaultValue: 'INV-' },
    ],
  },
];

export const BACKUP_TABLE_SPEC_MAP: Record<string, BackupTableSpec> = Object.fromEntries(
  BACKUP_TABLE_SPECS.map((spec) => [spec.table, spec])
);

export const IMPORTABLE_TABLES_ALLOWLIST = new Set<string>(
  BACKUP_TABLE_SPECS.filter((s) => s.pkMode !== 'skip_profiles').map((s) => s.table)
);

// Urutan hapus aman (anak -> induk) untuk opsi Clean Replace per tenant
export const RESET_ORDER_TABLES: string[] = [
  'app_sequences',
  'app_settings',
  'legacy_receivables',
  'legacy_expense',
  'legacy_data',
  'debts',
  'assets',
  'cash_transfers',
  'cash_drawer_logs',
  'owner_transactions',
  'private_expenses',
  'supplier_bills',
  'purchases',
  'expense_metadata',
  'expenses',
  'receivables',
  'orders',
  'payroll_records',
  'attendance',
  'salaries',
  'employees',
  'inventory_metadata',
  'inventory',
  'suppliers',
  'customers',
  'product_cost_metadata',
  'finishings',
  'products',
  'categories',
];

const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function isUnsafeKey(key: string): boolean {
  return UNSAFE_KEYS.has(key);
}

export function normalizeDateString(raw: unknown, mode: 'date' | 'timestamp'): string | null {
  if (raw === null || raw === undefined) return null;

  if (typeof raw === 'number' && Number.isFinite(raw)) {
    // Excel serial date (days since 1899-12-30)
    if (raw > 20000 && raw < 90000) {
      const utcMs = Date.UTC(1899, 11, 30) + Math.round(raw * 86400000);
      const d = new Date(utcMs);
      if (!Number.isNaN(d.getTime())) {
        const yyyy = d.getUTCFullYear();
        const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
        const dd = String(d.getUTCDate()).padStart(2, '0');
        if (mode === 'date') return `${yyyy}-${mm}-${dd}`;
        const hh = String(d.getUTCHours()).padStart(2, '0');
        const mi = String(d.getUTCMinutes()).padStart(2, '0');
        const ss = String(d.getUTCSeconds()).padStart(2, '0');
        return `${yyyy}-${mm}-${dd}T${hh}:${mi}:${ss}+07:00`;
      }
    }
    return String(raw);
  }

  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) return null;
    const iso = raw.toISOString();
    return mode === 'date' ? iso.slice(0, 10) : iso;
  }

  const trimmed = String(raw).trim();
  if (!trimmed) return null;

  if (mode === 'date') {
    const matchYmd = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
    if (matchYmd) return matchYmd[1];
    return trimmed;
  }

  // Timestamp format: "YYYY-MM-DD HH:mm:ss (+07:00)" -> "YYYY-MM-DDTHH:mm:ss+07:00"
  const matchWib = trimmed.match(
    /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2}(?:\.\d+)?)\s*\(([+-]\d{2}:\d{2})\)$/
  );
  if (matchWib) {
    return `${matchWib[1]}T${matchWib[2]}${matchWib[3]}`;
  }

  return trimmed;
}

export type CoerceResult =
  | { ok: true; value: unknown; error?: undefined }
  | { ok: false; value?: undefined; error: string };

export function coerceColumnValue(
  raw: unknown,
  col: ColumnSpec
): CoerceResult {
  const isEmpty = raw === null || raw === undefined || (typeof raw === 'string' && raw.trim() === '');

  if (isEmpty) {
    if (col.required) {
      return { ok: false, error: `Kolom wajib "${col.name}" kosong.` };
    }
    if (col.nullable) {
      return { ok: true, value: col.defaultValue !== undefined ? col.defaultValue : null };
    }
    return { ok: true, value: col.defaultValue !== undefined ? col.defaultValue : '' };
  }

  switch (col.type) {
    case 'text': {
      return { ok: true, value: String(raw) };
    }
    case 'date': {
      const normalized = normalizeDateString(raw, 'date');
      if (normalized === null) {
        return { ok: true, value: col.nullable ? null : (col.defaultValue ?? '') };
      }
      return { ok: true, value: normalized };
    }
    case 'timestamp': {
      const normalized = normalizeDateString(raw, 'timestamp');
      if (normalized === null) {
        return { ok: true, value: col.nullable ? null : (col.defaultValue ?? '') };
      }
      return { ok: true, value: normalized };
    }
    case 'number': {
      const num = typeof raw === 'number' ? raw : Number(String(raw).replace(/,/g, '').trim());
      if (!Number.isFinite(num)) {
        return { ok: false, error: `Kolom angka "${col.name}" tidak valid: "${String(raw).slice(0, 40)}"` };
      }
      return { ok: true, value: num };
    }
    case 'integer': {
      const num = typeof raw === 'number' ? raw : Number(String(raw).replace(/,/g, '').trim());
      if (!Number.isFinite(num)) {
        return { ok: false, error: `Kolom integer "${col.name}" tidak valid: "${String(raw).slice(0, 40)}"` };
      }
      return { ok: true, value: Math.trunc(num) };
    }
    case 'boolean': {
      if (typeof raw === 'boolean') return { ok: true, value: raw };
      if (typeof raw === 'number') return { ok: true, value: raw !== 0 };
      const s = String(raw).trim().toLowerCase();
      if (['true', '1', 'ya', 'yes', 'y'].includes(s)) return { ok: true, value: true };
      if (['false', '0', 'tidak', 'no', 'n'].includes(s)) return { ok: true, value: false };
      return { ok: false, error: `Kolom boolean "${col.name}" tidak valid: "${String(raw).slice(0, 30)}"` };
    }
    case 'jsonb': {
      if (typeof raw === 'object') {
        return { ok: true, value: raw };
      }
      if (typeof raw === 'number' || typeof raw === 'boolean') {
        return { ok: true, value: raw };
      }
      const str = String(raw).trim();
      try {
        const parsed = JSON.parse(str);
        return { ok: true, value: parsed };
      } catch {
        // For app_settings.value, plain primitive string values might occasionally appear
        if (col.name === 'value') {
          return { ok: true, value: str };
        }
        return {
          ok: false,
          error: `JSON tidak valid di kolom "${col.name}" (panjang ${str.length} karakter).`,
        };
      }
    }
    default:
      return { ok: true, value: raw };
  }
}
