import React, { useState, useMemo, useEffect } from 'react';
import {
  type SupplierData,
  type SupplierBill,
  type ExpenseMetadata,
  type InventoryItem,
  type InventoryCategory,
  type InventoryItemMeta,
  type PurchaseRecord,
  type PurchaseItem,
  type ExpenseFundingSource,
  type PaymentMethod,
  type CashDrawerState,
  type CashDrawerLog,
  type AccountBalanceMeta,
  type OwnerMonthlyClosing,
  type UserLevel,
} from '../types';
import { MagnifyingGlassIcon, PlusCircleIcon, TrashIcon, EyeIcon, TruckIcon, PencilIcon, ExclamationTriangleIcon } from './Icons';
import Pagination from './Pagination';
import {
  getMonthRangeYmd,
  isDateRangeCovered,
  type DateRangeWindow,
  type PeriodLoadSummary,
} from '../src/utils/supabaseRangeQuery';
import {
  validateCashOutAvailability,
  getAvailableBalanceForSource,
  checkBackdateAgainstOpening,
  formatInsufficientCashMessage,
  OWNER_HOLD_ACCOUNT_ID,
  OWNER_HOLD_ACCOUNT_NAME,
  type StoreCashSnapshot,
} from './cashFlowUtils';
import {
  detectFinancialPeriodWarnings,
  resolveEffectivePreviousOutflow,
  type FinancialAuditMeta,
} from './financialPeriodGuard';

const ITEMS_PER_PAGE = 15;

const formatCurrency = (value: number) =>
  new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(value);

const getLocalToday = () => {
  return new Date().toISOString().substring(0, 10);
};

interface PurchasesProps {
  purchases: PurchaseRecord[];
  suppliers: SupplierData[];
  supplierBills?: SupplierBill[];
  expenseMetadata?: Record<number, ExpenseMetadata>;
  inventory: InventoryItem[];
  inventoryMetadata?: Record<number, InventoryItemMeta>;
  paymentMethods?: PaymentMethod[];
  storeCashSnapshot?: StoreCashSnapshot;
  cashDrawerState?: CashDrawerState;
  cashDrawerLogs?: CashDrawerLog[];
  accountBalancesMeta?: Record<string, AccountBalanceMeta>;
  ownerMonthlyClosings?: OwnerMonthlyClosing[];
  currentUserName?: string;
  userLevel?: UserLevel;
  isTenantOwner?: boolean;
  onAddPurchase: (payload: {
    invoiceNumber: string;
    date: string;
    supplierId: number;
    supplierName: string;
    items: PurchaseItem[];
    totalAmount: number;
    paymentType: 'Lunas' | 'Kredit';
    fundingSource: ExpenseFundingSource;
    fundingAccountId?: string;
    fundingAccountName?: string;
    dpAmount: number;
    dueDate: string;
    notes: string;
  }) => Promise<boolean>;
  onUpdatePurchasePayment?: (
    purchaseId: string,
    payload: {
      date: string;
      fundingSource: ExpenseFundingSource;
      fundingAccountId?: string;
      fundingAccountName?: string;
      notes?: string;
    },
    auditMeta?: FinancialAuditMeta
  ) => Promise<boolean>;
  onDeletePurchase: (purchase: PurchaseRecord) => Promise<void>;
  onAddInventoryItem: (newItem: Omit<InventoryItem, 'id'>, meta?: Partial<InventoryItemMeta>) => Promise<void>;
  isDemoMode?: boolean;
  isFullPurchasesLoaded?: boolean;
  loadedCutoffYmd?: string;
  loadedPurchaseRanges?: DateRangeWindow[];
  onLoadPurchasesPeriod?: (params: {
    month?: string;
    startDate?: string;
    endDate?: string;
    query?: string;
    loadAll?: boolean;
  }) => Promise<PeriodLoadSummary>;
}

const QuickInventoryModal: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  onSave: (newItem: Omit<InventoryItem, 'id'>, meta?: Partial<InventoryItemMeta>) => Promise<void>;
}> = ({ isOpen, onClose, onSave }) => {
  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [unit, setUnit] = useState('Roll');
  const [type, setType] = useState<'Bahan Baku' | 'Barang Jadi'>('Bahan Baku');
  const [category, setCategory] = useState<InventoryCategory>('Bahan Baku');
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setIsSubmitting(true);
    try {
      await onSave(
        {
          name: name.trim(),
          sku: sku.trim() || `BHN-${Date.now().toString().slice(-5)}`,
          stock: 0,
          unit: unit.trim() || 'Pcs',
          type,
          usageHistory: [],
        },
        { category, condition: 'Baik' }
      );
      setName('');
      setSku('');
      setUnit('Roll');
      setType('Bahan Baku');
      setCategory('Bahan Baku');
      onClose();
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black bg-opacity-60 z-50 flex justify-center items-center p-4" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-2xl p-6 w-full max-w-md" onClick={e => e.stopPropagation()}>
        <div className="flex justify-between items-center border-b pb-3 mb-4">
          <h3 className="text-lg font-bold text-gray-800">Tambah Bahan / Barang Baru</h3>
          <button onClick={onClose} className="text-gray-500 hover:text-gray-800 text-2xl leading-none">&times;</button>
        </div>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700">Nama Bahan / Barang</label>
            <input
              type="text"
              value={name}
              onChange={e => setName(e.target.value)}
              className="mt-1 w-full p-2 border border-gray-300 rounded-md focus:ring-pink-500 focus:border-pink-500"
              placeholder="Contoh: Flexi Korea 440gr 3.2m"
              required
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-gray-700">Kode / SKU</label>
              <input
                type="text"
                value={sku}
                onChange={e => setSku(e.target.value)}
                className="mt-1 w-full p-2 border border-gray-300 rounded-md"
                placeholder="Opsional (otomatis)"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700">Satuan</label>
              <input
                type="text"
                value={unit}
                onChange={e => setUnit(e.target.value)}
                className="mt-1 w-full p-2 border border-gray-300 rounded-md"
                placeholder="Roll / Liter / Pcs / Rim"
                required
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-gray-700">Kategori Tab Inventori</label>
              <select
                value={category}
                onChange={e => setCategory(e.target.value as InventoryCategory)}
                className="mt-1 w-full p-2 border border-gray-300 rounded-md bg-white text-sm"
              >
                <option value="Bahan Baku">Bahan Baku</option>
                <option value="ATK">ATK</option>
                <option value="Kebersihan">Kebersihan</option>
                <option value="Lain-Lain">Lain-Lain</option>
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700">Tipe Item</label>
              <select
                value={type}
                onChange={e => setType(e.target.value as 'Bahan Baku' | 'Barang Jadi')}
                className="mt-1 w-full p-2 border border-gray-300 rounded-md bg-white text-sm"
              >
                <option value="Bahan Baku">Bahan Baku</option>
                <option value="Barang Jadi">Barang Jadi</option>
              </select>
            </div>
          </div>
          <p className="text-xs text-gray-500 bg-gray-50 p-2.5 rounded-md">
            Item baru akan masuk ke daftar <b>Stok / Inventori</b> dengan stok awal <b>0</b> agar bisa dipilih di faktur pembelian. Angka stok fisik tetap dikelola manual di menu Stok / Inventori.
          </p>
          <div className="flex justify-end space-x-2 pt-2 border-t">
            <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg bg-gray-200 text-gray-700 font-semibold text-sm hover:bg-gray-300">
              Batal
            </button>
            <button type="submit" disabled={isSubmitting} className="px-4 py-2 rounded-lg bg-pink-600 text-white font-bold text-sm hover:bg-pink-700 disabled:bg-pink-300">
              {isSubmitting ? 'Menyimpan...' : 'Simpan Bahan'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

const PurchaseDetailModal: React.FC<{
  purchase: PurchaseRecord | null;
  onClose: () => void;
}> = ({ purchase, onClose }) => {
  if (!purchase) return null;
  return (
    <div className="fixed inset-0 bg-black bg-opacity-60 z-50 flex justify-center items-center p-4" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-2xl p-6 w-full max-w-2xl max-h-[90vh] flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="flex justify-between items-center border-b pb-3 mb-4">
          <div>
            <h3 className="text-xl font-bold text-gray-800">Detail Faktur Barang Masuk</h3>
            <p className="text-sm text-gray-500">{purchase.invoiceNumber} &bull; {purchase.supplierName}</p>
          </div>
          <button onClick={onClose} className="text-gray-500 hover:text-gray-800 text-2xl leading-none">&times;</button>
        </div>
        <div className="flex-1 overflow-y-auto space-y-4 pr-1">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 bg-gray-50 p-4 rounded-lg text-sm">
            <div>
              <p className="text-gray-500 text-xs">Tanggal Masuk</p>
              <p className="font-semibold">{new Date(purchase.date).toLocaleDateString('id-ID')}</p>
            </div>
            <div>
              <p className="text-gray-500 text-xs">Status Pembayaran</p>
              <span className={`inline-flex px-2 py-0.5 text-xs font-semibold rounded-full ${purchase.paymentType === 'Lunas' ? 'bg-green-100 text-green-800' : 'bg-amber-100 text-amber-800'}`}>
                {purchase.paymentType}
              </span>
            </div>
            <div>
              <p className="text-gray-500 text-xs">Sumber Dana / Tempo</p>
              <p className="font-semibold">
                {purchase.paymentType === 'Lunas'
                  ? `${purchase.fundingSource || 'Kas Laci'}${purchase.fundingAccountName ? ` • ${purchase.fundingAccountName}` : ''}`
                  : `Tempo s/d ${purchase.dueDate ? new Date(purchase.dueDate).toLocaleDateString('id-ID') : '-'}`}
              </p>
            </div>
            {purchase.paymentType === 'Kredit' && (purchase.dpAmount || 0) > 0 && (
              <div>
                <p className="text-gray-500 text-xs">DP / Uang Muka</p>
                <p className="font-semibold text-blue-600">
                  {formatCurrency(purchase.dpAmount || 0)} ({purchase.fundingSource || 'Kas Laci'}
                  {purchase.fundingAccountName ? ` • ${purchase.fundingAccountName}` : ''})
                </p>
              </div>
            )}
            <div>
              <p className="text-gray-500 text-xs">Diinput Oleh</p>
              <p className="font-semibold">{purchase.createdBy || '-'}</p>
            </div>
            {purchase.notes && (
              <div className="col-span-2 sm:col-span-3">
                <p className="text-gray-500 text-xs">Catatan</p>
                <p className="font-medium text-gray-700">{purchase.notes}</p>
              </div>
            )}
          </div>

          <div className="border rounded-lg overflow-hidden">
            <table className="min-w-full text-sm">
              <thead className="bg-gray-50">
                <tr>
                  <th className="py-2 px-3 text-left text-xs font-semibold text-gray-500 uppercase">Barang / Bahan</th>
                  <th className="py-2 px-3 text-center text-xs font-semibold text-gray-500 uppercase">Qty Masuk</th>
                  <th className="py-2 px-3 text-right text-xs font-semibold text-gray-500 uppercase">Harga Beli</th>
                  <th className="py-2 px-3 text-right text-xs font-semibold text-gray-500 uppercase">Subtotal</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {purchase.items.map((item, idx) => (
                  <tr key={idx}>
                    <td className="py-2 px-3">
                      <p className="font-medium text-gray-800">{item.itemName}</p>
                      <p className="text-xs text-gray-500">{item.sku}</p>
                    </td>
                    <td className="py-2 px-3 text-center font-semibold">{item.qty} {item.unit}</td>
                    <td className="py-2 px-3 text-right">{formatCurrency(item.unitPrice)}</td>
                    <td className="py-2 px-3 text-right font-semibold">{formatCurrency(item.subtotal)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-gray-50 font-bold">
                <tr>
                  <td colSpan={3} className="py-2.5 px-3 text-right">Total Faktur</td>
                  <td className="py-2.5 px-3 text-right text-pink-600">{formatCurrency(purchase.totalAmount)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};

interface DraftItemRow {
  rowId: number;
  inventoryId: string;
  qty: string;
  unitPrice: string;
}

const Purchases: React.FC<PurchasesProps> = ({
  purchases,
  suppliers,
  supplierBills = [],
  expenseMetadata = {},
  inventory,
  inventoryMetadata = {},
  paymentMethods = [],
  storeCashSnapshot,
  cashDrawerState,
  cashDrawerLogs = [],
  accountBalancesMeta,
  ownerMonthlyClosings = [],
  currentUserName,
  userLevel,
  isTenantOwner = false,
  onAddPurchase,
  onUpdatePurchasePayment,
  onDeletePurchase,
  onAddInventoryItem,
  isDemoMode = false,
  isFullPurchasesLoaded = true,
  loadedCutoffYmd = '',
  loadedPurchaseRanges = [],
  onLoadPurchasesPeriod,
}) => {
  const today = getLocalToday();
  const nonCashAccounts = useMemo(
    () => paymentMethods.filter(m => m.type !== 'Tunai'),
    [paymentMethods]
  );
  const canEditPurchasePayment = Boolean(
    onUpdatePurchasePayment &&
      (isDemoMode || isTenantOwner || userLevel === 'Admin' || userLevel === 'Office' || userLevel === 'Kasir')
  );
  const defaultDueDate = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() + 14);
    return d.toISOString().substring(0, 10);
  }, []);

  // Form state
  const [date, setDate] = useState(today);
  const [supplierId, setSupplierId] = useState<string>('');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [paymentType, setPaymentType] = useState<'Lunas' | 'Kredit'>('Lunas');
  const [fundingSource, setFundingSource] = useState<ExpenseFundingSource>('Transfer Bank');
  const [fundingAccountId, setFundingAccountId] = useState<string>('');
  const [dpAmount, setDpAmount] = useState('0');
  const [dueDate, setDueDate] = useState(defaultDueDate);
  const [notes, setNotes] = useState('');
  const [draftItems, setDraftItems] = useState<DraftItemRow[]>([
    { rowId: Date.now(), inventoryId: '', qty: '1', unitPrice: '' },
  ]);
  const [isSaving, setIsSaving] = useState(false);

  // Modals & Filters
  const [isQuickInvOpen, setQuickInvOpen] = useState(false);
  const [detailPurchase, setDetailPurchase] = useState<PurchaseRecord | null>(null);
  const [editingPurchase, setEditingPurchase] = useState<PurchaseRecord | null>(null);
  const [editPayDate, setEditPayDate] = useState('');
  const [editFundingSource, setEditFundingSource] = useState<ExpenseFundingSource>('Transfer Bank');
  const [editFundingAccountId, setEditFundingAccountId] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editReason, setEditReason] = useState('');
  const [showEditWarningConfirm, setShowEditWarningConfirm] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [isUpdatingPayment, setIsUpdatingPayment] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'Semua' | 'Lunas' | 'Kredit'>('Semua');
  const [monthFilter, setMonthFilter] = useState(today.slice(0, 7));
  const [currentPage, setCurrentPage] = useState(1);
  const [isLoadingPeriod, setIsLoadingPeriod] = useState(false);
  const [periodStatus, setPeriodStatus] = useState<string | null>(null);

  const isSelectedMonthCovered = useMemo(() => {
    if (isDemoMode || isFullPurchasesLoaded) return true;
    if (!monthFilter) return false;
    const range = getMonthRangeYmd(monthFilter);
    if (!range) return true;
    return isDateRangeCovered(range.startDate, range.endDate, loadedCutoffYmd, loadedPurchaseRanges, isFullPurchasesLoaded);
  }, [isDemoMode, isFullPurchasesLoaded, monthFilter, loadedCutoffYmd, loadedPurchaseRanges]);

  useEffect(() => {
    if (isDemoMode || isFullPurchasesLoaded || !onLoadPurchasesPeriod) return;
    if (!monthFilter || isSelectedMonthCovered) return;
    let cancelled = false;
    setIsLoadingPeriod(true);
    setPeriodStatus(null);
    onLoadPurchasesPeriod({ month: monthFilter })
      .then((res) => {
        if (!cancelled && res.message) setPeriodStatus(res.message);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingPeriod(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isDemoMode, isFullPurchasesLoaded, monthFilter, isSelectedMonthCovered, onLoadPurchasesPeriod]);

  const handleSearchPurchasesServer = async () => {
    if (isDemoMode || !onLoadPurchasesPeriod) return;
    const q = searchQuery.trim();
    if (!q && !monthFilter) return;
    setIsLoadingPeriod(true);
    setPeriodStatus(null);
    try {
      const res = await onLoadPurchasesPeriod(q ? { query: q } : { month: monthFilter });
      if (q) setMonthFilter('');
      if (res.message) setPeriodStatus(res.message);
    } finally {
      setIsLoadingPeriod(false);
    }
  };

  const handleLoadAllPurchases = async () => {
    if (isDemoMode || !onLoadPurchasesPeriod || isFullPurchasesLoaded) return;
    setIsLoadingPeriod(true);
    setPeriodStatus(null);
    try {
      const res = await onLoadPurchasesPeriod({ loadAll: true });
      if (res.message) setPeriodStatus(res.message);
    } finally {
      setIsLoadingPeriod(false);
    }
  };

  useEffect(() => {
    if (!supplierId && suppliers.length > 0) {
      setSupplierId(suppliers[0].id.toString());
    }
  }, [suppliers, supplierId]);

  useEffect(() => {
    if (fundingSource === 'Transfer Bank' && !fundingAccountId && nonCashAccounts.length > 0) {
      setFundingAccountId(nonCashAccounts[0].id);
    }
  }, [fundingSource, fundingAccountId, nonCashAccounts]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, statusFilter, monthFilter]);

  const inventoryMap = useMemo(() => {
    const map = new Map<number, InventoryItem>();
    inventory.forEach(item => map.set(item.id, item));
    return map;
  }, [inventory]);

  const computedItems = useMemo(() => {
    return draftItems.map(row => {
      const inv = row.inventoryId ? inventoryMap.get(Number(row.inventoryId)) : undefined;
      const qty = parseFloat(row.qty) || 0;
      const unitPrice = parseFloat(row.unitPrice) || 0;
      return {
        ...row,
        inv,
        qtyNum: qty,
        unitPriceNum: unitPrice,
        subtotal: qty * unitPrice,
      };
    });
  }, [draftItems, inventoryMap]);

  const grandTotal = useMemo(
    () => computedItems.reduce((sum, item) => sum + item.subtotal, 0),
    [computedItems]
  );

  const handleAddRow = () => {
    setDraftItems(prev => [...prev, { rowId: Date.now() + Math.random(), inventoryId: '', qty: '1', unitPrice: '' }]);
  };

  const handleRemoveRow = (rowId: number) => {
    setDraftItems(prev => (prev.length > 1 ? prev.filter(r => r.rowId !== rowId) : prev));
  };

  const handleRowChange = (rowId: number, field: keyof DraftItemRow, value: string) => {
    setDraftItems(prev => prev.map(r => (r.rowId === rowId ? { ...r, [field]: value } : r)));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const selectedSupplier = suppliers.find(s => s.id === Number(supplierId));
    if (!selectedSupplier) {
      alert('Pilih Pemasok / Supplier terlebih dahulu.');
      return;
    }

    const validItems: PurchaseItem[] = [];
    for (const row of computedItems) {
      if (!row.inv) {
        alert('Pastikan semua baris memilih item bahan/barang dari inventori.');
        return;
      }
      if (row.qtyNum <= 0 || row.unitPriceNum < 0) {
        alert(`Qty dan harga beli untuk "${row.inv.name}" harus valid.`);
        return;
      }
      validItems.push({
        inventoryId: row.inv.id,
        itemName: row.inv.name,
        sku: row.inv.sku,
        unit: row.inv.unit,
        qty: row.qtyNum,
        unitPrice: row.unitPriceNum,
        subtotal: row.subtotal,
      });
    }

    if (validItems.length === 0 || grandTotal <= 0) {
      alert('Total pembelian harus lebih dari Rp 0.');
      return;
    }

    const dpNum = paymentType === 'Kredit' ? Math.max(0, parseFloat(dpAmount) || 0) : 0;
    if (paymentType === 'Kredit' && dpNum >= grandTotal) {
      alert('Nominal DP sama dengan atau melebihi total faktur. Gunakan metode pembayaran "Lunas" saja.');
      return;
    }

    const accountName =
      fundingSource === 'Transfer Bank' && fundingAccountId
        ? nonCashAccounts.find(a => a.id === fundingAccountId)?.name
        : undefined;

    const requiredOutflow = paymentType === 'Lunas' ? grandTotal : dpNum;
    if (requiredOutflow > 0) {
      if (fundingSource === 'Transfer Bank' && !fundingAccountId) {
        alert('Pilih rekening Bank / QRIS / E-Wallet yang spesifik terlebih dahulu sebelum menyimpan pembelian.');
        return;
      }
      if (storeCashSnapshot) {
        const cashCheck = validateCashOutAvailability(storeCashSnapshot, {
          fundingSource,
          fundingAccountId: fundingSource === 'Transfer Bank' ? fundingAccountId : undefined,
          fundingAccountName: accountName,
          amount: requiredOutflow,
        });
        if (!cashCheck.ok) {
          alert(cashCheck.message || 'Saldo sumber dana tidak mencukupi.');
          return;
        }
      }
      const backdateCheck = checkBackdateAgainstOpening({
        txDate: date,
        fundingSource,
        fundingAccountId: fundingSource === 'Transfer Bank' ? fundingAccountId : undefined,
        fundingAccountName: accountName,
        cashDrawerState,
        accountBalancesMeta,
        paymentMethods,
      });
      if (backdateCheck.isBackdated && !window.confirm(backdateCheck.warningMessage)) {
        return;
      }
    }

    const finalInvoice = invoiceNumber.trim() || `PB-${date.replace(/-/g, '')}-${String(purchases.length + 1).padStart(3, '0')}`;

    setIsSaving(true);
    try {
      const ok = await onAddPurchase({
        invoiceNumber: finalInvoice,
        date,
        supplierId: selectedSupplier.id,
        supplierName: selectedSupplier.name,
        items: validItems,
        totalAmount: grandTotal,
        paymentType,
        fundingSource,
        fundingAccountId: fundingSource === 'Transfer Bank' && fundingAccountId ? fundingAccountId : undefined,
        fundingAccountName: accountName,
        dpAmount: dpNum,
        dueDate: paymentType === 'Kredit' ? dueDate : date,
        notes: notes.trim(),
      });

      if (ok) {
        setInvoiceNumber('');
        setNotes('');
        setDpAmount('0');
        setDraftItems([{ rowId: Date.now(), inventoryId: '', qty: '1', unitPrice: '' }]);
      }
    } finally {
      setIsSaving(false);
    }
  };

  const purchaseBalanceInfo = useMemo(() => {
    if (!storeCashSnapshot) return null;
    const accName = fundingSource === 'Transfer Bank' ? nonCashAccounts.find(a => a.id === fundingAccountId)?.name : undefined;
    return getAvailableBalanceForSource(
      storeCashSnapshot,
      fundingSource,
      fundingSource === 'Transfer Bank' ? fundingAccountId : undefined,
      accName
    );
  }, [storeCashSnapshot, fundingSource, fundingAccountId, nonCashAccounts]);

  // Summary metrics
  const monthlyStats = useMemo(() => {
    const inMonth = monthFilter ? purchases.filter(p => p.date.startsWith(monthFilter)) : purchases;
    const total = inMonth.reduce((s, p) => s + p.totalAmount, 0);
    const cashPaid = inMonth.filter(p => p.paymentType === 'Lunas').reduce((s, p) => s + p.totalAmount, 0);
    const creditTotal = inMonth.filter(p => p.paymentType === 'Kredit').reduce((s, p) => s + p.totalAmount, 0);
    return { count: inMonth.length, total, cashPaid, creditTotal };
  }, [purchases, monthFilter]);

  const filteredPurchases = useMemo(() => {
    return [...purchases]
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime() || b.createdAt.localeCompare(a.createdAt))
      .filter(p => {
        if (monthFilter && !p.date.startsWith(monthFilter)) return false;
        if (statusFilter !== 'Semua' && p.paymentType !== statusFilter) return false;
        if (searchQuery) {
          const q = searchQuery.toLowerCase();
          const matchInvoice = p.invoiceNumber.toLowerCase().includes(q);
          const matchSupplier = p.supplierName.toLowerCase().includes(q);
          const matchItems = p.items.some(i => i.itemName.toLowerCase().includes(q));
          return matchInvoice || matchSupplier || matchItems;
        }
        return true;
      });
  }, [purchases, monthFilter, statusFilter, searchQuery]);

  const paginatedPurchases = useMemo(() => {
    const start = (currentPage - 1) * ITEMS_PER_PAGE;
    return filteredPurchases.slice(start, start + ITEMS_PER_PAGE);
  }, [filteredPurchases, currentPage]);

  const handleDeleteClick = async (purchase: PurchaseRecord) => {
    const msg =
      purchase.paymentType === 'Lunas'
        ? `Hapus faktur pembelian "${purchase.invoiceNumber}"? Catatan pengeluaran operasional terkait akan ikut dihapus (stok inventori tidak berubah).`
        : `Hapus faktur pembelian "${purchase.invoiceNumber}"? Tagihan pemasok terkait akan ikut dihapus (stok inventori tidak berubah).`;
    if (window.confirm(msg)) {
      await onDeletePurchase(purchase);
    }
  };

  const getPurchasePaymentEditInfo = (purchase: PurchaseRecord) => {
    if (purchase.paymentType === 'Lunas') {
      const linkedMeta = purchase.expenseId ? expenseMetadata[purchase.expenseId] : undefined;
      return {
        canEdit: true,
        mode: 'lunas' as const,
        lockedAmount: Number(purchase.totalAmount || 0),
        currentDate: purchase.date,
        currentFunding: (linkedMeta?.fundingSource || purchase.fundingSource || 'Kas Laci') as ExpenseFundingSource,
        currentAccountId: linkedMeta?.fundingAccountId ?? purchase.fundingAccountId ?? '',
        currentAccountName: linkedMeta?.fundingAccountName ?? purchase.fundingAccountName,
      };
    }
    const dp = Number(purchase.dpAmount || 0);
    if (dp <= 0) {
      return { canEdit: false as const, reason: 'Kredit tanpa DP — pelunasan dikelola di Pengeluaran → Cicilan Bank & Pemasok.' };
    }
    const linkedBill = supplierBills.find(
      b => b.id === purchase.supplierBillId || b.purchaseId === purchase.id
    );
    if (!linkedBill || !Array.isArray(linkedBill.payments) || linkedBill.payments.length === 0) {
      return { canEdit: false as const, reason: 'Data tagihan pemasok DP belum termuat.' };
    }
    if (linkedBill.status === 'Lunas' || linkedBill.payments.length > 1) {
      return {
        canEdit: false as const,
        reason: 'Sudah ada cicilan lanjutan / Lunas — koreksi pembayaran di Pengeluaran → Cicilan Bank & Pemasok.',
      };
    }
    const dpPay = linkedBill.payments[0];
    const mappedFunding: ExpenseFundingSource =
      dpPay.fundingSource === 'Kas Laci'
        ? 'Kas Laci'
        : dpPay.fundingSource === 'Kas Dipegang Owner'
        ? 'Kas Dipegang Owner'
        : 'Transfer Bank';
    return {
      canEdit: true,
      mode: 'kredit_dp' as const,
      lockedAmount: Number(dpPay.amount || dp),
      currentDate: dpPay.date || purchase.date,
      currentFunding: mappedFunding,
      currentAccountId: dpPay.fundingAccountId || purchase.fundingAccountId || '',
      currentAccountName: dpPay.fundingAccountName || purchase.fundingAccountName,
    };
  };

  const openEditPurchasePayment = (purchase: PurchaseRecord) => {
    const info = getPurchasePaymentEditInfo(purchase);
    if (!info.canEdit) return;
    setEditingPurchase(purchase);
    setEditPayDate(info.currentDate);
    setEditFundingSource(info.currentFunding);
    setEditFundingAccountId(
      info.currentFunding === 'Transfer Bank'
        ? info.currentAccountId || nonCashAccounts[0]?.id || ''
        : ''
    );
    setEditNotes(purchase.notes || '');
    setEditReason('');
    setEditError(null);
    setShowEditWarningConfirm(false);
  };

  const editingPurchaseInfo = useMemo(
    () => (editingPurchase ? getPurchasePaymentEditInfo(editingPurchase) : null),
    [editingPurchase, supplierBills, expenseMetadata]
  );

  const editSelectedAccount = useMemo(
    () => nonCashAccounts.find(acc => acc.id === editFundingAccountId),
    [nonCashAccounts, editFundingAccountId]
  );

  const editCashValidation = useMemo(() => {
    if (!storeCashSnapshot || !editingPurchase || !editingPurchaseInfo || !editingPurchaseInfo.canEdit) return null;
    const nextAccId =
      editFundingSource === 'Transfer Bank'
        ? editSelectedAccount?.id
        : editFundingSource === 'Kas Dipegang Owner'
        ? OWNER_HOLD_ACCOUNT_ID
        : undefined;
    const nextAccName =
      editFundingSource === 'Transfer Bank'
        ? editSelectedAccount?.name
        : editFundingSource === 'Kas Dipegang Owner'
        ? OWNER_HOLD_ACCOUNT_NAME
        : 'Kas Laci';
    const effectivePrevOutflow = resolveEffectivePreviousOutflow({
      previousOutflow: {
        fundingSource: editingPurchaseInfo.currentFunding,
        fundingAccountId:
          editingPurchaseInfo.currentFunding === 'Transfer Bank'
            ? editingPurchaseInfo.currentAccountId || undefined
            : editingPurchaseInfo.currentFunding === 'Kas Dipegang Owner'
            ? OWNER_HOLD_ACCOUNT_ID
            : undefined,
        amount: editingPurchaseInfo.lockedAmount,
        date: editingPurchaseInfo.currentDate,
      },
      nextDate: editPayDate,
      nextFundingSource: editFundingSource,
      nextFundingAccountId: nextAccId,
      cashDrawerState,
      accountBalancesMeta,
      paymentMethods,
    });
    return validateCashOutAvailability(storeCashSnapshot, {
      fundingSource: editFundingSource,
      fundingAccountId: nextAccId,
      fundingAccountName: nextAccName,
      amount: editingPurchaseInfo.lockedAmount,
      previousOutflow: effectivePrevOutflow,
    });
  }, [storeCashSnapshot, editingPurchase, editingPurchaseInfo, editPayDate, editFundingSource, editSelectedAccount, cashDrawerState, accountBalancesMeta, paymentMethods]);

  const editPeriodWarnings = useMemo(() => {
    if (!editingPurchase || !editingPurchaseInfo || !editingPurchaseInfo.canEdit) return [];
    const prevAccId =
      editingPurchaseInfo.currentFunding === 'Transfer Bank'
        ? editingPurchaseInfo.currentAccountId || ''
        : editingPurchaseInfo.currentFunding === 'Kas Dipegang Owner'
        ? OWNER_HOLD_ACCOUNT_ID
        : '';
    const nextAccId =
      editFundingSource === 'Transfer Bank'
        ? editFundingAccountId || ''
        : editFundingSource === 'Kas Dipegang Owner'
        ? OWNER_HOLD_ACCOUNT_ID
        : '';
    const changed =
      editPayDate !== editingPurchaseInfo.currentDate ||
      editFundingSource !== editingPurchaseInfo.currentFunding ||
      nextAccId !== prevAccId;
    if (!changed) return [];
    return detectFinancialPeriodWarnings({
      dates: [editingPurchaseInfo.currentDate, editPayDate],
      fundingSource: editFundingSource,
      fundingAccountId: nextAccId || undefined,
      fundingAccountName:
        editFundingSource === 'Transfer Bank'
          ? editSelectedAccount?.name
          : editFundingSource === 'Kas Dipegang Owner'
          ? OWNER_HOLD_ACCOUNT_NAME
          : 'Kas Laci',
      previousFundingSource: editingPurchaseInfo.currentFunding,
      previousFundingAccountId: prevAccId || undefined,
      previousFundingAccountName: editingPurchaseInfo.currentAccountName,
      cashDrawerState,
      cashDrawerLogs,
      accountBalancesMeta,
      ownerMonthlyClosings,
      paymentMethods,
    });
  }, [
    editingPurchase,
    editingPurchaseInfo,
    editPayDate,
    editFundingSource,
    editFundingAccountId,
    editSelectedAccount,
    cashDrawerState,
    cashDrawerLogs,
    accountBalancesMeta,
    ownerMonthlyClosings,
    paymentMethods,
  ]);

  const submitEditPurchasePayment = async (confirmedWarnings = false) => {
    if (!editingPurchase || !onUpdatePurchasePayment || isUpdatingPayment) return;
    if (!editPayDate) {
      setEditError('Tanggal bayar wajib diisi.');
      return;
    }
    if (editFundingSource === 'Transfer Bank' && nonCashAccounts.length > 0 && !editFundingAccountId) {
      setEditError('Pilih rekening / dompet non-tunai terlebih dahulu.');
      return;
    }
    if (editCashValidation && !editCashValidation.ok) {
      setEditError(
        formatInsufficientCashMessage(
          editCashValidation.accountLabel,
          editCashValidation.availableBalance,
          editCashValidation.requiredAmount
        )
      );
      return;
    }
    if (editPeriodWarnings.length > 0 && !confirmedWarnings) {
      setShowEditWarningConfirm(true);
      return;
    }
    setIsUpdatingPayment(true);
    setEditError(null);
    try {
      const ok = await onUpdatePurchasePayment(
        editingPurchase.id,
        {
          date: editPayDate,
          fundingSource: editFundingSource,
          fundingAccountId:
            editFundingSource === 'Transfer Bank'
              ? editSelectedAccount?.id
              : editFundingSource === 'Kas Dipegang Owner'
              ? OWNER_HOLD_ACCOUNT_ID
              : undefined,
          fundingAccountName:
            editFundingSource === 'Transfer Bank'
              ? editSelectedAccount?.name
              : editFundingSource === 'Kas Dipegang Owner'
              ? OWNER_HOLD_ACCOUNT_NAME
              : 'Kas Laci',
          notes: editNotes.trim() || undefined,
        },
        {
          reason: editReason.trim() || undefined,
          warningAcknowledged: editPeriodWarnings,
        }
      );
      if (ok) {
        setEditingPurchase(null);
        setShowEditWarningConfirm(false);
      }
    } finally {
      setIsUpdatingPayment(false);
    }
  };

  return (
    <div className="space-y-3.5 md:space-y-6">
      <div className="hidden md:block bg-white rounded-xl shadow-sm border border-gray-200 px-4 py-3.5 sm:px-6 sm:py-4">
        <h2 className="text-xl font-bold text-gray-900">Pembelian / Barang Masuk</h2>
        <p className="text-xs sm:text-sm text-gray-600 mt-0.5">
          Catat belanja bahan atau barang dari pemasok beserta status pembayaran lunas atau tempo.
        </p>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 md:gap-5">
        <div
          className="min-w-0 p-2.5 md:p-5 rounded-xl shadow-md text-white bg-gradient-to-br from-pink-500 to-rose-600"
          title="Total nilai belanja barang atau bahan masuk pada periode terpilih"
        >
          <p className="text-[11px] md:text-sm font-medium text-white/90 truncate">Total Pembelian ({monthFilter || 'Semua'})</p>
          <p className="text-[15px] sm:text-base md:text-2xl font-bold mt-1 whitespace-nowrap tabular-nums tracking-tight md:tracking-normal truncate">{formatCurrency(monthlyStats.total)}</p>
        </div>
        <div
          className="min-w-0 p-2.5 md:p-5 rounded-xl shadow-md text-white bg-gradient-to-br from-emerald-500 to-green-600"
          title="Total nilai pembelian barang masuk yang sudah dibayar lunas"
        >
          <p className="text-[11px] md:text-sm font-medium text-white/90 truncate">Pembelian Lunas</p>
          <p className="text-[15px] sm:text-base md:text-2xl font-bold mt-1 whitespace-nowrap tabular-nums tracking-tight md:tracking-normal truncate">{formatCurrency(monthlyStats.cashPaid)}</p>
        </div>
        <div
          className="min-w-0 p-2.5 md:p-5 rounded-xl shadow-md text-white bg-gradient-to-br from-amber-500 to-orange-600"
          title="Total nilai pembelian barang masuk dengan pembayaran tempo atau belum lunas"
        >
          <p className="text-[11px] md:text-sm font-medium text-white/90 truncate">Pembelian Kredit / Tempo</p>
          <p className="text-[15px] sm:text-base md:text-2xl font-bold mt-1 whitespace-nowrap tabular-nums tracking-tight md:tracking-normal truncate">{formatCurrency(monthlyStats.creditTotal)}</p>
        </div>
        <div
          className="min-w-0 p-2.5 md:p-5 rounded-xl shadow-md text-white bg-gradient-to-br from-blue-500 to-indigo-600 flex items-center justify-between gap-2"
          title="Jumlah faktur atau catatan barang masuk pada periode terpilih"
        >
          <div className="min-w-0">
            <p className="text-[11px] md:text-sm font-medium text-white/90 truncate">Total Faktur Masuk</p>
            <p className="text-[15px] sm:text-base md:text-2xl font-bold mt-1 whitespace-nowrap tabular-nums truncate">{monthlyStats.count} Faktur</p>
          </div>
          <div className="p-1.5 md:p-3 bg-black/20 rounded-full flex-shrink-0">
            <TruckIcon className="h-4 w-4 md:h-7 md:w-7 text-white" />
          </div>
        </div>
      </div>

      {/* Main Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Form Input Barang Masuk */}
        <div className="xl:col-span-5 bg-white p-6 rounded-xl shadow-md">
          <div className="flex justify-between items-center gap-3 mb-4 border-b pb-3">
            <div className="min-w-0">
              <h2 className="text-xl font-bold text-gray-800">Input Barang Masuk / Pembelian</h2>
              <p className="text-xs text-gray-500 mt-0.5">Catat faktur masuk, pemasok, item bahan, jumlah, dan metode pembayaran.</p>
            </div>
            <button
              type="button"
              onClick={() => setQuickInvOpen(true)}
              title="Tambah data bahan atau barang baru jika belum tersedia di daftar"
              className="text-xs bg-pink-50 text-pink-700 border border-pink-200 px-3 py-1.5 rounded-lg font-semibold hover:bg-pink-100 whitespace-nowrap shrink-0"
            >
              + Bahan Baru
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-medium text-gray-700">Tanggal Masuk</label>
                <input
                  type="date"
                  value={date}
                  onChange={e => setDate(e.target.value)}
                  className="mt-1 w-full p-2 border border-gray-300 rounded-md text-sm"
                  required
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700">No. Faktur / Nota Supplier</label>
                <input
                  type="text"
                  value={invoiceNumber}
                  onChange={e => setInvoiceNumber(e.target.value)}
                  className="mt-1 w-full p-2 border border-gray-300 rounded-md text-sm"
                  placeholder="Kosongkan untuk auto"
                />
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700">Pemasok (Supplier)</label>
              {suppliers.length > 0 ? (
                <select
                  value={supplierId}
                  onChange={e => setSupplierId(e.target.value)}
                  className="mt-1 w-full p-2 border border-gray-300 rounded-md bg-white text-sm"
                  required
                >
                  {suppliers.map(s => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.specialty || 'Umum'})
                    </option>
                  ))}
                </select>
              ) : (
                <p className="mt-1 text-xs text-red-600 bg-red-50 p-2 rounded">
                  Belum ada data Supplier. Silakan tambahkan di menu <b>Data Master → Supplier</b> terlebih dahulu.
                </p>
              )}
            </div>

            {/* Daftar Item Bahan Masuk */}
            <div>
              <div className="flex justify-between items-center mb-2">
                <label className="block text-sm font-medium text-gray-700">Daftar Barang / Bahan Masuk</label>
                <button
                  type="button"
                  onClick={handleAddRow}
                  title="Tambah baris item bahan atau barang baru pada faktur pembelian ini"
                  className="inline-flex items-center text-xs font-semibold text-pink-600 hover:text-pink-700"
                >
                  <PlusCircleIcon className="h-4 w-4 mr-1" /> Tambah Baris
                </button>
              </div>
              <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
                {computedItems.map((row, idx) => (
                  <div key={row.rowId} className="p-3 border rounded-lg bg-gray-50 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-gray-500">Item #{idx + 1}</span>
                      {draftItems.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveRow(row.rowId)}
                          className="text-red-500 hover:text-red-700 text-xs font-semibold"
                        >
                          Hapus
                        </button>
                      )}
                    </div>
                    <select
                      value={row.inventoryId}
                      onChange={e => handleRowChange(row.rowId, 'inventoryId', e.target.value)}
                      className="w-full p-2 border border-gray-300 rounded-md bg-white text-sm"
                      required
                    >
                      <option value="">-- Pilih Bahan / Barang --</option>
                      {inventory.map(inv => {
                        const cat = inventoryMetadata[inv.id]?.category || 'Bahan Baku';
                        return (
                          <option key={inv.id} value={inv.id}>
                            [{cat}] {inv.name} ({inv.unit})
                          </option>
                        );
                      })}
                    </select>
                    <div className="grid grid-cols-3 gap-2 items-center">
                      <div>
                        <label className="block text-[11px] text-gray-500">Qty ({row.inv?.unit || 'Unit'})</label>
                        <input
                          type="number"
                          min="0.01"
                          step="0.01"
                          value={row.qty}
                          onChange={e => handleRowChange(row.rowId, 'qty', e.target.value)}
                          className="w-full p-1.5 border border-gray-300 rounded-md text-sm bg-white"
                          required
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-gray-500">Harga Satuan (Rp)</label>
                        <input
                          type="number"
                          min="0"
                          value={row.unitPrice}
                          onChange={e => handleRowChange(row.rowId, 'unitPrice', e.target.value)}
                          className="w-full p-1.5 border border-gray-300 rounded-md text-sm bg-white"
                          placeholder="0"
                          required
                        />
                      </div>
                      <div className="text-right">
                        <label className="block text-[11px] text-gray-500">Subtotal</label>
                        <p className="text-sm font-bold text-gray-800 pt-1">{formatCurrency(row.subtotal)}</p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Total */}
            <div className="flex justify-between items-center p-3 bg-pink-50 border border-pink-200 rounded-lg">
              <span className="text-sm font-bold text-pink-900">Total Faktur Pembelian</span>
              <span className="text-xl font-extrabold text-pink-600">{formatCurrency(grandTotal)}</span>
            </div>

            {/* Metode Pembayaran */}
            <div className="space-y-3 border-t pt-3">
              <label className="block text-sm font-medium text-gray-700">Status Pembayaran ke Pemasok</label>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setPaymentType('Lunas')}
                  title="Pilih apakah pembelian ini dibayar lunas saat ini atau dicatat sebagai tempo"
                  className={`py-2.5 px-3 rounded-lg border text-sm font-bold transition-colors ${
                    paymentType === 'Lunas'
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'
                  }`}
                >
                  Bayar Lunas
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentType('Kredit')}
                  title="Pilih apakah pembelian ini dibayar lunas saat ini atau dicatat sebagai tempo"
                  className={`py-2.5 px-3 rounded-lg border text-sm font-bold transition-colors ${
                    paymentType === 'Kredit'
                      ? 'bg-amber-500 text-white border-amber-500'
                      : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'
                  }`}
                >
                  Kredit / Tempo
                </button>
              </div>

              {paymentType === 'Lunas' ? (
                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg space-y-2">
                  <label className="block text-xs font-semibold text-emerald-800">Sumber Dana Pembayaran</label>
                  <select
                    value={fundingSource}
                    onChange={e => setFundingSource(e.target.value as ExpenseFundingSource)}
                    className="w-full p-2 border border-emerald-300 rounded-md bg-white text-sm"
                  >
                    <option value="Transfer Bank">Transfer Bank / Rekening Usaha</option>
                    <option value="Kas Laci">Tunai + Kas Awal (Kas Laci)</option>
                    <option value="Kas Dipegang Owner">Kas Dipegang Owner (Titipan Toko)</option>
                  </select>
                  {fundingSource === 'Transfer Bank' && nonCashAccounts.length > 0 && (
                    <div>
                      <label className="block text-xs font-semibold text-emerald-800 mb-1">Pilih Rekening / Dompet Non-Tunai (Wajib)</label>
                      <select
                        value={fundingAccountId}
                        onChange={e => setFundingAccountId(e.target.value)}
                        className="w-full p-2 border border-emerald-300 rounded-md bg-white text-sm"
                        required
                      >
                        <option value="">-- Pilih Rekening / Dompet --</option>
                        {nonCashAccounts.map(acc => (
                          <option key={acc.id} value={acc.id}>
                            {acc.name} ({acc.type})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  {purchaseBalanceInfo && purchaseBalanceInfo.isStoreCash && !purchaseBalanceInfo.missingAccount && (
                    <p className={`text-xs font-semibold ${purchaseBalanceInfo.availableBalance >= grandTotal ? 'text-emerald-800' : 'text-rose-700'}`}>
                      Saldo {purchaseBalanceInfo.accountLabel}: {formatCurrency(purchaseBalanceInfo.availableBalance)}
                      {grandTotal > 0 && purchaseBalanceInfo.availableBalance < grandTotal ? ' (Tidak mencukupi)' : ''}
                    </p>
                  )}
                  <p className="text-xs text-emerald-700">
                    Otomatis dicatat ke <b>Pengeluaran Operasional</b> sehingga tidak perlu input ulang.
                  </p>
                </div>
              ) : (
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-amber-900">Jatuh Tempo Tagihan</label>
                      <input
                        type="date"
                        value={dueDate}
                        onChange={e => setDueDate(e.target.value)}
                        className="mt-1 w-full p-2 border border-amber-300 rounded-md bg-white text-sm"
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-amber-900">DP / Uang Muka (Rp)</label>
                      <input
                        type="number"
                        min="0"
                        value={dpAmount}
                        onChange={e => setDpAmount(e.target.value)}
                        className="mt-1 w-full p-2 border border-amber-300 rounded-md bg-white text-sm"
                        placeholder="0"
                      />
                    </div>
                  </div>
                  {(parseFloat(dpAmount) || 0) > 0 && (
                    <div className="space-y-2">
                      <div>
                        <label className="block text-xs font-semibold text-amber-900">Sumber Dana DP</label>
                        <select
                          value={fundingSource}
                          onChange={e => setFundingSource(e.target.value as ExpenseFundingSource)}
                          className="mt-1 w-full p-2 border border-amber-300 rounded-md bg-white text-sm"
                        >
                          <option value="Transfer Bank">Transfer Bank / Rekening Usaha</option>
                          <option value="Kas Laci">Tunai + Kas Awal (Kas Laci)</option>
                          <option value="Kas Dipegang Owner">Kas Dipegang Owner (Titipan Toko)</option>
                        </select>
                      </div>
                      {fundingSource === 'Transfer Bank' && nonCashAccounts.length > 0 && (
                        <div>
                          <label className="block text-xs font-semibold text-amber-900">Pilih Rekening / Dompet DP (Wajib)</label>
                          <select
                            value={fundingAccountId}
                            onChange={e => setFundingAccountId(e.target.value)}
                            className="mt-1 w-full p-2 border border-amber-300 rounded-md bg-white text-sm"
                            required
                          >
                            <option value="">-- Pilih Rekening / Dompet --</option>
                            {nonCashAccounts.map(acc => (
                              <option key={acc.id} value={acc.id}>
                                {acc.name} ({acc.type})
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                      {purchaseBalanceInfo && purchaseBalanceInfo.isStoreCash && !purchaseBalanceInfo.missingAccount && (
                        <p className={`text-xs font-semibold ${purchaseBalanceInfo.availableBalance >= (parseFloat(dpAmount) || 0) ? 'text-emerald-800' : 'text-rose-700'}`}>
                          Saldo {purchaseBalanceInfo.accountLabel}: {formatCurrency(purchaseBalanceInfo.availableBalance)}
                          {purchaseBalanceInfo.availableBalance < (parseFloat(dpAmount) || 0) ? ' (Tidak mencukupi)' : ''}
                        </p>
                      )}
                    </div>
                  )}
                  <p className="text-xs text-amber-800">
                    Sisa tagihan <b>{formatCurrency(Math.max(0, grandTotal - (parseFloat(dpAmount) || 0)))}</b> akan otomatis masuk ke menu <b>Pengeluaran → Cicilan Bank & Pemasok</b>.
                  </p>
                </div>
              )}
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700">Catatan (Opsional)</label>
              <input
                type="text"
                value={notes}
                onChange={e => setNotes(e.target.value)}
                className="mt-1 w-full p-2 border border-gray-300 rounded-md text-sm"
                placeholder="Misal: Surat jalan / diantar kurir"
              />
            </div>

            <button
              type="submit"
              disabled={isSaving || suppliers.length === 0}
              className="w-full bg-pink-600 text-white py-2.5 rounded-lg font-bold hover:bg-pink-700 transition-colors disabled:bg-gray-300"
            >
              {isSaving ? 'Memproses...' : 'Simpan Barang Masuk'}
            </button>
          </form>
        </div>

        {/* Log / Riwayat Barang Masuk */}
        <div className="xl:col-span-7 bg-white p-6 rounded-xl shadow-md flex flex-col">
          <div className="flex flex-wrap justify-between items-center gap-3 mb-4">
            <div className="min-w-0">
              <h2 className="text-xl font-bold text-gray-800">Log Barang Masuk & Pembelian</h2>
              <p className="text-xs text-gray-500 mt-0.5">Cari dan tinjau riwayat faktur barang masuk berdasarkan periode atau status.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <input
                type="month"
                value={monthFilter}
                onChange={e => setMonthFilter(e.target.value)}
                className="p-2 border rounded-lg text-sm bg-white"
                title="Filter Bulan"
              />
              <select
                value={statusFilter}
                onChange={e => setStatusFilter(e.target.value as 'Semua' | 'Lunas' | 'Kredit')}
                className="p-2 border rounded-lg text-sm bg-white"
              >
                <option value="Semua">Semua Status</option>
                <option value="Lunas">Lunas</option>
                <option value="Kredit">Kredit / Tempo</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 mb-3">
            <div className="relative flex-1 min-w-[200px]">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                <MagnifyingGlassIcon className="h-5 w-5 text-gray-400" />
              </div>
              <input
                type="text"
                placeholder="Cari no. faktur, supplier, atau nama bahan..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter' && !isDemoMode && onLoadPurchasesPeriod && searchQuery.trim()) {
                    e.preventDefault();
                    void handleSearchPurchasesServer();
                  }
                }}
                className="w-full pl-10 pr-4 py-2 border rounded-lg focus:ring-pink-500 focus:border-pink-500 text-sm"
              />
            </div>
            {!isDemoMode && onLoadPurchasesPeriod && (
              <button
                type="button"
                disabled={isLoadingPeriod || !searchQuery.trim()}
                onClick={() => void handleSearchPurchasesServer()}
                title="Cari faktur barang masuk sesuai kata kunci, bulan, atau status pembayaran"
                className="px-3.5 py-2 rounded-lg bg-pink-600 text-white text-xs font-semibold hover:bg-pink-700 disabled:bg-gray-300 whitespace-nowrap"
              >
                {isLoadingPeriod ? 'Mencari...' : 'Cari Riwayat Pembelian'}
              </button>
            )}
            {!isDemoMode && !isFullPurchasesLoaded && onLoadPurchasesPeriod && (
              <button
                type="button"
                disabled={isLoadingPeriod}
                onClick={() => void handleLoadAllPurchases()}
                title="Muat seluruh riwayat faktur pembelian tanpa batasan periode awal"
                className="px-3 py-2 rounded-lg border border-gray-300 bg-white text-gray-700 text-xs font-semibold hover:bg-gray-50 disabled:opacity-50 whitespace-nowrap"
              >
                Muat Semua Riwayat
              </button>
            )}
          </div>

          {!isDemoMode && (isLoadingPeriod || periodStatus || (!isFullPurchasesLoaded && !monthFilter)) && (
            <div className="mb-3 px-3 py-2 rounded-lg bg-gray-50 border border-gray-200 text-xs text-gray-700 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {isLoadingPeriod && (
                  <span className="h-3.5 w-3.5 rounded-full border-2 border-pink-300 border-t-pink-600 animate-spin inline-block" aria-hidden="true" />
                )}
                <span>
                  {isLoadingPeriod
                    ? 'Memuat data pembelian dari database...'
                    : periodStatus || `Default memuat pembelian sejak ${loadedCutoffYmd || '60 hari terakhir'}. Pilih bulan untuk muat otomatis atau klik "Muat Semua Riwayat".`}
                </span>
              </div>
              {periodStatus && !isLoadingPeriod && (
                <button type="button" onClick={() => setPeriodStatus(null)} className="text-pink-600 font-semibold hover:underline">
                  Tutup
                </button>
              )}
            </div>
          )}

          <div className="overflow-x-auto flex-1">
            <table className="min-w-full bg-white text-sm">
              <thead className="bg-gray-50">
                <tr>
                  <th className="py-3 px-3 text-left text-xs font-medium text-gray-500 uppercase">Tanggal / Faktur</th>
                  <th className="py-3 px-3 text-left text-xs font-medium text-gray-500 uppercase">Pemasok</th>
                  <th className="py-3 px-3 text-left text-xs font-medium text-gray-500 uppercase">Item Masuk</th>
                  <th className="py-3 px-3 text-right text-xs font-medium text-gray-500 uppercase">Total</th>
                  <th className="py-3 px-3 text-center text-xs font-medium text-gray-500 uppercase">Pembayaran</th>
                  <th className="py-3 px-3 text-center text-xs font-medium text-gray-500 uppercase">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {paginatedPurchases.map(p => (
                  <tr key={p.id} className="hover:bg-gray-50">
                    <td className="py-3 px-3 whitespace-nowrap">
                      <p className="font-semibold text-gray-800">{p.invoiceNumber}</p>
                      <p className="text-xs text-gray-500">{new Date(p.date).toLocaleDateString('id-ID')}</p>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap font-medium text-gray-700">{p.supplierName}</td>
                    <td className="py-3 px-3">
                      <p className="text-gray-800 truncate max-w-[200px]">
                        {p.items.map(i => `${i.itemName} (${i.qty} ${i.unit})`).join(', ')}
                      </p>
                      <p className="text-xs text-gray-400">{p.items.length} jenis bahan</p>
                    </td>
                    <td className="py-3 px-3 text-right font-bold text-gray-800 whitespace-nowrap">
                      {formatCurrency(p.totalAmount)}
                    </td>
                    <td className="py-3 px-3 text-center whitespace-nowrap">
                      <span
                        className={`px-2 py-0.5 text-xs font-semibold rounded-full ${
                          p.paymentType === 'Lunas'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {p.paymentType}
                      </span>
                      {p.paymentType === 'Lunas' && (
                        <p className="text-[11px] text-gray-500 mt-0.5">
                          {p.fundingSource || 'Kas Laci'}{p.fundingAccountName ? ` • ${p.fundingAccountName}` : ''}
                        </p>
                      )}
                      {p.paymentType === 'Kredit' && Number(p.dpAmount || 0) > 0 && (
                        <p className="text-[11px] text-gray-500 mt-0.5">
                          DP {formatCurrency(Number(p.dpAmount || 0))} · {p.fundingAccountName || p.fundingSource || 'Kas Laci'}
                        </p>
                      )}
                    </td>
                    <td className="py-3 px-3 text-center whitespace-nowrap">
                      <div className="inline-flex items-center space-x-1.5">
                        <button
                          onClick={() => setDetailPurchase(p)}
                          className="p-1 text-blue-600 hover:bg-blue-50 rounded"
                          title="Lihat Detail Faktur"
                        >
                          <EyeIcon className="h-4 w-4" />
                        </button>
                        {canEditPurchasePayment && (() => {
                          const editInfo = getPurchasePaymentEditInfo(p);
                          if (!editInfo.canEdit) return null;
                          return (
                            <button
                              type="button"
                              onClick={() => openEditPurchasePayment(p)}
                              className="p-1 text-amber-600 hover:bg-amber-50 rounded"
                              title={editInfo.mode === 'lunas' ? 'Koreksi Sumber Dana / Tanggal Bayar' : 'Koreksi Sumber Dana / Tanggal DP'}
                            >
                              <PencilIcon className="h-4 w-4" />
                            </button>
                          );
                        })()}
                        <button
                          onClick={() => handleDeleteClick(p)}
                          className="p-1 text-red-600 hover:bg-red-50 rounded"
                          title="Hapus Faktur Pembelian"
                        >
                          <TrashIcon className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {paginatedPurchases.length === 0 && (
                  <tr>
                    <td colSpan={6} className="text-center py-12 text-gray-500">
                      Belum ada catatan barang masuk pada filter yang dipilih.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <Pagination
            totalItems={filteredPurchases.length}
            itemsPerPage={ITEMS_PER_PAGE}
            currentPage={currentPage}
            onPageChange={setCurrentPage}
          />
        </div>
      </div>

      <QuickInventoryModal
        isOpen={isQuickInvOpen}
        onClose={() => setQuickInvOpen(false)}
        onSave={onAddInventoryItem}
      />

      <PurchaseDetailModal
        purchase={detailPurchase}
        onClose={() => setDetailPurchase(null)}
      />

      {editingPurchase && editingPurchaseInfo && editingPurchaseInfo.canEdit && (
        <div
          className="fixed inset-0 bg-black bg-opacity-60 z-50 flex justify-center items-center p-4"
          onClick={() => { if (!isUpdatingPayment) setEditingPurchase(null); }}
        >
          <div
            className="bg-white rounded-xl shadow-2xl p-6 w-full max-w-md max-h-[90vh] overflow-y-auto"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex justify-between items-center border-b pb-3 mb-4">
              <div>
                <h3 className="text-lg font-bold text-gray-800">
                  {editingPurchaseInfo.mode === 'lunas' ? 'Koreksi Pembayaran Faktur' : 'Koreksi Pembayaran DP'}
                </h3>
                <p className="text-xs text-gray-500 truncate">
                  {editingPurchase.invoiceNumber} · {editingPurchase.supplierName}
                </p>
              </div>
              <button
                type="button"
                disabled={isUpdatingPayment}
                onClick={() => setEditingPurchase(null)}
                className="text-2xl text-gray-400 hover:text-gray-700 leading-none"
              >
                &times;
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submitEditPurchasePayment(false);
              }}
              className="space-y-3.5"
            >
              <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 truncate" title={editingPurchaseInfo.mode === 'lunas' ? 'Status Lunas, total faktur, dan item dikunci; perubahan otomatis sinkron ke Pengeluaran Operasional.' : 'Nominal DP & status Kredit dikunci; perubahan otomatis sinkron ke Tagihan Pemasok.'}>
                {editingPurchaseInfo.mode === 'lunas'
                  ? `Nominal ${formatCurrency(editingPurchaseInfo.lockedAmount)} dikunci · sinkron ke Pengeluaran.`
                  : `DP ${formatCurrency(editingPurchaseInfo.lockedAmount)} dikunci · sinkron ke Tagihan Pemasok.`}
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    {editingPurchaseInfo.mode === 'lunas' ? 'Tanggal Bayar' : 'Tanggal Bayar DP'}
                  </label>
                  <input
                    type="date"
                    value={editPayDate}
                    onChange={e => {
                      setEditPayDate(e.target.value);
                      setShowEditWarningConfirm(false);
                    }}
                    className="w-full p-2 border border-gray-300 rounded-md text-sm"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">Sumber Dana</label>
                  <select
                    value={editFundingSource}
                    onChange={e => {
                      const next = e.target.value as ExpenseFundingSource;
                      setEditFundingSource(next);
                      setShowEditWarningConfirm(false);
                      if (next === 'Transfer Bank' && !editFundingAccountId && nonCashAccounts.length > 0) {
                        setEditFundingAccountId(nonCashAccounts[0].id);
                      }
                    }}
                    className="w-full p-2 border border-gray-300 rounded-md bg-white text-sm"
                  >
                    <option value="Transfer Bank">Transfer Bank / Rekening</option>
                    <option value="Kas Laci">Kas Laci (Tunai)</option>
                    <option value="Kas Dipegang Owner">Kas Dipegang Owner</option>
                  </select>
                </div>
              </div>

              {editFundingSource === 'Transfer Bank' && nonCashAccounts.length > 0 && (
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">Rekening / Dompet</label>
                  <select
                    value={editFundingAccountId}
                    onChange={e => {
                      setEditFundingAccountId(e.target.value);
                      setShowEditWarningConfirm(false);
                    }}
                    className="w-full p-2 border border-gray-300 rounded-md bg-white text-sm"
                    required
                  >
                    <option value="">-- Pilih Rekening / Dompet --</option>
                    {nonCashAccounts.map(acc => (
                      <option key={acc.id} value={acc.id}>
                        {acc.name} ({acc.type})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {editCashValidation && (
                <div className={`px-3 py-2 rounded-lg border text-xs ${editCashValidation.ok ? 'bg-gray-50 border-gray-200 text-gray-700' : 'bg-red-50 border-red-200 text-red-700 font-medium'}`}>
                  {editCashValidation.ok
                    ? `Saldo ${editCashValidation.accountLabel}: ${formatCurrency(editCashValidation.availableBalance)}`
                    : formatInsufficientCashMessage(
                        editCashValidation.accountLabel,
                        editCashValidation.availableBalance,
                        editCashValidation.requiredAmount
                      )}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">Catatan Faktur (Opsional)</label>
                <input
                  type="text"
                  value={editNotes}
                  onChange={e => setEditNotes(e.target.value)}
                  className="w-full p-2 border border-gray-300 rounded-md text-sm"
                  placeholder="Catatan tambahan..."
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">Alasan Koreksi (Opsional)</label>
                <input
                  type="text"
                  value={editReason}
                  onChange={e => setEditReason(e.target.value)}
                  className="w-full p-2 border border-gray-300 rounded-md text-sm"
                  placeholder="Misal: Salah pilih rekening transfer"
                />
              </div>

              {editPeriodWarnings.length > 0 && (
                <div className="p-3 rounded-lg bg-amber-50 border border-amber-300 text-xs text-amber-900 space-y-1.5">
                  <div className="flex items-center gap-1.5 font-semibold">
                    <ExclamationTriangleIcon className="h-4 w-4 text-amber-600 shrink-0" />
                    <span>Peringatan Periode Tertutup / Cut-off</span>
                  </div>
                  <ul className="list-disc pl-4 space-y-0.5">
                    {editPeriodWarnings.map((w, idx) => (
                      <li key={idx}>{w}</li>
                    ))}
                  </ul>
                  {showEditWarningConfirm && (
                    <p className="font-semibold text-amber-950 pt-1">
                      Klik &ldquo;Tetap Simpan Koreksi&rdquo; untuk melanjutkan dan mencatat ke log aktivitas.
                    </p>
                  )}
                </div>
              )}

              {editError && (
                <div className="px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                  {editError}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-3 border-t">
                <button
                  type="button"
                  disabled={isUpdatingPayment}
                  onClick={() => setEditingPurchase(null)}
                  className="px-4 py-2 rounded-lg border text-sm font-medium text-gray-600 hover:bg-gray-50 disabled:opacity-50"
                >
                  Batal
                </button>
                {showEditWarningConfirm ? (
                  <button
                    type="button"
                    disabled={isUpdatingPayment || (editCashValidation !== null && !editCashValidation.ok)}
                    onClick={() => void submitEditPurchasePayment(true)}
                    className="px-4 py-2 rounded-lg bg-amber-600 text-white text-sm font-bold hover:bg-amber-700 disabled:opacity-50"
                  >
                    {isUpdatingPayment ? 'Menyimpan...' : 'Tetap Simpan Koreksi'}
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={isUpdatingPayment || (editCashValidation !== null && !editCashValidation.ok)}
                    className="px-4 py-2 rounded-lg bg-pink-600 text-white text-sm font-bold hover:bg-pink-700 disabled:opacity-50"
                  >
                    {isUpdatingPayment ? 'Menyimpan...' : 'Simpan Koreksi'}
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default Purchases;
