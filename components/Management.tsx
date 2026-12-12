
import React, { useState, useMemo, useEffect } from 'react';
import {
    type SavedOrder,
    type OrderItemData,
    type ProductData,
    type ProductCostMeta,
    type ProductCostGroup,
    type FinishingData,
    type CustomerData,
    type CategoryData,
    type InventoryItem,
    type InventoryCategory,
    type InventoryCondition,
    type InventoryItemMeta,
    type SupplierData,
    type ExpenseItem,
    type ExpenseMetadata,
    type ExpenseFundingSource,
    type PayrollExpenseLink,
    type PaymentMethod,
    type CashDrawerState,
    type CashDrawerLog,
    type AccountBalanceMeta,
    type OwnerMonthlyClosing,
    type UserLevel,
    type EmployeeData,
    type SalaryData,
    type AttendanceData,
    type PayrollRecord,
} from '../types';
import { PencilIcon, TrashIcon, PlusCircleIcon, MagnifyingGlassIcon, ExclamationTriangleIcon } from './Icons';
import Pagination from './Pagination';
import {
    resolveEffectiveProductCost,
    calculateMasterOrderTotal,
    calculateOrderTotalFromItems,
    stampOrderItemsWithSnapshots,
    hasOrderItemSnapshot,
    resolveLockedOrderItemTotals,
} from './reportUtils';
import {
    validateCashOutAvailability,
    formatInsufficientCashMessage,
    CAPEX_EXPENSE_CATEGORY,
    OWNER_HOLD_ACCOUNT_ID,
    OWNER_HOLD_ACCOUNT_NAME,
    type StoreCashSnapshot,
} from './cashFlowUtils';
import {
    detectFinancialPeriodWarnings,
    resolveEffectivePreviousOutflow,
    type FinancialAuditMeta,
} from './financialPeriodGuard';
import {
    isDateRangeCovered,
    type DateRangeWindow,
    type HistorySearchSummary,
    type PeriodLoadSummary,
} from '../src/utils/supabaseRangeQuery';

const ITEMS_PER_PAGE = 20;

const MANAGEMENT_EXPENSE_CATEGORIES = [
    'Biaya Konsumsi Karyawan',
    'Biaya Operasional',
    'ATK dan Perlengkapan Kantor',
    'Biaya Sponsor atau Iklan',
    'Administrasi dan Umum',
    'Bahan Cetak, Kertas, Tinta, Dll',
    'Listrik, Internet dan PDAM',
    'Gaji Karyawan',
    'Maintenence dan Perawatan Mesin',
    'Lain-lain',
];

// --- START: MODAL COMPONENTS ---

const ReusableModal: React.FC<{ title: string; onClose: () => void; children: React.ReactNode; maxWidth?: string }> = ({ title, onClose, children, maxWidth = 'max-w-lg' }) => (
    <div className="fixed inset-0 bg-black bg-opacity-60 z-50 flex justify-center items-center p-4" onClick={onClose}>
        <div className={`bg-white rounded-xl shadow-2xl p-6 w-full ${maxWidth} max-h-[90vh] flex flex-col`} onClick={e => e.stopPropagation()}>
            <div className="flex justify-between items-center border-b pb-3 mb-5">
                <h3 className="text-xl font-bold text-gray-800">{title}</h3>
                <button onClick={onClose} className="text-gray-500 hover:text-gray-800 text-2xl leading-none">&times;</button>
            </div>
            <div className="flex-1 overflow-y-auto pr-2">{children}</div>
        </div>
    </div>
);

const EditInventoryModal: React.FC<{ 
    item?: InventoryItem | null;
    meta?: InventoryItemMeta;
    onSave: (data: InventoryItem | Omit<InventoryItem, 'id'>, meta: Partial<InventoryItemMeta>) => void; 
    onClose: () => void;
}> = ({ item, meta, onSave, onClose }) => {
    const [formData, setFormData] = useState({
        name: item?.name || '',
        sku: item?.sku || '',
        stock: item?.stock?.toString() || '0',
        unit: item?.unit || 'pcs',
        type: item?.type || 'Bahan Baku',
        category: (meta?.category || 'Bahan Baku') as InventoryCategory,
        condition: (meta?.condition || 'Baik') as InventoryCondition,
        notes: meta?.notes || '',
    });

    const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
        const { name, value } = e.target;
        setFormData(prev => ({ ...prev, [name]: value }));
    };

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        const dataToSave = {
            name: formData.name,
            sku: formData.sku,
            stock: Number(formData.stock),
            unit: formData.unit,
            type: formData.type as 'Bahan Baku' | 'Barang Jadi',
            ...(item?.usageHistory ? { usageHistory: item.usageHistory } : {}),
        };
        const metaToSave: Partial<InventoryItemMeta> = {
            category: formData.category,
            condition: formData.condition,
            notes: formData.notes.trim() || undefined,
        };
        if (item?.id) {
            onSave({ ...dataToSave, id: item.id }, metaToSave);
        } else {
            onSave(dataToSave, metaToSave);
        }
    };

    return (
        <ReusableModal title={item ? "Edit Item Stok" : "Tambah Item Stok"} onClose={onClose}>
            <form onSubmit={handleSubmit} className="space-y-4">
                <div><label className="block text-sm font-medium">Nama Item</label><input name="name" value={formData.name} onChange={handleChange} className="mt-1 w-full p-2 border rounded-md" required /></div>
                <div className="grid grid-cols-2 gap-4">
                    <div><label className="block text-sm font-medium">SKU</label><input name="sku" value={formData.sku} onChange={handleChange} className="mt-1 w-full p-2 border rounded-md" required /></div>
                    <div>
                        <label className="block text-sm font-medium">Kategori Tab</label>
                        <select name="category" value={formData.category} onChange={handleChange} className="mt-1 w-full p-2 border bg-white rounded-md">
                            <option value="Bahan Baku">Bahan Baku</option>
                            <option value="ATK">ATK</option>
                            <option value="Kebersihan">Kebersihan</option>
                            <option value="Lain-Lain">Lain-Lain</option>
                        </select>
                    </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div><label className="block text-sm font-medium">Stok</label><input name="stock" type="number" step="0.01" min="0" value={formData.stock} onChange={handleChange} className="mt-1 w-full p-2 border rounded-md" required /></div>
                  <div><label className="block text-sm font-medium">Satuan</label><input name="unit" value={formData.unit} onChange={handleChange} className="mt-1 w-full p-2 border rounded-md" required /></div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                    <div>
                        <label className="block text-sm font-medium">Tipe</label>
                        <select name="type" value={formData.type} onChange={handleChange} className="mt-1 w-full p-2 border bg-white rounded-md">
                            <option value="Bahan Baku">Bahan Baku</option>
                            <option value="Barang Jadi">Barang Jadi</option>
                        </select>
                    </div>
                    <div>
                        <label className="block text-sm font-medium">Kondisi Barang</label>
                        <select name="condition" value={formData.condition} onChange={handleChange} className="mt-1 w-full p-2 border bg-white rounded-md">
                            <option value="Baik">Baik</option>
                            <option value="Perlu Restock">Perlu Restock</option>
                            <option value="Rusak / Perlu Ganti">Rusak / Perlu Ganti</option>
                        </select>
                    </div>
                </div>
                <div><label className="block text-sm font-medium">Catatan Kondisi (Opsional)</label><input name="notes" value={formData.notes} onChange={handleChange} className="mt-1 w-full p-2 border rounded-md" placeholder="Contoh: Gagang sapu mulai patah" /></div>
                <div className="border-t pt-4 flex justify-end"><button type="submit" className="bg-pink-600 text-white py-2 px-6 rounded-lg font-bold hover:bg-pink-700">Simpan</button></div>
            </form>
        </ReusableModal>
    );
};


const EditCategoryModal: React.FC<{ category: CategoryData; onSave: (data: CategoryData) => void; onClose: () => void }> = ({ category, onSave, onClose }) => {
    const [name, setName] = useState(category.name);
    const [unitType, setUnitType] = useState(category.unitType);
    const handleSubmit = (e: React.FormEvent) => { 
        e.preventDefault(); 
        onSave({ ...category, name, unitType }); 
    };
    return (
        <ReusableModal title="Edit Kategori" onClose={onClose}>
            <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                    <label className="block text-sm font-medium">Nama Kategori</label>
                    <input value={name} onChange={e => setName(e.target.value)} className="mt-1 w-full p-2 border border-gray-300 rounded-md" required />
                </div>
                 <div>
                    <label className="block text-sm font-medium">Tipe Satuan</label>
                    <select value={unitType} onChange={e => setUnitType(e.target.value as CategoryData['unitType'])} className="mt-1 w-full p-2 border border-gray-300 rounded-md bg-white" required>
                      <option value="Per Buah">Per Buah (Contoh: pcs, box, rim)</option>
                      <option value="Per Luas">Per Luas (Contoh: m²)</option>
                    </select>
                </div>
                <div className="border-t pt-4 flex justify-end"><button type="submit" className="bg-pink-600 text-white py-2 px-6 rounded-lg font-bold hover:bg-pink-700">Simpan</button></div>
            </form>
        </ReusableModal>
    );
};

const EditFinishingModal: React.FC<{ finishing: FinishingData; categories: CategoryData[]; onSave: (data: FinishingData) => void; onClose: () => void }> = ({ finishing, categories, onSave, onClose }) => {
    const [formData, setFormData] = useState(finishing);
    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const { name, value } = e.target;
        setFormData(prev => ({ ...prev, [name]: name === 'price' ? Number(value) : value }));
    };
    const handleCategoryChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
        const selectedIds = Array.from(e.target.selectedOptions, (option: HTMLOptionElement) => Number(option.value));
        setFormData(prev => ({ ...prev, categoryIds: selectedIds }));
    };
    const handleSubmit = (e: React.FormEvent) => { e.preventDefault(); onSave(formData); };
    return (
        <ReusableModal title="Edit Finishing" onClose={onClose}>
            <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                    <label className="block text-sm font-medium">Nama Finishing</label>
                    <input name="name" value={formData.name} onChange={handleChange} className="mt-1 w-full p-2 border rounded-md" required />
                </div>
                <div>
                    <label className="block text-sm font-medium">Harga</label>
                    <input name="price" type="number" value={formData.price} onChange={handleChange} className="mt-1 w-full p-2 border rounded-md" required />
                </div>
                <div>
                    <label className="block text-sm font-medium">Kategori Terkait (opsional)</label>
                    <select multiple value={formData.categoryIds?.map(String) || []} onChange={handleCategoryChange} className="mt-1 w-full h-32 p-2 border rounded-md">
                        {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                </div>
                <div className="border-t pt-4 flex justify-end"><button type="submit" className="bg-pink-600 text-white py-2 px-6 rounded-lg font-bold hover:bg-pink-700">Simpan</button></div>
            </form>
        </ReusableModal>
    );
};

const EditCustomerModal: React.FC<{ customer: CustomerData; onSave: (data: CustomerData) => void; onClose: () => void }> = ({ customer, onSave, onClose }) => {
    const [formData, setFormData] = useState(customer);
    const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
        const { name, value } = e.target;
        setFormData(prev => ({ ...prev, [name]: value }));
    };
    const handleSubmit = (e: React.FormEvent) => { e.preventDefault(); onSave(formData); };
    return (
        <ReusableModal title="Edit Pelanggan" onClose={onClose}>
            <form onSubmit={handleSubmit} className="space-y-4">
                <div><label className="block text-sm font-medium">Nama</label><input name="name" value={formData.name} onChange={handleChange} className="mt-1 w-full p-2 border rounded-md" required /></div>
                <div><label className="block text-sm font-medium">Kontak</label><input name="contact" value={formData.contact} onChange={handleChange} className="mt-1 w-full p-2 border rounded-md" required /></div>
                <div>
                    <label className="block text-sm font-medium">Level Harga</label>
                    <select name="level" value={formData.level} onChange={handleChange} className="mt-1 w-full p-2 border bg-white rounded-md">
                         <option value="End Customer">End Customer</option><option value="Retail">Retail</option><option value="Grosir">Grosir</option><option value="Reseller">Reseller</option><option value="Corporate">Corporate</option>
                    </select>
                </div>
                <div className="border-t pt-4 flex justify-end"><button type="submit" className="bg-pink-600 text-white py-2 px-6 rounded-lg font-bold hover:bg-pink-700">Simpan</button></div>
            </form>
        </ReusableModal>
    );
};

const EditSupplierModal: React.FC<{ supplier: SupplierData; onSave: (data: SupplierData) => void; onClose: () => void }> = ({ supplier, onSave, onClose }) => {
    const [formData, setFormData] = useState(supplier);
    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const { name, value } = e.target;
        setFormData(prev => ({ ...prev, [name]: value }));
    };
    const handleSubmit = (e: React.FormEvent) => { e.preventDefault(); onSave(formData); };
    return (
        <ReusableModal title="Edit Supplier" onClose={onClose}>
            <form onSubmit={handleSubmit} className="space-y-4">
                <div><label className="block text-sm font-medium">Nama</label><input name="name" value={formData.name} onChange={handleChange} className="mt-1 w-full p-2 border rounded-md" required /></div>
                <div><label className="block text-sm font-medium">Narahubung</label><input name="contactPerson" value={formData.contactPerson} onChange={handleChange} className="mt-1 w-full p-2 border rounded-md" required /></div>
                <div><label className="block text-sm font-medium">Telepon</label><input name="phone" value={formData.phone} onChange={handleChange} className="mt-1 w-full p-2 border rounded-md" required /></div>
                <div><label className="block text-sm font-medium">Spesialisasi</label><input name="specialty" value={formData.specialty} onChange={handleChange} className="mt-1 w-full p-2 border rounded-md" required /></div>
                <div className="border-t pt-4 flex justify-end"><button type="submit" className="bg-pink-600 text-white py-2 px-6 rounded-lg font-bold hover:bg-pink-700">Simpan</button></div>
            </form>
        </ReusableModal>
    );
};

const EditExpenseModal: React.FC<{
    expense: ExpenseItem;
    existingMeta?: ExpenseMetadata;
    payrollLinkedCount?: number;
    paymentMethods?: PaymentMethod[];
    storeCashSnapshot?: StoreCashSnapshot;
    cashDrawerState?: CashDrawerState;
    cashDrawerLogs?: CashDrawerLog[];
    accountBalancesMeta?: Record<string, AccountBalanceMeta>;
    ownerMonthlyClosings?: OwnerMonthlyClosing[];
    canEditFunding?: boolean;
    onSave: (data: ExpenseItem, metadata: ExpenseMetadata, auditMeta: FinancialAuditMeta) => Promise<boolean> | boolean | void;
    onClose: () => void;
}> = ({
    expense,
    existingMeta,
    payrollLinkedCount = 0,
    paymentMethods = [],
    storeCashSnapshot,
    cashDrawerState,
    cashDrawerLogs = [],
    accountBalancesMeta,
    ownerMonthlyClosings = [],
    canEditFunding = true,
    onSave,
    onClose,
}) => {
    const nonCashAccounts = useMemo(
        () => paymentMethods.filter(m => m.type !== 'Tunai'),
        [paymentMethods]
    );
    const isPurchaseLinked = Boolean(existingMeta?.purchaseId);
    const isPayrollLinked = payrollLinkedCount > 0;
    const isOwnerLinked = Boolean(existingMeta?.ownerTxId);
    const isCapexExpense = expense.category === CAPEX_EXPENSE_CATEGORY;
    const isModuleLocked = isPurchaseLinked || isPayrollLinked || isOwnerLinked || isCapexExpense;

    const categoryOptions = useMemo(() => {
        if (expense.category && !MANAGEMENT_EXPENSE_CATEGORIES.includes(expense.category)) {
            return [expense.category, ...MANAGEMENT_EXPENSE_CATEGORIES];
        }
        return MANAGEMENT_EXPENSE_CATEGORIES;
    }, [expense.category]);

    const initialFunding: ExpenseFundingSource = existingMeta?.fundingSource || 'Kas Laci';
    const [formData, setFormData] = useState<ExpenseItem>(expense);
    const [fundingSource, setFundingSource] = useState<ExpenseFundingSource>(initialFunding);
    const [fundingAccountId, setFundingAccountId] = useState<string>(
        initialFunding === 'Transfer Bank'
            ? (existingMeta?.fundingAccountId || nonCashAccounts[0]?.id || '')
            : ''
    );
    const [notes, setNotes] = useState<string>(existingMeta?.notes || '');
    const [reason, setReason] = useState<string>('');
    const [showWarningConfirm, setShowWarningConfirm] = useState(false);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);
    const [isSaving, setIsSaving] = useState(false);

    const selectedAccount = useMemo(
        () => nonCashAccounts.find(a => a.id === fundingAccountId),
        [nonCashAccounts, fundingAccountId]
    );

    const effectiveAmount = isModuleLocked ? Number(expense.amount || 0) : Number(formData.amount || 0);
    const effectiveDate = isPurchaseLinked ? expense.date : formData.date;

    const cashValidation = useMemo(() => {
        if (!storeCashSnapshot) return null;
        const nextAccId =
            fundingSource === 'Transfer Bank'
                ? selectedAccount?.id
                : fundingSource === 'Kas Dipegang Owner'
                ? OWNER_HOLD_ACCOUNT_ID
                : undefined;
        const effectivePrevOutflow = resolveEffectivePreviousOutflow({
            previousOutflow: {
                fundingSource: existingMeta?.fundingSource || 'Kas Laci',
                fundingAccountId: existingMeta?.fundingAccountId,
                amount: Number(expense.amount || 0),
                date: expense.date,
            },
            nextDate: effectiveDate,
            nextFundingSource: fundingSource,
            nextFundingAccountId: nextAccId,
            cashDrawerState,
            accountBalancesMeta,
            paymentMethods,
        });
        return validateCashOutAvailability(storeCashSnapshot, {
            fundingSource,
            fundingAccountId: nextAccId,
            fundingAccountName:
                fundingSource === 'Transfer Bank'
                    ? selectedAccount?.name
                    : fundingSource === 'Kas Dipegang Owner'
                    ? OWNER_HOLD_ACCOUNT_NAME
                    : 'Kas Laci',
            amount: effectiveAmount,
            previousOutflow: effectivePrevOutflow,
        });
    }, [storeCashSnapshot, fundingSource, selectedAccount, effectiveAmount, effectiveDate, existingMeta, expense.amount, expense.date, cashDrawerState, accountBalancesMeta, paymentMethods]);

    const periodWarnings = useMemo(() => {
        const prevFunding = existingMeta?.fundingSource || 'Kas Laci';
        const prevAccId =
            prevFunding === 'Transfer Bank'
                ? existingMeta?.fundingAccountId || ''
                : prevFunding === 'Kas Dipegang Owner'
                ? OWNER_HOLD_ACCOUNT_ID
                : '';
        const nextAccId =
            fundingSource === 'Transfer Bank'
                ? fundingAccountId || ''
                : fundingSource === 'Kas Dipegang Owner'
                ? OWNER_HOLD_ACCOUNT_ID
                : '';
        const changed =
            effectiveDate !== expense.date ||
            effectiveAmount !== Number(expense.amount || 0) ||
            fundingSource !== prevFunding ||
            nextAccId !== prevAccId;
        if (!changed) return [];
        return detectFinancialPeriodWarnings({
            dates: [expense.date, effectiveDate],
            fundingSource,
            fundingAccountId: nextAccId || undefined,
            fundingAccountName:
                fundingSource === 'Transfer Bank'
                    ? selectedAccount?.name
                    : fundingSource === 'Kas Dipegang Owner'
                    ? OWNER_HOLD_ACCOUNT_NAME
                    : 'Kas Laci',
            previousFundingSource: prevFunding,
            previousFundingAccountId: prevAccId || undefined,
            previousFundingAccountName: existingMeta?.fundingAccountName,
            cashDrawerState,
            cashDrawerLogs,
            accountBalancesMeta,
            ownerMonthlyClosings,
            paymentMethods,
        });
    }, [
        existingMeta,
        expense.date,
        expense.amount,
        effectiveDate,
        effectiveAmount,
        fundingSource,
        fundingAccountId,
        selectedAccount,
        cashDrawerState,
        cashDrawerLogs,
        accountBalancesMeta,
        ownerMonthlyClosings,
        paymentMethods,
    ]);

    const lockNoticeText = isPurchaseLinked
        ? 'Terhubung ke Pembelian · nominal, kategori & tanggal dikunci; sumber dana sinkron otomatis.'
        : isPayrollLinked
        ? `Terhubung ke Gaji (${payrollLinkedCount} slip) · nominal & kategori dikunci; sumber dana sinkron.`
        : isOwnerLinked || isCapexExpense
        ? 'Terhubung ke Keuangan Owner / Aset · nominal & kategori dikunci; sumber dana sinkron.'
        : 'Perubahan sumber dana & tanggal otomatis menyinkronkan saldo Arus Kas.';

    const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
        const { name, value } = e.target;
        setShowWarningConfirm(false);
        setFormData(prev => ({ ...prev, [name]: name === 'amount' ? Number(value) : value }));
    };

    const submitEdit = async (confirmedWarnings = false) => {
        if (isSaving) return;
        if (!formData.name.trim() || effectiveAmount < 0 || !effectiveDate) {
            setErrorMsg('Nama pengeluaran, nominal, dan tanggal wajib valid.');
            return;
        }
        if (canEditFunding && fundingSource === 'Transfer Bank' && nonCashAccounts.length > 0 && !selectedAccount) {
            setErrorMsg('Pilih rekening / dompet non-tunai terlebih dahulu.');
            return;
        }
        if (cashValidation && !cashValidation.ok) {
            setErrorMsg(
                formatInsufficientCashMessage(
                    cashValidation.accountLabel,
                    cashValidation.availableBalance,
                    cashValidation.requiredAmount
                )
            );
            return;
        }
        if (periodWarnings.length > 0 && !confirmedWarnings) {
            setShowWarningConfirm(true);
            return;
        }
        const resolvedFunding: ExpenseFundingSource = canEditFunding ? fundingSource : initialFunding;
        const resolvedAccId =
            resolvedFunding === 'Transfer Bank'
                ? (canEditFunding ? selectedAccount?.id : existingMeta?.fundingAccountId)
                : resolvedFunding === 'Kas Dipegang Owner'
                ? OWNER_HOLD_ACCOUNT_ID
                : undefined;
        const resolvedAccName =
            resolvedFunding === 'Transfer Bank'
                ? (canEditFunding ? selectedAccount?.name : existingMeta?.fundingAccountName)
                : resolvedFunding === 'Kas Dipegang Owner'
                ? OWNER_HOLD_ACCOUNT_NAME
                : 'Kas Laci';

        setIsSaving(true);
        setErrorMsg(null);
        try {
            await onSave(
                {
                    ...formData,
                    name: formData.name.trim(),
                    category: isModuleLocked ? expense.category : formData.category,
                    amount: effectiveAmount,
                    date: effectiveDate,
                },
                {
                    ...existingMeta,
                    fundingSource: resolvedFunding,
                    fundingAccountId: resolvedAccId,
                    fundingAccountName: resolvedAccName,
                    notes: notes.trim() || undefined,
                },
                {
                    reason: reason.trim() || undefined,
                    warningAcknowledged: periodWarnings,
                }
            );
        } finally {
            setIsSaving(false);
        }
    };

    return (
        <ReusableModal title="Edit Pengeluaran" onClose={() => { if (!isSaving) onClose(); }}>
            <form
                onSubmit={(e) => {
                    e.preventDefault();
                    void submitEdit(false);
                }}
                className="space-y-3.5"
            >
                <p
                    className={`text-[11px] rounded-lg px-3 py-2 border truncate ${
                        isModuleLocked
                            ? 'bg-amber-50 border-amber-200 text-amber-800'
                            : 'bg-gray-50 border-gray-200 text-gray-600'
                    }`}
                    title={lockNoticeText}
                >
                    {lockNoticeText}
                </p>

                <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">Nama Pengeluaran</label>
                    <input
                        name="name"
                        value={formData.name}
                        onChange={handleChange}
                        className="w-full p-2 border rounded-md text-sm"
                        required
                    />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">
                            Kategori {isModuleLocked && <span className="text-amber-700">(Dikunci)</span>}
                        </label>
                        <select
                            name="category"
                            value={isModuleLocked ? expense.category : formData.category}
                            onChange={handleChange}
                            disabled={isModuleLocked}
                            className="w-full p-2 border bg-white rounded-md text-sm disabled:bg-gray-100 disabled:text-gray-600"
                        >
                            {categoryOptions.map(cat => (
                                <option key={cat} value={cat}>{cat}</option>
                            ))}
                        </select>
                    </div>
                    <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">
                            Jumlah (Rp) {isModuleLocked && <span className="text-amber-700">(Dikunci)</span>}
                        </label>
                        <input
                            name="amount"
                            type="number"
                            min="0"
                            value={effectiveAmount}
                            onChange={handleChange}
                            disabled={isModuleLocked}
                            className="w-full p-2 border rounded-md text-sm disabled:bg-gray-100 disabled:text-gray-600"
                            required
                        />
                    </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">
                            Tanggal {isPurchaseLinked && <span className="text-amber-700">(Ikut Faktur)</span>}
                        </label>
                        <input
                            name="date"
                            type="date"
                            value={effectiveDate}
                            onChange={handleChange}
                            disabled={isPurchaseLinked}
                            className="w-full p-2 border rounded-md text-sm disabled:bg-gray-100 disabled:text-gray-600"
                            required
                        />
                    </div>
                    <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">Sumber Dana</label>
                        <select
                            value={fundingSource}
                            disabled={!canEditFunding}
                            onChange={e => {
                                const next = e.target.value as ExpenseFundingSource;
                                setFundingSource(next);
                                setShowWarningConfirm(false);
                                if (next === 'Transfer Bank' && !fundingAccountId && nonCashAccounts.length > 0) {
                                    setFundingAccountId(nonCashAccounts[0].id);
                                }
                            }}
                            className="w-full p-2 border bg-white rounded-md text-sm disabled:bg-gray-100 disabled:text-gray-600"
                        >
                            <option value="Kas Laci">Kas Laci (Tunai)</option>
                            <option value="Transfer Bank">Transfer Bank / Rekening</option>
                            <option value="Kas Dipegang Owner">Kas Dipegang Owner</option>
                        </select>
                    </div>
                </div>

                {fundingSource === 'Transfer Bank' && nonCashAccounts.length > 0 && (
                    <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">Rekening / Dompet</label>
                        <select
                            value={fundingAccountId}
                            disabled={!canEditFunding}
                            onChange={e => {
                                setFundingAccountId(e.target.value);
                                setShowWarningConfirm(false);
                            }}
                            className="w-full p-2 border bg-white rounded-md text-sm disabled:bg-gray-100 disabled:text-gray-600"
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

                {cashValidation && (
                    <div className={`px-3 py-2 rounded-lg border text-xs ${cashValidation.ok ? 'bg-gray-50 border-gray-200 text-gray-700' : 'bg-red-50 border-red-200 text-red-700 font-medium'}`}>
                        {cashValidation.ok
                            ? `Saldo ${cashValidation.accountLabel}: ${new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(cashValidation.availableBalance)}`
                            : formatInsufficientCashMessage(
                                  cashValidation.accountLabel,
                                  cashValidation.availableBalance,
                                  cashValidation.requiredAmount
                              )}
                    </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">Catatan (Opsional)</label>
                        <input
                            type="text"
                            value={notes}
                            onChange={e => setNotes(e.target.value)}
                            placeholder="Catatan pengeluaran..."
                            className="w-full p-2 border rounded-md text-sm"
                        />
                    </div>
                    <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">Alasan Koreksi (Opsional)</label>
                        <input
                            type="text"
                            value={reason}
                            onChange={e => setReason(e.target.value)}
                            placeholder="Misal: Koreksi akun bayar"
                            className="w-full p-2 border rounded-md text-sm"
                        />
                    </div>
                </div>

                {periodWarnings.length > 0 && (
                    <div className="p-3 rounded-lg bg-amber-50 border border-amber-300 text-xs text-amber-900 space-y-1.5">
                        <div className="flex items-center gap-1.5 font-semibold">
                            <ExclamationTriangleIcon className="h-4 w-4 text-amber-600 shrink-0" />
                            <span>Peringatan Periode Tertutup / Cut-off</span>
                        </div>
                        <ul className="list-disc pl-4 space-y-0.5">
                            {periodWarnings.map((w, idx) => (
                                <li key={idx}>{w}</li>
                            ))}
                        </ul>
                        {showWarningConfirm && (
                            <p className="font-semibold text-amber-950 pt-1">
                                Klik &ldquo;Tetap Simpan&rdquo; untuk melanjutkan dan mencatat ke log aktivitas.
                            </p>
                        )}
                    </div>
                )}

                {errorMsg && (
                    <div className="px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                        {errorMsg}
                    </div>
                )}

                <div className="border-t pt-3 flex justify-end gap-2">
                    <button
                        type="button"
                        disabled={isSaving}
                        onClick={onClose}
                        className="px-4 py-2 rounded-lg border text-sm font-medium text-gray-600 hover:bg-gray-50 disabled:opacity-50"
                    >
                        Batal
                    </button>
                    {showWarningConfirm ? (
                        <button
                            type="button"
                            disabled={isSaving || (cashValidation !== null && !cashValidation.ok)}
                            onClick={() => void submitEdit(true)}
                            className="bg-amber-600 text-white py-2 px-5 rounded-lg font-bold text-sm hover:bg-amber-700 disabled:opacity-50"
                        >
                            {isSaving ? 'Menyimpan...' : 'Tetap Simpan'}
                        </button>
                    ) : (
                        <button
                            type="submit"
                            disabled={isSaving || (cashValidation !== null && !cashValidation.ok)}
                            className="bg-pink-600 text-white py-2 px-6 rounded-lg font-bold text-sm hover:bg-pink-700 disabled:opacity-50"
                        >
                            {isSaving ? 'Menyimpan...' : 'Simpan'}
                        </button>
                    )}
                </div>
            </form>
        </ReusableModal>
    );
};

const EditEmployeeModal: React.FC<{ employee: EmployeeData; onSave: (data: EmployeeData) => void; onClose: () => void }> = ({ employee, onSave, onClose }) => {
    const [formData, setFormData] = useState(employee);
    const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
        const { name, value } = e.target;
        setFormData(prev => ({ ...prev, [name]: value }));
    };
    const handleSubmit = (e: React.FormEvent) => { e.preventDefault(); onSave(formData); };
    return (
        <ReusableModal title="Edit Karyawan" onClose={onClose}>
            <form onSubmit={handleSubmit} className="space-y-4">
                <div><label className="block text-sm font-medium">Nama</label><input name="name" value={formData.name} onChange={handleChange} className="mt-1 w-full p-2 border rounded-md" required /></div>
                <div><label className="block text-sm font-medium">Kontak</label><input name="contact" value={formData.contact} onChange={handleChange} className="mt-1 w-full p-2 border rounded-md" required /></div>
                <div>
                    <label className="block text-sm font-medium">Devisi</label>
                    <select name="division" value={formData.division} onChange={handleChange} className="mt-1 w-full p-2 border bg-white rounded-md">
                        <option value="Kasir">Kasir</option>
                        <option value="Office">Office</option>
                        <option value="Produksi">Produksi</option>
                    </select>
                </div>
                <div className="border-t pt-4 flex justify-end"><button type="submit" className="bg-pink-600 text-white py-2 px-6 rounded-lg font-bold hover:bg-pink-700">Simpan</button></div>
            </form>
        </ReusableModal>
    );
};

const SalaryModal: React.FC<{
    salary?: SalaryData | null;
    employees: EmployeeData[];
    onSave: (data: SalaryData | Omit<SalaryData, 'id'>) => void;
    onClose: () => void;
}> = ({ salary, employees, onSave, onClose }) => {
    const [employeeId, setEmployeeId] = useState<string>(salary?.employeeId.toString() || '');
    const [division, setDivision] = useState<'Kasir' | 'Office' | 'Produksi' | ''>(salary?.division || '');
    const [regularRate, setRegularRate] = useState<string>(salary?.regularRate.toString() || '');
    const [overtimeRate, setOvertimeRate] = useState<string>(salary?.overtimeRate.toString() || '');

    useEffect(() => {
        if (employeeId) {
            const selectedEmployee = employees.find(e => e.id === Number(employeeId));
            if (selectedEmployee) {
                setDivision(selectedEmployee.division);
            }
        } else {
            setDivision('');
        }
    }, [employeeId, employees]);

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (!employeeId || !division) {
            alert("Pilih karyawan terlebih dahulu.");
            return;
        }
        const dataToSave = {
            employeeId: Number(employeeId),
            division,
            regularRate: Number(regularRate),
            overtimeRate: Number(overtimeRate),
        };
        if (salary?.id) {
            onSave({ ...dataToSave, id: salary.id });
        } else {
            onSave(dataToSave);
        }
    };

    return (
        <ReusableModal title={salary ? "Edit Gaji" : "Tambah Gaji"} onClose={onClose}>
            <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                    <label className="block text-sm font-medium">Karyawan</label>
                    <select
                        value={employeeId}
                        onChange={e => setEmployeeId(e.target.value)}
                        className="mt-1 w-full p-2 border bg-white rounded-md"
                        required
                        disabled={!!salary} // Disable changing employee on edit
                    >
                        <option value="">Pilih Karyawan</option>
                        {employees.map(e => <option key={e.id} value={e.id}>{e.name}</option>)}
                    </select>
                </div>
                <div>
                    <label className="block text-sm font-medium">Devisi</label>
                    <input
                        type="text"
                        value={division}
                        readOnly
                        className="mt-1 w-full p-2 border rounded-md bg-gray-100"
                    />
                </div>
                <div>
                    <label className="block text-sm font-medium">Gaji Regular/Jam (Rp.)</label>
                    <input
                        type="number"
                        value={regularRate}
                        onChange={e => setRegularRate(e.target.value)}
                        className="mt-1 w-full p-2 border rounded-md"
                        required
                    />
                </div>
                <div>
                    <label className="block text-sm font-medium">Gaji Lembur/Jam (Rp.)</label>
                    <input
                        type="number"
                        value={overtimeRate}
                        onChange={e => setOvertimeRate(e.target.value)}
                        className="mt-1 w-full p-2 border rounded-md"
                        required
                    />
                </div>
                <div className="border-t pt-4 flex justify-end">
                    <button type="submit" className="bg-pink-600 text-white py-2 px-6 rounded-lg font-bold hover:bg-pink-700">
                        Simpan
                    </button>
                </div>
            </form>
        </ReusableModal>
    );
};


// --- END: MODAL COMPONENTS ---


// Sub-komponen untuk Modal Edit Order
const EditOrderModal: React.FC<{
    order: SavedOrder;
    products: ProductData[];
    finishings: FinishingData[];
    customers: CustomerData[];
    categories: CategoryData[];
    onClose: () => void;
    onSave: (updatedOrder: SavedOrder) => void;
}> = ({ order, products, finishings, customers, categories, onClose, onSave }) => {

    const [orderItems, setOrderItems] = useState<OrderItemData[]>(order.orderItems);
    const [customer, setCustomer] = useState(order.customer);
    const [orderDate, setOrderDate] = useState(order.orderDate);
    const [totalPrice, setTotalPrice] = useState(order.totalPrice);
    const [hasPricingChanges, setHasPricingChanges] = useState(false);

    const productsMap = useMemo(() => new Map(products.map(p => [p.id, p])), [products]);
    const categoriesMap = useMemo(() => new Map(categories.map(c => [c.name, c])), [categories]);
    const customersMap = useMemo(() => new Map(customers.map(c => [c.name, c])), [customers]);
    const finishingsMap = useMemo(() => new Map(finishings.map(f => [f.name, f])), [finishings]);

    const sortedProducts = useMemo(() => {
        return [...products].sort((a, b) => a.name.localeCompare(b.name, 'id', { sensitivity: 'base' }));
    }, [products]);

    const sortedFinishings = useMemo(() => {
        return [...finishings].sort((a, b) => {
            const isATanpa = a.name.trim().toLowerCase() === 'tanpa finishing';
            const isBTanpa = b.name.trim().toLowerCase() === 'tanpa finishing';
            if (isATanpa && !isBTanpa) return -1;
            if (!isATanpa && isBTanpa) return 1;
            return a.name.localeCompare(b.name, 'id', { sensitivity: 'base' });
        });
    }, [finishings]);

    const masterCalculatedTotal = useMemo(
        () => calculateMasterOrderTotal(orderItems, customer, productsMap, categoriesMap, customersMap, finishingsMap),
        [orderItems, customer, productsMap, categoriesMap, customersMap, finishingsMap]
    );

    const hasEditPriceDrift = !hasPricingChanges && Math.abs(order.totalPrice - masterCalculatedTotal) >= 500;

    useEffect(() => {
        if (!hasPricingChanges) {
            setTotalPrice(order.totalPrice);
            return;
        }
        setTotalPrice(
            calculateOrderTotalFromItems(orderItems, customer, productsMap, categoriesMap, customersMap, finishingsMap)
        );
    }, [orderItems, customer, productsMap, categoriesMap, customersMap, finishingsMap, hasPricingChanges, order.totalPrice]);

    const handleRecalculateToMaster = () => {
        if (!window.confirm(`Hitung ulang harga order ${order.id} mengikuti tarif Data Master terbaru (${new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(masterCalculatedTotal)})?`)) {
            return;
        }
        const restamped = stampOrderItemsWithSnapshots(
            orderItems,
            customer,
            productsMap,
            categoriesMap,
            customersMap,
            finishingsMap,
            { forceMaster: true }
        );
        setOrderItems(restamped);
        setHasPricingChanges(true);
    };

    const freezeLegacySiblingItems = (items: OrderItemData[], excludeId?: number): OrderItemData[] => {
        if (hasPricingChanges) return items;
        const locked = resolveLockedOrderItemTotals(
            items,
            order.totalPrice,
            order.customer,
            productsMap,
            categoriesMap,
            customersMap,
            finishingsMap
        );
        const nowIso = new Date().toISOString();
        return items.map((item, idx) => {
            if (excludeId !== undefined && item.id === excludeId) return item;
            if (hasOrderItemSnapshot(item)) return item;
            return {
                ...item,
                lineTotalSnapshot: locked.itemTotals[idx] ?? 0,
                priceLockedAt: nowIso,
            };
        });
    };

    const handleItemChange = (id: number, field: keyof Omit<OrderItemData, 'id'>, value: string | number) => {
        const isPricingField = field === 'productId' || field === 'finishing' || field === 'length' || field === 'width' || field === 'qty';
        const baseItems = isPricingField ? freezeLegacySiblingItems(orderItems, id) : orderItems;
        let newItems = baseItems.map(item => {
            if (item.id !== id) return item;
            const updated: OrderItemData = { ...item, [field]: value };
            if (field === 'productId' || field === 'finishing') {
                delete updated.unitPriceSnapshot;
                delete updated.finishingPriceSnapshot;
                delete updated.lineTotalSnapshot;
                delete updated.customPrice;
                delete updated.priceLockedAt;
            }
            if (field === 'productId') {
                delete updated.costUnitSnapshot;
                delete updated.costGroupIdSnapshot;
                delete updated.costSnapshotSource;
                delete updated.costSnapshotAt;
            }
            return updated;
        });
        if (isPricingField) {
            setHasPricingChanges(true);
        }
        if (field === 'productId') {
            const selectedProduct = products.find(p => p.id === value);
            const categoryInfo = categories.find(c => c.name === selectedProduct?.category);
            const isAreaBased = categoryInfo?.unitType === 'Per Luas';
            if (!isAreaBased) {
                newItems = newItems.map(item => item.id === id ? { ...item, length: '1', width: '1' } : item);
            }
        }
        setOrderItems(newItems);
    };

    const addItem = () => {
        const baseItems = freezeLegacySiblingItems(orderItems);
        setHasPricingChanges(true);
        setOrderItems([...baseItems, { 
            id: Date.now(), 
            productId: products.length > 0 ? products[0].id : null, 
            finishing: 'Tanpa Finishing', 
            description: '', 
            length: '1', 
            width: '1', 
            qty: 1 
        }]);
    };

    const removeItem = (id: number) => {
        if (orderItems.length > 1) {
            const baseItems = freezeLegacySiblingItems(orderItems, id);
            setHasPricingChanges(true);
            setOrderItems(baseItems.filter(item => item.id !== id));
        }
    };

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        const orderDetails = orderItems.map(item => {
            const product = products.find(p => p.id === item.productId);
            if (!product) return '';
            
            const categoryInfo = categories.find(c => c.name === product.category);
            const isArea = categoryInfo?.unitType === 'Per Luas';

            const description = item.description || 'Tanpa deskripsi';
            const material = product.name;
            const size = isArea ? `${item.length}X${item.width}` : '-';
            const quantity = `${item.qty} Pcs`;
            
            return `${description} - ${material} - ${size} - ${quantity}`;
        }).filter(Boolean).join('\n');

        const finalOrderItems = hasPricingChanges
            ? stampOrderItemsWithSnapshots(orderItems, customer, productsMap, categoriesMap, customersMap, finishingsMap)
            : orderItems;
        const finalTotalPrice = hasPricingChanges
            ? calculateOrderTotalFromItems(finalOrderItems, customer, productsMap, categoriesMap, customersMap, finishingsMap)
            : order.totalPrice;

        const updatedOrder: SavedOrder = {
            id: order.id,
            customer,
            orderDate,
            orderItems: finalOrderItems,
            details: orderDetails || 'Tidak ada detail',
            totalPrice: finalTotalPrice,
        };
        onSave(updatedOrder);
    };

    return (
        <ReusableModal title={`Edit Order ${order.id}`} onClose={onClose} maxWidth="max-w-3xl">
            <form onSubmit={handleSubmit} className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                        <label htmlFor="order-date" className="block text-sm font-medium">Tanggal</label>
                        <input type="date" id="order-date" value={orderDate} onChange={(e) => setOrderDate(e.target.value)} className="mt-1 w-full p-2 border rounded-md" />
                    </div>
                    <div>
                        <label htmlFor="customer" className="block text-sm font-medium">Pelanggan</label>
                        <select id="customer" value={customer} onChange={(e) => { setCustomer(e.target.value); setHasPricingChanges(true); }} className="mt-1 w-full p-2 border bg-white rounded-md">
                            {customers.map(c => <option key={c.id} value={c.name}>{c.name}</option>)}
                        </select>
                    </div>
                </div>

                {orderItems.map((item, index) => {
                    const selectedProduct = products.find(p => p.id === item.productId);
                    const category = categories.find(c => c.name === selectedProduct?.category);
                    const isAreaBased = category?.unitType === 'Per Luas';
                    return (
                        <div key={item.id} className="border-t pt-6 space-y-4 relative">
                            <h3 className="font-semibold text-gray-700">Detail Pesanan #{index + 1}</h3>
                            {orderItems.length > 1 && (<button type="button" onClick={() => removeItem(item.id)} className="absolute top-4 right-0 text-red-500 hover:text-red-700 p-1"><TrashIcon /></button>)}
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                <div>
                                    <label className="block text-sm font-medium">Bahan</label>
                                    <select value={item.productId ?? ''} onChange={(e) => handleItemChange(item.id, 'productId', parseInt(e.target.value))} className="mt-1 w-full p-2 border bg-white rounded-md" required>
                                        <option value="">Pilih Bahan</option>
                                        {sortedProducts.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-sm font-medium">Finishing</label>
                                    <select value={item.finishing} onChange={(e) => handleItemChange(item.id, 'finishing', e.target.value)} className="mt-1 w-full p-2 border bg-white rounded-md">
                                        {sortedFinishings.map(f => <option key={f.id} value={f.name}>{f.name}</option>)}
                                    </select>
                                </div>
                            </div>
                            <div><label className="block text-sm font-medium">Deskripsi</label><textarea value={item.description} onChange={(e) => handleItemChange(item.id, 'description', e.target.value)} rows={2} className="mt-1 w-full p-2 border rounded-md"></textarea></div>
                            <div className="grid grid-cols-3 gap-4">
                                <div><label className="block text-sm font-medium">Panjang (m)</label><input type="number" value={item.length} onChange={(e) => handleItemChange(item.id, 'length', e.target.value)} className={`mt-1 w-full p-2 border rounded-md ${!isAreaBased && 'bg-gray-100'}`} step="0.01" min="0" disabled={!isAreaBased}/></div>
                                <div><label className="block text-sm font-medium">Lebar (m)</label><input type="number" value={item.width} onChange={(e) => handleItemChange(item.id, 'width', e.target.value)} className={`mt-1 w-full p-2 border rounded-md ${!isAreaBased && 'bg-gray-100'}`} step="0.01" min="0" disabled={!isAreaBased}/></div>
                                <div><label className="block text-sm font-medium">Qty</label><input type="number" value={item.qty} onChange={(e) => handleItemChange(item.id, 'qty', parseInt(e.target.value, 10) || 1)} className="mt-1 w-full p-2 border rounded-md" min="1" /></div>
                            </div>
                        </div>
                    );
                })}
                
                <div><button type="button" onClick={addItem} className="w-full flex items-center justify-center py-2 px-4 border-2 border-dashed rounded-lg text-sm font-medium text-gray-600 hover:bg-gray-50"><PlusCircleIcon className="mr-2"/>Tambah Item</button></div>

                {hasEditPriceDrift && (
                    <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2">
                        <div>
                            <span className="font-semibold">Harga Lama Dikunci:</span> Tarif master saat ini berbeda (tarif baru:{' '}
                            <strong>{new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(masterCalculatedTotal)}</strong>).
                            Total nota tetap dikunci ke nominal lama kecuali Anda hitung ulang.
                        </div>
                        <button
                            type="button"
                            onClick={handleRecalculateToMaster}
                            className="px-3 py-1.5 rounded-md bg-amber-600 text-white font-semibold hover:bg-amber-700 whitespace-nowrap"
                        >
                            Gunakan Tarif Master Terbaru
                        </button>
                    </div>
                )}

                <div className="border-t pt-6 flex justify-between items-center">
                    <div><p className="text-sm">Estimasi Total</p><p className="text-2xl font-bold text-pink-600">{new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(totalPrice)}</p></div>
                    <button type="submit" className="bg-pink-600 text-white py-3 px-8 rounded-lg font-bold hover:bg-pink-700">Simpan Perubahan</button>
                </div>
            </form>
        </ReusableModal>
    );
};

// Sub-komponen untuk Modal Edit Produk
const EditProductModal: React.FC<{
    product: ProductData;
    initialMeta?: ProductCostMeta;
    costGroups: ProductCostGroup[];
    categories: CategoryData[];
    onClose: () => void;
    onSave: (updatedProduct: ProductData, costPrice?: number, costGroupId?: string) => void;
}> = ({ product, initialMeta, costGroups, categories, onClose, onSave }) => {
    const [formData, setFormData] = useState<ProductData>(product);
    const hasInitialGroup = Boolean(initialMeta?.costGroupId && costGroups.some(g => g.id === initialMeta.costGroupId));
    const [costMode, setCostMode] = useState<'group' | 'manual'>(hasInitialGroup ? 'group' : 'manual');
    const [selectedGroupId, setSelectedGroupId] = useState<string>(hasInitialGroup ? (initialMeta?.costGroupId || '') : '');
    const [costPrice, setCostPrice] = useState<string>(initialMeta?.costPrice && initialMeta.costPrice > 0 ? String(initialMeta.costPrice) : '');

    const selectedCategoryUnit = useMemo(
        () => categories.find(c => c.name === formData.category)?.unitType || 'Per Buah',
        [categories, formData.category]
    );

    const selectedGroup = useMemo(
        () => costGroups.find(g => g.id === selectedGroupId),
        [costGroups, selectedGroupId]
    );

    const sortedGroups = useMemo(() => {
        return [...costGroups].sort((a, b) => {
            const aMatch = a.unitType === selectedCategoryUnit ? 0 : 1;
            const bMatch = b.unitType === selectedCategoryUnit ? 0 : 1;
            if (aMatch !== bMatch) return aMatch - bMatch;
            return a.name.localeCompare(b.name, 'id', { sensitivity: 'base' });
        });
    }, [costGroups, selectedCategoryUnit]);

    const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
        const { name, value } = e.target;
        setFormData(prev => ({ ...prev, [name]: value }));
    };

    const handlePriceChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const { name, value } = e.target;
        const priceLevel = name as keyof ProductData['price'];
        setFormData(prev => ({
            ...prev,
            price: {
                ...prev.price,
                [priceLevel]: Number(value) || 0,
            }
        }));
    };

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (costMode === 'group' && selectedGroupId) {
            onSave(formData, undefined, selectedGroupId);
        } else {
            const numericCost = costPrice.trim() === '' ? 0 : Math.max(0, Number(costPrice) || 0);
            onSave(formData, numericCost, '');
        }
    };

    const commonInputClass = "mt-1 w-full p-2 border border-gray-300 rounded-md";

    return (
        <ReusableModal title={`Edit Produk ${product.name}`} onClose={onClose}>
            <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                    <label className="block text-sm font-medium">Nama Produk/Layanan</label>
                    <input name="name" value={formData.name} onChange={handleChange} className={commonInputClass} required />
                </div>
                <div>
                    <label className="block text-sm font-medium">Kategori</label>
                    <select name="category" value={formData.category} onChange={handleChange} className={commonInputClass} required>
                        {categories.map(c => <option key={c.id} value={c.name}>{c.name}</option>)}
                    </select>
                </div>
                <div>
                  <label className="text-sm font-medium">Harga</label>
                  <div className="grid grid-cols-3 gap-2 mt-1">
                    <input name="endCustomer" type="number" placeholder="End Customer" value={formData.price.endCustomer} onChange={handlePriceChange} className="w-full p-2 border border-gray-300 rounded-md" required />
                    <input name="retail" type="number" placeholder="Retail" value={formData.price.retail} onChange={handlePriceChange} className="w-full p-2 border border-gray-300 rounded-md" required />
                    <input name="grosir" type="number" placeholder="Grosir" value={formData.price.grosir} onChange={handlePriceChange} className="w-full p-2 border border-gray-300 rounded-md" required />
                    <input name="reseller" type="number" placeholder="Reseller" value={formData.price.reseller} onChange={handlePriceChange} className="w-full p-2 border border-gray-300 rounded-md" required />
                    <input name="corporate" type="number" placeholder="Corporate" value={formData.price.corporate} onChange={handlePriceChange} className="w-full p-2 border border-gray-300 rounded-md" required />
                  </div>
                </div>
                <div className="pt-2 border-t border-gray-100 space-y-2">
                    <div className="flex items-center justify-between">
                        <label className="block text-sm font-medium text-gray-700">
                            Estimasi Modal / HPP ({selectedCategoryUnit === 'Per Luas' ? 'per m²' : 'per pcs/unit'})
                        </label>
                        {costGroups.length > 0 && (
                            <div className="inline-flex rounded-md border border-gray-300 overflow-hidden text-xs">
                                <button
                                    type="button"
                                    onClick={() => setCostMode('group')}
                                    className={`px-2.5 py-1 font-medium ${costMode === 'group' ? 'bg-pink-600 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'}`}
                                >
                                    Ikut Grup
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setCostMode('manual')}
                                    className={`px-2.5 py-1 font-medium ${costMode === 'manual' ? 'bg-pink-600 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'}`}
                                >
                                    Manual
                                </button>
                            </div>
                        )}
                    </div>
                    {costMode === 'group' && costGroups.length > 0 ? (
                        <div>
                            <select
                                value={selectedGroupId}
                                onChange={e => setSelectedGroupId(e.target.value)}
                                className={`${commonInputClass} bg-white`}
                            >
                                <option value="">-- Pilih Grup Modal Bahan --</option>
                                {sortedGroups.map(g => (
                                    <option key={g.id} value={g.id}>
                                        {g.name} — Rp {g.costPrice.toLocaleString('id-ID')}/{g.unitType === 'Per Luas' ? 'm²' : 'pcs'} ({g.unitType})
                                    </option>
                                ))}
                            </select>
                            {selectedGroup && selectedGroup.unitType !== selectedCategoryUnit && (
                                <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded px-2 py-1 mt-1">
                                    Perhatian: Produk ini bertipe <strong>{selectedCategoryUnit}</strong>, sedangkan grup dipilih bertipe <strong>{selectedGroup.unitType}</strong>.
                                </p>
                            )}
                        </div>
                    ) : (
                        <input
                            type="number"
                            min="0"
                            value={costPrice}
                            onChange={e => setCostPrice(e.target.value)}
                            placeholder="Kosongkan atau isi 0 jika belum ada"
                            className={commonInputClass}
                        />
                    )}
                    <p className="text-[11px] text-gray-500">
                        Digunakan untuk estimasi HPP &amp; Margin di Laporan Penjualan per Kategori.
                    </p>
                </div>
                <div className="border-t pt-4 flex justify-end">
                    <button type="submit" className="bg-pink-600 text-white py-2 px-6 rounded-lg font-bold hover:bg-pink-700">Simpan Perubahan</button>
                </div>
            </form>
        </ReusableModal>
    );
};


// Komponen Utama
interface ManagementProps {
  allOrders: SavedOrder[];
  products: ProductData[];
  productCostMetadata?: Record<number, ProductCostMeta>;
  productCostGroups?: ProductCostGroup[];
  finishings: FinishingData[];
  customers: CustomerData[];
  categories: CategoryData[];
  inventory: InventoryItem[];
  inventoryMetadata?: Record<number, InventoryItemMeta>;
  suppliers: SupplierData[];
  expenses: ExpenseItem[];
  expenseMetadata?: Record<number, ExpenseMetadata>;
  payrollExpenseLinks?: Record<string, PayrollExpenseLink>;
  paymentMethods?: PaymentMethod[];
  storeCashSnapshot?: StoreCashSnapshot;
  cashDrawerState?: CashDrawerState;
  cashDrawerLogs?: CashDrawerLog[];
  accountBalancesMeta?: Record<string, AccountBalanceMeta>;
  ownerMonthlyClosings?: OwnerMonthlyClosing[];
  employees: EmployeeData[];
  salaries: SalaryData[];
  attendance?: AttendanceData[];
  payrollRecords?: PayrollRecord[];
  menuPermissions: string[];
  userLevel?: UserLevel;
  isTenantOwner?: boolean;
  onUpdateOrder: (updatedOrder: SavedOrder) => void;
  onDeleteOrder: (orderId: string) => void;
  onUpdateProduct: (updatedProduct: ProductData, costPrice?: number, costGroupId?: string) => void;
  onDeleteProduct: (productId: number) => void;
  onUpdateCategory: (data: CategoryData) => void;
  onDeleteCategory: (id: number) => void;
  onUpdateFinishing: (data: FinishingData) => void;
  onDeleteFinishing: (id: number) => void;
  onUpdateCustomer: (data: CustomerData) => void;
  onDeleteCustomer: (id: number) => void;
  onUpdateSupplier: (data: SupplierData) => void;
  onDeleteSupplier: (id: number) => void;
  onUpdateExpense: (data: ExpenseItem, metadata?: ExpenseMetadata, auditMeta?: FinancialAuditMeta) => Promise<boolean> | boolean | void;
  onDeleteExpense: (id: number) => void;
  onUpdateEmployee: (data: EmployeeData) => void;
  onDeleteEmployee: (id: number) => void;
  onDeleteEmployeesBatch?: (ids: number[], options?: { cleanupRelatedPayroll?: boolean }) => Promise<{ ok: boolean; error?: string }>;
  onAddSalary: (data: Omit<SalaryData, 'id'>) => void;
  onUpdateSalary: (data: SalaryData) => void;
  onDeleteSalary: (id: number) => void;
  onAddInventoryItem: (newItem: Omit<InventoryItem, 'id'>, meta?: Partial<InventoryItemMeta>) => void;
  onUpdateInventoryItem: (updatedItem: InventoryItem, meta?: Partial<InventoryItemMeta>) => void;
  onDeleteInventoryItem: (itemId: number) => void;
  isDemoMode?: boolean;
  isFullHistoryLoaded?: boolean;
  loadedCutoffYmd?: string;
  loadedHistoryRanges?: DateRangeWindow[];
  onLoadHistoryPeriod?: (params: {
    startDate: string;
    endDate: string;
    includeOrders?: boolean;
    includeReceivables?: boolean;
    includeExpenses?: boolean;
    includeExpenseMeta?: boolean;
  }) => Promise<PeriodLoadSummary>;
  onSearchOrdersHistory?: (params: {
    query?: string;
    startDate?: string;
    endDate?: string;
    limit?: number;
  }) => Promise<HistorySearchSummary>;
  onSearchExpensesHistory?: (params: {
    query?: string;
    startDate?: string;
    endDate?: string;
    limit?: number;
  }) => Promise<HistorySearchSummary>;
  onSearchMasterData?: (params: {
    tab: 'products' | 'categories' | 'finishings' | 'customers' | 'suppliers' | 'karyawan';
    query: string;
    limit?: number;
  }) => Promise<HistorySearchSummary>;
}

const TABS = [
    { key: 'penjualan', label: 'Order' },
    { key: 'produk', label: 'Produk' },
    { key: 'stok', label: 'Stok' },
    { key: 'kategori', label: 'Kategori' },
    { key: 'finishing', label: 'Finishing' },
    { key: 'pelanggan', label: 'Pelanggan' },
    { key: 'supplier', label: 'Supplier' },
    { key: 'pengeluaran', label: 'Pengeluaran' },
    { key: 'karyawan', label: 'Karyawan' },
    { key: 'gaji', label: 'Gaji' },
];

const Management: React.FC<ManagementProps> = ({ 
    allOrders, products, productCostMetadata = {}, productCostGroups = [], finishings, customers, categories, 
    inventory, inventoryMetadata = {}, suppliers, expenses, expenseMetadata = {}, payrollExpenseLinks = {},
    paymentMethods = [], storeCashSnapshot, cashDrawerState, cashDrawerLogs = [], accountBalancesMeta, ownerMonthlyClosings = [],
    employees, salaries, attendance = [], payrollRecords = [],
    menuPermissions, userLevel, isTenantOwner = false, onUpdateOrder, onDeleteOrder, onUpdateProduct, onDeleteProduct,
    onUpdateCategory, onDeleteCategory,
    onUpdateFinishing, onDeleteFinishing, onUpdateCustomer,
    onDeleteCustomer, onUpdateSupplier, onDeleteSupplier,
    onUpdateExpense, onDeleteExpense, onUpdateEmployee, onDeleteEmployee, onDeleteEmployeesBatch,
    onAddSalary, onUpdateSalary, onDeleteSalary,
    onAddInventoryItem, onUpdateInventoryItem, onDeleteInventoryItem,
    isDemoMode = false,
    isFullHistoryLoaded = true,
    loadedCutoffYmd = '',
    loadedHistoryRanges = [],
    onLoadHistoryPeriod,
    onSearchOrdersHistory,
    onSearchExpensesHistory,
    onSearchMasterData,
}) => {
    const accessibleTabs = useMemo(() => TABS.filter(tab => menuPermissions.includes(`managementData/${tab.key}`)), [menuPermissions]);
    const canEditExpenseFunding = Boolean(
        isDemoMode || isTenantOwner || userLevel === 'Admin' || userLevel === 'Office' || userLevel === 'Kasir'
    );
    const [activeTab, setActiveTab] = useState(accessibleTabs.length > 0 ? accessibleTabs[0].key : '');
    const [searchQuery, setSearchQuery] = useState('');
    const [filterStartDate, setFilterStartDate] = useState('');
    const [filterEndDate, setFilterEndDate] = useState('');
    const [isLoadingServer, setIsLoadingServer] = useState(false);
    const [serverNotice, setServerNotice] = useState<string | null>(null);
    const [currentPage, setCurrentPage] = useState(1);
    const [sortConfig, setSortConfig] = useState<{ key: string; order: 'asc' | 'desc' } | null>(null);

    const [editingOrder, setEditingOrder] = useState<SavedOrder | null>(null);
    const [editingProduct, setEditingProduct] = useState<ProductData | null>(null);
    const [editingCategory, setEditingCategory] = useState<CategoryData | null>(null);
    const [editingFinishing, setEditingFinishing] = useState<FinishingData | null>(null);
    const [editingCustomer, setEditingCustomer] = useState<CustomerData | null>(null);
    const [editingSupplier, setEditingSupplier] = useState<SupplierData | null>(null);
    const [editingExpense, setEditingExpense] = useState<ExpenseItem | null>(null);
    const [editingEmployee, setEditingEmployee] = useState<EmployeeData | null>(null);
    const [salaryModalState, setSalaryModalState] = useState<{ isOpen: boolean, data?: SalaryData | null }>({ isOpen: false });
    const [editingInventory, setEditingInventory] = useState<InventoryItem | null>(null);
    const [isAddingInventory, setIsAddingInventory] = useState(false);
    const [selectedEmployeeIds, setSelectedEmployeeIds] = useState<number[]>([]);
    const [employeeDeleteConfirm, setEmployeeDeleteConfirm] = useState<EmployeeData[] | null>(null);
    const [cleanupRelatedPayroll, setCleanupRelatedPayroll] = useState(true);
    const [isDeletingEmployees, setIsDeletingEmployees] = useState(false);
    const [employeeDeleteNotice, setEmployeeDeleteNotice] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
    
    useEffect(() => {
        if (accessibleTabs.length > 0 && !accessibleTabs.some(t => t.key === activeTab)) {
            setActiveTab(accessibleTabs[0].key);
        }
    }, [accessibleTabs, activeTab]);

    useEffect(() => {
        setSearchQuery('');
        setFilterStartDate('');
        setFilterEndDate('');
        setServerNotice(null);
        setCurrentPage(1);
        setSortConfig(null);
        setSelectedEmployeeIds([]);
    }, [activeTab]);
    
    useEffect(() => {
        setCurrentPage(1);
    }, [searchQuery, filterStartDate, filterEndDate, sortConfig]);

    const isTransactionalTab = activeTab === 'penjualan' || activeTab === 'pengeluaran';
    const isSelectedPeriodCovered = useMemo(() => {
        if (isDemoMode || isFullHistoryLoaded || !isTransactionalTab) return true;
        if (!filterStartDate) return true;
        return isDateRangeCovered(filterStartDate, filterEndDate || undefined, loadedCutoffYmd, loadedHistoryRanges, isFullHistoryLoaded);
    }, [isDemoMode, isFullHistoryLoaded, isTransactionalTab, filterStartDate, filterEndDate, loadedCutoffYmd, loadedHistoryRanges]);

    const handleLoadManagementPeriod = async () => {
        if (isDemoMode || !onLoadHistoryPeriod || !filterStartDate) return;
        const effectiveEnd = filterEndDate || new Date().toISOString().substring(0, 10);
        setIsLoadingServer(true);
        setServerNotice(null);
        try {
            const res = await onLoadHistoryPeriod({
                startDate: filterStartDate,
                endDate: effectiveEnd,
                includeOrders: activeTab === 'penjualan',
                includeReceivables: activeTab === 'penjualan',
                includeExpenses: activeTab === 'pengeluaran',
                includeExpenseMeta: activeTab === 'pengeluaran',
            });
            if (res.message) setServerNotice(res.message);
        } finally {
            setIsLoadingServer(false);
        }
    };

    const masterTabMap: Record<string, 'products' | 'categories' | 'finishings' | 'customers' | 'suppliers' | 'karyawan'> = {
        produk: 'products',
        kategori: 'categories',
        finishing: 'finishings',
        pelanggan: 'customers',
        supplier: 'suppliers',
        karyawan: 'karyawan',
    };

    const canServerSearchActiveTab =
        !isDemoMode &&
        ((activeTab === 'penjualan' && Boolean(onSearchOrdersHistory)) ||
            (activeTab === 'pengeluaran' && Boolean(onSearchExpensesHistory)) ||
            (Boolean(masterTabMap[activeTab]) && Boolean(onSearchMasterData)));

    const handleServerSearchActiveTab = async () => {
        if (isDemoMode || !searchQuery.trim()) return;
        setIsLoadingServer(true);
        setServerNotice(null);
        try {
            if (activeTab === 'penjualan' && onSearchOrdersHistory) {
                const res = await onSearchOrdersHistory({
                    query: searchQuery.trim(),
                    startDate: filterStartDate || undefined,
                    endDate: filterEndDate || undefined,
                    limit: 200,
                });
                if (res.message) setServerNotice(res.message);
            } else if (activeTab === 'pengeluaran' && onSearchExpensesHistory) {
                const res = await onSearchExpensesHistory({
                    query: searchQuery.trim(),
                    startDate: filterStartDate || undefined,
                    endDate: filterEndDate || undefined,
                    limit: 200,
                });
                if (res.message) setServerNotice(res.message);
            } else if (masterTabMap[activeTab] && onSearchMasterData) {
                const res = await onSearchMasterData({
                    tab: masterTabMap[activeTab],
                    query: searchQuery.trim(),
                    limit: 200,
                });
                if (res.message) setServerNotice(res.message);
            }
        } finally {
            setIsLoadingServer(false);
        }
    };

    const requestSort = (key: string) => {
        let order: 'asc' | 'desc' = 'asc';
        if (sortConfig && sortConfig.key === key && sortConfig.order === 'asc') {
            order = 'desc';
        }
        setSortConfig({ key, order });
    };

    // --- Handlers ---
    const handleSaveOrder = (updatedOrder: SavedOrder) => {
        onUpdateOrder(updatedOrder);
        setEditingOrder(null);
        alert(`Order ${updatedOrder.id} berhasil diperbarui.`);
    };
    const handleDeleteOrder = (orderId: string) => {
        if (window.confirm(`Apakah Anda yakin ingin menghapus seluruh order ${orderId}? Tindakan ini tidak dapat dibatalkan.`)) {
            onDeleteOrder(orderId);
        }
    };
    const handleSaveProduct = (updatedProduct: ProductData, costPrice?: number, costGroupId?: string) => {
        onUpdateProduct(updatedProduct, costPrice, costGroupId);
        setEditingProduct(null);
        alert(`Produk ${updatedProduct.name} berhasil diperbarui.`);
    };
     const handleDeleteItem = (type: string, id: number | string, name: string) => {
        if (activeTab === 'karyawan') {
            const target = employees.find(e => e.id === Number(id));
            if (target) {
                setCleanupRelatedPayroll(true);
                setEmployeeDeleteConfirm([target]);
            }
            return;
        }
        if (window.confirm(`Apakah Anda yakin ingin menghapus ${type} "${name}"?`)) {
            switch(activeTab) {
                case 'produk': onDeleteProduct(id as number); break;
                case 'stok': onDeleteInventoryItem(id as number); break;
                case 'kategori': onDeleteCategory(id as number); break;
                case 'finishing': onDeleteFinishing(id as number); break;
                case 'pelanggan': onDeleteCustomer(id as number); break;
                case 'supplier': onDeleteSupplier(id as number); break;
                case 'pengeluaran': onDeleteExpense(id as number); break;
                case 'gaji': onDeleteSalary(id as number); break;
            }
        }
    };

    const handleConfirmDeleteEmployees = async () => {
        if (!employeeDeleteConfirm || employeeDeleteConfirm.length === 0) return;
        const ids = employeeDeleteConfirm.map(e => e.id);
        setIsDeletingEmployees(true);
        setEmployeeDeleteNotice(null);
        try {
            if (onDeleteEmployeesBatch) {
                const res = await onDeleteEmployeesBatch(ids, { cleanupRelatedPayroll });
                if (!res.ok) {
                    setEmployeeDeleteNotice({ type: 'error', message: res.error || 'Gagal menghapus data karyawan.' });
                } else {
                    const idSet = new Set(ids);
                    setSelectedEmployeeIds(prev => prev.filter(id => !idSet.has(id)));
                    setEmployeeDeleteNotice({
                        type: 'success',
                        message: `${ids.length} karyawan berhasil dihapus${cleanupRelatedPayroll ? ' beserta data gaji/absensi/ringkasan gaji terkait' : ''}.`,
                    });
                }
            } else {
                ids.forEach(id => onDeleteEmployee(id));
                const idSet = new Set(ids);
                setSelectedEmployeeIds(prev => prev.filter(id => !idSet.has(id)));
            }
        } finally {
            setIsDeletingEmployees(false);
            setEmployeeDeleteConfirm(null);
        }
    };
    const handleSaveInventory = (data: InventoryItem | Omit<InventoryItem, 'id'>, meta: Partial<InventoryItemMeta>) => {
        if ('id' in data) {
            onUpdateInventoryItem(data, meta);
        } else {
            onAddInventoryItem(data as Omit<InventoryItem, 'id'>, meta);
        }
        setEditingInventory(null);
        setIsAddingInventory(false);
    };

    const handleSaveCategory = (data: CategoryData) => { onUpdateCategory(data); setEditingCategory(null); };
    const handleSaveFinishing = (data: FinishingData) => { onUpdateFinishing(data); setEditingFinishing(null); };
    const handleSaveCustomer = (data: CustomerData) => { onUpdateCustomer(data); setEditingCustomer(null); };
    const handleSaveSupplier = (data: SupplierData) => { onUpdateSupplier(data); setEditingSupplier(null); };
    const handleSaveExpense = async (data: ExpenseItem, metadata: ExpenseMetadata, auditMeta: FinancialAuditMeta) => {
        const res = await onUpdateExpense(data, metadata, auditMeta);
        if (res !== false) {
            setEditingExpense(null);
        }
        return res !== false;
    };
    const handleSaveEmployee = (data: EmployeeData) => { onUpdateEmployee(data); setEditingEmployee(null); };
    
    const handleSaveSalary = (data: SalaryData | Omit<SalaryData, 'id'>) => {
        if ('id' in data) {
            onUpdateSalary(data);
        } else {
            const existing = salaries.find(s => s.employeeId === data.employeeId);
            if (existing) {
                alert('Data gaji untuk karyawan ini sudah ada. Silakan edit data yang sudah ada.');
                return;
            }
            onAddSalary(data);
        }
        setSalaryModalState({ isOpen: false });
    };

    
    const MANAGEMENT_TAB_DESCRIPTIONS: Record<string, string> = {
        penjualan: 'Telusuri dan kelola catatan nota order yang tersimpan pada sistem.',
        produk: 'Kelola data produk atau layanan yang tercatat di katalog sistem.',
        stok: 'Pantau dan kelola catatan stok bahan atau barang pada sistem.',
        kategori: 'Kelola daftar kategori produk atau layanan yang tersedia.',
        finishing: 'Kelola daftar jenis finishing beserta pengaturannya.',
        pelanggan: 'Telusuri dan kelola data pelanggan yang tersimpan.',
        supplier: 'Telusuri dan kelola data pemasok bahan atau barang.',
        pengeluaran: 'Telusuri dan kelola catatan pengeluaran yang tercatat di sistem.',
        karyawan: 'Kelola data profil karyawan yang terdaftar pada sistem.',
        gaji: 'Telusuri dan kelola catatan rekap gaji karyawan pada sistem.',
    };

    const TabButton: React.FC<{ tabKey: string; label: string }> = ({ tabKey, label }) => (
        <button
            onClick={() => setActiveTab(tabKey)}
            title={MANAGEMENT_TAB_DESCRIPTIONS[tabKey]}
            className={`${ activeTab === tabKey ? 'border-pink-500 text-pink-600' : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300' } whitespace-nowrap py-4 px-1 border-b-2 font-medium text-sm transition-colors`}
        >
            {label}
        </button>
    );
    
    const getSearchPlaceholder = () => {
        switch(activeTab) {
            case 'penjualan': return 'Cari nota, pelanggan, atau deskripsi...';
            case 'produk': return 'Cari nama atau kategori produk...';
            case 'stok': return 'Cari nama atau SKU item...';
            case 'pelanggan': return 'Cari nama atau kontak pelanggan...';
            case 'supplier': return 'Cari nama atau narahubung supplier...';
            case 'pengeluaran': return 'Cari nama atau kategori pengeluaran...';
            case 'karyawan': return 'Cari nama atau kontak karyawan...';
            case 'gaji': return 'Cari nama karyawan...';
            default: return 'Cari...';
        }
    };
    
    const ActionButtons: React.FC<{ onEdit: () => void, onDelete: () => void }> = ({ onEdit, onDelete }) => (
        <td className="py-4 px-4 whitespace-nowrap text-sm space-x-2">
            <button onClick={onEdit} title="Ubah atau hapus catatan data pada baris ini sesuai hak akses" className="p-1.5 text-gray-500 hover:text-blue-600"><PencilIcon className="h-4 w-4" /></button>
            <button onClick={onDelete} title="Ubah atau hapus catatan data pada baris ini sesuai hak akses" className="p-1.5 text-gray-500 hover:text-red-600"><TrashIcon className="h-4 w-4" /></button>
        </td>
    );

    const { paginatedData, totalItems } = useMemo(() => {
        const lowerCaseQuery = searchQuery.toLowerCase();
        let data: any[] = [];

        switch (activeTab) {
            case 'penjualan':
                data = [...allOrders].filter(order => {
                    if (filterStartDate && order.orderDate < filterStartDate) return false;
                    if (filterEndDate && order.orderDate > filterEndDate) return false;
                    return (
                        order.id.toLowerCase().includes(lowerCaseQuery) ||
                        order.customer.toLowerCase().includes(lowerCaseQuery) ||
                        order.details.toLowerCase().includes(lowerCaseQuery)
                    );
                });
                break;
            case 'produk': data = products.filter(p => p.name.toLowerCase().includes(lowerCaseQuery) || p.category.toLowerCase().includes(lowerCaseQuery)); break;
            case 'stok': data = inventory.filter(i => i.name.toLowerCase().includes(lowerCaseQuery) || i.sku.toLowerCase().includes(lowerCaseQuery)); break;
            case 'kategori': data = categories.filter(c => c.name.toLowerCase().includes(lowerCaseQuery)); break;
            case 'finishing': data = finishings.filter(f => f.name.toLowerCase().includes(lowerCaseQuery)); break;
            case 'pelanggan': data = customers.filter(c => c.name.toLowerCase().includes(lowerCaseQuery) || c.contact.toLowerCase().includes(lowerCaseQuery)); break;
            case 'supplier': data = suppliers.filter(s => s.name.toLowerCase().includes(lowerCaseQuery) || s.contactPerson.toLowerCase().includes(lowerCaseQuery)); break;
            case 'pengeluaran':
                data = expenses.filter(e => {
                    if (filterStartDate && e.date < filterStartDate) return false;
                    if (filterEndDate && e.date > filterEndDate) return false;
                    return e.name.toLowerCase().includes(lowerCaseQuery) || e.category.toLowerCase().includes(lowerCaseQuery);
                });
                break;
            case 'karyawan': data = employees.filter(e => e.name.toLowerCase().includes(lowerCaseQuery) || e.contact.toLowerCase().includes(lowerCaseQuery)); break;
            case 'gaji': data = salaries.filter(s => employees.find(e => e.id === s.employeeId)?.name.toLowerCase().includes(lowerCaseQuery)); break;
        }
        
        if (sortConfig) {
            data.sort((a, b) => {
                let aValue: any; let bValue: any;
                if (activeTab === 'gaji' && sortConfig.key === 'employeeName') {
                    aValue = employees.find(e => e.id === a.employeeId)?.name ?? '';
                    bValue = employees.find(e => e.id === b.employeeId)?.name ?? '';
                } else {
                    aValue = a[sortConfig.key]; bValue = b[sortConfig.key];
                }
                if (aValue == null || bValue == null) return aValue == null ? 1 : -1;
                const order = sortConfig.order === 'asc' ? 1 : -1;
                if (typeof aValue === 'number' && typeof bValue === 'number') return (aValue - bValue) * order;
                return String(aValue).localeCompare(String(bValue), 'id-ID', { numeric: true }) * order;
            });
        } else if (activeTab === 'penjualan') {
            data.sort((a, b) => new Date(b.orderDate).getTime() - new Date(a.orderDate).getTime());
        }


        const startIndex = (currentPage - 1) * ITEMS_PER_PAGE;
        return { paginatedData: data.slice(startIndex, startIndex + ITEMS_PER_PAGE), totalItems: data.length };
    }, [activeTab, searchQuery, filterStartDate, filterEndDate, currentPage, sortConfig, allOrders, products, inventory, categories, finishings, customers, suppliers, expenses, employees, salaries]);
    
    const SortableHeader: React.FC<{ label: string; sortKey: string; className?: string; }> = ({ label, sortKey, className }) => {
        const isSorted = sortConfig?.key === sortKey;
        const sortIcon = isSorted ? (sortConfig.order === 'asc' ? '▲' : '▼') : '↕';
        const iconColor = isSorted ? 'text-gray-800' : 'text-gray-300';
    
        return (
            <th className={`py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase tracking-wider cursor-pointer hover:bg-gray-100 select-none ${className || ''}`} onClick={() => requestSort(sortKey)}>
                <div className="flex items-center">
                    <span>{label}</span>
                    <span className={`ml-2 text-xs ${iconColor}`}>{sortIcon}</span>
                </div>
            </th>
        );
    };

    const renderContent = () => {
        const NonSortableHeader: React.FC<{ label: string }> = ({ label }) => <th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">{label}</th>;
        switch (activeTab) {
            case 'penjualan':
                return (
                     <table className="min-w-full bg-white"><thead className="bg-gray-50"><tr><SortableHeader label="No. Nota" sortKey="id" /><SortableHeader label="Pelanggan" sortKey="customer" /><SortableHeader label="Detail" sortKey="details" /><SortableHeader label="Total" sortKey="totalPrice" /><NonSortableHeader label="Aksi" /></tr></thead><tbody className="divide-y divide-gray-200">{(paginatedData as SavedOrder[]).map(order => (<tr key={order.id}><td className="py-4 px-4 whitespace-nowrap text-sm font-medium">{order.id}</td><td className="py-4 px-4 whitespace-nowrap text-sm">{order.customer}</td><td className="py-4 px-4 text-sm max-w-sm truncate" title={order.details}>{order.details}</td><td className="py-4 px-4 whitespace-nowrap text-sm">{new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR' }).format(order.totalPrice)}</td><ActionButtons onEdit={() => setEditingOrder(order)} onDelete={() => handleDeleteOrder(order.id)} /></tr>))}</tbody></table>
                );
            case 'produk':
                return <table className="min-w-full bg-white"><thead className="bg-gray-50"><tr><SortableHeader label="Nama" sortKey="name" /><SortableHeader label="Kategori" sortKey="category" /><NonSortableHeader label="Harga" /><NonSortableHeader label="Est. HPP" /><NonSortableHeader label="Aksi" /></tr></thead><tbody className="divide-y divide-gray-200">{(paginatedData as ProductData[]).map(p => {
                    const effective = resolveEffectiveProductCost(p.id, productCostMetadata, productCostGroups);
                    const catUnit = categories.find(c => c.name === p.category)?.unitType === 'Per Luas' ? 'm²' : 'pcs';
                    return (
                        <tr key={p.id}>
                            <td className="py-4 px-4 text-sm font-medium">{p.name}</td>
                            <td className="py-4 px-4 text-sm">{p.category}</td>
                            <td className="py-4 px-4 text-xs">{`${p.price.endCustomer/1000}k / ${p.price.retail/1000}k / ${p.price.grosir/1000}k / ...`}</td>
                            <td className="py-4 px-4 text-xs">
                                {effective.costPrice > 0 ? (
                                    <div>
                                        <span className="font-semibold text-amber-700">{new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(effective.costPrice)}/{catUnit}</span>
                                        {effective.source === 'group' && effective.group && (
                                            <span className="ml-1.5 inline-block px-1.5 py-0.5 text-[10px] rounded bg-indigo-50 text-indigo-700 font-medium">Grup: {effective.group.name}</span>
                                        )}
                                    </div>
                                ) : (
                                    <span className="text-gray-400 italic">-</span>
                                )}
                            </td>
                            <ActionButtons onEdit={() => setEditingProduct(p)} onDelete={() => handleDeleteItem('produk', p.id, p.name)} />
                        </tr>
                    );
                })}</tbody></table>;
            case 'stok':
                return <> <div className="flex justify-end mb-4"><button onClick={() => setIsAddingInventory(true)} className="flex items-center bg-pink-600 text-white px-4 py-2 rounded-lg font-semibold text-sm hover:bg-pink-700"><PlusCircleIcon className="mr-2 h-4 w-4" />Tambah Stok</button></div> <table className="min-w-full bg-white"><thead className="bg-gray-50"><tr><SortableHeader label="Nama" sortKey="name" /><SortableHeader label="SKU" sortKey="sku" /><NonSortableHeader label="Kategori" /><SortableHeader label="Stok" sortKey="stock" /><NonSortableHeader label="Aksi" /></tr></thead><tbody className="divide-y divide-gray-200">{(paginatedData as InventoryItem[]).map(i => (<tr key={i.id}><td className="py-4 px-4 text-sm font-medium">{i.name}</td><td className="py-4 px-4 text-sm">{i.sku}</td><td className="py-4 px-4 text-sm">{inventoryMetadata[i.id]?.category || 'Bahan Baku'}</td><td className="py-4 px-4 text-sm">{i.stock} {i.unit}</td><ActionButtons onEdit={() => setEditingInventory(i)} onDelete={() => handleDeleteItem('stok', i.id, i.name)} /></tr>))}</tbody></table></>;
            case 'kategori':
                return <table className="min-w-full bg-white"><thead className="bg-gray-50"><tr><SortableHeader label="Nama" sortKey="name" /><SortableHeader label="Tipe Satuan" sortKey="unitType" /><NonSortableHeader label="Aksi" /></tr></thead><tbody className="divide-y divide-gray-200">{(paginatedData as CategoryData[]).map(c => (<tr key={c.id}><td className="py-4 px-4 text-sm font-medium">{c.name}</td><td className="py-4 px-4 text-sm">{c.unitType}</td><ActionButtons onEdit={() => setEditingCategory(c)} onDelete={() => handleDeleteItem('kategori', c.id, c.name)} /></tr>))}</tbody></table>;
            case 'finishing':
                return <table className="min-w-full bg-white"><thead className="bg-gray-50"><tr><SortableHeader label="Nama" sortKey="name" /><SortableHeader label="Harga" sortKey="price" /><NonSortableHeader label="Aksi" /></tr></thead><tbody className="divide-y divide-gray-200">{(paginatedData as FinishingData[]).map(f => (<tr key={f.id}><td className="py-4 px-4 text-sm font-medium">{f.name}</td><td className="py-4 px-4 text-sm">{new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR' }).format(f.price)}</td><ActionButtons onEdit={() => setEditingFinishing(f)} onDelete={() => handleDeleteItem('finishing', f.id, f.name)} /></tr>))}</tbody></table>;
            case 'pelanggan':
                return <table className="min-w-full bg-white"><thead className="bg-gray-50"><tr><SortableHeader label="Nama" sortKey="name" /><SortableHeader label="Kontak" sortKey="contact" /><SortableHeader label="Level" sortKey="level" /><NonSortableHeader label="Aksi" /></tr></thead><tbody className="divide-y divide-gray-200">{(paginatedData as CustomerData[]).map(c => (<tr key={c.id}><td className="py-4 px-4 text-sm font-medium">{c.name}</td><td className="py-4 px-4 text-sm">{c.contact}</td><td className="py-4 px-4 text-sm">{c.level}</td><ActionButtons onEdit={() => setEditingCustomer(c)} onDelete={() => handleDeleteItem('pelanggan', c.id, c.name)} /></tr>))}</tbody></table>;
            case 'supplier':
                return <table className="min-w-full bg-white"><thead className="bg-gray-50"><tr><SortableHeader label="Nama" sortKey="name" /><SortableHeader label="Narahubung" sortKey="contactPerson" /><SortableHeader label="Telepon" sortKey="phone" /><NonSortableHeader label="Aksi" /></tr></thead><tbody className="divide-y divide-gray-200">{(paginatedData as SupplierData[]).map(s => (<tr key={s.id}><td className="py-4 px-4 text-sm font-medium">{s.name}</td><td className="py-4 px-4 text-sm">{s.contactPerson}</td><td className="py-4 px-4 text-sm">{s.phone}</td><ActionButtons onEdit={() => setEditingSupplier(s)} onDelete={() => handleDeleteItem('supplier', s.id, s.name)} /></tr>))}</tbody></table>;
            case 'pengeluaran':
                return (
                    <table className="min-w-full bg-white">
                        <thead className="bg-gray-50">
                            <tr>
                                <SortableHeader label="Nama" sortKey="name" />
                                <SortableHeader label="Kategori" sortKey="category" />
                                <SortableHeader label="Jumlah" sortKey="amount" />
                                <NonSortableHeader label="Aksi" />
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-200">
                            {(paginatedData as ExpenseItem[]).map(e => {
                                const meta = expenseMetadata[e.id];
                                const fundingLabel = meta
                                    ? `${meta.fundingSource}${meta.fundingAccountName && meta.fundingAccountName !== meta.fundingSource ? ` · ${meta.fundingAccountName}` : ''}`
                                    : 'Kas Laci';
                                return (
                                    <tr key={e.id}>
                                        <td className="py-4 px-4 text-sm">
                                            <p className="font-medium text-gray-900">{e.name}</p>
                                            <p className="text-[11px] text-gray-500 mt-0.5">{e.date} · {fundingLabel}</p>
                                        </td>
                                        <td className="py-4 px-4 text-sm">{e.category}</td>
                                        <td className="py-4 px-4 text-sm whitespace-nowrap">{new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR' }).format(e.amount)}</td>
                                        <ActionButtons onEdit={() => setEditingExpense(e)} onDelete={() => handleDeleteItem('pengeluaran', e.id, e.name)} />
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                );
            case 'karyawan': {
                const pageEmployees = paginatedData as EmployeeData[];
                const pageEmpIds = pageEmployees.map(e => e.id);
                const allPageSelected = pageEmpIds.length > 0 && pageEmpIds.every(id => selectedEmployeeIds.includes(id));
                const selectedEmployees = employees.filter(e => selectedEmployeeIds.includes(e.id));
                return (
                    <div className="space-y-3">
                        {employeeDeleteNotice && (
                            <div className={`px-4 py-3 rounded-lg border text-sm flex items-center justify-between gap-3 ${employeeDeleteNotice.type === 'success' ? 'bg-green-50 border-green-200 text-green-800' : 'bg-red-50 border-red-200 text-red-800'}`}>
                                <span>{employeeDeleteNotice.message}</span>
                                <button type="button" onClick={() => setEmployeeDeleteNotice(null)} className="text-xs font-semibold underline">Tutup</button>
                            </div>
                        )}
                        {selectedEmployees.length > 0 && (
                            <div className="flex flex-wrap items-center justify-between gap-2 bg-red-50 border border-red-200 px-4 py-2.5 rounded-lg">
                                <span className="text-sm font-medium text-red-800">{selectedEmployees.length} karyawan dipilih</span>
                                <div className="flex items-center gap-2">
                                    <button type="button" onClick={() => setSelectedEmployeeIds([])} className="text-xs text-gray-600 hover:text-gray-800 px-2.5 py-1.5 rounded border bg-white">Batal Pilih</button>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setCleanupRelatedPayroll(true);
                                            setEmployeeDeleteConfirm(selectedEmployees);
                                        }}
                                        className="inline-flex items-center gap-1.5 bg-red-600 text-white hover:bg-red-700 px-3 py-1.5 rounded-lg text-xs font-semibold"
                                    >
                                        <TrashIcon className="h-4 w-4" />
                                        <span>Hapus Terpilih ({selectedEmployees.length})</span>
                                    </button>
                                </div>
                            </div>
                        )}
                        <table className="min-w-full bg-white">
                            <thead className="bg-gray-50">
                                <tr>
                                    <th className="py-3 px-4 w-10">
                                        <input
                                            type="checkbox"
                                            checked={allPageSelected}
                                            onChange={() => {
                                                if (allPageSelected) {
                                                    setSelectedEmployeeIds(prev => prev.filter(id => !pageEmpIds.includes(id)));
                                                } else {
                                                    setSelectedEmployeeIds(prev => Array.from(new Set([...prev, ...pageEmpIds])));
                                                }
                                            }}
                                            aria-label="Pilih semua karyawan di halaman ini"
                                            className="h-4 w-4 rounded border-gray-300 text-pink-600 focus:ring-pink-500"
                                        />
                                    </th>
                                    <SortableHeader label="Nama" sortKey="name" />
                                    <SortableHeader label="Kontak" sortKey="contact" />
                                    <SortableHeader label="Devisi" sortKey="division" />
                                    <NonSortableHeader label="Aksi" />
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-200">
                                {pageEmployees.map(e => {
                                    const isChecked = selectedEmployeeIds.includes(e.id);
                                    return (
                                        <tr key={e.id} className={isChecked ? 'bg-pink-50/40' : ''}>
                                            <td className="py-4 px-4">
                                                <input
                                                    type="checkbox"
                                                    checked={isChecked}
                                                    onChange={() => setSelectedEmployeeIds(prev => (prev.includes(e.id) ? prev.filter(id => id !== e.id) : [...prev, e.id]))}
                                                    aria-label={`Pilih karyawan ${e.name}`}
                                                    className="h-4 w-4 rounded border-gray-300 text-pink-600 focus:ring-pink-500"
                                                />
                                            </td>
                                            <td className="py-4 px-4 text-sm font-medium">{e.name}</td>
                                            <td className="py-4 px-4 text-sm">{e.contact}</td>
                                            <td className="py-4 px-4 text-sm">{e.division}</td>
                                            <ActionButtons onEdit={() => setEditingEmployee(e)} onDelete={() => handleDeleteItem('karyawan', e.id, e.name)} />
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                );
            }
            case 'gaji':
                return <> <div className="flex justify-end mb-4"><button onClick={() => setSalaryModalState({ isOpen: true })} className="flex items-center bg-pink-600 text-white px-4 py-2 rounded-lg font-semibold text-sm hover:bg-pink-700"><PlusCircleIcon className="mr-2 h-4 w-4" />Tambah Gaji</button></div> <table className="min-w-full bg-white"><thead className="bg-gray-50"><tr><SortableHeader label="Karyawan" sortKey="employeeName" /><SortableHeader label="Regular/Jam" sortKey="regularRate" /><SortableHeader label="Lembur/Jam" sortKey="overtimeRate" /><NonSortableHeader label="Aksi" /></tr></thead><tbody className="divide-y divide-gray-200">{(paginatedData as SalaryData[]).map(s => { const emp = employees.find(e => e.id === s.employeeId); return (<tr key={s.id}><td className="py-4 px-4 text-sm font-medium">{emp?.name || 'N/A'}</td><td className="py-4 px-4 text-sm">{new Intl.NumberFormat('id-ID').format(s.regularRate)}</td><td className="py-4 px-4 text-sm">{new Intl.NumberFormat('id-ID').format(s.overtimeRate)}</td><ActionButtons onEdit={() => setSalaryModalState({ isOpen: true, data: s })} onDelete={() => handleDeleteItem('gaji', s.id, emp?.name || `ID ${s.id}`)} /></tr>);})}</tbody></table></>;
            default: return <div className="text-center py-16 text-gray-500"><p>Pilih tab untuk melihat data.</p></div>;
        }
    };

    return (
        <div className="bg-white p-6 rounded-xl shadow-md flex flex-col">
            <div className="mb-3">
                <h2 className="text-xl font-bold text-gray-900">Manajemen Data</h2>
                <p className="text-xs text-gray-500 mt-0.5">
                    Kelola, cari, ubah, atau hapus data catatan sistem secara terpusat sesuai hak akses.
                </p>
            </div>
            {accessibleTabs.length > 1 && (
                <>
                    {/* Mobile Tabs (< md): grid 2 kolom rapi seperti Produksi */}
                    <div className="md:hidden grid grid-cols-2 gap-1.5 pb-2.5 border-b border-gray-200" role="tablist" aria-label="Tabs Manajemen Data">
                        {accessibleTabs.map((tab, idx) => {
                            const isLastOdd = accessibleTabs.length % 2 === 1 && idx === accessibleTabs.length - 1;
                            return (
                                <button
                                    key={tab.key}
                                    type="button"
                                    role="tab"
                                    aria-selected={activeTab === tab.key}
                                    onClick={() => setActiveTab(tab.key)}
                                    title={MANAGEMENT_TAB_DESCRIPTIONS[tab.key]}
                                    className={`${isLastOdd ? 'col-span-2' : ''} min-h-[36px] px-2.5 py-1.5 rounded-lg border text-xs font-semibold text-center leading-tight transition-colors ${
                                        activeTab === tab.key
                                            ? 'bg-pink-600 text-white border-pink-600 shadow-sm'
                                            : 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100'
                                    }`}
                                >
                                    {tab.label}
                                </button>
                            );
                        })}
                    </div>

                    {/* Desktop Tabs (md: ke atas — 100% utuh seperti semula) */}
                    <div className="hidden md:block border-b border-gray-200">
                        <nav className="-mb-px flex space-x-6 overflow-x-auto" aria-label="Tabs">
                            {accessibleTabs.map(tab => <TabButton key={tab.key} tabKey={tab.key} label={tab.label} />)}
                        </nav>
                    </div>
                </>
            )}
            {MANAGEMENT_TAB_DESCRIPTIONS[activeTab] && (
                <p className="text-xs text-gray-500 mt-2.5">
                    {MANAGEMENT_TAB_DESCRIPTIONS[activeTab]}
                </p>
            )}
            
            <div className="my-4 space-y-2.5">
                <div className="flex flex-wrap items-center gap-2">
                    <div className="relative flex-1 min-w-[220px] max-w-xl">
                        <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                            <MagnifyingGlassIcon className="h-5 w-5 text-gray-400" />
                        </div>
                        <input
                            type="text"
                            placeholder={getSearchPlaceholder()}
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter' && canServerSearchActiveTab && searchQuery.trim()) {
                                    e.preventDefault();
                                    void handleServerSearchActiveTab();
                                }
                            }}
                            className="w-full pl-10 pr-4 py-2 border rounded-lg focus:ring-pink-500 focus:border-pink-500 text-sm"
                        />
                    </div>
                    {canServerSearchActiveTab && (
                        <button
                            type="button"
                            disabled={isLoadingServer || !searchQuery.trim()}
                            onClick={() => void handleServerSearchActiveTab()}
                            title="Cari data sesuai kata kunci dan rentang tanggal yang dipilih"
                            className="px-3.5 py-2 rounded-lg bg-pink-600 text-white text-xs font-semibold hover:bg-pink-700 disabled:bg-gray-300 whitespace-nowrap"
                        >
                            {isLoadingServer ? 'Mencari...' : 'Cari di Database'}
                        </button>
                    )}
                    {isTransactionalTab && (
                        <div className="flex flex-wrap items-center gap-2">
                            <input
                                type="date"
                                value={filterStartDate}
                                onChange={(e) => setFilterStartDate(e.target.value)}
                                className="p-2 border rounded-lg text-xs bg-white"
                                title="Saring catatan data berdasarkan rentang tanggal tertentu"
                            />
                            <span className="text-xs text-gray-400">s/d</span>
                            <input
                                type="date"
                                value={filterEndDate}
                                onChange={(e) => setFilterEndDate(e.target.value)}
                                className="p-2 border rounded-lg text-xs bg-white"
                                title="Saring catatan data berdasarkan rentang tanggal tertentu"
                            />
                            {!isDemoMode && onLoadHistoryPeriod && filterStartDate && !isSelectedPeriodCovered && (
                                <button
                                    type="button"
                                    disabled={isLoadingServer}
                                    onClick={() => void handleLoadManagementPeriod()}
                                    className="px-3 py-2 rounded-lg bg-cyan-600 text-white text-xs font-semibold hover:bg-cyan-700 disabled:bg-cyan-300 whitespace-nowrap"
                                >
                                    {isLoadingServer ? 'Memuat...' : 'Muat Periode'}
                                </button>
                            )}
                            {(filterStartDate || filterEndDate) && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        setFilterStartDate('');
                                        setFilterEndDate('');
                                    }}
                                    className="text-xs text-pink-600 font-semibold hover:underline"
                                >
                                    Reset Tanggal
                                </button>
                            )}
                        </div>
                    )}
                </div>

                {!isDemoMode && (isLoadingServer || serverNotice || (isTransactionalTab && !isFullHistoryLoaded)) && (
                    <div className="px-3 py-2 rounded-lg bg-gray-50 border border-gray-200 text-xs text-gray-600 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                            {isLoadingServer && (
                                <span className="h-3.5 w-3.5 rounded-full border-2 border-pink-300 border-t-pink-600 animate-spin inline-block" aria-hidden="true" />
                            )}
                            <span>
                                {isLoadingServer
                                    ? 'Memuat data dari database...'
                                    : serverNotice || `Default menampilkan data sejak ${loadedCutoffYmd || '30 hari terakhir'}. Gunakan "Cari di Database" (mis. INV-1234) atau pilih periode lalu klik "Muat Periode".`}
                            </span>
                        </div>
                        {serverNotice && !isLoadingServer && (
                            <button type="button" onClick={() => setServerNotice(null)} className="text-pink-600 font-semibold hover:underline">
                                Tutup
                            </button>
                        )}
                    </div>
                )}
            </div>

            <div className="overflow-x-auto min-h-[50vh] flex-1">
                {renderContent()}
            </div>
            
            <Pagination
                totalItems={totalItems}
                itemsPerPage={ITEMS_PER_PAGE}
                currentPage={currentPage}
                onPageChange={setCurrentPage}
            />

            {editingOrder && (
                <EditOrderModal
                    order={editingOrder}
                    products={products}
                    finishings={finishings}
                    customers={customers}
                    categories={categories}
                    onClose={() => setEditingOrder(null)}
                    onSave={handleSaveOrder}
                />
            )}
            {editingProduct && (
                <EditProductModal 
                    product={editingProduct}
                    initialMeta={productCostMetadata[editingProduct.id]}
                    costGroups={productCostGroups}
                    categories={categories}
                    onClose={() => setEditingProduct(null)}
                    onSave={handleSaveProduct}
                />
            )}
             {(editingInventory || isAddingInventory) && (
                <EditInventoryModal
                    item={editingInventory}
                    meta={editingInventory ? inventoryMetadata[editingInventory.id] : undefined}
                    onSave={handleSaveInventory}
                    onClose={() => { setEditingInventory(null); setIsAddingInventory(false); }}
                />
            )}
            {editingCategory && <EditCategoryModal category={editingCategory} onSave={handleSaveCategory} onClose={() => setEditingCategory(null)} />}
            {editingFinishing && <EditFinishingModal finishing={editingFinishing} categories={categories} onSave={handleSaveFinishing} onClose={() => setEditingFinishing(null)} />}
            {editingCustomer && <EditCustomerModal customer={editingCustomer} onSave={handleSaveCustomer} onClose={() => setEditingCustomer(null)} />}
            {editingSupplier && <EditSupplierModal supplier={editingSupplier} onSave={handleSaveSupplier} onClose={() => setEditingSupplier(null)} />}
            {editingExpense && (
                <EditExpenseModal
                    expense={editingExpense}
                    existingMeta={expenseMetadata[editingExpense.id]}
                    payrollLinkedCount={Object.keys(payrollExpenseLinks).filter(k => payrollExpenseLinks[k]?.expenseId === editingExpense.id).length}
                    paymentMethods={paymentMethods}
                    storeCashSnapshot={storeCashSnapshot}
                    cashDrawerState={cashDrawerState}
                    cashDrawerLogs={cashDrawerLogs}
                    accountBalancesMeta={accountBalancesMeta}
                    ownerMonthlyClosings={ownerMonthlyClosings}
                    canEditFunding={canEditExpenseFunding}
                    onSave={handleSaveExpense}
                    onClose={() => setEditingExpense(null)}
                />
            )}
            {editingEmployee && <EditEmployeeModal employee={editingEmployee} onSave={handleSaveEmployee} onClose={() => setEditingEmployee(null)} />}
            {salaryModalState.isOpen && <SalaryModal salary={salaryModalState.data} employees={employees} onSave={handleSaveSalary} onClose={() => setSalaryModalState({ isOpen: false })} />}
            {employeeDeleteConfirm && employeeDeleteConfirm.length > 0 && (() => {
                const targetIds = new Set(employeeDeleteConfirm.map(e => e.id));
                const linkedSalaries = salaries.filter(s => targetIds.has(s.employeeId));
                const linkedSalaryIds = new Set(linkedSalaries.map(s => s.id));
                const linkedAttendanceCount = attendance.filter(a => linkedSalaryIds.has(a.salaryId)).length;
                const linkedPayrollCount = payrollRecords.filter(r => targetIds.has(r.employeeId)).length;
                const hasRelated = linkedSalaries.length > 0 || linkedAttendanceCount > 0 || linkedPayrollCount > 0;
                return (
                    <ReusableModal
                        title={employeeDeleteConfirm.length > 1 ? `Hapus ${employeeDeleteConfirm.length} Karyawan` : 'Konfirmasi Hapus Karyawan'}
                        onClose={() => { if (!isDeletingEmployees) setEmployeeDeleteConfirm(null); }}
                        maxWidth="max-w-lg"
                    >
                        <div className="space-y-4">
                            <p className="text-sm text-gray-700">
                                Anda akan menghapus <strong>{employeeDeleteConfirm.length} data karyawan</strong>:{' '}
                                <span className="font-medium text-gray-900">
                                    {employeeDeleteConfirm.slice(0, 5).map(e => e.name).join(', ')}
                                    {employeeDeleteConfirm.length > 5 ? ` (+${employeeDeleteConfirm.length - 5} lainnya)` : ''}
                                </span>.
                            </p>
                            <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-1.5">
                                <p className="font-semibold">Informasi Dampak Absensi & Gaji:</p>
                                {hasRelated ? (
                                    <p>
                                        Ditemukan data terkait di modul Absensi & Gaji: <strong>{linkedSalaries.length} tarif gaji</strong>,{' '}
                                        <strong>{linkedAttendanceCount} absensi</strong>, dan <strong>{linkedPayrollCount} ringkasan gaji</strong>.
                                    </p>
                                ) : (
                                    <p>Tidak ada data tarif gaji, absensi, atau ringkasan gaji terkait yang ditemukan.</p>
                                )}
                                <p>Catatan Pengeluaran Operasional dan Laba Rugi tidak terpengaruh karena total gaji di pengeluaran diinput secara manual.</p>
                            </div>
                            {hasRelated && (
                                <label className="flex items-start gap-2.5 text-sm text-gray-700 cursor-pointer p-2.5 rounded-lg border border-gray-200 bg-gray-50">
                                    <input
                                        type="checkbox"
                                        checked={cleanupRelatedPayroll}
                                        onChange={(e) => setCleanupRelatedPayroll(e.target.checked)}
                                        className="mt-0.5 h-4 w-4 rounded border-gray-300 text-pink-600 focus:ring-pink-500"
                                    />
                                    <span>
                                        Bersihkan juga <strong>tarif gaji, absensi, dan ringkasan gaji</strong> milik karyawan ini agar tidak menjadi data yatim (N/A).
                                    </span>
                                </label>
                            )}
                            <div className="flex justify-end gap-2 pt-3 border-t">
                                <button
                                    type="button"
                                    disabled={isDeletingEmployees}
                                    onClick={() => setEmployeeDeleteConfirm(null)}
                                    className="px-4 py-2 rounded-lg border text-sm font-medium text-gray-600 hover:bg-gray-50 disabled:opacity-50"
                                >
                                    Batal
                                </button>
                                <button
                                    type="button"
                                    disabled={isDeletingEmployees}
                                    onClick={handleConfirmDeleteEmployees}
                                    className="px-5 py-2 rounded-lg bg-red-600 text-white text-sm font-bold hover:bg-red-700 disabled:opacity-50"
                                >
                                    {isDeletingEmployees ? 'Menghapus...' : 'Ya, Hapus Karyawan'}
                                </button>
                            </div>
                        </div>
                    </ReusableModal>
                );
            })()}
        </div>
    );
};

export default Management;
