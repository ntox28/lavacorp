import type React from 'react';

export type MenuKey =
  | 'dashboard'
  | 'cashFlow'
  | 'ownerFinance'
  | 'sales'
  | 'onlineStore'
  | 'receivables'
  | 'expenses'
  | 'purchases'
  | 'payroll'
  | 'masterData'
  | 'managementData'
  | 'inventory'
  | 'production'
  | 'printLayout'
  | 'reports'
  | 'allBranchesReport'
  | 'settings'
  | 'superAdmin';

export interface TabItem {
  key: string;
  label: string;
}

export interface MenuItem {
  key: MenuKey;
  label: string;
  icon: React.ReactNode;
  tabs?: TabItem[];
}

// Tipe data untuk kartu pesanan di papan produksi
export interface CardData {
  id: string;
  customer: string;
  details: string;
}

// Tipe data untuk setiap kolom di papan produksi
export type ProductionStatus = 'queue' | 'printing' | 'warehouse' | 'delivered';

// Tipe data untuk seluruh papan kanban produksi
export interface KanbanData {
  queue: CardData[];
  printing: CardData[];
  warehouse: CardData[];
  delivered: CardData[];
}

// --- Master Data Types ---
export interface CustomerData {
  id: number;
  name: string;
  contact: string;
  level: 'End Customer' | 'Retail' | 'Grosir' | 'Reseller' | 'Corporate';
  joinDate: string;
}

export interface FinishingData {
  id: number;
  name: string;
  price: number;
  categoryIds?: number[];
}

export interface CategoryData {
  id: number;
  name: string;
  unitType: 'Per Luas' | 'Per Buah';
}

export interface ProductData {
  id: number;
  name: string;
  category: string;
  price: {
    endCustomer: number;
    retail: number;
    grosir: number;
    reseller: number;
    corporate: number;
  };
}

export interface SupplierData {
  id: number;
  name: string;
  contactPerson: string;
  phone: string;
  specialty: string;
}

export interface EmployeeData {
  id: number;
  name: string;
  contact: string;
  division: 'Kasir' | 'Office' | 'Produksi';
  joinDate: string;
}

export interface SalaryData {
  id: number;
  employeeId: number;
  division: 'Kasir' | 'Office' | 'Produksi';
  regularRate: number;
  overtimeRate: number;
}


// --- Sales & Order Types ---

// Tipe data untuk setiap item dalam order di form penjualan
export interface OrderItemData {
  id: number;
  productId: number | null;
  finishing: string;
  description: string;
  length: string;
  width: string;
  qty: number;
  customPrice?: number; // Field baru untuk harga kustom
  unitPriceSnapshot?: number; // Snapshot harga bahan per satuan (m2 / pcs) saat order dibuat
  finishingPriceSnapshot?: number; // Snapshot harga finishing per pcs saat order dibuat
  lineTotalSnapshot?: number; // Snapshot subtotal item (sebelum pembulatan nota) saat order dibuat
  priceLockedAt?: string; // ISO timestamp saat harga item dikunci
  costUnitSnapshot?: number; // Snapshot HPP bahan per satuan (m2 / pcs) saat order dibuat (opsional, data lama tetap null/undefined)
  costGroupIdSnapshot?: string; // ID grup modal bahan saat order dibuat (opsional)
  costSnapshotSource?: 'group' | 'manual' | 'none'; // Sumber HPP saat snapshot diambil
  costSnapshotAt?: string; // ISO UTC timestamp saat costSnapshot direkam
  finishingCostUnitSnapshot?: number; // P2.2: Snapshot HPP modal finishing per pcs saat order dibuat (opsional)
  subconCost?: number; // P2.2: Biaya maklon / subkon total untuk baris item ini (opsional, Rp)
  subconVendor?: string; // P2.2: Nama vendor maklon / catatan singkat (opsional)
}

// Tipe data untuk order yang disimpan di halaman penjualan (sebelum diproses)
// Menyimpan semua detail untuk keperluan edit
export interface SavedOrder {
  id: string;
  customer: string;
  orderDate: string;
  orderItems: OrderItemData[];
  details: string; // Ringkasan untuk tampilan cepat
  totalPrice: number;
}

// Tipe data untuk status pembayaran di halaman piutang
export type PaymentStatus = 'Belum Lunas' | 'Lunas';

// Tipe data untuk status produksi di halaman piutang
export type ProductionStatusDisplay = 'Dalam Antrian' | 'Proses Cetak' | 'Siap Ambil' | 'Telah Dikirim' | 'Data Lama';

// Tipe data untuk setiap transaksi pembayaran
export interface Payment {
  amount: number;
  date: string;
  methodId: string;
  methodName: string;
  gateway?: string;
  externalOrderId?: string;
  externalTransactionId?: string | null;
  paymentType?: string;
  paymentStage?: string;
  gatewayFee?: number;
  netAmount?: number;
  principalAmount?: number;
  customerFeeAmount?: number;
  totalChargedAmount?: number;
  feeBorneBy?: 'merchant' | 'customer';
  selectedChannel?: string | null;
}

// Tipe data untuk setiap item di halaman piutang
export interface ReceivableItem {
    id: string;
    customer: string;
    amount: number;
    due: string;
    paymentStatus: PaymentStatus;
    productionStatus: ProductionStatusDisplay;
    payments?: Payment[];
    discount?: number;
    deliveryDate?: string;
    deliveryNote?: string;
}

export interface BulkReceivableAllocation {
    orderId: string;
    amount: number;
    legacyItem?: LegacyReceivable;
}

// Tipe data untuk setiap item di halaman pengeluaran
export interface ExpenseItem {
    id: number;
    name: string;
    category: string;
    amount: number;
    date: string;
}

// --- Inventory & Formula Types ---
export interface StockUsageRecord {
  date: string;
  amountUsed: number;
}

export interface InventoryItem {
  id: number;
  name: string;
  sku: string;
  stock: number;
  unit: string;
  type: 'Bahan Baku' | 'Barang Jadi';
  usageHistory?: StockUsageRecord[];
}

export type InventoryCategory = 'Bahan Baku' | 'ATK' | 'Kebersihan' | 'Lain-Lain';
export type InventoryCondition = 'Baik' | 'Perlu Restock' | 'Rusak / Perlu Ganti';

export interface InventoryItemMeta {
  category: InventoryCategory;
  condition?: InventoryCondition;
  notes?: string;
  updatedAt?: string;
  updatedBy?: string;
}

export interface InventoryTabCheckInfo {
  checkedAt: string;
  checkedBy: string;
}

export interface InventoryCheckStatus {
  lastCheckedAt?: string;
  lastCheckedBy?: string;
  byCategory?: Partial<Record<InventoryCategory, InventoryTabCheckInfo>>;
}

export interface StockOpnameRecord {
  id: string;
  checkedAt: string;
  checkedDate: string; // YYYY-MM-DD
  inventoryId: number;
  itemName: string;
  sku: string;
  category: InventoryCategory;
  unit: string;
  systemStock: number;
  physicalStock: number;
  diff: number; // physicalStock - systemStock
  condition: InventoryCondition;
  previousCondition?: InventoryCondition;
  stockAdjusted: boolean;
  checkedBy: string;
  notes?: string;
}

export interface StockOpnameSubmission {
  entries: Array<{
    inventoryId: number;
    physicalStock: number;
    condition: InventoryCondition;
    notes?: string;
  }>;
  applyStockAdjustment: boolean;
  checkedAt?: string;
  checkedBy?: string;
}

export type ActivityLogCategory = 'order' | 'payment' | 'product' | 'inventory' | 'system';

export interface ActivityLogItem {
  id: string;
  tenant_id?: string;
  branch_id?: string;
  branch_name?: string | null;
  actor_user_id?: string;
  actor_name: string;
  actor_role: string;
  category: ActivityLogCategory;
  action: string;
  entity_type: string;
  entity_id: string;
  entity_label?: string | null;
  summary: string;
  before_data?: Record<string, unknown> | null;
  after_data?: Record<string, unknown> | null;
  created_at: string;
}

export interface RecordActivityLogInput {
  category: ActivityLogCategory;
  action: string;
  entityType: string;
  entityId: string;
  entityLabel?: string;
  summary: string;
  beforeData?: Record<string, unknown> | null;
  afterData?: Record<string, unknown> | null;
}

export type ActivityLogTimeRange = '60m' | '24h' | '7d';

export interface ActivityLogQueryParams {
  page: number;
  pageSize: number;
  category?: ActivityLogCategory | 'all';
  timeRange?: ActivityLogTimeRange;
  startDate?: string; // YYYY-MM-DD (opsional kompatibilitas)
  endDate?: string;   // YYYY-MM-DD (opsional kompatibilitas)
  actorQuery?: string;
  searchQuery?: string;
  branchScope?: 'active' | 'all';
}

export interface ActivityLogQueryResult {
  rows: ActivityLogItem[];
  totalCount: number;
  hasMore: boolean;
  migrationMissing?: boolean;
  permissionDenied?: boolean;
  error?: string;
}

export interface ActivityLogBranchRetentionOverride {
  retentionDays: number;
  updatedAt?: string | null;
  updatedBy?: string | null;
}

export interface ActivityLogRetentionPolicy {
  autoDeleteEnabled: boolean;
  defaultRetentionDays: number;
  branchOverrides: Record<string, ActivityLogBranchRetentionOverride>;
  updatedAt?: string | null;
  updatedBy?: string | null;
  lastPruneAt?: string | null;
  lastPruneBy?: string | null;
  lastPruneDeletedCount?: number;
  lastAutoPruneAt?: string | null;
  lastAutoPruneDeletedCount?: number;
}

export interface ActivityLogBranchRetentionItem {
  branchId: string;
  branchName: string;
  branchCode: string;
  isDefaultBranch: boolean;
  isBranchActive: boolean;
  tenantId: string;
  tenantName: string;
  tenantPlan: string;
  tenantStatus: string;
  retentionDays: number;
  isCustomOverride: boolean;
  overrideUpdatedAt?: string | null;
  overrideUpdatedBy?: string | null;
  totalLogs: number;
  expiredLogs: number;
  oldestLogAt?: string | null;
}

export interface ActivityLogRetentionOverviewResponse {
  policy: ActivityLogRetentionPolicy;
  tableMissing: boolean;
  summary: {
    totalBranches: number;
    customBranchCount: number;
    globalTotalLogs: number;
    globalExpiredEstimate: number;
  };
  branches: ActivityLogBranchRetentionItem[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface ActivityLogPruneResponse {
  ok: boolean;
  scope: 'all' | 'branch';
  branchId?: string | null;
  deletedCount: number;
  batchesExecuted: number;
  remainingExpiredCount: number;
  hasMore: boolean;
  processedBranches: number;
  tableMissing?: boolean;
  policy: ActivityLogRetentionPolicy;
}

export interface ProductCostGroup {
  id: string;
  name: string;
  unitType: 'Per Luas' | 'Per Buah';
  costPrice: number;
  notes?: string;
  updatedAt?: string;
  updatedBy?: string;
}

export interface ProductCostMeta {
  costPrice: number;
  costGroupId?: string;
  updatedAt?: string;
  updatedBy?: string;
}

// P2.2: HPP / modal default per finishing (disimpan di app_settings key 'finishingCostMetadata', 0 perubahan kolom tabel finishings)
export interface FinishingCostMeta {
  costPrice: number;
  updatedAt?: string;
  updatedBy?: string;
}

// P2.1 + Opsi A: Log ringan Waste / Reprint / Reject & profil tarif acuan per item (disimpan di app_settings, tanpa ubah kolom tabel inti)
export type WasteGroup =
  | 'Bahan Cetak Meteran'
  | 'Bahan Cetak Lembaran'
  | 'Barang Operasional';

export interface WasteItemProfile {
  wasteGroup: WasteGroup;
  /** Tarif acuan per satuan waste (Rp/m² untuk Meteran, Rp/lembar untuk Lembaran, Rp/unit untuk Barang Operasional) */
  unitCost: number;
  /** Opsional: konversi luas (m²) atau isi per satuan beli (mis. 1 Roll = 160 m², 1 Rim = 500 lembar) */
  conversionPerPurchaseUnit?: number;
  /** Opsional: tautan cepat ke Grup Biaya Bahan (productCostGroups) */
  costGroupId?: string;
  updatedAt?: string;
  updatedBy?: string;
}

export type WasteReason =
  | 'Salah Cetak / Setting'
  | 'Bahan Rusak / Cacat'
  | 'Warna / Kualitas Kurang'
  | 'Revisi Pelanggan'
  | 'Potong / Finishing Gagal'
  | 'Lainnya';

export interface WasteRecord {
  id: string;
  date: string; // YYYY-MM-DD (cut-off 07:00 WIB / UTC)
  itemName: string;
  inventoryId?: number;
  wasteGroup?: WasteGroup;
  orderId?: string;
  qtyLabel: string;
  lengthM?: number;
  widthM?: number;
  qtyCount?: number;
  computedUnits?: number;
  appliedUnitCost?: number;
  estimatedLoss: number;
  reason: WasteReason;
  notes?: string;
  recordedBy?: string;
  createdAt: string;
}

// --- Payroll Types ---
export interface AttendanceData {
  id: number;
  salaryId: number; // Links to SalaryData to get employee and rate info
  date: string;
  shift: 'Pagi' | 'Sore';
  clockIn: string;
  clockOut: string;
  isOvertime: boolean;
  overtimeHours?: number;
  overtimeMinutes?: number;
  overtimeNotes?: string;
}

export interface Deduction {
  amount: number;
  notes: string;
}

export interface Bonus {
  amount: number;
  notes: string;
}

export interface PayrollRecord {
  id: number;
  employeeId: number;
  startDate: string;
  endDate: string;
  baseSalary: number;
  overtimePay: number;
  deductions: Deduction[];
  bonuses: Bonus[];
  totalSalary: number;
  processedAttendance: AttendanceData[];
}

export interface PayrollExpenseLink {
  expenseId: number;
  paidAt: string;
  paidDate: string;
  fundingSource: ExpenseFundingSource;
  fundingAccountId?: string;
  fundingAccountName?: string;
  amount: number;
  paidBy?: string;
  batchMode?: 'combined' | 'per_employee';
}

// --- User Management Types ---
export type UserLevel = 'Kasir' | 'Office' | 'Produksi' | 'Admin';

// This maps to the `profiles` table in Supabase
export interface Profile {
  id: string; // This is a UUID from auth.users
  name: string;
  level: UserLevel;
  position?: string;
  email?: string;
  tenantId?: string;
  branchId?: string | null;
}

export type MenuPermissions = Record<UserLevel, string[]>;

// --- Legacy Data Import Types ---

// New types for monthly legacy data
export interface LegacyMonthlyIncome {
  id: number;
  month_date: string;
  amount: number;
  description?: string;
}

export interface LegacyMonthlyExpense {
  id: number;
  month_date: string;
  amount: number;
  description?: string;
}

// Updated type for per-nota legacy receivables
export interface LegacyReceivable {
  id: number;
  nota_id: string;
  customer: string;
  order_date: string;
  description: string;
  length: number | null;
  width: number | null;
  qty: number;
  amount: number;
}


// --- Assets and Debts ---
export interface AssetItem {
  id: number;
  name: string;
  value: number;
}

export interface DebtItem {
  id: number;
  name: string;
  value: number;
}

// --- Settings Types ---
export interface NotificationSettings {
  lowStockAlert: boolean;
  lowStockThreshold: number;
  receivableDueSoonAlert: boolean;
  receivableDueSoonDays: number;
  receivableOverdueAlert: boolean;
  newOrderInQueueAlert: boolean;
  defaultDueDateDays: number;
}

export interface ReceiptFooterConfig {
  title?: string;
  subtitle?: string;
  enabled?: boolean;
}

export interface StoreInfo {
  name: string;
  shortTitle?: string;
  slogan?: string;
  logoUrl?: string;
  address: string;
  phone: string;
  email: string;
  openHours?: string;
  receiptFooter?: ReceiptFooterConfig;
}

export interface ThemeSettings {
  primaryHex: string;
  presetId?: string;
}

export interface PlatformBrandingVisibility {
  showPlatformName: boolean;
  showSupportContact: boolean;
  showPlatformSlogan: boolean;
  showPlatformLogo: boolean;
}

export interface PlatformBranding {
  platformName: string;
  platformSlogan: string;
  platformLogoUrl?: string;
  loginLogoUrl?: string;
  loginLogoStoragePath?: string;
  loginTopbar?: import('./shared/platformBrandingConfig').LoginTopbarConfig;
  pageTitle?: string;
  appName?: string;
  shortName?: string;
  assets?: import('./shared/platformBrandingConfig').PlatformBrandingAssets;
  domains?: import('./shared/platformDomainConfig').PlatformDomainConfig;
  supportContact?: string;
  visibility?: PlatformBrandingVisibility;
  loginBackground?: import('./shared/loginBackgroundConfig').LoginBackgroundConfig;
  receiptFooter?: ReceiptFooterConfig;
}

export type TenantMenuOverrides = Partial<Record<MenuKey, boolean>>;

export interface TenantInfo {
  id: string;
  name: string;
  publicSlug?: string | null;
  ownerUserId?: string | null;
  plan: string;
  status: string;
  trialEndsAt?: string | null;
  currentPeriodEnd?: string | null;
  pastDueSince?: string | null;
  gracePeriodEndsAt?: string | null;
  maxUsers?: number | null;
  maxBranches?: number | null;
  autoRenew?: boolean;
  cancelledAt?: string | null;
  cancelAtPeriodEnd?: boolean;
  menuOverrides?: TenantMenuOverrides;
  createdAt?: string | null;
}

export type DeveloperRole = 'super_admin' | 'support_admin';
export type TenantRetentionStatus = 'none' | 'keep_archived' | 'storage_purged';

export interface DeveloperPermissions {
  isOwnerSuperAdmin: boolean;
  canManageTeam: boolean;
  canManagePlansAndAccounts: boolean;
  canManageBranding: boolean;
  canRunShadowMode: boolean;
  canManageTenants: boolean;
  canAuditMemberData: boolean;
  canVerifyPayments: boolean;
  canCreateTrial: boolean;
  canExtendTrial: boolean;
  canReadAuditLogs: boolean;
}

export interface DeveloperTeamMemberItem {
  id: string;
  userId?: string | null;
  email: string;
  fullName: string;
  role: DeveloperRole;
  canCreateTrial: boolean;
  canExtendTrial: boolean;
  isActive: boolean;
  notes?: string | null;
  createdByEmail?: string | null;
  lastLoginAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MemberAuditItem {
  tenantId: string;
  tenantName: string;
  ownerName?: string | null;
  ownerEmail?: string | null;
  plan: string;
  status: string;
  createdAt?: string | null;
  trialEndsAt?: string | null;
  currentPeriodEnd?: string | null;
  gracePeriodEndsAt?: string | null;
  expiredAt?: string | null;
  graceEndsAt?: string | null;
  daysPastGrace: number;
  eligible: boolean;
  eligibilityCode: string;
  eligibilityReason: string;
  dataRetentionStatus: TenantRetentionStatus;
  dataRetentionNote?: string | null;
  dataRetentionUpdatedAt?: string | null;
  dataRetentionUpdatedBy?: string | null;
  storagePurgedAt?: string | null;
  storagePurgedBy?: string | null;
  userCount: number;
  branchCount: number;
  orderCount: number;
  storageFileCount: number;
  storageBytes: number;
  storageScanned?: boolean;
  hasLogoReference: boolean;
  invoiceProofCount: number;
}

export interface SuperAdminTenantItem extends TenantInfo {
  ownerUserId?: string | null;
  ownerEmail?: string | null;
  ownerName?: string | null;
  userCount: number;
  branchCount?: number;
  orderCount: number;
  dataRetentionStatus?: TenantRetentionStatus;
  dataRetentionNote?: string | null;
  storagePurgedAt?: string | null;
  storagePurgedBy?: string | null;
}

export interface SuperAdminStats {
  totalTenants: number;
  activeTenants: number;
  trialTenants: number;
  pastDueTenants: number;
  suspendedTenants: number;
  totalUsers: number;
  totalOrders: number;
}

export type BillingProviderType = 'manual_transfer' | 'simulation' | 'midtrans';
export type BillingCycle = 'monthly' | 'yearly';

export interface SubscriptionPlanItem {
  code: string;
  name: string;
  description: string;
  priceMonthly: number;
  priceYearly: number;
  yearlyEnabled: boolean;
  currency: string;
  maxBranches: number;
  maxUsersPerBranch: number;
  enforceOnePerRole: boolean;
  features: Record<string, boolean>;
  isPurchasable: boolean;
  isActive: boolean;
  sortOrder: number;
}

export interface BranchItem {
  id: string;
  tenantId: string;
  name: string;
  code: string;
  address: string;
  phone: string;
  isDefault: boolean;
  isActive: boolean;
  createdAt: string;
  userCount?: number;
}

export interface BillingBankAccount {
  id: string;
  bankName: string;
  accountNumber: string;
  accountHolder: string;
  notes?: string;
  isActive: boolean;
}

export interface BillingAccountsConfig {
  accounts: BillingBankAccount[];
  qrisImageUrl?: string;
  instructions: string;
}

export interface BillingEnforcementConfig {
  mode: 'shadow' | 'enforce';
  trialDays: number;
  gracePeriodDays: number;
  activeProvider: BillingProviderType;
}

export interface SubscriptionInvoiceItem {
  id: string;
  invoiceNumber: string;
  tenantId: string;
  tenantName?: string | null;
  ownerEmail?: string | null;
  planCode: string;
  billingCycle: BillingCycle;
  amount: number;
  currency: string;
  status: 'pending' | 'waiting_verification' | 'paid' | 'rejected' | 'expired' | 'cancelled';
  provider: BillingProviderType;
  paymentChannel?: 'bank_transfer' | 'qris';
  metadata?: Record<string, unknown> | null;
  paymentProofPath?: string | null;
  paymentProofSignedUrl?: string | null;
  paymentNote?: string | null;
  rejectionReason?: string | null;
  submittedAt?: string | null;
  verifiedByEmail?: string | null;
  periodStart?: string | null;
  periodEnd?: string | null;
  dueAt: string;
  paidAt?: string | null;
  createdAt: string;
}

export interface PaymentTransactionItem {
  id: string;
  invoiceId: string;
  tenantId: string;
  provider: BillingProviderType;
  externalOrderId: string;
  externalTransactionId?: string | null;
  idempotencyKey: string;
  amount: number;
  currency: string;
  paymentType?: string | null;
  status: 'initiated' | 'pending' | 'settled' | 'failed' | 'expired' | 'cancelled' | 'refunded';
  snapToken?: string | null;
  redirectUrl?: string | null;
  verifiedAt?: string | null;
  createdAt: string;
}

export interface SubscriptionHistoryItem {
  id: number;
  tenantId: string;
  eventType: string;
  fromPlan?: string | null;
  toPlan?: string | null;
  fromStatus?: string | null;
  toStatus?: string | null;
  invoiceId?: string | null;
  actorEmail?: string | null;
  notes?: string | null;
  createdAt: string;
}

export interface SubscriptionShadowLogItem {
  id: number;
  tenantId: string;
  tenantName?: string | null;
  currentStatus: string;
  candidateStatus: string;
  reason: string;
  evaluatedAt: string;
}

export interface AdminAuditLogItem {
  id: number;
  actorEmail: string;
  actorRole?: string | null;
  action: string;
  targetType: string;
  targetId: string;
  beforeData?: Record<string, unknown> | null;
  afterData?: Record<string, unknown> | null;
  reason?: string | null;
  createdAt: string;
}

export interface PaymentMethod {
  id: string;
  name: string;
  type: 'Tunai' | 'Transfer Bank' | 'QRIS' | 'E-Wallet';
  details: string;
}

// --- Notification Types ---
// Defines the structure for a notification item, used for display in the header.
export interface NotificationItem {
  id: string;
  icon: React.ReactNode;
  text: string;
  time: string; // ISO String for consistent time calculation
  type: 'warning' | 'info';
  onNavigate?: () => void;
}

// --- Tahap 2: Pembelian / Barang Masuk, Cicilan & Pemisahan Pengeluaran ---
export type ExpenseFundingSource = 'Kas Laci' | 'Transfer Bank' | 'Kas Dipegang Owner';
export type InstallmentFundingSource = 'Kas Laci' | 'Transfer Bank' | 'Kas Dipegang Owner' | 'Dana Owner' | 'Sistem Lama (Sudah Tercatat)';
export type PrivateFundingSource = 'Kas Laci' | 'Transfer Bank' | 'Kas Dipegang Owner' | 'Uang Pribadi Owner';

export interface ExpenseMetadata {
  fundingSource: ExpenseFundingSource;
  fundingAccountId?: string;
  fundingAccountName?: string;
  purchaseId?: string;
  ownerTxId?: string;
  notes?: string;
  createdBy?: string;
}

export interface PurchaseItem {
  inventoryId: number;
  itemName: string;
  sku: string;
  unit: string;
  qty: number;
  unitPrice: number;
  subtotal: number;
}

export interface PurchaseRecord {
  id: string;
  invoiceNumber: string;
  date: string;
  supplierId: number;
  supplierName: string;
  items: PurchaseItem[];
  totalAmount: number;
  paymentType: 'Lunas' | 'Kredit';
  fundingSource?: ExpenseFundingSource;
  fundingAccountId?: string;
  fundingAccountName?: string;
  dpAmount?: number;
  dueDate?: string;
  expenseId?: number;
  supplierBillId?: string;
  notes?: string;
  createdBy?: string;
  createdAt: string;
}

export interface BillPayment {
  id: string;
  date: string;
  amount: number;
  fundingSource: InstallmentFundingSource;
  fundingAccountId?: string;
  fundingAccountName?: string;
  notes?: string;
  paidBy?: string;
}

export interface SupplierBill {
  id: string;
  purchaseId?: string;
  invoiceNumber: string;
  supplierId: number;
  supplierName: string;
  description: string;
  date: string;
  dueDate: string;
  totalAmount: number;
  payments: BillPayment[];
  status: 'Belum Lunas' | 'Lunas';
  notes?: string;
}

export interface BankInstallmentPayment {
  id: string;
  date: string;
  totalPaid: number;
  principalPaid: number;
  interestPaid: number;
  fundingSource: InstallmentFundingSource;
  fundingAccountId?: string;
  fundingAccountName?: string;
  installmentPeriod?: string; // Format YYYY-MM, e.g. "2026-10"
  installmentNumber?: number; // Angsuran ke-N
  notes?: string;
  paidBy?: string;
}

export type BankInstallmentType = 'flat' | 'flexible';

export interface BankInstallment {
  id: string;
  debtId?: number;
  name: string;
  installmentType?: BankInstallmentType; // Default 'flexible' untuk data lama
  creditLimit: number; // Pokok pinjaman awal
  remainingPrincipal: number; // Sisa pokok di neraca (tanpa bunga masa depan)
  tenorMonths?: number; // Total tenor dalam bulan
  startDate?: string; // Tanggal mulai angsuran / jatuh tempo pertama (YYYY-MM-DD)
  monthlyInstallment?: number; // Nominal angsuran tetap per bulan (khusus mode 'flat')
  priorPaidCount?: number; // Jumlah angsuran yang sudah terbayar sebelum input aplikasi
  dueDayOfMonth?: number; // Tanggal jatuh tempo tiap bulan (1-31)
  nextDueDate?: string;
  notes?: string;
  payments: BankInstallmentPayment[];
  status: 'Aktif' | 'Lunas';
}

export interface PrivateExpenseItem {
  id: string;
  name: string;
  category: string;
  amount: number;
  date: string;
  fundingSource: PrivateFundingSource;
  fundingAccountId?: string;
  fundingAccountName?: string;
  guestOrEvent?: string;
  needsReimburse?: boolean;
  reimbursed?: boolean;
  notes?: string;
  createdBy?: string;
}

// --- Tahap 1: Kas Laci Akumulatif, Tombol Setor & Log History ---
export interface CashDrawerState {
  periodStartDate: string;
  periodStartAt: string;
  openingCash: number;
  settledCashInOnStartDate: number;
  settledCashOutOnStartDate: number;
  settledCashTransferInOnStartDate?: number;
  settledCashTransferOutOnStartDate?: number;
}

export interface CashDrawerLog {
  id: string;
  type: 'Setor' | 'Penyesuaian Kas Awal';
  timestamp: string;
  periodStartDate: string;
  periodEndDate: string;
  openingCash: number;
  cashInTotal: number;
  cashOutTotal: number;
  nonCashTotal: number;
  expectedCash: number;
  physicalCash?: number;
  discrepancy?: number;
  depositAmount: number;
  remainingCash: number;
  recipient?: string;
  depositMode?: 'owner_hold' | 'bank_account' | 'owner_prive';
  depositToAccountId?: string;
  depositToAccountName?: string;
  operator?: string;
  notes?: string;
  breakdownByMethod?: Record<string, number>;
  previousState?: CashDrawerState;
}

// --- Mutasi Antar Akun & Rekonsiliasi Saldo Sistem vs Real ---
export type CashTransferType = 'Pindah Akun' | 'Suntik Modal' | 'Tarik Owner';

export interface CashTransferRecord {
  id: string;
  date: string;
  timestamp: string;
  transferType: CashTransferType;
  fromAccountId?: string;
  fromAccountName?: string;
  toAccountId?: string;
  toAccountName?: string;
  amount: number;
  adminFee?: number;
  netAmount: number;
  notes?: string;
  createdBy?: string;
}

export interface AccountBalanceMeta {
  openingBalance: number;
  openingDate: string;
  settledNetOnOpeningDate?: number;
  lastRealBalance?: number;
  lastRealCheckedAt?: string;
  lastRealCheckedBy?: string;
  notes?: string;
}

// --- Component Props ---
export interface ServerCashBalancesPayload {
  asOfDate: string;
  openingCash: number;
  cashDrawerPeriodStartDate: string;
  cashDrawerBalance: number;
  ownerHoldBalance: number;
  nonCashAccounts: Array<{
    id: string;
    name: string;
    type: string;
    balance: number;
  }>;
  totalBankBalance: number;
  totalStoreLiquidCash: number;
  unallocatedBankOutflowsGlobal?: number;
}

export interface CashFlowProps {
  allOrders?: SavedOrder[];
  unprocessedOrders?: SavedOrder[];
  receivables: ReceivableItem[];
  expenses: ExpenseItem[];
  expenseMetadata: Record<number, ExpenseMetadata>;
  supplierBills: SupplierBill[];
  bankInstallments: BankInstallment[];
  privateExpenses: PrivateExpenseItem[];
  paymentMethods: PaymentMethod[];
  cashDrawerState: CashDrawerState;
  cashDrawerLogs: CashDrawerLog[];
  cashTransfers: CashTransferRecord[];
  accountBalancesMeta: Record<string, AccountBalanceMeta>;
  legacyMonthlyIncomes: LegacyMonthlyIncome[];
  legacyMonthlyExpenses: LegacyMonthlyExpense[];
  storeInfo?: StoreInfo;
  serverCashBalances?: ServerCashBalancesPayload | null;
  ownerMonthlyClosings?: OwnerMonthlyClosing[];
  userLevel?: UserLevel;
  isTenantOwner?: boolean;
  onAddCashTransfer: (payload: Omit<CashTransferRecord, 'id' | 'timestamp' | 'createdBy'>) => Promise<boolean | void>;
  onUpdateCashTransfer?: (
    id: string,
    payload: Omit<CashTransferRecord, 'id' | 'timestamp' | 'createdBy'>,
    auditMeta?: { reason?: string; warningAcknowledged?: string[] }
  ) => Promise<boolean | void>;
  onDeleteCashTransfer: (id: string) => Promise<void>;
  onSaveAccountBalanceMeta: (methodId: string, meta: AccountBalanceMeta) => Promise<void>;
  isDemoMode?: boolean;
  isFullHistoryLoaded?: boolean;
  loadedCutoffYmd?: string;
  loadedHistoryRanges?: Array<{ startDate: string; endDate: string }>;
  onLoadHistoryPeriod?: (params: {
    startDate: string;
    endDate: string;
    includeOrders?: boolean;
    includeReceivables?: boolean;
    includeExpenses?: boolean;
    includeExpenseMeta?: boolean;
  }) => Promise<{ loadedCount: number; addedCount: number; fromCache: boolean; message: string }>;
  onLoadFullHistory?: () => Promise<{ loadedCount: number; addedCount: number; fromCache: boolean; message: string }>;
}

// --- Keuangan Owner (Paket 1+) ---
export type OwnerAllocationBucket = 'reserve' | 'equipment' | 'bonus' | 'buffer';

export interface OwnerAllocationPercents {
  reserve: number;
  equipment: number;
  bonus: number;
  buffer: number;
}

export interface OwnerFinanceConfig {
  ownerName: string;
  monthlySalary: number;
  salaryPayDay: number;
  allocationPercents: OwnerAllocationPercents;
  lossCarryForwardMode: 'carry_forward' | 'absorb_reserve';
  startPeriod?: string;
  // P1.3: Valuasi estimasi stok gudang opsional (opt-in)
  includeInventoryInBalanceSheet?: boolean;
  inventoryYieldFactorPct?: number;
  inventoryManualUnitCosts?: Record<number, number>;
  // P1.4: Parameter penyisihan manajerial fleksibel (default 0 / nonaktif)
  monthlyMachineDepreciation?: number;
  monthlyPrintheadReserve?: number;
}

export type OwnerTransactionType =
  | 'salary_paid'
  | 'salary_accrual'
  | 'bonus_payout'
  | 'prive'
  | 'reserve_usage';

export interface OwnerTransaction {
  id: string;
  type: OwnerTransactionType;
  bucket?: OwnerAllocationBucket;
  month: string;
  date: string;
  amount: number;
  fundingSource?: ExpenseFundingSource;
  fundingAccountId?: string;
  fundingAccountName?: string;
  linkedExpenseId?: number;
  linkedTransferId?: string;
  notes?: string;
  createdBy?: string;
  createdAt: string;
}

export interface OwnerMonthlyClosing {
  id: string;
  month: string; // YYYY-MM
  closedAt: string;
  closedBy?: string;
  accrualSales: number;
  totalAccrualCosts: number;
  rawProfit: number;
  priorLossApplied: number;
  distributableProfit: number;
  lossHandledMode: 'none' | 'carry_forward' | 'absorb_reserve';
  absorbedFromReserve: number;
  percents: OwnerAllocationPercents;
  allocations: {
    reserve: number;
    equipment: number;
    bonus: number;
    buffer: number;
  };
  cashNetInMonth: number;
  notes?: string;
}

export interface OwnerFinanceProps {
  config: OwnerFinanceConfig;
  transactions: OwnerTransaction[];
  monthlyClosings: OwnerMonthlyClosing[];
  allOrders: SavedOrder[];
  receivables: ReceivableItem[];
  expenses: ExpenseItem[];
  expenseMetadata: Record<number, ExpenseMetadata>;
  purchases: PurchaseRecord[];
  supplierBills: SupplierBill[];
  bankInstallments: BankInstallment[];
  privateExpenses: PrivateExpenseItem[];
  paymentMethods: PaymentMethod[];
  cashDrawerState: CashDrawerState;
  cashDrawerLogs: CashDrawerLog[];
  cashTransfers: CashTransferRecord[];
  accountBalancesMeta: Record<string, AccountBalanceMeta>;
  payrollRecords: PayrollRecord[];
  assets: AssetItem[];
  debts: DebtItem[];
  suppliers: SupplierData[];
  legacyReceivables: LegacyReceivable[];
  products?: ProductData[];
  categories?: CategoryData[];
  finishings?: FinishingData[];
  customers?: CustomerData[];
  productCostMetadata?: Record<number, ProductCostMeta>;
  productCostGroups?: ProductCostGroup[];
  finishingCostMetadata?: Record<number, FinishingCostMeta>;
  wasteRecords?: WasteRecord[];
  legacyMonthlyIncomes?: LegacyMonthlyIncome[];
  legacyMonthlyExpenses?: LegacyMonthlyExpense[];
  unprocessedOrders?: SavedOrder[];
  inventory?: InventoryItem[];
  menuPermissions: string[];
  storeInfo?: StoreInfo;
  onSaveConfig: (nextConfig: OwnerFinanceConfig) => Promise<void>;
  onPaySalary: (payload: {
    month: string;
    date: string;
    amount: number;
    fundingSource: ExpenseFundingSource;
    fundingAccountId?: string;
    fundingAccountName?: string;
    notes?: string;
  }) => Promise<boolean>;
  onAccrueSalary: (payload: {
    month: string;
    date: string;
    amount: number;
    notes?: string;
  }) => Promise<boolean>;
  onCloseMonth: (closing: Omit<OwnerMonthlyClosing, 'id' | 'closedAt' | 'closedBy'>) => Promise<boolean>;
  onDeleteMonthlyClosing: (closingId: string) => Promise<void>;
  onPayoutBonus: (payload: {
    month: string;
    date: string;
    amount: number;
    fundingSource: ExpenseFundingSource;
    fundingAccountId?: string;
    fundingAccountName?: string;
    notes?: string;
  }) => Promise<boolean>;
  onWithdrawPrive: (payload: {
    month: string;
    date: string;
    amount: number;
    fundingSource: ExpenseFundingSource;
    fundingAccountId?: string;
    fundingAccountName?: string;
    notes?: string;
  }) => Promise<boolean>;
  onUseAllocationBucket: (payload: {
    bucket: Exclude<OwnerAllocationBucket, 'bonus'>;
    month: string;
    date: string;
    amount: number;
    recordOperationalExpense: boolean;
    isCapexAssetPurchase?: boolean;
    expenseCategory?: string;
    expenseName?: string;
    fundingSource?: ExpenseFundingSource;
    fundingAccountId?: string;
    fundingAccountName?: string;
    notes?: string;
    addFixedAsset?: {
      name: string;
      value: number;
    };
  }) => Promise<boolean>;
  onDeleteTransaction: (txId: string) => Promise<void>;
  onUpdateTransaction?: (
    txId: string,
    payload: {
      date: string;
      fundingSource?: ExpenseFundingSource;
      fundingAccountId?: string;
      fundingAccountName?: string;
      notes?: string;
    },
    auditMeta?: { reason?: string; warningAcknowledged?: string[] }
  ) => Promise<boolean>;
  onAddCashTransfer: (payload: Omit<CashTransferRecord, 'id' | 'timestamp' | 'createdBy'>) => Promise<boolean | void>;
  userLevel?: UserLevel;
  isTenantOwner?: boolean;
  activeBranchId?: string | null;
  activeBranchName?: string;
  getAccessToken?: () => Promise<string | null>;
  serverCashBalances?: ServerCashBalancesPayload | null;
  serverMonthlySummary?: OwnerServerMonthlySummaryPayload | null;
  isLoadingServerMonthlySummary?: boolean;
  onRefreshServerMonthlySummary?: () => void;
  isDemoMode?: boolean;
  isFullHistoryLoaded?: boolean;
  loadedCutoffYmd?: string;
  onLoadHistoryPeriod?: (params: {
    startDate: string;
    endDate: string;
    includeOrders?: boolean;
    includeReceivables?: boolean;
    includeExpenses?: boolean;
    includeExpenseMeta?: boolean;
  }) => Promise<{ loadedCount: number; addedCount: number; fromCache: boolean; message: string }>;
  onLoadFullHistory?: () => Promise<{ loadedCount: number; addedCount: number; fromCache: boolean; message: string }>;
  onNavigateMenu?: (menu: MenuKey) => void;
  onAddAsset: (data: Omit<AssetItem, 'id'>) => Promise<void> | void;
  onUpdateAsset: (data: AssetItem) => Promise<void> | void;
  onDeleteAsset: (id: number) => Promise<void> | void;
  onAddDebt: (data: Omit<DebtItem, 'id'>) => Promise<void> | void;
  onUpdateDebt: (data: DebtItem) => Promise<void> | void;
  onDeleteDebt: (id: number) => Promise<void> | void;
}

export interface OwnerServerMonthlySummaryRow {
  month: string; // YYYY-MM
  systemRevenue: number;
  legacyRevenue: number;
  orderCount: number;
  cashOrderPayments: number;
  cashOrderRefunds?: number;
  gatewayFee?: number;
  lunasMaterialPurchases: number;
  creditSupplierInvoices: number;
  otherOperationalExpenses: number;
  ownerSalaryExpenses: number;
  ownerSalaryUnlinkedExpenses?: number;
  ownerSalaryPaidForMonth?: number;
  ownerSalaryAccruedForMonth?: number;
  ownerSalaryRecognized?: number;
  legacyExpense: number;
  bankInterest: number;
  bankPrincipal: number;
  bankCashOut?: number;
  supplierPayments: number;
  privateStoreExpenses: number;
  refundExpense: number;
  capexAssetPurchases?: number;
  ownerTarik: number;
  setorPrive?: number;
  transferAdminFee?: number;
  suntikModal: number;
}

export interface OwnerServerMonthlySummaryCumulative {
  totalSalesAll: number;
  totalLegacyIncomeAll: number;
  totalExpensesAll: number;
  totalLegacyExpenseAll: number;
  totalSuntikModalAll: number;
  totalOwnerTarikAll: number;
  totalSetorPriveAll: number;
  totalSupplierPaidAll: number;
  totalBankPaidAll: number;
  totalPrivateStoreAll: number;
  totalGatewayFeeAll?: number;
}

export interface OwnerServerMonthlySummaryPayload {
  ok: boolean;
  todayYmd: string;
  monthsBack: number;
  months: OwnerServerMonthlySummaryRow[];
  cumulative: OwnerServerMonthlySummaryCumulative;
  computedAt?: string;
}

export interface ReportsProps {
  allOrders: SavedOrder[];
  expenses: ExpenseItem[];
  supplierBills: SupplierBill[];
  bankInstallments: BankInstallment[];
  privateExpenses: PrivateExpenseItem[];
  cashDrawerLogs: CashDrawerLog[];
  cashTransfers: CashTransferRecord[];
  receivables: ReceivableItem[];
  products: ProductData[];
  customers: CustomerData[];
  suppliers: SupplierData[];
  paymentMethods: PaymentMethod[];
  inventory: InventoryItem[];
  categories: CategoryData[];
  finishings: FinishingData[];
  menuPermissions: string[];
  legacyMonthlyIncomes: LegacyMonthlyIncome[];
  legacyMonthlyExpenses: LegacyMonthlyExpense[];
  legacyReceivables: LegacyReceivable[];
  assets: AssetItem[];
  debts: DebtItem[];
  notificationSettings: NotificationSettings;
  storeInfo?: StoreInfo;
  expenseMetadata?: Record<number, ExpenseMetadata>;
  purchases?: PurchaseRecord[];
  inventoryMetadata?: Record<number, InventoryItemMeta>;
  inventoryCheckStatus?: InventoryCheckStatus;
  productCostMetadata?: Record<number, ProductCostMeta>;
  productCostGroups?: ProductCostGroup[];
  finishingCostMetadata?: Record<number, FinishingCostMeta>;
  unprocessedOrders?: SavedOrder[];
  cashDrawerState?: CashDrawerState;
  accountBalancesMeta?: Record<string, AccountBalanceMeta>;
  ownerFinanceConfig?: OwnerFinanceConfig;
  ownerTransactions?: OwnerTransaction[];
  ownerMonthlyClosings?: OwnerMonthlyClosing[];
  onAddLegacyMonthlyIncome: (data: Omit<LegacyMonthlyIncome, 'id'>) => void;
  onUpdateLegacyMonthlyIncome: (data: LegacyMonthlyIncome) => void;
  onDeleteLegacyMonthlyIncome: (id: number) => void;
  onAddLegacyMonthlyExpense: (data: Omit<LegacyMonthlyExpense, 'id'>) => void;
  onUpdateLegacyMonthlyExpense: (data: LegacyMonthlyExpense) => void;
  onDeleteLegacyMonthlyExpense: (id: number) => void;
  onAddLegacyReceivable: (data: Omit<LegacyReceivable, 'id'>) => void;
  onUpdateLegacyReceivable: (data: LegacyReceivable) => void;
  onDeleteLegacyReceivable: (id: number) => void;
  isDemoMode?: boolean;
  plan?: string | null;
  menuOverrides?: TenantMenuOverrides;
  isFullHistoryLoaded?: boolean;
  loadedCutoffYmd?: string;
  loadedHistoryRanges?: Array<{ startDate: string; endDate: string }>;
  onLoadHistoryPeriod?: (params: {
    startDate: string;
    endDate: string;
    includeOrders?: boolean;
    includeReceivables?: boolean;
    includeExpenses?: boolean;
    includeExpenseMeta?: boolean;
  }) => Promise<{ loadedCount: number; addedCount: number; fromCache: boolean; message: string }>;
  onLoadFullHistory?: () => Promise<{ loadedCount: number; addedCount: number; fromCache: boolean; message: string }>;
  serverCashBalances?: ServerCashBalancesPayload | null;
}

// --- Print Layout Template Generator Types ---
export type LayoutUnit = 'mm' | 'cm' | 'm';
export type MediaMode = 'sheet' | 'roll';
export type NestingAlgorithm = 'bestFit' | 'guillotineRow';
export type ObjectShape = 'rectangle' | 'circle' | 'ellipse';
export type EfficiencySelectionMode = 'all' | 'smart';

export interface FinishingSpaceRule {
  finishingName: string;
  extraWidthMm: number;
  extraHeightMm: number;
  note?: string;
}

export interface LayoutObjectSpec {
  id: string;
  label: string;
  shape: ObjectShape;
  baseWidthMm: number;
  baseHeightMm: number;
  extraWidthMm: number;
  extraHeightMm: number;
  widthMm: number;
  heightMm: number;
  finishingName?: string;
  qty: number;
  allowRotate: boolean;
  color: string;
  sourceOrderId?: string;
  sourceCustomer?: string;
  materialName?: string;
}

export interface PlacedLayoutItem {
  instanceId: string;
  specId: string;
  copyIndex: number;
  label: string;
  shape: ObjectShape;
  x: number;
  y: number;
  width: number;
  height: number;
  rotated: boolean;
  color: string;
  baseWidthMm?: number;
  baseHeightMm?: number;
  finishingName?: string;
  sourceOrderId?: string;
  sourceCustomer?: string;
}

export interface LayoutPage {
  pageNumber: number;
  widthMm: number;
  heightMm: number;
  items: PlacedLayoutItem[];
}

export interface DeferredObjectItem {
  specId: string;
  label: string;
  shape: ObjectShape;
  widthMm: number;
  heightMm: number;
  qty: number;
  reason: string;
}

// --- Linked Devices / Persistent Session Management Types ---
export type DevicePlatformType = 'android_twa' | 'pwa_standalone' | 'web_browser';

export type DeviceRevokeReason =
  | 'user_logout'
  | 'remote_revoke'
  | 'revoke_others'
  | 'password_changed'
  | 'replaced_by_relogin'
  | 'expired';

export interface LinkedDeviceSession {
  id: string;
  tenantId: string;
  branchId: string | null;
  branchName?: string | null;
  userId: string;
  userLevel: string;
  clientDeviceId: string;
  deviceLabel: string | null;
  platformType: DevicePlatformType;
  appPackage: string | null;
  browserName: string | null;
  osName: string | null;
  rememberDevice: boolean;
  isActive: boolean;
  isCurrent: boolean;
  lastActiveAt: string;
  expiresAt: string;
  revokedAt: string | null;
  revokeReason: DeviceRevokeReason | null;
  createdAt: string;
}