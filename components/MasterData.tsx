

import React, { useState, useMemo, useEffect } from 'react';
import { type ProductData, type ProductCostMeta, type ProductCostGroup, type FinishingCostMeta, type CategoryData, type FinishingData, type CustomerData, type SupplierData, type EmployeeData, type SalaryData, type AttendanceData, type PayrollRecord, type UserLevel, type StoreInfo } from '../types';
import * as XLSX from 'xlsx';
import { ArrowDownTrayIcon, ArrowUpTrayIcon, MagnifyingGlassIcon, PencilIcon, TableCellsIcon, TrashIcon } from './Icons';
import Pagination from './Pagination';
import { resolveEffectiveProductCost } from './reportUtils';
import { type HistorySearchSummary } from '../src/utils/supabaseRangeQuery';
import {
  buildCustomerExportWorksheet,
  buildCustomerImportPreview,
  buildCustomerTemplateWorksheet,
  buildMasterDataImportSummary,
  type CustomerBulkImportProgress,
  type CustomerBulkImportResult,
  type CustomerBulkInsertInput,
  type CustomerBulkUpdateInput,
  type CustomerImportMode,
  type CustomerImportPlanItem,
} from './customerImportExportUtils';

const ITEMS_PER_PAGE = 20;

const TABS = [
    { key: 'products', label: 'Produk & Layanan' },
    { key: 'categories', label: 'Kategori' },
    { key: 'finishings', label: 'Finishing' },
    { key: 'customers', label: 'Pelanggan' },
    { key: 'suppliers', label: 'Supplier' },
    { key: 'karyawan', label: 'Karyawan' },
];

interface MasterDataProps {
  products: ProductData[];
  productCostMetadata?: Record<number, ProductCostMeta>;
  productCostGroups?: ProductCostGroup[];
  finishingCostMetadata?: Record<number, FinishingCostMeta>;
  categories: CategoryData[];
  finishings: FinishingData[];
  customers: CustomerData[];
  suppliers: SupplierData[];
  employees: EmployeeData[];
  salaries?: SalaryData[];
  attendance?: AttendanceData[];
  payrollRecords?: PayrollRecord[];
  menuPermissions: string[];
  userLevel?: UserLevel;
  storeInfo?: StoreInfo;
  onAddProduct: (newProduct: Omit<ProductData, 'id'>, costPrice?: number, costGroupId?: string) => void;
  onUpdateProduct: (updatedProduct: ProductData, costPrice?: number, costGroupId?: string) => void;
  onDeleteProduct: (id: number) => void;
  onSaveProductCostGroup?: (group: Omit<ProductCostGroup, 'id' | 'updatedAt' | 'updatedBy'> & { id?: string }) => Promise<void>;
  onDeleteProductCostGroup?: (groupId: string, keepLastPriceAsManual?: boolean) => Promise<void>;
  onBulkUpdateProductCosts?: (updates: Array<{ productId: number; mode: 'group' | 'manual' | 'clear'; costGroupId?: string; costPrice?: number }>) => Promise<void>;
  onBulkUpdateProductCategory?: (productIds: number[], targetCategoryName: string) => Promise<{ ok: boolean; updatedCount: number; error?: string }>;
  onAddCategory: (newCategory: Omit<CategoryData, 'id'>) => void;
  onUpdateCategory: (updatedCategory: CategoryData) => void | Promise<{ ok: boolean; error?: string; syncedProductsCount?: number } | void>;
  onDeleteCategory: (id: number) => void;
  onAddFinishing: (newFinishing: Omit<FinishingData, 'id'>, costPrice?: number) => void;
  onUpdateFinishing: (updatedFinishing: FinishingData, costPrice?: number) => void;
  onDeleteFinishing: (id: number) => void;
  onAddCustomer: (newCustomer: Omit<CustomerData, 'id' | 'joinDate'>) => void;
  onUpdateCustomer: (updatedCustomer: CustomerData) => void;
  onDeleteCustomer: (id: number) => void;
  onBulkImportCustomers?: (
    payload: {
      updates: CustomerBulkUpdateInput[];
      inserts: CustomerBulkInsertInput[];
    },
    options?: {
      batchSize?: number;
      onProgress?: (progress: CustomerBulkImportProgress) => void;
    }
  ) => Promise<CustomerBulkImportResult>;
  onAddSupplier: (newSupplier: Omit<SupplierData, 'id'>) => void;
  onUpdateSupplier: (updatedSupplier: SupplierData) => void;
  onDeleteSupplier: (id: number) => void;
  onAddEmployee: (newEmployee: Omit<EmployeeData, 'id' | 'joinDate'>) => void;
  onUpdateEmployee: (updatedEmployee: EmployeeData) => void;
  onDeleteEmployee: (id: number) => void;
  onDeleteEmployeesBatch?: (ids: number[], options?: { cleanupRelatedPayroll?: boolean }) => Promise<{ ok: boolean; error?: string }>;
  isDemoMode?: boolean;
  onSearchMasterData?: (params: { tab: string; query: string; limit?: number }) => Promise<HistorySearchSummary>;
}


// Reusable Modal Component
const Modal: React.FC<{ show: boolean; onClose: () => void; title: string; children: React.ReactNode }> = ({ show, onClose, title, children }) => {
  if (!show) return null;
  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 z-50 flex justify-center items-center" onClick={onClose}>
      <div className="bg-white rounded-lg shadow-xl p-6 w-full max-w-md" onClick={e => e.stopPropagation()}>
        <div className="flex justify-between items-center border-b pb-3">
          <h3 className="text-lg font-semibold">{title}</h3>
          <button onClick={onClose} className="text-gray-500 hover:text-gray-800 text-2xl leading-none">&times;</button>
        </div>
        <div className="mt-4">{children}</div>
      </div>
    </div>
  );
};

const ProductForm: React.FC<{
    categories: CategoryData[];
    costGroups: ProductCostGroup[];
    initialData?: ProductData | null;
    initialMeta?: ProductCostMeta;
    onSubmit: (data: any) => void;
}> = ({ categories, costGroups, initialData, initialMeta, onSubmit }) => {
    const [name, setName] = useState(initialData?.name || '');
    const [category, setCategory] = useState(initialData?.category || categories[0]?.name || '');
    const [prices, setPrices] = useState({
        endCustomer: initialData ? String(initialData.price.endCustomer) : '',
        retail: initialData ? String(initialData.price.retail) : '',
        grosir: initialData ? String(initialData.price.grosir) : '',
        reseller: initialData ? String(initialData.price.reseller) : '',
        corporate: initialData ? String(initialData.price.corporate) : '',
    });
    const hasInitialGroup = Boolean(initialMeta?.costGroupId && costGroups.some(g => g.id === initialMeta.costGroupId));
    const [costMode, setCostMode] = useState<'group' | 'manual'>(hasInitialGroup ? 'group' : 'manual');
    const [selectedGroupId, setSelectedGroupId] = useState<string>(hasInitialGroup ? (initialMeta?.costGroupId || '') : '');
    const [costPrice, setCostPrice] = useState(initialMeta?.costPrice && initialMeta.costPrice > 0 ? String(initialMeta.costPrice) : '');

    const selectedCategoryUnit = useMemo(
        () => categories.find(c => c.name === category)?.unitType || 'Per Buah',
        [categories, category]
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

    const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        onSubmit({
            ...(initialData ? { id: initialData.id } : {}),
            name,
            category,
            price: {
                endCustomer: Number(prices.endCustomer) || 0,
                retail: Number(prices.retail) || 0,
                grosir: Number(prices.grosir) || 0,
                reseller: Number(prices.reseller) || 0,
                corporate: Number(prices.corporate) || 0,
            },
            costPrice: costMode === 'group' && selectedGroupId
                ? undefined
                : (costPrice.trim() === '' ? 0 : Math.max(0, Number(costPrice) || 0)),
            costGroupId: costMode === 'group' && selectedGroupId ? selectedGroupId : '',
        });
    };

    const commonInputClass = "mt-1 w-full p-2 border border-gray-300 rounded-md";

    return (
        <form onSubmit={handleSubmit} className="space-y-3">
            <div>
                <label className="block text-xs font-medium text-gray-600">Nama Produk/Layanan</label>
                <input value={name} onChange={e => setName(e.target.value)} placeholder="Nama Produk/Layanan" className={commonInputClass} required />
            </div>
            <div>
                <label className="block text-xs font-medium text-gray-600">Kategori</label>
                <select value={category} onChange={e => setCategory(e.target.value)} className={commonInputClass} required>
                    <option value="" disabled>Pilih Kategori</option>
                    {categories.map(c => <option key={c.id} value={c.name}>{c.name}</option>)}
                </select>
            </div>
            <div>
              <label className="text-sm font-medium">Harga</label>
              <div className="grid grid-cols-3 gap-2 mt-1">
                <div>
                    <span className="text-[11px] text-gray-500">End Customer</span>
                    <input value={prices.endCustomer} onChange={e => setPrices(p => ({ ...p, endCustomer: e.target.value }))} type="number" placeholder="End Customer" className="w-full p-2 border border-gray-300 rounded-md" required />
                </div>
                <div>
                    <span className="text-[11px] text-gray-500">Retail</span>
                    <input value={prices.retail} onChange={e => setPrices(p => ({ ...p, retail: e.target.value }))} type="number" placeholder="Retail" className="w-full p-2 border border-gray-300 rounded-md" required />
                </div>
                <div>
                    <span className="text-[11px] text-gray-500">Grosir</span>
                    <input value={prices.grosir} onChange={e => setPrices(p => ({ ...p, grosir: e.target.value }))} type="number" placeholder="Grosir" className="w-full p-2 border border-gray-300 rounded-md" required />
                </div>
                <div>
                    <span className="text-[11px] text-gray-500">Reseller</span>
                    <input value={prices.reseller} onChange={e => setPrices(p => ({ ...p, reseller: e.target.value }))} type="number" placeholder="Reseller" className="w-full p-2 border border-gray-300 rounded-md" required />
                </div>
                <div>
                    <span className="text-[11px] text-gray-500">Corporate</span>
                    <input value={prices.corporate} onChange={e => setPrices(p => ({ ...p, corporate: e.target.value }))} type="number" placeholder="Corporate" className="w-full p-2 border border-gray-300 rounded-md" required />
                </div>
              </div>
            </div>
            <div className="pt-2 border-t border-gray-100 space-y-2">
                <div className="flex items-center justify-between gap-2">
                    <label className="block text-xs font-medium text-gray-700">
                        Estimasi Modal / HPP ({selectedCategoryUnit === 'Per Luas' ? 'per m²' : 'per pcs/unit'})
                    </label>
                    {costGroups.length > 0 && (
                        <div className="inline-flex rounded-md border border-gray-300 overflow-hidden text-[11px]">
                            <button
                                type="button"
                                onClick={() => setCostMode('group')}
                                className={`px-2 py-0.5 font-medium ${costMode === 'group' ? 'bg-pink-600 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'}`}
                            >
                                Ikut Grup
                            </button>
                            <button
                                type="button"
                                onClick={() => setCostMode('manual')}
                                className={`px-2 py-0.5 font-medium ${costMode === 'manual' ? 'bg-pink-600 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'}`}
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
                            className={`${commonInputClass} bg-white text-sm`}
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
                                Perhatian: Kategori produk bertipe <strong>{selectedCategoryUnit}</strong>, sedangkan grup ini bertipe <strong>{selectedGroup.unitType}</strong>.
                            </p>
                        )}
                    </div>
                ) : (
                    <input
                        value={costPrice}
                        onChange={e => setCostPrice(e.target.value)}
                        type="number"
                        min="0"
                        placeholder={`Contoh: 12000 (kosongkan jika belum ada)`}
                        className={commonInputClass}
                    />
                )}
                <p className="text-[11px] text-gray-500">
                    Hanya dipakai untuk estimasi HPP &amp; Margin di Laporan Penjualan per Kategori. Tidak memengaruhi transaksi kasir.
                </p>
            </div>
            <button type="submit" className="w-full bg-pink-600 text-white py-2 rounded-lg font-semibold hover:bg-pink-700 mt-4">
                {initialData ? 'Simpan Perubahan' : 'Simpan'}
            </button>
        </form>
    );
}

// --- Kelola Grup Modal Bahan (HPP) ---
const CostGroupsModal: React.FC<{
  show: boolean;
  onClose: () => void;
  groups: ProductCostGroup[];
  productCostMetadata: Record<number, ProductCostMeta>;
  onSaveGroup: (group: Omit<ProductCostGroup, 'id' | 'updatedAt' | 'updatedBy'> & { id?: string }) => Promise<void>;
  onDeleteGroup: (groupId: string, keepLastPriceAsManual?: boolean) => Promise<void>;
}> = ({ show, onClose, groups, productCostMetadata, onSaveGroup, onDeleteGroup }) => {
  const [editingGroup, setEditingGroup] = useState<ProductCostGroup | null>(null);
  const [name, setName] = useState('');
  const [unitType, setUnitType] = useState<'Per Luas' | 'Per Buah'>('Per Luas');
  const [costPrice, setCostPrice] = useState('');
  const [notes, setNotes] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const usageCountByGroup = useMemo(() => {
    const counts = new Map<string, number>();
    (Object.values(productCostMetadata) as ProductCostMeta[]).forEach(meta => {
      if (meta?.costGroupId) {
        counts.set(meta.costGroupId, (counts.get(meta.costGroupId) || 0) + 1);
      }
    });
    return counts;
  }, [productCostMetadata]);

  useEffect(() => {
    if (!show) {
      setEditingGroup(null);
      setName('');
      setUnitType('Per Luas');
      setCostPrice('');
      setNotes('');
    }
  }, [show]);

  if (!show) return null;

  const handleStartEdit = (g: ProductCostGroup) => {
    setEditingGroup(g);
    setName(g.name);
    setUnitType(g.unitType);
    setCostPrice(String(g.costPrice));
    setNotes(g.notes || '');
  };

  const handleResetForm = () => {
    setEditingGroup(null);
    setName('');
    setUnitType('Per Luas');
    setCostPrice('');
    setNotes('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const numericCost = Number(costPrice);
    if (!name.trim() || !numericCost || numericCost <= 0) {
      alert('Isi nama grup dan nominal HPP lebih dari 0.');
      return;
    }
    setIsSaving(true);
    try {
      await onSaveGroup({
        ...(editingGroup ? { id: editingGroup.id } : {}),
        name: name.trim(),
        unitType,
        costPrice: numericCost,
        notes: notes.trim() || undefined,
      });
      handleResetForm();
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (g: ProductCostGroup) => {
    const linkedCount = usageCountByGroup.get(g.id) || 0;
    const msg = linkedCount > 0
      ? `Grup "${g.name}" sedang dipakai oleh ${linkedCount} produk.\n\nJika dihapus, ke-${linkedCount} produk tersebut akan otomatis menyimpan nilai terakhir (Rp ${g.costPrice.toLocaleString('id-ID')}) sebagai HPP manual agar laporan margin tidak mendadak nol.\n\nLanjutkan hapus grup?`
      : `Hapus grup modal bahan "${g.name}"?`;
    if (!window.confirm(msg)) return;
    await onDeleteGroup(g.id, true);
    if (editingGroup?.id === g.id) handleResetForm();
  };

  return (
    <div className="fixed inset-0 bg-black bg-opacity-60 z-[60] flex justify-center items-center p-4" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-2xl p-6 w-full max-w-3xl max-h-[90vh] flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="flex justify-between items-center border-b pb-3 mb-4">
          <div>
            <h3 className="text-xl font-bold text-gray-800">Kelola Grup Modal Bahan (HPP Bersama)</h3>
            <p className="text-xs text-gray-500 mt-0.5">Ubah harga modal di sini sekali saja, maka semua produk yang tertaut otomatis ikut ter-update.</p>
          </div>
          <button onClick={onClose} className="text-gray-500 hover:text-gray-800 text-2xl leading-none">&times;</button>
        </div>

        <div className="flex-1 overflow-y-auto space-y-5 pr-1">
          <form onSubmit={handleSubmit} className="p-4 border border-indigo-200 rounded-lg bg-indigo-50/40 space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="font-semibold text-sm text-indigo-900">
                {editingGroup ? `Edit Grup: ${editingGroup.name}` : 'Tambah Grup Modal Bahan Baru'}
              </h4>
              {editingGroup && (
                <button type="button" onClick={handleResetForm} className="text-xs text-gray-600 hover:underline">
                  Batal Edit
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-gray-700">Nama Bahan / Grup</label>
                <input
                  value={name}
                  onChange={e => setName(e.target.value)}
                  placeholder="Contoh: Flexy 280gr"
                  className="mt-1 w-full p-2 border rounded-md bg-white text-sm"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-700">Tipe Satuan</label>
                <select
                  value={unitType}
                  onChange={e => setUnitType(e.target.value as 'Per Luas' | 'Per Buah')}
                  className="mt-1 w-full p-2 border rounded-md bg-white text-sm"
                >
                  <option value="Per Luas">Per Luas (m²)</option>
                  <option value="Per Buah">Per Buah (pcs)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-700">
                  Est. HPP / {unitType === 'Per Luas' ? 'm²' : 'pcs'} (Rp)
                </label>
                <input
                  type="number"
                  min="1"
                  value={costPrice}
                  onChange={e => setCostPrice(e.target.value)}
                  placeholder="8500"
                  className="mt-1 w-full p-2 border rounded-md bg-white text-sm"
                  required
                />
              </div>
            </div>
            <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
              <div className="flex-1">
                <label className="block text-xs font-medium text-gray-700">Catatan (Opsional)</label>
                <input
                  value={notes}
                  onChange={e => setNotes(e.target.value)}
                  placeholder="Misal: Bahan + tinta standar"
                  className="mt-1 w-full p-2 border rounded-md bg-white text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={isSaving}
                className="bg-indigo-600 text-white px-5 py-2 rounded-md text-sm font-semibold hover:bg-indigo-700 disabled:bg-indigo-300 whitespace-nowrap"
              >
                {isSaving ? 'Menyimpan...' : editingGroup ? 'Update Grup' : '+ Simpan Grup'}
              </button>
            </div>
          </form>

          <div className="border rounded-lg overflow-hidden">
            <table className="min-w-full text-sm">
              <thead className="bg-gray-100">
                <tr>
                  <th className="py-2.5 px-3 text-left text-xs font-semibold text-gray-600 uppercase">Nama Grup Bahan</th>
                  <th className="py-2.5 px-3 text-left text-xs font-semibold text-gray-600 uppercase">Satuan</th>
                  <th className="py-2.5 px-3 text-right text-xs font-semibold text-gray-600 uppercase">Est. HPP</th>
                  <th className="py-2.5 px-3 text-right text-xs font-semibold text-gray-600 uppercase">Produk Terhubung</th>
                  <th className="py-2.5 px-3 text-right text-xs font-semibold text-gray-600 uppercase">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200 bg-white">
                {groups.map(g => {
                  const count = usageCountByGroup.get(g.id) || 0;
                  return (
                    <tr key={g.id} className="hover:bg-gray-50">
                      <td className="py-2.5 px-3">
                        <p className="font-semibold text-gray-800">{g.name}</p>
                        {g.notes && <p className="text-[11px] text-gray-500">{g.notes}</p>}
                      </td>
                      <td className="py-2.5 px-3 text-xs text-gray-600">{g.unitType}</td>
                      <td className="py-2.5 px-3 text-right font-bold text-amber-700">
                        {new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(g.costPrice)}/{g.unitType === 'Per Luas' ? 'm²' : 'pcs'}
                      </td>
                      <td className="py-2.5 px-3 text-right text-xs">
                        <span className={`px-2 py-0.5 rounded-full font-semibold ${count > 0 ? 'bg-indigo-100 text-indigo-800' : 'bg-gray-100 text-gray-500'}`}>
                          {count} produk
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap space-x-1.5">
                        <button type="button" onClick={() => handleStartEdit(g)} className="p-1.5 text-blue-600 hover:bg-blue-50 rounded" title="Edit Grup">
                          <PencilIcon className="h-4 w-4" />
                        </button>
                        <button type="button" onClick={() => handleDelete(g)} className="p-1.5 text-red-600 hover:bg-red-50 rounded" title="Hapus Grup">
                          <TrashIcon className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {groups.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-gray-500 text-sm">
                      Belum ada Grup Modal Bahan. Buat grup pertama di form atas (misal: <strong>Flexy 280gr</strong>).
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};

// --- Modal Atur HPP Massal ---
const BulkCostAssignModal: React.FC<{
  show: boolean;
  onClose: () => void;
  products: ProductData[];
  categories: CategoryData[];
  productCostMetadata: Record<number, ProductCostMeta>;
  costGroups: ProductCostGroup[];
  onBulkApply: (updates: Array<{ productId: number; mode: 'group' | 'manual' | 'clear'; costGroupId?: string; costPrice?: number }>) => Promise<void>;
  onOpenCostGroupsModal: () => void;
}> = ({ show, onClose, products, categories, productCostMetadata, costGroups, onBulkApply, onOpenCostGroupsModal }) => {
  const [searchText, setSearchText] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<'all' | 'unset' | 'set' | 'group' | 'manual'>('all');
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [applyMode, setApplyMode] = useState<'group' | 'manual' | 'clear'>(costGroups.length > 0 ? 'group' : 'manual');
  const [targetGroupId, setTargetGroupId] = useState<string>(costGroups[0]?.id || '');
  const [manualCostInput, setManualCostInput] = useState('');
  const [isApplying, setIsApplying] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');

  useEffect(() => {
    if (show) {
      setSuccessMsg('');
      if (costGroups.length > 0 && !costGroups.some(g => g.id === targetGroupId)) {
        setTargetGroupId(costGroups[0].id);
      }
      if (costGroups.length === 0 && applyMode === 'group') {
        setApplyMode('manual');
      }
    } else {
      setSelectedIds(new Set());
      setSearchText('');
      setCategoryFilter('ALL');
      setStatusFilter('all');
      setSuccessMsg('');
    }
  }, [show, costGroups]);

  const categoryUnitMap = useMemo(
    () => new Map<string, 'Per Luas' | 'Per Buah'>(categories.map(c => [c.name, c.unitType])),
    [categories]
  );

  const costGroupsMap = useMemo(
    () => new Map<string, ProductCostGroup>(costGroups.map(g => [g.id, g])),
    [costGroups]
  );

  const filteredProducts = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return products.filter(p => {
      if (categoryFilter !== 'ALL' && p.category !== categoryFilter) return false;
      if (q && !p.name.toLowerCase().includes(q) && !p.category.toLowerCase().includes(q)) return false;

      const eff = resolveEffectiveProductCost(p.id, productCostMetadata, costGroupsMap);
      if (statusFilter === 'unset' && eff.source !== 'none') return false;
      if (statusFilter === 'set' && eff.source === 'none') return false;
      if (statusFilter === 'group' && eff.source !== 'group') return false;
      if (statusFilter === 'manual' && eff.source !== 'manual') return false;
      return true;
    });
  }, [products, searchText, categoryFilter, statusFilter, productCostMetadata, costGroupsMap]);

  const selectedGroupObj = costGroupsMap.get(targetGroupId);
  const mismatchedSelectedCount = useMemo(() => {
    if (applyMode !== 'group' || !selectedGroupObj) return 0;
    let count = 0;
    selectedIds.forEach(pid => {
      const prod = products.find(p => p.id === pid);
      if (prod) {
        const uType = categoryUnitMap.get(prod.category) || 'Per Buah';
        if (uType !== selectedGroupObj.unitType) count += 1;
      }
    });
    return count;
  }, [applyMode, selectedGroupObj, selectedIds, products, categoryUnitMap]);

  if (!show) return null;

  const toggleOne = (id: number) => {
    setSuccessMsg('');
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSelectAllVisible = () => {
    setSuccessMsg('');
    setSelectedIds(prev => {
      const next = new Set(prev);
      filteredProducts.forEach(p => next.add(p.id));
      return next;
    });
  };

  const handleClearSelection = () => {
    setSelectedIds(new Set());
  };

  const handleApply = async () => {
    if (selectedIds.size === 0) {
      alert('Pilih minimal 1 produk terlebih dahulu.');
      return;
    }
    if (applyMode === 'group' && !targetGroupId) {
      alert('Pilih Grup Modal Bahan terlebih dahulu.');
      return;
    }
    if (applyMode === 'manual') {
      const num = Number(manualCostInput);
      if (!num || num <= 0) {
        alert('Masukkan nominal HPP manual lebih dari 0.');
        return;
      }
    }
    if (applyMode === 'clear' && !window.confirm(`Kosongkan HPP pada ${selectedIds.size} produk terpilih?`)) {
      return;
    }

    setIsApplying(true);
    try {
      const updates = Array.from(selectedIds).map(productId => ({
        productId,
        mode: applyMode,
        ...(applyMode === 'group' ? { costGroupId: targetGroupId } : {}),
        ...(applyMode === 'manual' ? { costPrice: Number(manualCostInput) } : {}),
      }));
      await onBulkApply(updates);
      setSuccessMsg(`Berhasil menerapkan perubahan HPP ke ${selectedIds.size} produk.`);
      setSelectedIds(new Set());
    } finally {
      setIsApplying(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black bg-opacity-60 z-50 flex justify-center items-center p-4" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-2xl p-6 w-full max-w-4xl max-h-[92vh] flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="flex justify-between items-center border-b pb-3 mb-4">
          <div>
            <h3 className="text-xl font-bold text-gray-800">Atur HPP Massal Produk</h3>
            <p className="text-xs text-gray-500 mt-0.5">Cari varian sejenis (misal &ldquo;flexy 280&rdquo;), centang sekaligus, lalu tautkan ke 1 Grup Bahan atau isi nominal HPP.</p>
          </div>
          <button onClick={onClose} className="text-gray-500 hover:text-gray-800 text-2xl leading-none">&times;</button>
        </div>

        {/* Filter Bar */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-3">
          <div className="relative">
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
              <MagnifyingGlassIcon className="h-4 w-4 text-gray-400" />
            </div>
            <input
              type="text"
              value={searchText}
              onChange={e => setSearchText(e.target.value)}
              placeholder="Cari produk (misal: flexy 280)..."
              className="w-full pl-9 pr-3 py-2 border rounded-md text-sm"
            />
          </div>
          <select
            value={categoryFilter}
            onChange={e => setCategoryFilter(e.target.value)}
            className="p-2 border rounded-md text-sm bg-white"
          >
            <option value="ALL">Semua Kategori</option>
            {categories.map(c => (
              <option key={c.id} value={c.name}>{c.name} ({c.unitType})</option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value as any)}
            className="p-2 border rounded-md text-sm bg-white"
          >
            <option value="all">Semua Status HPP</option>
            <option value="unset">Belum Ada HPP</option>
            <option value="set">Sudah Ada HPP</option>
            <option value="group">Pakai Grup Bahan</option>
            <option value="manual">Pakai HPP Manual</option>
          </select>
        </div>

        {/* Selection Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs mb-2">
          <div className="flex items-center gap-2">
            <button type="button" onClick={handleSelectAllVisible} className="px-2.5 py-1 bg-gray-100 hover:bg-gray-200 rounded font-semibold text-gray-700">
              Pilih Semua yang Tampil ({filteredProducts.length})
            </button>
            {selectedIds.size > 0 && (
              <button type="button" onClick={handleClearSelection} className="px-2.5 py-1 bg-gray-100 hover:bg-gray-200 rounded text-gray-600">
                Batal Pilih
              </button>
            )}
          </div>
          <span className="font-semibold text-pink-700">
            {selectedIds.size} produk dipilih
          </span>
        </div>

        {/* Product Checklist */}
        <div className="flex-1 overflow-y-auto border rounded-lg mb-4 min-h-[180px]">
          <table className="min-w-full text-sm">
            <thead className="bg-gray-50 sticky top-0 z-10">
              <tr>
                <th className="py-2 px-3 w-10 text-center">✓</th>
                <th className="py-2 px-3 text-left text-xs font-semibold text-gray-600 uppercase">Nama Produk</th>
                <th className="py-2 px-3 text-left text-xs font-semibold text-gray-600 uppercase">Kategori</th>
                <th className="py-2 px-3 text-right text-xs font-semibold text-gray-600 uppercase">HPP Saat Ini</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {filteredProducts.map(p => {
                const isChecked = selectedIds.has(p.id);
                const eff = resolveEffectiveProductCost(p.id, productCostMetadata, costGroupsMap);
                const uType = categoryUnitMap.get(p.category) || 'Per Buah';
                const uLabel = uType === 'Per Luas' ? 'm²' : 'pcs';
                return (
                  <tr
                    key={p.id}
                    onClick={() => toggleOne(p.id)}
                    className={`cursor-pointer hover:bg-pink-50/50 ${isChecked ? 'bg-pink-50' : ''}`}
                  >
                    <td className="py-2 px-3 text-center" onClick={e => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggleOne(p.id)}
                        className="h-4 w-4 text-pink-600 rounded"
                      />
                    </td>
                    <td className="py-2 px-3 font-medium text-gray-800">{p.name}</td>
                    <td className="py-2 px-3 text-xs text-gray-600">{p.category} ({uLabel})</td>
                    <td className="py-2 px-3 text-right text-xs">
                      {eff.source === 'group' && eff.group ? (
                        <span className="inline-flex items-center gap-1">
                          <span className="font-semibold text-amber-700">Rp {eff.costPrice.toLocaleString('id-ID')}/{uLabel}</span>
                          <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 font-medium">{eff.group.name}</span>
                        </span>
                      ) : eff.source === 'manual' ? (
                        <span className="font-semibold text-amber-700">Rp {eff.costPrice.toLocaleString('id-ID')}/{uLabel} <span className="text-gray-400 font-normal">(Manual)</span></span>
                      ) : (
                        <span className="text-gray-400 italic">Belum diisi</span>
                      )}
                    </td>
                  </tr>
                );
              })}
              {filteredProducts.length === 0 && (
                <tr>
                  <td colSpan={4} className="py-8 text-center text-gray-500 text-sm">Tidak ada produk yang cocok dengan filter.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {successMsg && (
          <div className="mb-3 px-3 py-2 rounded-md bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 font-medium">
            {successMsg}
          </div>
        )}

        {/* Action Panel */}
        <div className="p-4 border rounded-lg bg-gray-50 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setApplyMode('group')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold border ${applyMode === 'group' ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-gray-700 border-gray-300'}`}
              >
                Tautkan ke Grup Bahan
              </button>
              <button
                type="button"
                onClick={() => setApplyMode('manual')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold border ${applyMode === 'manual' ? 'bg-amber-600 text-white border-amber-600' : 'bg-white text-gray-700 border-gray-300'}`}
              >
                Isi HPP Manual Sekaligus
              </button>
              <button
                type="button"
                onClick={() => setApplyMode('clear')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold border ${applyMode === 'clear' ? 'bg-red-600 text-white border-red-600' : 'bg-white text-gray-700 border-gray-300'}`}
              >
                Kosongkan HPP
              </button>
            </div>
            <button
              type="button"
              onClick={onOpenCostGroupsModal}
              className="text-xs font-semibold text-indigo-700 hover:underline"
            >
              + Kelola / Buat Grup Bahan
            </button>
          </div>

          {applyMode === 'group' && (
            <div className="space-y-1.5">
              {costGroups.length > 0 ? (
                <select
                  value={targetGroupId}
                  onChange={e => setTargetGroupId(e.target.value)}
                  className="w-full p-2 border rounded-md bg-white text-sm"
                >
                  <option value="">-- Pilih Grup Modal Bahan --</option>
                  {costGroups.map(g => (
                    <option key={g.id} value={g.id}>
                      {g.name} — Rp {g.costPrice.toLocaleString('id-ID')}/{g.unitType === 'Per Luas' ? 'm²' : 'pcs'} ({g.unitType})
                    </option>
                  ))}
                </select>
              ) : (
                <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded p-2">
                  Belum ada Grup Modal Bahan. Klik <strong>&ldquo;+ Kelola / Buat Grup Bahan&rdquo;</strong> di kanan atas untuk membuat grup terlebih dahulu.
                </p>
              )}
              {mismatchedSelectedCount > 0 && selectedGroupObj && (
                <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-2.5 py-1.5">
                  Perhatian: Ada <strong>{mismatchedSelectedCount} produk terpilih</strong> yang tipe satuannya berbeda dengan satuan grup <strong>{selectedGroupObj.unitType}</strong>. Pastikan satuannya sudah benar sebelum menerapkan.
                </p>
              )}
            </div>
          )}

          {applyMode === 'manual' && (
            <input
              type="number"
              min="1"
              value={manualCostInput}
              onChange={e => setManualCostInput(e.target.value)}
              placeholder="Masukkan nominal Est. HPP (Rp) per m² / pcs..."
              className="w-full p-2 border rounded-md bg-white text-sm"
            />
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg text-sm font-medium bg-gray-200 text-gray-700 hover:bg-gray-300">
              Tutup
            </button>
            <button
              type="button"
              onClick={handleApply}
              disabled={isApplying || selectedIds.size === 0 || (applyMode === 'group' && costGroups.length === 0)}
              className="px-5 py-2 rounded-lg text-sm font-bold bg-pink-600 text-white hover:bg-pink-700 disabled:bg-pink-300"
            >
              {isApplying ? 'Menerapkan...' : `Terapkan ke ${selectedIds.size} Produk`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

// --- Category Form Component (with duplicate check, linked product info, and unit-type change guard) ---
const CategoryForm: React.FC<{
  categories: CategoryData[];
  products: ProductData[];
  productCostMetadata: Record<number, ProductCostMeta>;
  costGroups: ProductCostGroup[];
  initialData?: CategoryData | null;
  onSubmit: (data: { name: string; unitType: 'Per Buah' | 'Per Luas' }) => void;
}> = ({ categories, products, productCostMetadata, costGroups, initialData, onSubmit }) => {
  const [name, setName] = useState(initialData?.name || '');
  const [unitType, setUnitType] = useState<'Per Buah' | 'Per Luas'>(initialData?.unitType || 'Per Buah');
  const [confirmUnitSwitch, setConfirmUnitSwitch] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const isEditing = Boolean(initialData && initialData.id !== undefined);

  const linkedProducts = useMemo(() => {
    if (!isEditing || !initialData?.name) return [];
    return products.filter(p => p.category === initialData.name);
  }, [isEditing, initialData, products]);

  const costGroupById = useMemo(
    () => new Map<string, ProductCostGroup>(costGroups.map(g => [g.id, g])),
    [costGroups]
  );

  const isUnitTypeChanged = isEditing && initialData?.unitType !== unitType && linkedProducts.length > 0;

  const costGroupMismatchCount = useMemo(() => {
    if (!isUnitTypeChanged) return 0;
    return linkedProducts.filter(p => {
      const gid = productCostMetadata[p.id]?.costGroupId;
      if (!gid) return false;
      const grp = costGroupById.get(gid);
      return Boolean(grp && grp.unitType !== unitType);
    }).length;
  }, [isUnitTypeChanged, linkedProducts, productCostMetadata, costGroupById, unitType]);

  useEffect(() => {
    setConfirmUnitSwitch(false);
    setFormError(null);
  }, [unitType, initialData?.id]);

  const trimmedName = name.trim();
  const duplicateCategory = useMemo(() => {
    if (!trimmedName) return null;
    const normalized = trimmedName.toLowerCase();
    return categories.find(
      c => c.id !== initialData?.id && (c.name || '').trim().toLowerCase() === normalized
    ) || null;
  }, [trimmedName, categories, initialData?.id]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!trimmedName) {
      setFormError('Nama kategori wajib diisi.');
      return;
    }
    if (duplicateCategory) {
      setFormError(`Nama kategori "${duplicateCategory.name}" sudah digunakan. Silakan pilih nama lain.`);
      return;
    }
    if (isUnitTypeChanged && !confirmUnitSwitch) {
      setFormError('Centang konfirmasi perubahan tipe satuan terlebih dahulu sebelum menyimpan.');
      return;
    }
    setFormError(null);
    onSubmit({ name: trimmedName, unitType });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <div>
        <label className="block text-xs font-medium text-gray-600">Nama Kategori</label>
        <input
          name="name"
          value={name}
          onChange={e => {
            setName(e.target.value);
            if (formError) setFormError(null);
          }}
          placeholder="Nama Kategori Baru"
          className={`mt-1 w-full p-2 border rounded-md ${duplicateCategory ? 'border-red-400 focus:ring-red-500 focus:border-red-500' : 'border-gray-300'}`}
          required
        />
        {duplicateCategory && (
          <p className="text-xs text-red-600 mt-1">
            Kategori "{duplicateCategory.name}" sudah ada pada cabang ini.
          </p>
        )}
      </div>

      <div>
        <label className="block text-xs font-medium text-gray-600">Tipe Satuan</label>
        <select
          name="unitType"
          value={unitType}
          onChange={e => setUnitType(e.target.value as 'Per Buah' | 'Per Luas')}
          className="mt-1 w-full p-2 border border-gray-300 rounded-md bg-white"
          required
        >
          <option value="Per Buah">Per Buah (Contoh: pcs, box, rim)</option>
          <option value="Per Luas">Per Luas (Contoh: m²)</option>
        </select>
      </div>

      {isEditing && (
        <p className="text-xs text-blue-700 bg-blue-50 border border-blue-200 rounded-md px-3 py-2">
          {linkedProducts.length > 0
            ? `${linkedProducts.length} produk/layanan terhubung ke kategori ini dan akan otomatis ikut diperbarui bila nama kategori diubah.`
            : 'Belum ada produk/layanan yang terhubung ke kategori ini.'}
        </p>
      )}

      {isUnitTypeChanged && (
        <div className="p-3 rounded-lg bg-amber-50 border border-amber-300 text-xs text-amber-900 space-y-2">
          <p className="font-semibold">
            Peringatan Perubahan Tipe Satuan ({initialData?.unitType} → {unitType})
          </p>
          <p>
            Ada <strong>{linkedProducts.length} produk/layanan</strong> yang terhubung ke kategori ini. Mengubah tipe satuan akan memengaruhi perhitungan ukuran (P × L / m²), harga, dan estimasi HPP pada transaksi baru maupun laporan.
          </p>
          {costGroupMismatchCount > 0 && (
            <p className="text-amber-800">
              <strong>{costGroupMismatchCount} produk</strong> di kategori ini sedang tertaut ke Grup Modal Bahan dengan tipe satuan berbeda. Periksa kembali pengaturannya di <strong>Atur HPP Massal</strong> setelah disimpan.
            </p>
          )}
          <label className="flex items-start gap-2 pt-1 cursor-pointer font-medium text-amber-950">
            <input
              type="checkbox"
              checked={confirmUnitSwitch}
              onChange={e => {
                setConfirmUnitSwitch(e.target.checked);
                if (formError) setFormError(null);
              }}
              className="mt-0.5 h-4 w-4 rounded border-amber-400 text-pink-600 focus:ring-pink-500"
            />
            <span>Saya memahami dampak perubahan tipe satuan ini dan ingin menyimpannya.</span>
          </label>
        </div>
      )}

      {formError && (
        <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">
          {formError}
        </p>
      )}

      <button
        type="submit"
        disabled={Boolean(duplicateCategory) || !trimmedName || (isUnitTypeChanged && !confirmUnitSwitch)}
        className="w-full bg-pink-600 text-white py-2 rounded-lg font-semibold hover:bg-pink-700 disabled:bg-pink-300 mt-4"
      >
        {isEditing ? 'Simpan Perubahan' : 'Simpan'}
      </button>
    </form>
  );
};

// --- Customer Form (Validasi 10–16 digit angka untuk pelanggan baru, tanpa memblokir edit data lama) ---
const generateRandomCustomerContact = (): string => {
  let digits = '9';
  for (let i = 0; i < 9; i += 1) {
    digits += Math.floor(Math.random() * 10).toString();
  }
  return digits;
};

const evaluateNewCustomerContact = (rawContact: string): {
  digitCount: number;
  isValid: boolean;
  status: 'empty' | 'too_short' | 'too_long' | 'valid';
  message: string;
} => {
  const trimmed = rawContact.trim();
  const digitsOnly = rawContact.replace(/\D/g, '');
  const digitCount = digitsOnly.length;

  if (!trimmed || digitCount === 0) {
    return {
      digitCount: 0,
      isValid: false,
      status: 'empty',
      message: 'Wajib 10–16 digit angka (nomor asli atau klik Acak 10 Digit).',
    };
  }

  if (digitCount < 10) {
    return {
      digitCount,
      isValid: false,
      status: 'too_short',
      message: `Kurang ${10 - digitCount} digit lagi (${digitCount}/10–16 digit angka).`,
    };
  }

  let normalizedDigits = digitsOnly;
  if (normalizedDigits.startsWith('0062')) {
    normalizedDigits = '62' + normalizedDigits.slice(4);
  } else if (normalizedDigits.startsWith('620')) {
    normalizedDigits = '62' + normalizedDigits.slice(3);
  } else if (normalizedDigits.startsWith('0')) {
    normalizedDigits = '62' + normalizedDigits.slice(1);
  } else if (normalizedDigits.startsWith('8')) {
    normalizedDigits = '62' + normalizedDigits;
  }

  if (trimmed.length > 40 || digitCount > 16 || normalizedDigits.length > 16) {
    return {
      digitCount,
      isValid: false,
      status: 'too_long',
      message: `Maksimal 16 digit angka (${digitCount} digit terdeteksi).`,
    };
  }

  return {
    digitCount,
    isValid: true,
    status: 'valid',
    message: `Valid (${digitCount} digit angka · kompatibel Lacak Pesanan).`,
  };
};

const CustomerForm: React.FC<{
  initialData?: CustomerData | null;
  onSubmit: (data: { name: string; contact: string; level: CustomerData['level'] }) => void;
}> = ({ initialData, onSubmit }) => {
  const isEditing = Boolean(initialData && initialData.id !== undefined);
  const [name, setName] = useState(initialData?.name || '');
  const [contact, setContact] = useState(initialData?.contact || '');
  const [level, setLevel] = useState<CustomerData['level']>(initialData?.level || 'End Customer');

  const trimmedName = name.trim();
  const trimmedContact = contact.trim();
  const contactEval = useMemo(() => evaluateNewCustomerContact(contact), [contact]);
  const existingDigitCount = contactEval.digitCount;

  const isSubmitDisabled = isEditing
    ? !trimmedName || !trimmedContact
    : !trimmedName || !contactEval.isValid;

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isSubmitDisabled) return;
    onSubmit({ name: trimmedName, contact: trimmedContact, level });
  };

  const statusTextClass =
    contactEval.status === 'valid'
      ? 'text-emerald-600'
      : contactEval.status === 'empty'
        ? 'text-gray-500'
        : 'text-red-600';

  const contactInputBorderClass =
    !isEditing && (contactEval.status === 'too_short' || contactEval.status === 'too_long')
      ? 'border-red-400 focus:border-red-500 focus:ring-red-200'
      : 'border-gray-300';

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <div>
        <label className="block text-xs font-medium text-gray-600">Nama Pelanggan</label>
        <input
          name="name"
          value={name}
          onChange={e => setName(e.target.value)}
          placeholder="Nama Pelanggan"
          className="mt-1 w-full p-2 border border-gray-300 rounded-md"
          required
        />
      </div>
      <div>
        <div className="flex items-center justify-between gap-2">
          <label className="block text-xs font-medium text-gray-600">Kontak</label>
          {!isEditing && (
            <button
              type="button"
              onClick={() => setContact(generateRandomCustomerContact())}
              className="text-[11px] font-medium text-pink-600 hover:text-pink-700 hover:underline transition-colors"
              title="Isi nomor acak 10 digit jika pelanggan belum memberikan nomor lengkap"
            >
              Acak 10 Digit
            </button>
          )}
        </div>
        <input
          name="contact"
          value={contact}
          onChange={e => setContact(e.target.value)}
          placeholder={isEditing ? 'Kontak' : 'Contoh: 081234567890 (10–16 digit)'}
          className={`mt-1 w-full p-2 border rounded-md ${contactInputBorderClass}`}
          required
        />
        {!isEditing ? (
          <p className={`mt-1 text-[11px] leading-tight ${statusTextClass}`}>
            {contactEval.message}
          </p>
        ) : existingDigitCount < 10 ? (
          <p className="mt-1 text-[11px] leading-tight text-gray-500">
            Data lama ({existingDigitCount} digit) tetap dapat disimpan apa adanya.
          </p>
        ) : null}
      </div>
      <div>
        <label className="block text-xs font-medium text-gray-600">Level Harga</label>
        <select
          name="level"
          value={level}
          onChange={e => setLevel(e.target.value as CustomerData['level'])}
          className="mt-1 w-full p-2 border border-gray-300 rounded-md"
          required
        >
          <option value="End Customer">End Customer</option>
          <option value="Retail">Retail</option>
          <option value="Grosir">Grosir</option>
          <option value="Reseller">Reseller</option>
          <option value="Corporate">Corporate</option>
        </select>
      </div>
      <button
        type="submit"
        disabled={isSubmitDisabled}
        className="w-full bg-pink-600 text-white py-2 rounded-lg font-semibold hover:bg-pink-700 disabled:bg-pink-300 disabled:cursor-not-allowed mt-4"
      >
        {isEditing ? 'Simpan Perubahan' : 'Simpan'}
      </button>
    </form>
  );
};

// --- Bulk Category Assignment Modal (Atur Kategori Massal Produk) ---
const BulkCategoryAssignModal: React.FC<{
  show: boolean;
  onClose: () => void;
  products: ProductData[];
  categories: CategoryData[];
  productCostMetadata: Record<number, ProductCostMeta>;
  costGroups: ProductCostGroup[];
  onBulkApply: (productIds: number[], targetCategoryName: string) => Promise<{ ok: boolean; updatedCount: number; error?: string }>;
}> = ({ show, onClose, products, categories, productCostMetadata, costGroups, onBulkApply }) => {
  const [search, setSearch] = useState('');
  const [filterCategory, setFilterCategory] = useState<string>('ALL');
  const [filterUnitType, setFilterUnitType] = useState<'ALL' | 'Per Buah' | 'Per Luas'>('ALL');
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [targetCategory, setTargetCategory] = useState<string>('');
  const [confirmUnitChange, setConfirmUnitChange] = useState(false);
  const [isApplying, setIsApplying] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const sortedCategories = useMemo(
    () => [...categories].sort((a, b) => a.name.localeCompare(b.name, 'id-ID', { sensitivity: 'base' })),
    [categories]
  );

  const categoryByName = useMemo(
    () => new Map<string, CategoryData>(categories.map(c => [c.name, c])),
    [categories]
  );

  const costGroupById = useMemo(
    () => new Map<string, ProductCostGroup>(costGroups.map(g => [g.id, g])),
    [costGroups]
  );

  useEffect(() => {
    if (show) {
      setSearch('');
      setFilterCategory('ALL');
      setFilterUnitType('ALL');
      setSelectedIds(new Set());
      setTargetCategory(sortedCategories[0]?.name || '');
      setConfirmUnitChange(false);
      setFeedback(null);
    }
  }, [show]);

  useEffect(() => {
    if (show && (!targetCategory || !categoryByName.has(targetCategory))) {
      setTargetCategory(sortedCategories[0]?.name || '');
    }
  }, [show, targetCategory, categoryByName, sortedCategories]);

  useEffect(() => {
    setConfirmUnitChange(false);
  }, [targetCategory, selectedIds]);

  const unlinkedCount = useMemo(
    () => products.filter(p => !p.category || !categoryByName.has(p.category)).length,
    [products, categoryByName]
  );

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products
      .filter(p => {
        const catInfo = categoryByName.get(p.category);
        const isUnlinked = !p.category || !catInfo;
        const unitType: 'Per Buah' | 'Per Luas' = catInfo?.unitType === 'Per Luas' ? 'Per Luas' : 'Per Buah';

        if (filterCategory === '__UNLINKED__' && !isUnlinked) return false;
        if (filterCategory !== 'ALL' && filterCategory !== '__UNLINKED__' && p.category !== filterCategory) return false;
        if (filterUnitType !== 'ALL' && unitType !== filterUnitType) return false;

        if (q) {
          const matchName = p.name.toLowerCase().includes(q);
          const matchCat = (p.category || '').toLowerCase().includes(q);
          if (!matchName && !matchCat) return false;
        }
        return true;
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'id-ID', { sensitivity: 'base' }));
  }, [products, categoryByName, search, filterCategory, filterUnitType]);

  const targetCategoryObj = useMemo(
    () => categoryByName.get(targetCategory) || null,
    [categoryByName, targetCategory]
  );

  const selectionAnalysis = useMemo(() => {
    const selectedProducts = products.filter(p => selectedIds.has(p.id));
    if (!targetCategoryObj || selectedProducts.length === 0) {
      return {
        selectedCount: selectedProducts.length,
        movableProducts: [] as ProductData[],
        alreadySameCount: 0,
        toAreaCount: 0,
        toPieceCount: 0,
        unitSwitchCount: 0,
        costGroupMismatchCount: 0,
      };
    }

    const movableProducts = selectedProducts.filter(p => p.category !== targetCategoryObj.name);
    const alreadySameCount = selectedProducts.length - movableProducts.length;
    let toAreaCount = 0;
    let toPieceCount = 0;
    let costGroupMismatchCount = 0;

    movableProducts.forEach(p => {
      const currentUnit: 'Per Buah' | 'Per Luas' = categoryByName.get(p.category)?.unitType === 'Per Luas' ? 'Per Luas' : 'Per Buah';
      if (currentUnit !== targetCategoryObj.unitType) {
        if (targetCategoryObj.unitType === 'Per Luas') {
          toAreaCount += 1;
        } else {
          toPieceCount += 1;
        }
      }
      const gid = productCostMetadata[p.id]?.costGroupId;
      if (gid) {
        const grp = costGroupById.get(gid);
        if (grp && grp.unitType !== targetCategoryObj.unitType) {
          costGroupMismatchCount += 1;
        }
      }
    });

    return {
      selectedCount: selectedProducts.length,
      movableProducts,
      alreadySameCount,
      toAreaCount,
      toPieceCount,
      unitSwitchCount: toAreaCount + toPieceCount,
      costGroupMismatchCount,
    };
  }, [products, selectedIds, targetCategoryObj, categoryByName, productCostMetadata, costGroupById]);

  if (!show) return null;

  const toggleSelect = (id: number) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    if (feedback) setFeedback(null);
  };

  const selectAllFiltered = () => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      filteredProducts.forEach(p => next.add(p.id));
      return next;
    });
    if (feedback) setFeedback(null);
  };

  const clearSelection = () => {
    setSelectedIds(new Set());
  };

  const requiresUnitConfirm = selectionAnalysis.unitSwitchCount > 0;

  const handleApply = async () => {
    if (!targetCategoryObj) {
      setFeedback({ type: 'error', message: 'Pilih kategori tujuan terlebih dahulu.' });
      return;
    }
    if (selectionAnalysis.movableProducts.length === 0) {
      setFeedback({
        type: 'error',
        message: 'Semua produk yang dipilih sudah berada di kategori tujuan tersebut.',
      });
      return;
    }
    if (requiresUnitConfirm && !confirmUnitChange) {
      setFeedback({
        type: 'error',
        message: 'Centang konfirmasi perubahan tipe satuan terlebih dahulu sebelum melanjutkan.',
      });
      return;
    }

    setIsApplying(true);
    setFeedback(null);
    try {
      const targetIds = selectionAnalysis.movableProducts.map(p => p.id);
      const res = await onBulkApply(targetIds, targetCategoryObj.name);
      if (!res.ok) {
        setFeedback({ type: 'error', message: res.error || 'Gagal memindahkan kategori produk.' });
        return;
      }
      setSelectedIds(new Set());
      setConfirmUnitChange(false);
      setFeedback({
        type: 'success',
        message: `${res.updatedCount} produk/layanan berhasil dipindahkan ke kategori "${targetCategoryObj.name}" (${targetCategoryObj.unitType}).`,
      });
    } finally {
      setIsApplying(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 z-50 flex justify-center items-center p-4" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="flex justify-between items-center p-5 border-b">
          <div>
            <h3 className="text-lg font-bold text-gray-800">Atur Kategori Massal Produk</h3>
            <p className="text-xs text-gray-500 mt-0.5">
              Pindahkan banyak produk/layanan sekaligus ke kategori tujuan atau rapikan produk yang kategorinya belum terhubung.
            </p>
          </div>
          <button type="button" onClick={onClose} className="text-gray-500 hover:text-gray-800 text-2xl leading-none">&times;</button>
        </div>

        <div className="p-5 space-y-3 overflow-y-auto flex-1">
          {unlinkedCount > 0 && (
            <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900">
              <span>
                Ditemukan <strong>{unlinkedCount} produk</strong> dengan kategori yang belum terdaftar / terputus dari daftar kategori aktif.
              </span>
              <button
                type="button"
                onClick={() => setFilterCategory(filterCategory === '__UNLINKED__' ? 'ALL' : '__UNLINKED__')}
                className="px-2.5 py-1 rounded bg-amber-600 text-white font-semibold hover:bg-amber-700"
              >
                {filterCategory === '__UNLINKED__' ? 'Tampilkan Semua' : `Saring (${unlinkedCount})`}
              </button>
            </div>
          )}

          {/* Filter Row */}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-2.5">
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Cari nama produk atau kategori..."
              className="md:col-span-2 p-2 border rounded-md text-sm"
            />
            <select
              value={filterCategory}
              onChange={e => setFilterCategory(e.target.value)}
              className="p-2 border rounded-md text-sm bg-white"
            >
              <option value="ALL">Semua Kategori ({products.length})</option>
              <option value="__UNLINKED__">Kategori Tidak Terdaftar / Terputus ({unlinkedCount})</option>
              {sortedCategories.map(c => (
                <option key={c.id} value={c.name}>
                  {c.name} ({c.unitType === 'Per Luas' ? 'm²' : 'pcs'})
                </option>
              ))}
            </select>
            <select
              value={filterUnitType}
              onChange={e => setFilterUnitType(e.target.value as 'ALL' | 'Per Buah' | 'Per Luas')}
              className="p-2 border rounded-md text-sm bg-white"
            >
              <option value="ALL">Semua Tipe Satuan</option>
              <option value="Per Buah">Per Buah (pcs)</option>
              <option value="Per Luas">Per Luas (m²)</option>
            </select>
          </div>

          {/* Bulk Selection Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <button type="button" onClick={selectAllFiltered} className="px-2.5 py-1 rounded bg-gray-100 hover:bg-gray-200 font-medium text-gray-700">
                Pilih Semua Tampil ({filteredProducts.length})
              </button>
              <button type="button" onClick={clearSelection} className="px-2.5 py-1 rounded bg-gray-100 hover:bg-gray-200 font-medium text-gray-700">
                Bersihkan Pilihan
              </button>
            </div>
            <span className="font-semibold text-pink-700">{selectedIds.size} produk dipilih</span>
          </div>

          {/* Product Checklist Table */}
          <div className="border rounded-lg max-h-64 overflow-y-auto">
            <table className="min-w-full text-xs">
              <thead className="bg-gray-50 sticky top-0 z-10">
                <tr>
                  <th className="p-2 text-left w-8"></th>
                  <th className="p-2 text-left text-gray-600">Nama Produk / Layanan</th>
                  <th className="p-2 text-left text-gray-600">Kategori Saat Ini</th>
                  <th className="p-2 text-left text-gray-600">Tipe Satuan</th>
                  <th className="p-2 text-left text-gray-600">Grup Modal Bahan</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {filteredProducts.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="p-6 text-center text-gray-400">
                      Tidak ada produk yang cocok dengan filter saat ini.
                    </td>
                  </tr>
                ) : (
                  filteredProducts.map(p => {
                    const catInfo = categoryByName.get(p.category);
                    const isUnlinked = !p.category || !catInfo;
                    const unitType = catInfo?.unitType === 'Per Luas' ? 'Per Luas' : 'Per Buah';
                    const checked = selectedIds.has(p.id);
                    const gid = productCostMetadata[p.id]?.costGroupId;
                    const linkedGroup = gid ? costGroupById.get(gid) : null;

                    return (
                      <tr
                        key={p.id}
                        onClick={() => toggleSelect(p.id)}
                        className={`cursor-pointer hover:bg-pink-50/40 ${checked ? 'bg-pink-50' : ''}`}
                      >
                        <td className="p-2">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => {}}
                            className="h-4 w-4 text-pink-600 rounded"
                          />
                        </td>
                        <td className="p-2 font-medium text-gray-800">{p.name}</td>
                        <td className="p-2 text-gray-600">
                          <span>{p.category || <em className="text-gray-400">(Kosong)</em>}</span>
                          {isUnlinked && (
                            <span className="ml-1.5 inline-block px-1.5 py-0.5 text-[10px] font-semibold rounded bg-amber-100 text-amber-800">
                              Belum Terdaftar
                            </span>
                          )}
                        </td>
                        <td className="p-2">
                          <span className={`inline-block px-2 py-0.5 rounded text-[11px] font-medium ${unitType === 'Per Luas' ? 'bg-indigo-50 text-indigo-700' : 'bg-gray-100 text-gray-700'}`}>
                            {unitType === 'Per Luas' ? 'Per Luas (m²)' : 'Per Buah (pcs)'}
                          </span>
                        </td>
                        <td className="p-2 text-gray-600">
                          {linkedGroup ? (
                            <span className="inline-block px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[11px]">
                              {linkedGroup.name} ({linkedGroup.unitType === 'Per Luas' ? 'm²' : 'pcs'})
                            </span>
                          ) : (
                            <span className="text-gray-400">-</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {feedback && (
            <div
              className={`p-3 rounded-lg text-xs border ${
                feedback.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-red-50 border-red-200 text-red-700'
              }`}
            >
              {feedback.message}
            </div>
          )}
        </div>

        {/* Action Panel */}
        <div className="p-5 border-t bg-gray-50 rounded-b-xl space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-end">
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">
                Kategori Tujuan
              </label>
              {sortedCategories.length === 0 ? (
                <p className="text-xs text-red-600">
                  Belum ada kategori aktif. Tambahkan kategori terlebih dahulu di tab Kategori.
                </p>
              ) : (
                <select
                  value={targetCategory}
                  onChange={e => setTargetCategory(e.target.value)}
                  className="w-full p-2 border rounded-md bg-white text-sm"
                >
                  {sortedCategories.map(c => (
                    <option key={c.id} value={c.name}>
                      {c.name} — {c.unitType === 'Per Luas' ? 'Per Luas (m²)' : 'Per Buah (pcs)'}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <div className="text-xs text-gray-600">
              {selectionAnalysis.selectedCount > 0 && targetCategoryObj ? (
                <p>
                  Siap memindahkan <strong>{selectionAnalysis.movableProducts.length} produk</strong> ke{' '}
                  <strong>{targetCategoryObj.name}</strong> ({targetCategoryObj.unitType}).
                  {selectionAnalysis.alreadySameCount > 0 && (
                    <span className="text-gray-500"> ({selectionAnalysis.alreadySameCount} produk sudah berada di kategori ini.)</span>
                  )}
                </p>
              ) : (
                <p className="text-gray-500">Pilih produk pada daftar di atas lalu tentukan kategori tujuan.</p>
              )}
            </div>
          </div>

          {(selectionAnalysis.unitSwitchCount > 0 || selectionAnalysis.costGroupMismatchCount > 0) && targetCategoryObj && (
            <div className="p-3 rounded-lg bg-amber-50 border border-amber-300 text-xs text-amber-900 space-y-1.5">
              <p className="font-semibold">Peringatan Perbedaan Tipe Satuan</p>
              {selectionAnalysis.unitSwitchCount > 0 && (
                <p>
                  Sebanyak <strong>{selectionAnalysis.unitSwitchCount} produk</strong> akan berpindah tipe satuan
                  {selectionAnalysis.toAreaCount > 0 ? ` (${selectionAnalysis.toAreaCount} dari Per Buah ke Per Luas)` : ''}
                  {selectionAnalysis.toPieceCount > 0 ? ` (${selectionAnalysis.toPieceCount} dari Per Luas ke Per Buah)` : ''}.
                  Perubahan ini memengaruhi cara hitung ukuran (P × L / m²), harga, serta laporan transaksi baru.
                </p>
              )}
              {selectionAnalysis.costGroupMismatchCount > 0 && (
                <p>
                  Terdapat <strong>{selectionAnalysis.costGroupMismatchCount} produk</strong> yang tertaut ke <strong>Grup Modal Bahan (HPP)</strong> dengan tipe satuan berbeda dari kategori tujuan ({targetCategoryObj.unitType}). Sebaiknya sesuaikan kembali lewat <strong>Atur HPP Massal</strong> setelah dipindahkan.
                </p>
              )}
              {requiresUnitConfirm && (
                <label className="flex items-start gap-2 pt-1 cursor-pointer font-medium text-amber-950">
                  <input
                    type="checkbox"
                    checked={confirmUnitChange}
                    onChange={e => setConfirmUnitChange(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-amber-400 text-pink-600 focus:ring-pink-500"
                  />
                  <span>Saya memahami perubahan tipe satuan ini dan ingin melanjutkan pemindahan kategori.</span>
                </label>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg text-sm font-medium bg-gray-200 text-gray-700 hover:bg-gray-300"
            >
              Tutup
            </button>
            <button
              type="button"
              onClick={handleApply}
              disabled={
                isApplying ||
                !targetCategoryObj ||
                selectionAnalysis.movableProducts.length === 0 ||
                (requiresUnitConfirm && !confirmUnitChange)
              }
              className="px-5 py-2 rounded-lg text-sm font-bold bg-pink-600 text-white hover:bg-pink-700 disabled:bg-pink-300"
            >
              {isApplying
                ? 'Memindahkan...'
                : `Pindahkan ${selectionAnalysis.movableProducts.length} Produk`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

// --- Import/Export Modal ---
const ImportExportModal: React.FC<{
  show: boolean;
  onClose: () => void;
  products: ProductData[];
  productCostMetadata?: Record<number, ProductCostMeta>;
  productCostGroups?: ProductCostGroup[];
  categories: CategoryData[];
  finishings: FinishingData[];
  customers: CustomerData[];
  suppliers: SupplierData[];
  employees: EmployeeData[];
  canEdit: boolean;
  isDemoMode?: boolean;
  onAddProduct: (newProduct: Omit<ProductData, 'id'>, costPrice?: number, costGroupId?: string) => void;
  onAddCategory: (newCategory: Omit<CategoryData, 'id'>) => void;
  onAddFinishing: (newFinishing: Omit<FinishingData, 'id'>) => void;
  onAddCustomer: (newCustomer: Omit<CustomerData, 'id' | 'joinDate'>) => void;
  onBulkImportCustomers?: (
    payload: {
      updates: CustomerBulkUpdateInput[];
      inserts: CustomerBulkInsertInput[];
    },
    options?: {
      batchSize?: number;
      onProgress?: (progress: CustomerBulkImportProgress) => void;
    }
  ) => Promise<CustomerBulkImportResult>;
  onAddSupplier: (newSupplier: Omit<SupplierData, 'id'>) => void;
  onAddEmployee: (newEmployee: Omit<EmployeeData, 'id' | 'joinDate'>) => void;
  storeInfo?: StoreInfo;
}> = ({
  show,
  onClose,
  products,
  productCostMetadata = {},
  productCostGroups = [],
  categories,
  finishings,
  customers,
  suppliers,
  employees,
  canEdit,
  isDemoMode = false,
  onAddProduct,
  onAddCategory,
  onAddFinishing,
  onAddCustomer,
  onBulkImportCustomers,
  onAddSupplier,
  onAddEmployee,
  storeInfo,
}) => {
    const [uploadedFile, setUploadedFile] = useState<File | null>(null);
    const [parsedWorkbook, setParsedWorkbook] = useState<XLSX.WorkBook | null>(null);
    const [parseError, setParseError] = useState<string | null>(null);
    const [customerMode, setCustomerMode] = useState<CustomerImportMode>('add_only');
    const [previewFilter, setPreviewFilter] = useState<'all' | 'changes' | 'name_changed' | 'issues'>('all');
    const [showCustomerDiff, setShowCustomerDiff] = useState(true);
    const [showOtherIssues, setShowOtherIssues] = useState(true);
    const [isExecuting, setIsExecuting] = useState(false);
    const [progress, setProgress] = useState<CustomerBulkImportProgress | null>(null);
    const [runSummary, setRunSummary] = useState<{
      tone: 'success' | 'warning' | 'error';
      title: string;
      details: string[];
    } | null>(null);

    useEffect(() => {
      if (!show) {
        setUploadedFile(null);
        setParsedWorkbook(null);
        setParseError(null);
        setCustomerMode('add_only');
        setPreviewFilter('all');
        setShowCustomerDiff(true);
        setShowOtherIssues(true);
        setIsExecuting(false);
        setProgress(null);
        setRunSummary(null);
      }
    }, [show]);

    useEffect(() => {
      if (!canEdit && customerMode === 'upsert') {
        setCustomerMode('add_only');
      }
    }, [canEdit, customerMode]);

    const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0] || null;
      setUploadedFile(file);
      setParsedWorkbook(null);
      setParseError(null);
      setRunSummary(null);
      setProgress(null);
      setPreviewFilter('all');
      setShowCustomerDiff(true);
      setShowOtherIssues(true);

      if (!file) return;

      const reader = new FileReader();
      reader.onload = (e) => {
        try {
          const data = e.target?.result;
          const wb = XLSX.read(data, { type: 'array' });
          setParsedWorkbook(wb);
        } catch (err) {
          console.error('Error reading excel file:', err);
          setParseError('Gagal membaca file Excel. Pastikan file berformat .xlsx / .xls yang valid.');
        }
      };
      reader.onerror = () => {
        setParseError('Gagal membuka file yang dipilih.');
      };
      reader.readAsArrayBuffer(file);
    };

    const customerPreview = useMemo(() => {
      if (!parsedWorkbook) return null;
      return buildCustomerImportPreview(parsedWorkbook, customers, customerMode);
    }, [parsedWorkbook, customers, customerMode]);

    const masterSummary = useMemo(() => {
      if (!parsedWorkbook || !customerPreview) return null;
      return buildMasterDataImportSummary({
        workbook: parsedWorkbook,
        customerPreview,
        customerMode,
        existing: {
          categories,
          products,
          finishings,
          suppliers,
          employees,
        },
      });
    }, [parsedWorkbook, customerPreview, customerMode, categories, products, finishings, suppliers, employees]);

    const otherSheetsSummary = useMemo(
      () =>
        masterSummary?.newItems ?? {
          categories: [] as Omit<CategoryData, 'id'>[],
          finishings: [] as Omit<FinishingData, 'id'>[],
          suppliers: [] as Omit<SupplierData, 'id'>[],
          employees: [] as Omit<EmployeeData, 'id' | 'joinDate'>[],
          products: [] as { data: Omit<ProductData, 'id'>; costPrice?: number }[],
          failedProducts: [] as string[],
          totalNewCount: 0,
        },
      [masterSummary]
    );

    const actionableCustomerItems = useMemo(() => {
      if (!customerPreview) return [] as CustomerImportPlanItem[];
      return customerPreview.items.filter((item) => item.status === 'update' || item.status === 'insert');
    }, [customerPreview]);

    const sample5Items = useMemo(
      () => actionableCustomerItems.slice(0, 5),
      [actionableCustomerItems]
    );

    const filteredPreviewItems = useMemo(() => {
      if (!customerPreview) return [] as CustomerImportPlanItem[];
      return customerPreview.items.filter((item) => {
        if (previewFilter === 'changes') return item.status === 'update' || item.status === 'insert';
        if (previewFilter === 'name_changed') return item.nameChanged;
        if (previewFilter === 'issues') return item.status === 'error' || item.warnings.length > 0;
        return true;
      });
    }, [customerPreview, previewFilter]);

    const handleDownloadTemplate = () => {
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet([
          {
            nama: 'Contoh Produk',
            kategori: 'Cetak Kertas',
            harga_end_customer: 50000,
            harga_retail: 45000,
            harga_grosir: 42000,
            harga_reseller: 40000,
            harga_corporate: 38000,
            hpp_modal: 25000,
          },
        ]),
        'Produk & Layanan'
      );
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet([{ nama: 'Cetak Kertas', tipe_satuan: 'Per Buah' }]),
        'Kategori'
      );
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet([{ nama: 'Laminasi Doff', harga: 5000 }]),
        'Finishing'
      );
      XLSX.utils.book_append_sheet(wb, buildCustomerTemplateWorksheet(), 'Pelanggan');
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet([
          { nama: 'Supplier Kertas', kontak_person: 'Bapak Budi', telepon: '021-555-123', spesialisasi: 'Kertas' },
        ]),
        'Supplier'
      );
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet([{ nama: 'Andi', kontak: '08987654321', divisi: 'Produksi' }]),
        'Karyawan'
      );
      XLSX.writeFile(wb, 'Template_Import_Data_Master.xlsx');
    };

    const handleExportData = () => {
      try {
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(
          wb,
          XLSX.utils.json_to_sheet(
            products.map((p) => {
              const eff = resolveEffectiveProductCost(p.id, productCostMetadata, productCostGroups);
              return {
                nama: p.name,
                kategori: p.category,
                harga_end_customer: p.price.endCustomer,
                harga_retail: p.price.retail,
                harga_grosir: p.price.grosir,
                harga_reseller: p.price.reseller,
                harga_corporate: p.price.corporate,
                hpp_modal: eff.costPrice || 0,
                grup_hpp: eff.group?.name || '',
              };
            })
          ),
          'Produk & Layanan'
        );
        XLSX.utils.book_append_sheet(
          wb,
          XLSX.utils.json_to_sheet(categories.map((c) => ({ nama: c.name, tipe_satuan: c.unitType }))),
          'Kategori'
        );
        XLSX.utils.book_append_sheet(
          wb,
          XLSX.utils.json_to_sheet(finishings.map((f) => ({ nama: f.name, harga: f.price }))),
          'Finishing'
        );
        // Sheet Pelanggan: menyertakan kolom `id` di kolom pertama dan memaksa kolom `kontak` berformat Teks (@)
        XLSX.utils.book_append_sheet(wb, buildCustomerExportWorksheet(customers), 'Pelanggan');
        XLSX.utils.book_append_sheet(
          wb,
          XLSX.utils.json_to_sheet(
            suppliers.map((s) => ({
              nama: s.name,
              kontak_person: s.contactPerson,
              telepon: s.phone,
              spesialisasi: s.specialty,
            }))
          ),
          'Supplier'
        );
        XLSX.utils.book_append_sheet(
          wb,
          XLSX.utils.json_to_sheet(
            employees.map((e) => ({ nama: e.name, kontak: e.contact, divisi: e.division }))
          ),
          'Karyawan'
        );
        const slug =
          (storeInfo?.shortTitle || storeInfo?.name || 'Toko')
            .replace(/[^a-zA-Z0-9_-]+/g, '_')
            .replace(/^_+|_+$/g, '') || 'Toko';
        XLSX.writeFile(wb, `Data_Master_${slug}.xlsx`);
      } catch (error) {
        console.error('Error exporting data:', error);
        setRunSummary({
          tone: 'error',
          title: 'Ekspor Gagal',
          details: ['Terjadi kesalahan saat mengekspor data ke Excel.'],
        });
      }
    };

    const executeCustomerPlan = async (targetItems: CustomerImportPlanItem[], isSampleTest: boolean) => {
      if (!parsedWorkbook) return;
      const updates: CustomerBulkUpdateInput[] = [];
      const inserts: CustomerBulkInsertInput[] = [];

      targetItems.forEach((item) => {
        if (item.status === 'update' && item.matchedId !== undefined) {
          updates.push({
            id: item.matchedId,
            name: item.name,
            contact: item.contact,
            level: item.level,
          });
        } else if (item.status === 'insert') {
          inserts.push({
            name: item.name,
            contact: item.contact,
            level: item.level,
          });
        }
      });

      const shouldRunOtherSheets = !isSampleTest && otherSheetsSummary.totalNewCount > 0;
      if (updates.length === 0 && inserts.length === 0 && !shouldRunOtherSheets) {
        setRunSummary({
          tone: 'warning',
          title: 'Tidak Ada Perubahan untuk Dijalankan',
          details: ['Semua baris sudah sama, diabaikan, atau memiliki error validasi.'],
        });
        return;
      }

      setIsExecuting(true);
      setRunSummary(null);
      setProgress(
        updates.length + inserts.length > 0
          ? {
              processed: 0,
              total: updates.length + inserts.length,
              phase: updates.length > 0 ? 'update' : 'insert',
              batchIndex: 1,
              totalBatches: Math.max(1, Math.ceil(updates.length / 30) + Math.ceil(inserts.length / 30)),
            }
          : null
      );

      try {
        const detailLines: string[] = [];
        let hasFailure = false;

        if (updates.length > 0 || inserts.length > 0) {
          if (onBulkImportCustomers) {
            const res = await onBulkImportCustomers(
              { updates, inserts },
              {
                batchSize: 30,
                onProgress: (p) => setProgress(p),
              }
            );
            if (res.updatedCount > 0) detailLines.push(`${res.updatedCount} pelanggan berhasil diperbarui.`);
            if (res.insertedCount > 0) detailLines.push(`${res.insertedCount} pelanggan baru berhasil ditambahkan.`);
            if (res.failedUpdates.length > 0) {
              hasFailure = true;
              detailLines.push(
                `${res.failedUpdates.length} update pelanggan gagal: ${res.failedUpdates
                  .slice(0, 3)
                  .map((f) => `ID ${f.id} (${f.reason})`)
                  .join('; ')}${res.failedUpdates.length > 3 ? ' ...' : ''}`
              );
            }
            if (res.failedInserts.length > 0) {
              hasFailure = true;
              detailLines.push(
                `${res.failedInserts.length} tambah pelanggan gagal: ${res.failedInserts
                  .slice(0, 3)
                  .map((f) => `${f.name} (${f.reason})`)
                  .join('; ')}${res.failedInserts.length > 3 ? ' ...' : ''}`
              );
            }
          } else {
            // Fallback aman bila prop batch tidak tersedia (hanya tambah baru)
            inserts.forEach((c) => onAddCustomer(c));
            if (inserts.length > 0) detailLines.push(`${inserts.length} pelanggan baru dikirim.`);
          }
        }

        if (shouldRunOtherSheets) {
          if (otherSheetsSummary.categories.length > 0) {
            otherSheetsSummary.categories.forEach(onAddCategory);
            detailLines.push(`${otherSheetsSummary.categories.length} kategori baru ditambahkan.`);
          }
          if (otherSheetsSummary.finishings.length > 0) {
            otherSheetsSummary.finishings.forEach(onAddFinishing);
            detailLines.push(`${otherSheetsSummary.finishings.length} finishing baru ditambahkan.`);
          }
          if (otherSheetsSummary.suppliers.length > 0) {
            otherSheetsSummary.suppliers.forEach(onAddSupplier);
            detailLines.push(`${otherSheetsSummary.suppliers.length} supplier baru ditambahkan.`);
          }
          if (otherSheetsSummary.employees.length > 0) {
            otherSheetsSummary.employees.forEach(onAddEmployee);
            detailLines.push(`${otherSheetsSummary.employees.length} karyawan baru ditambahkan.`);
          }
          if (otherSheetsSummary.products.length > 0) {
            otherSheetsSummary.products.forEach((item) => onAddProduct(item.data, item.costPrice));
            detailLines.push(`${otherSheetsSummary.products.length} produk baru ditambahkan.`);
          }
          if (otherSheetsSummary.failedProducts.length > 0) {
            hasFailure = true;
            detailLines.push(
              `Produk gagal diimpor (kategori tidak ditemukan): ${otherSheetsSummary.failedProducts.slice(0, 5).join(', ')}`
            );
          }
        }

        if (isSampleTest) {
          detailLines.push(
            'Preview otomatis diperbarui. Periksa hasilnya di tabel Pelanggan; jika sudah sesuai, klik "Jalankan Impor Massal" untuk memproses sisa baris.'
          );
        }

        setRunSummary({
          tone: hasFailure ? 'warning' : 'success',
          title: isSampleTest
            ? 'Uji Coba 5 Baris Pertama Selesai'
            : hasFailure
              ? 'Impor Selesai dengan Beberapa Catatan'
              : 'Impor Master Data Berhasil',
          details: detailLines.length > 0 ? detailLines : ['Tidak ada perubahan baru yang diterapkan.'],
        });
      } catch (err) {
        console.error('Error executing import:', err);
        setRunSummary({
          tone: 'error',
          title: 'Terjadi Kesalahan Saat Impor',
          details: [err instanceof Error ? err.message : 'Gagal menjalankan proses impor.'],
        });
      } finally {
        setIsExecuting(false);
      }
    };

    if (!show) return null;

    const progressPercent =
      progress && progress.total > 0 ? Math.min(100, Math.round((progress.processed / progress.total) * 100)) : 0;

    return (
      <div
        className="fixed inset-0 bg-black bg-opacity-60 z-50 flex justify-center items-center p-4"
        onClick={() => {
          if (!isExecuting) onClose();
        }}
      >
        <div
          className="bg-white rounded-xl shadow-2xl p-6 w-full max-w-4xl max-h-[92vh] flex flex-col"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex justify-between items-center border-b pb-3 mb-4">
            <div>
              <h3 className="text-xl font-bold text-gray-800">Impor dan Ekspor Data Master</h3>
              <p className="text-xs text-gray-500 mt-0.5">
                Kelola 6 sheet Data Master cabang aktif (Kategori, Produk &amp; Layanan, Finishing, Pelanggan, Supplier, Karyawan) via Excel.
                {isDemoMode && ' (Mode Demo: hanya memengaruhi data simulasi lokal)'}
              </p>
            </div>
            <button
              type="button"
              disabled={isExecuting}
              onClick={onClose}
              className="text-gray-500 hover:text-gray-800 text-2xl leading-none disabled:opacity-40"
            >
              &times;
            </button>
          </div>

          <div className="flex-1 overflow-y-auto space-y-5 pr-1">
            {/* Baris Atas: Ekspor & Unggah File */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Ekspor Section */}
              <div className="space-y-3 p-4 border rounded-lg bg-gray-50">
                <h4 className="font-bold text-base text-gray-800">1. Ekspor / Unduh Template</h4>
                <p className="text-xs text-gray-600 leading-relaxed">
                  Unduh seluruh 6 sheet Data Master cabang aktif atau template kosong (sheet Pelanggan menyertakan kolom{' '}
                  <code className="bg-white px-1 border rounded">id</code> &amp; format Teks pada kontak).
                </p>
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    disabled={isExecuting}
                    onClick={handleExportData}
                    className="flex items-center text-xs font-semibold bg-cyan-600 text-white px-3.5 py-2 rounded-md hover:bg-cyan-700 disabled:opacity-50"
                  >
                    <ArrowDownTrayIcon className="h-4 w-4 mr-1.5" />
                    Unduh Master Data (Excel)
                  </button>
                  <button
                    type="button"
                    disabled={isExecuting}
                    onClick={handleDownloadTemplate}
                    className="flex items-center text-xs font-semibold bg-gray-200 text-gray-700 px-3.5 py-2 rounded-md hover:bg-gray-300 disabled:opacity-50"
                  >
                    <ArrowDownTrayIcon className="h-4 w-4 mr-1.5" />
                    Unduh Template Kosong
                  </button>
                </div>
              </div>

              {/* Impor Upload & Mode Section */}
              <div className="space-y-3 p-4 border rounded-lg">
                <h4 className="font-bold text-base text-gray-800">2. Pilih Mode &amp; Unggah File Excel</h4>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1.5">
                    Mode Sheet Pelanggan <span className="font-normal text-gray-500">(5 sheet lain: Tambah Baru Saja)</span>
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={isExecuting}
                      onClick={() => {
                        setCustomerMode('add_only');
                        setRunSummary(null);
                      }}
                      className={`text-left px-3 py-2 rounded-lg border text-xs transition-colors ${
                        customerMode === 'add_only'
                          ? 'bg-pink-50 border-pink-500 text-pink-900 font-semibold'
                          : 'bg-white border-gray-200 text-gray-700 hover:bg-gray-50'
                      }`}
                    >
                      <div>Tambah Baru Saja</div>
                      <div className="text-[11px] font-normal text-gray-500 mt-0.5">
                        Abaikan pelanggan yang sudah ada
                      </div>
                    </button>
                    <button
                      type="button"
                      disabled={isExecuting || !canEdit}
                      onClick={() => {
                        if (!canEdit) return;
                        setCustomerMode('upsert');
                        setRunSummary(null);
                      }}
                      className={`text-left px-3 py-2 rounded-lg border text-xs transition-colors ${
                        customerMode === 'upsert'
                          ? 'bg-pink-50 border-pink-500 text-pink-900 font-semibold'
                          : 'bg-white border-gray-200 text-gray-700 hover:bg-gray-50'
                      } ${!canEdit ? 'opacity-50 cursor-not-allowed' : ''}`}
                      title={!canEdit ? 'Hanya Admin/Office yang dapat memperbarui data pelanggan eksisting' : undefined}
                    >
                      <div>Update &amp; Tambah Massal</div>
                      <div className="text-[11px] font-normal text-gray-500 mt-0.5">
                        {canEdit ? 'Cocokkan ID / nama unik (id & tgl gabung aman)' : 'Butuh izin edit Master Data'}
                      </div>
                    </button>
                  </div>
                </div>

                <div>
                  <input
                    type="file"
                    accept=".xlsx, .xls"
                    disabled={isExecuting}
                    onChange={handleFileChange}
                    className="w-full text-xs file:mr-3 file:py-1.5 file:px-3 file:rounded-md file:border-0 file:text-xs file:font-semibold file:bg-pink-50 file:text-pink-700 hover:file:bg-pink-100"
                  />
                  {uploadedFile && (
                    <p className="text-xs text-emerald-700 mt-1 font-medium">
                      File terpilih: {uploadedFile.name}
                    </p>
                  )}
                  {parseError && (
                    <p className="text-xs text-red-600 mt-1 font-medium">{parseError}</p>
                  )}
                </div>
              </div>
            </div>

            {/* 3. Hasil Pemeriksaan File Data Master (Merujuk pola Hasil Pemeriksaan File Cadangan) */}
            {parsedWorkbook && masterSummary && (
              <div className="border border-gray-200 rounded-xl p-4 space-y-4 bg-white">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
                  <div>
                    <h4 className="font-bold text-gray-900 text-sm flex items-center gap-2">
                      <TableCellsIcon className="h-4 w-4 text-pink-600" />
                      3. Hasil Pemeriksaan File Data Master
                    </h4>
                    <p className="text-[11px] text-gray-500 mt-0.5">
                      Pemeriksaan selesai dilakukan · Data cabang aktif belum diubah sampai tombol impor dijalankan.
                    </p>
                  </div>
                  <span className="text-[11px] px-2.5 py-1 rounded bg-slate-100 text-slate-700 font-medium">
                    {masterSummary.totalSheetsDetected} / 6 sheet terdeteksi
                  </span>
                </div>

                {/* 4 Kartu Ringkasan Angka */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                    <p className="text-xs text-slate-500">Total Data Terbaca</p>
                    <p className="text-xl font-bold text-slate-900 mt-0.5">
                      {masterSummary.totalRawRows.toLocaleString('id-ID')}
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Dari {masterSummary.totalSheetsDetected} sheet Data Master
                    </p>
                  </div>
                  <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200">
                    <p className="text-xs text-emerald-700">Siap Diproses</p>
                    <p className="text-xl font-bold text-emerald-800 mt-0.5">
                      {masterSummary.totalReadyRows.toLocaleString('id-ID')}
                    </p>
                    <p className="text-[11px] text-emerald-700 mt-0.5">
                      {masterSummary.totalReadyRows > 0
                        ? `${masterSummary.totalInsertRows.toLocaleString('id-ID')} baru${
                            masterSummary.totalUpdateRows > 0
                              ? ` · ${masterSummary.totalUpdateRows.toLocaleString('id-ID')} update`
                              : ''
                          }`
                        : 'Belum ada perubahan baru'}
                    </p>
                  </div>
                  <div className="p-3 rounded-lg bg-amber-50 border border-amber-200">
                    <p className="text-xs text-amber-700">Dilewati Otomatis</p>
                    <p className="text-xl font-bold text-amber-900 mt-0.5">
                      {masterSummary.totalSkippedRows.toLocaleString('id-ID')}
                    </p>
                    <p className="text-[11px] text-amber-800 mt-0.5">
                      Sudah terdaftar / data sama
                    </p>
                  </div>
                  <div
                    className={`p-3 rounded-lg border ${
                      masterSummary.totalIssueRows > 0
                        ? 'bg-red-50 border-red-200'
                        : 'bg-gray-50 border-gray-200'
                    }`}
                  >
                    <p className={`text-xs ${masterSummary.totalIssueRows > 0 ? 'text-red-700' : 'text-gray-500'}`}>
                      Perlu Diperiksa
                    </p>
                    <p
                      className={`text-xl font-bold mt-0.5 ${
                        masterSummary.totalIssueRows > 0 ? 'text-red-700' : 'text-gray-800'
                      }`}
                    >
                      {masterSummary.totalIssueRows.toLocaleString('id-ID')}
                    </p>
                    <p className="text-[11px] text-gray-500 mt-0.5">
                      {masterSummary.totalIssueRows > 0
                        ? 'Baris ditolak — lihat rincian di bawah'
                        : masterSummary.totalWarningRows > 0
                          ? `${masterSummary.totalWarningRows} catatan peringatan pelanggan`
                          : 'Tidak ditemukan kendala data'}
                    </p>
                  </div>
                </div>

                {/* Tabel Rincian 6 Sheet Data Master */}
                <div className="overflow-x-auto border border-gray-200 rounded-lg">
                  <table className="min-w-full text-xs">
                    <thead className="bg-gray-50 text-gray-600 uppercase text-[11px]">
                      <tr>
                        <th className="py-2 px-3 text-left">Jenis Data</th>
                        <th className="py-2 px-3 text-right">Jumlah Data</th>
                        <th className="py-2 px-3 text-right">Kendala</th>
                        <th className="py-2 px-3 text-left">Status</th>
                        <th className="py-2 px-3 text-left">Keterangan</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 bg-white">
                      {masterSummary.sheets.map((sheet) => (
                        <tr key={sheet.key} className="hover:bg-gray-50/70">
                          <td className="py-2 px-3 whitespace-nowrap">
                            <p className="font-semibold text-gray-900">{sheet.displayName}</p>
                            <p className="text-[10px] text-gray-500">{sheet.modeLabel}</p>
                          </td>
                          <td className="py-2 px-3 text-right font-mono">
                            <span className="font-semibold text-gray-900">
                              {sheet.readyCount.toLocaleString('id-ID')}
                            </span>
                            {sheet.rawRows > 0 && (
                              <div className="text-[10px] text-gray-500">
                                dari {sheet.rawRows.toLocaleString('id-ID')} terbaca
                              </div>
                            )}
                          </td>
                          <td className="py-2 px-3 text-right font-mono">
                            <span
                              className={
                                sheet.issueCount > 0 ? 'text-red-600 font-bold' : 'text-gray-400'
                              }
                            >
                              {sheet.issueCount.toLocaleString('id-ID')}
                            </span>
                          </td>
                          <td className="py-2 px-3 whitespace-nowrap">
                            {sheet.status === 'ready' ? (
                              <span className="text-emerald-700 font-semibold">Siap Diproses</span>
                            ) : sheet.status === 'partial' ? (
                              <span className="text-amber-700 font-semibold">Siap Sebagian</span>
                            ) : sheet.status === 'up_to_date' ? (
                              <span className="text-slate-600 font-medium">Sudah Sesuai</span>
                            ) : sheet.status === 'has_issues' ? (
                              <span className="text-red-700 font-semibold">Perlu Diperiksa</span>
                            ) : sheet.status === 'empty' ? (
                              <span className="text-gray-500">Kosong</span>
                            ) : (
                              <span className="text-gray-400">Tidak tersedia</span>
                            )}
                          </td>
                          <td className="py-2 px-3 text-[11px] text-gray-600">
                            {sheet.note}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {masterSummary.totalSheetsDetected === 0 && (
                  <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-800">
                    Tidak ada sheet Data Master yang dikenali. Pastikan nama sheet sesuai template (Kategori, Produk &amp; Layanan, Finishing, Pelanggan, Supplier, Karyawan).
                  </div>
                )}
              </div>
            )}

            {/* Daftar Kendala / Produk Gagal Kategori pada 5 Sheet Lain (Bisa dibuka/tutup) */}
            {parsedWorkbook && masterSummary && masterSummary.otherIssues.length > 0 && (
              <div className="border border-red-200 rounded-lg bg-red-50/40 overflow-hidden">
                <div className="flex items-center justify-between gap-2 px-4 py-2.5 bg-red-50 border-b border-red-200">
                  <div className="text-xs text-red-800">
                    <span className="font-bold">
                      Kendala Data Master Lain ({masterSummary.otherIssues.length} baris perlu diperiksa)
                    </span>
                    <span className="ml-2 text-red-700">
                      — Baris bermasalah dilewati otomatis; baris valid tetap bisa diproses.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowOtherIssues((prev) => !prev)}
                    className="text-xs font-semibold text-red-700 hover:text-red-900 underline shrink-0"
                  >
                    {showOtherIssues ? 'Sembunyikan' : 'Tampilkan'}
                  </button>
                </div>
                {showOtherIssues && (
                  <div className="max-h-44 overflow-y-auto bg-white">
                    <table className="min-w-full text-xs">
                      <thead className="bg-gray-50 text-gray-600 sticky top-0">
                        <tr>
                          <th className="py-1.5 px-3 text-left font-semibold">Sheet</th>
                          <th className="py-1.5 px-3 text-left font-semibold">Baris</th>
                          <th className="py-1.5 px-3 text-left font-semibold">Data</th>
                          <th className="py-1.5 px-3 text-left font-semibold">Kendala</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {masterSummary.otherIssues.slice(0, 100).map((issue, idx) => (
                          <tr key={`${issue.sheetName}-${issue.rowNumber}-${idx}`} className="bg-red-50/30">
                            <td className="py-1.5 px-3 font-medium text-gray-800 whitespace-nowrap">{issue.sheetName}</td>
                            <td className="py-1.5 px-3 font-mono text-gray-500">#{issue.rowNumber}</td>
                            <td className="py-1.5 px-3 font-medium text-gray-800">{issue.label}</td>
                            <td className="py-1.5 px-3 text-red-700">{issue.reason}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {masterSummary.otherIssues.length > 100 && (
                      <div className="px-3 py-1.5 bg-gray-50 border-t text-[11px] text-gray-500">
                        Menampilkan 100 dari {masterSummary.otherIssues.length} kendala.
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Rincian Preview Diff Sheet Pelanggan (Bisa dibuka/tutup & difilter) */}
            {customerPreview && customerPreview.hasSheet && (
              <div className="border rounded-lg p-4 space-y-3 bg-white">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="font-bold text-sm text-gray-800">
                      Rincian Preview Diff Sheet &ldquo;Pelanggan&rdquo; ({customerPreview.totalRows.toLocaleString('id-ID')} baris)
                    </h4>
                    <p className="text-[11px] text-gray-500">
                      {customerMode === 'upsert'
                        ? customerPreview.hasIdColumn
                          ? 'Kolom id terdeteksi: memperbarui nama, kontak, level secara aman (id & tanggal bergabung tetap utuh).'
                          : 'Tanpa kolom id: fallback mencocokkan nama persis yang unik di cabang aktif.'
                        : 'Mode Tambah Baru Saja: pelanggan yang sudah terdaftar dilewati otomatis.'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] px-2 py-0.5 rounded bg-gray-100 text-gray-700 font-medium">
                      Pelanggan aktif: {customers.length.toLocaleString('id-ID')}
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowCustomerDiff((prev) => !prev)}
                      className="text-xs font-semibold text-pink-600 hover:text-pink-700 underline"
                    >
                      {showCustomerDiff ? 'Sembunyikan Rincian' : 'Tampilkan Rincian'}
                    </button>
                  </div>
                </div>

                {/* Peringatan Khusus Perubahan Nama Pelanggan */}
                {customerPreview.counts.nameChanged > 0 && (
                  <div className="p-3 rounded-lg bg-amber-50 border border-amber-300 text-xs text-amber-900 space-y-1">
                    <p className="font-bold">
                      Perhatian: {customerPreview.counts.nameChanged} pelanggan mengalami perubahan nama!
                    </p>
                    <p>
                      Perubahan nama hanya diterapkan pada tabel Master Pelanggan (tidak mengubah nama pada nota lama).
                      Transaksi/piutang lama, laporan pelanggan, dan verifikasi 4 digit HP pada{' '}
                      <strong>Lacak Pesanan Publik</strong> masih mencocokkan berdasarkan nama pelanggan pada nota lama.
                    </p>
                  </div>
                )}

                {/* Peringatan Error Validasi Pelanggan */}
                {customerPreview.counts.error > 0 && (
                  <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                    <strong>{customerPreview.counts.error} baris pelanggan ditolak</strong> (misal kontak notasi ilmiah{' '}
                    <code>E+</code>, level tidak valid, nama ganda tanpa ID, atau ID di luar cabang aktif). Hanya baris valid yang diproses.
                  </div>
                )}

                {showCustomerDiff && (
                  <>
                    {/* Filter Baris Preview */}
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <button
                        type="button"
                        onClick={() => setPreviewFilter('all')}
                        className={`px-2.5 py-1 rounded-md border font-medium ${
                          previewFilter === 'all'
                            ? 'bg-gray-800 text-white border-gray-800'
                            : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
                        }`}
                      >
                        Semua ({customerPreview.totalRows})
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewFilter('changes')}
                        className={`px-2.5 py-1 rounded-md border font-medium ${
                          previewFilter === 'changes'
                            ? 'bg-pink-600 text-white border-pink-600'
                            : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
                        }`}
                      >
                        Akan Diproses ({actionableCustomerItems.length})
                      </button>
                      {customerPreview.counts.nameChanged > 0 && (
                        <button
                          type="button"
                          onClick={() => setPreviewFilter('name_changed')}
                          className={`px-2.5 py-1 rounded-md border font-medium ${
                            previewFilter === 'name_changed'
                              ? 'bg-amber-600 text-white border-amber-600'
                              : 'bg-white text-amber-800 border-amber-300 hover:bg-amber-50'
                          }`}
                        >
                          Ubah Nama ({customerPreview.counts.nameChanged})
                        </button>
                      )}
                      {(customerPreview.counts.error > 0 || customerPreview.counts.warnings > 0) && (
                        <button
                          type="button"
                          onClick={() => setPreviewFilter('issues')}
                          className={`px-2.5 py-1 rounded-md border font-medium ${
                            previewFilter === 'issues'
                              ? 'bg-red-600 text-white border-red-600'
                              : 'bg-white text-red-700 border-red-200 hover:bg-red-50'
                          }`}
                        >
                          Error &amp; Peringatan ({customerPreview.counts.error + customerPreview.counts.warnings})
                        </button>
                      )}
                    </div>

                    {/* Tabel Preview Diff (maks 200 baris ditampilkan agar tetap ringan) */}
                    <div className="border rounded-lg overflow-hidden">
                      <div className="max-h-60 overflow-y-auto">
                        <table className="min-w-full text-xs">
                          <thead className="bg-gray-100 sticky top-0 z-10">
                            <tr>
                              <th className="py-2 px-2.5 text-left font-semibold text-gray-600">Baris</th>
                              <th className="py-2 px-2.5 text-left font-semibold text-gray-600">Status</th>
                              <th className="py-2 px-2.5 text-left font-semibold text-gray-600">Kunci</th>
                              <th className="py-2 px-2.5 text-left font-semibold text-gray-600">Perubahan / Data</th>
                              <th className="py-2 px-2.5 text-left font-semibold text-gray-600">Catatan</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-gray-200 bg-white">
                            {filteredPreviewItems.slice(0, 200).map((item) => (
                              <tr
                                key={`${item.rowNumber}-${item.rawId}-${item.name}`}
                                className={
                                  item.status === 'error'
                                    ? 'bg-red-50/60'
                                    : item.nameChanged
                                      ? 'bg-amber-50/60'
                                      : item.status === 'update'
                                        ? 'bg-blue-50/30'
                                        : item.status === 'insert'
                                          ? 'bg-emerald-50/30'
                                          : ''
                                }
                              >
                                <td className="py-2 px-2.5 text-gray-500 font-mono">#{item.rowNumber}</td>
                                <td className="py-2 px-2.5 whitespace-nowrap">
                                  {item.status === 'update' && (
                                    <span className="px-1.5 py-0.5 rounded bg-blue-100 text-blue-800 font-semibold">
                                      Update
                                    </span>
                                  )}
                                  {item.status === 'insert' && (
                                    <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-semibold">
                                      Baru
                                    </span>
                                  )}
                                  {item.status === 'unchanged' && (
                                    <span className="px-1.5 py-0.5 rounded bg-gray-100 text-gray-600">Sama</span>
                                  )}
                                  {item.status === 'skipped' && (
                                    <span className="px-1.5 py-0.5 rounded bg-gray-100 text-gray-600">Skip</span>
                                  )}
                                  {item.status === 'error' && (
                                    <span className="px-1.5 py-0.5 rounded bg-red-100 text-red-700 font-semibold">
                                      Error
                                    </span>
                                  )}
                                </td>
                                <td className="py-2 px-2.5 whitespace-nowrap text-gray-600">
                                  {item.matchedId !== undefined ? (
                                    <span>
                                      ID {item.matchedId}
                                      <span className="block text-[10px] text-gray-400">
                                        via {item.matchedBy === 'id' ? 'ID' : 'Nama Unik'}
                                      </span>
                                    </span>
                                  ) : item.rawId ? (
                                    <span className="text-red-600">ID {item.rawId}</span>
                                  ) : (
                                    <span className="text-gray-400">Baru</span>
                                  )}
                                </td>
                                <td className="py-2 px-2.5 text-gray-800 space-y-0.5">
                                  <div className="font-medium">
                                    {item.nameChanged && item.previous ? (
                                      <>
                                        <span className="line-through text-gray-400">{item.previous.name}</span>{' '}
                                        <span className="text-amber-800 font-bold">&rarr; {item.name}</span>
                                      </>
                                    ) : (
                                      item.name || <span className="italic text-gray-400">(kosong)</span>
                                    )}
                                  </div>
                                  <div className="text-[11px] text-gray-600">
                                    Kontak:{' '}
                                    {item.contactChanged && item.previous ? (
                                      <>
                                        <span className="line-through text-gray-400">{item.previous.contact}</span>{' '}
                                        <span className="text-blue-700 font-semibold">&rarr; {item.contact}</span>
                                      </>
                                    ) : (
                                      <span>{item.contact || '(kosong)'}</span>
                                    )}
                                    {' · '}
                                    Level:{' '}
                                    {item.levelChanged && item.previous ? (
                                      <>
                                        <span className="line-through text-gray-400">{item.previous.level}</span>{' '}
                                        <span className="text-blue-700 font-semibold">&rarr; {item.level}</span>
                                      </>
                                    ) : (
                                      <span>{item.rawLevel || item.level}</span>
                                    )}
                                  </div>
                                </td>
                                <td className="py-2 px-2.5 text-[11px] max-w-xs">
                                  {item.error && <p className="text-red-700 font-medium">{item.error}</p>}
                                  {item.warnings.map((w, idx) => (
                                    <p key={idx} className="text-amber-800">
                                      {w}
                                    </p>
                                  ))}
                                  {!item.error && item.warnings.length === 0 && item.status === 'skipped' && (
                                    <p className="text-gray-500">Sudah terdaftar (mode Tambah Baru Saja).</p>
                                  )}
                                </td>
                              </tr>
                            ))}
                            {filteredPreviewItems.length === 0 && (
                              <tr>
                                <td colSpan={5} className="py-6 text-center text-gray-500">
                                  Tidak ada baris pada filter ini.
                                </td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                      {filteredPreviewItems.length > 200 && (
                        <div className="px-3 py-1.5 bg-gray-50 border-t text-[11px] text-gray-500">
                          Menampilkan 200 dari {filteredPreviewItems.length} baris. Seluruh baris valid tetap akan diproses saat eksekusi.
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}

            {/* Progress Bar Eksekusi Batch */}
            {isExecuting && progress && (
              <div className="p-3.5 rounded-lg bg-pink-50 border border-pink-200 space-y-2">
                <div className="flex items-center justify-between text-xs font-semibold text-pink-900">
                  <span>
                    {progress.phase === 'update'
                      ? 'Memperbarui pelanggan...'
                      : progress.phase === 'insert'
                        ? 'Menambahkan pelanggan baru...'
                        : 'Menyelesaikan sinkronisasi...'}
                    {' '}
                    (Gelombang {progress.batchIndex}/{progress.totalBatches})
                  </span>
                  <span>
                    {progress.processed} / {progress.total} ({progressPercent}%)
                  </span>
                </div>
                <div className="w-full h-2.5 bg-pink-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-pink-600 transition-all duration-200"
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
              </div>
            )}

            {/* Hasil Eksekusi */}
            {runSummary && (
              <div
                className={`p-3.5 rounded-lg border text-xs space-y-1 ${
                  runSummary.tone === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : runSummary.tone === 'warning'
                      ? 'bg-amber-50 border-amber-200 text-amber-900'
                      : 'bg-red-50 border-red-200 text-red-800'
                }`}
              >
                <p className="font-bold">{runSummary.title}</p>
                <ul className="list-disc pl-4 space-y-0.5">
                  {runSummary.details.map((line, idx) => (
                    <li key={idx}>{line}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* Footer Tombol Aksi */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-4 mt-4 border-t">
            <button
              type="button"
              disabled={isExecuting}
              onClick={onClose}
              className="px-4 py-2 rounded-lg text-sm font-medium bg-gray-100 text-gray-700 hover:bg-gray-200 disabled:opacity-50"
            >
              Tutup
            </button>

            <div className="flex flex-wrap items-center gap-2">
              {sample5Items.length > 0 && actionableCustomerItems.length > 5 && (
                <button
                  type="button"
                  disabled={isExecuting || !parsedWorkbook}
                  onClick={() => void executeCustomerPlan(sample5Items, true)}
                  className="px-4 py-2 rounded-lg text-xs font-semibold border border-amber-400 bg-amber-50 text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                >
                  Uji Coba 5 Baris Pelanggan ({sample5Items.filter((i) => i.status === 'update').length} update,{' '}
                  {sample5Items.filter((i) => i.status === 'insert').length} baru)
                </button>
              )}

              <button
                type="button"
                disabled={
                  isExecuting ||
                  !parsedWorkbook ||
                  (actionableCustomerItems.length === 0 && otherSheetsSummary.totalNewCount === 0)
                }
                onClick={() => void executeCustomerPlan(actionableCustomerItems, false)}
                className="inline-flex items-center px-4 py-2 rounded-lg text-sm font-bold bg-pink-600 text-white hover:bg-pink-700 disabled:bg-pink-300"
              >
                <ArrowUpTrayIcon className="h-4 w-4 mr-2" />
                {isExecuting
                  ? 'Memproses Batch...'
                  : masterSummary && masterSummary.totalReadyRows > 0
                    ? `Jalankan Impor (${masterSummary.totalReadyRows.toLocaleString('id-ID')} Data Master)`
                    : 'Jalankan Impor'}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
};


const MasterData: React.FC<MasterDataProps> = ({ 
    products, productCostMetadata = {}, productCostGroups = [], finishingCostMetadata = {}, categories, finishings, customers, suppliers, employees, salaries = [], attendance = [], payrollRecords = [], menuPermissions, userLevel, storeInfo,
    isDemoMode = false, onSearchMasterData,
    onAddProduct, onUpdateProduct, onDeleteProduct,
    onSaveProductCostGroup, onDeleteProductCostGroup, onBulkUpdateProductCosts, onBulkUpdateProductCategory,
    onAddCategory, onUpdateCategory, onDeleteCategory,
    onAddFinishing, onUpdateFinishing, onDeleteFinishing,
    onAddCustomer, onUpdateCustomer, onDeleteCustomer, onBulkImportCustomers,
    onAddSupplier, onUpdateSupplier, onDeleteSupplier,
    onAddEmployee, onUpdateEmployee, onDeleteEmployee, onDeleteEmployeesBatch
}) => {
  const accessibleTabs = useMemo(() => TABS.filter(tab => menuPermissions.includes(`masterData/${tab.key}`)), [menuPermissions]);
  const [activeTab, setActiveTab] = useState(accessibleTabs.length > 0 ? accessibleTabs[0].key : '');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<any | null>(null);
  const [isImportExportModalOpen, setIsImportExportModalOpen] = useState(false);
  const [isCostGroupsModalOpen, setIsCostGroupsModalOpen] = useState(false);
  const [isBulkCostModalOpen, setIsBulkCostModalOpen] = useState(false);
  const [isBulkCategoryModalOpen, setIsBulkCategoryModalOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [selectedEmployeeIds, setSelectedEmployeeIds] = useState<number[]>([]);
  const [employeeDeleteConfirm, setEmployeeDeleteConfirm] = useState<EmployeeData[] | null>(null);
  const [cleanupRelatedPayroll, setCleanupRelatedPayroll] = useState(true);
  const [isDeletingEmployees, setIsDeletingEmployees] = useState(false);
  const [employeeDeleteNotice, setEmployeeDeleteNotice] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [isSearchingServer, setIsSearchingServer] = useState(false);
  const [masterSearchStatus, setMasterSearchStatus] = useState<{
    tone: 'info' | 'success' | 'empty' | 'error';
    message: string;
  } | null>(null);

  const canEdit = userLevel === 'Admin' || userLevel === 'Office' || menuPermissions.some(p => p.startsWith('managementData/'));
  const canDelete = userLevel === 'Admin' || menuPermissions.some(p => p.startsWith('managementData/'));
  
  useEffect(() => {
    if (accessibleTabs.length > 0 && !accessibleTabs.some(t => t.key === activeTab)) {
        setActiveTab(accessibleTabs[0].key);
    }
  }, [accessibleTabs, activeTab]);

  useEffect(() => {
      setSearchQuery('');
      setCurrentPage(1);
      setEditingItem(null);
      setIsModalOpen(false);
      setSelectedEmployeeIds([]);
      setMasterSearchStatus(null);
  }, [activeTab]);
  
  useEffect(() => {
      setCurrentPage(1);
  }, [searchQuery]);

  const getSearchButtonLabel = () => {
    switch (activeTab) {
      case 'products': return 'Cari Data Produk';
      case 'categories': return 'Cari Kategori';
      case 'finishings': return 'Cari Finishing';
      case 'customers': return 'Cari Data Pelanggan';
      case 'suppliers': return 'Cari Data Supplier';
      case 'karyawan': return 'Cari Data Karyawan';
      default: return 'Cari Data';
    }
  };

  const handleRunMasterServerSearch = async () => {
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setMasterSearchStatus({
        tone: 'info',
        message: 'Ketik kata kunci terlebih dahulu untuk mencari data di database.',
      });
      return;
    }
    if (isDemoMode || !onSearchMasterData) {
      setMasterSearchStatus({
        tone: 'info',
        message: `Menampilkan hasil pencarian lokal untuk "${trimmed}".`,
      });
      return;
    }
    setIsSearchingServer(true);
    setMasterSearchStatus({
      tone: 'info',
      message: `Mencari "${trimmed}" di database...`,
    });
    try {
      const res = await onSearchMasterData({ tab: activeTab, query: trimmed, limit: 200 });
      setMasterSearchStatus({
        tone: res.foundCount > 0 ? 'success' : 'empty',
        message: res.message,
      });
    } catch (err) {
      console.error('Error searching master data:', err);
      setMasterSearchStatus({
        tone: 'error',
        message: 'Gagal mencari data dari database. Silakan coba lagi.',
      });
    } finally {
      setIsSearchingServer(false);
    }
  };

  const handleOpenAddModal = () => {
    setEditingItem(null);
    setIsModalOpen(true);
  };

  const handleOpenEditModal = (item: any) => {
    setEditingItem(item);
    setIsModalOpen(true);
  };

  const handleCloseModal = () => {
    setIsModalOpen(false);
    setEditingItem(null);
  };

  const handleSaveData = (data: any) => {
    const isEditing = Boolean(editingItem && editingItem.id !== undefined);
    switch (activeTab) {
      case 'products': {
        const productPayload = {
          name: data.name,
          category: data.category,
          price: {
            endCustomer: Number(data.price.endCustomer),
            retail: Number(data.price.retail),
            grosir: Number(data.price.grosir),
            reseller: Number(data.price.reseller),
            corporate: Number(data.price.corporate),
          }
        };
        if (isEditing) {
          onUpdateProduct({ ...editingItem, ...productPayload }, data.costPrice, data.costGroupId);
        } else {
          onAddProduct(productPayload, data.costPrice, data.costGroupId);
        }
        break;
      }
      case 'categories':
        if (isEditing) {
          onUpdateCategory({ ...editingItem, name: data.name, unitType: data.unitType });
        } else {
          onAddCategory({ name: data.name, unitType: data.unitType });
        }
        break;
      case 'finishings': {
        const parsedFinishingCost =
          data.finishingCostPrice !== undefined && data.finishingCostPrice !== ''
            ? Math.max(0, Number(data.finishingCostPrice) || 0)
            : 0;
        if (isEditing) {
          onUpdateFinishing(
            { ...editingItem, name: data.name, price: Number(data.price), categoryIds: data.categoryIds },
            parsedFinishingCost
          );
        } else {
          onAddFinishing(
            { name: data.name, price: Number(data.price), categoryIds: data.categoryIds },
            parsedFinishingCost
          );
        }
        break;
      }
      case 'customers':
        if (isEditing) {
          onUpdateCustomer({ ...editingItem, name: data.name, contact: data.contact, level: data.level });
        } else {
          onAddCustomer({ name: data.name, contact: data.contact, level: data.level });
        }
        break;
      case 'suppliers':
        if (isEditing) {
          onUpdateSupplier({ ...editingItem, name: data.name, contactPerson: data.contactPerson, phone: data.phone, specialty: data.specialty });
        } else {
          onAddSupplier(data);
        }
        break;
      case 'karyawan':
        if (isEditing) {
          onUpdateEmployee({ ...editingItem, name: data.name, contact: data.contact, division: data.division });
        } else {
          onAddEmployee({ name: data.name, contact: data.contact, division: data.division });
        }
        break;
    }
    handleCloseModal();
  };

  const handleDeleteRow = (id: number, label: string) => {
    if (activeTab === 'karyawan') {
      const target = employees.find(e => e.id === id);
      if (target) {
        setCleanupRelatedPayroll(true);
        setEmployeeDeleteConfirm([target]);
      }
      return;
    }
    if (!window.confirm(`Apakah Anda yakin ingin menghapus "${label}"?`)) return;
    switch (activeTab) {
      case 'products': onDeleteProduct(id); break;
      case 'categories': onDeleteCategory(id); break;
      case 'finishings': onDeleteFinishing(id); break;
      case 'customers': onDeleteCustomer(id); break;
      case 'suppliers': onDeleteSupplier(id); break;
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
  
  const renderModalContent = () => {
    const commonSubmitButton = (
      <button type="submit" className="w-full bg-pink-600 text-white py-2 rounded-lg font-semibold hover:bg-pink-700 mt-4">
        {editingItem ? 'Simpan Perubahan' : 'Simpan'}
      </button>
    );
    const commonInputClass = "mt-1 w-full p-2 border border-gray-300 rounded-md";
    const modalFormKey = `${activeTab}-${editingItem?.id ?? 'new'}`;

    const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        const formData = new FormData(e.currentTarget);
        const data: any = {};

        if (activeTab === 'finishings') {
            const categoryIds = formData.getAll('categoryIds').map(id => Number(id));
            data.categoryIds = categoryIds;
        }

        formData.forEach((value, key) => {
            if (key === 'categoryIds') return;

            if (key.includes('.')) {
                const [parent, child] = key.split('.');
                if (!data[parent]) data[parent] = {};
                data[parent][child] = value;
            } else {
                data[key] = value;
            }
        });
        handleSaveData(data);
    };

    switch (activeTab) {
        case 'products':
            return <ProductForm key={modalFormKey} categories={categories} costGroups={productCostGroups} initialData={editingItem} initialMeta={editingItem?.id ? productCostMetadata[editingItem.id] : undefined} onSubmit={handleSaveData} />;
        case 'categories':
            return (
                <CategoryForm
                    key={modalFormKey}
                    categories={categories}
                    products={products}
                    productCostMetadata={productCostMetadata}
                    costGroups={productCostGroups}
                    initialData={editingItem}
                    onSubmit={handleSaveData}
                />
            );
         case 'finishings':
            return (
                <form key={modalFormKey} onSubmit={handleSubmit} className="space-y-3">
                    <div>
                        <label className="block text-xs font-medium text-gray-600">Nama Finishing</label>
                        <input name="name" defaultValue={editingItem?.name || ''} placeholder="Nama Finishing" className={commonInputClass} required />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                            <label className="block text-xs font-medium text-gray-600">Harga Jual (per pcs)</label>
                            <input name="price" type="number" defaultValue={editingItem?.price ?? ''} placeholder="Harga Jual" className={commonInputClass} required min="0" />
                        </div>
                        <div>
                            <label className="block text-xs font-medium text-gray-600">HPP / Modal Finishing (opsional)</label>
                            <input
                                name="finishingCostPrice"
                                type="number"
                                defaultValue={editingItem?.id ? (finishingCostMetadata[editingItem.id]?.costPrice ?? '') : ''}
                                placeholder="0 (opsional)"
                                className={commonInputClass}
                                min="0"
                            />
                            <p className="text-[11px] text-gray-400 mt-0.5">Estimasi modal mata ayam, laminasi, dll per pcs.</p>
                        </div>
                    </div>
                    <div>
                        <label className="block text-sm font-medium text-gray-700">Kategori Terkait (opsional)</label>
                        <p className="text-xs text-gray-500 mb-1">Centang kategori spesifik. Kosongkan untuk semua kategori.</p>
                        <div className="border rounded-md p-2 max-h-36 overflow-y-auto space-y-1 bg-gray-50">
                            {categories.map(c => (
                                <label key={c.id} className="flex items-center space-x-2 text-sm text-gray-700 cursor-pointer">
                                    <input
                                        type="checkbox"
                                        name="categoryIds"
                                        value={c.id}
                                        defaultChecked={Array.isArray(editingItem?.categoryIds) && editingItem.categoryIds.includes(c.id)}
                                        className="h-4 w-4 text-pink-600 rounded"
                                    />
                                    <span>{c.name}</span>
                                </label>
                            ))}
                        </div>
                    </div>
                    {commonSubmitButton}
                </form>
            );
        case 'customers':
            return <CustomerForm key={modalFormKey} initialData={editingItem} onSubmit={handleSaveData} />;
        case 'suppliers':
            return (
                <form key={modalFormKey} onSubmit={handleSubmit} className="space-y-3">
                    <div>
                        <label className="block text-xs font-medium text-gray-600">Nama Supplier</label>
                        <input name="name" defaultValue={editingItem?.name || ''} placeholder="Nama Supplier" className={commonInputClass} required />
                    </div>
                    <div>
                        <label className="block text-xs font-medium text-gray-600">Narahubung</label>
                        <input name="contactPerson" defaultValue={editingItem?.contactPerson || ''} placeholder="Narahubung" className={commonInputClass} required />
                    </div>
                    <div>
                        <label className="block text-xs font-medium text-gray-600">Telepon</label>
                        <input name="phone" defaultValue={editingItem?.phone || ''} placeholder="Telepon" className={commonInputClass} required />
                    </div>
                    <div>
                        <label className="block text-xs font-medium text-gray-600">Spesialisasi</label>
                        <input name="specialty" defaultValue={editingItem?.specialty || ''} placeholder="Spesialisasi" className={commonInputClass} required />
                    </div>
                    {commonSubmitButton}
                </form>
            );
        case 'karyawan':
            return (
                <form key={modalFormKey} onSubmit={handleSubmit} className="space-y-3">
                    <div>
                        <label className="block text-xs font-medium text-gray-600">Nama Karyawan</label>
                        <input name="name" defaultValue={editingItem?.name || ''} placeholder="Nama Karyawan" className={commonInputClass} required />
                    </div>
                    <div>
                        <label className="block text-xs font-medium text-gray-600">Kontak</label>
                        <input name="contact" defaultValue={editingItem?.contact || ''} placeholder="Kontak" className={commonInputClass} required />
                    </div>
                    <div>
                        <label className="block text-xs font-medium text-gray-600">Divisi</label>
                        <select name="division" defaultValue={editingItem?.division || 'Kasir'} className={commonInputClass} required>
                            <option value="Kasir">Kasir</option>
                            <option value="Office">Office</option>
                            <option value="Produksi">Produksi</option>
                        </select>
                    </div>
                    {commonSubmitButton}
                </form> 
            );
        default: return null;
    }
  };

  const { paginatedData, totalItems } = useMemo(() => {
    const lowerCaseQuery = searchQuery.toLowerCase();
    const startIndex = (currentPage - 1) * ITEMS_PER_PAGE;
    let data: { name: string, [key: string]: any }[] = [];

    switch (activeTab) {
        case 'products':
            data = products.filter(p => p.name.toLowerCase().includes(lowerCaseQuery) || p.category.toLowerCase().includes(lowerCaseQuery));
            break;
        case 'categories':
            data = categories.filter(c => c.name.toLowerCase().includes(lowerCaseQuery));
            break;
        case 'finishings':
            data = finishings.filter(f => f.name.toLowerCase().includes(lowerCaseQuery));
            break;
        case 'customers':
            data = customers.filter(c => c.name.toLowerCase().includes(lowerCaseQuery) || c.contact.toLowerCase().includes(lowerCaseQuery));
            break;
        case 'suppliers':
            data = suppliers.filter(s => s.name.toLowerCase().includes(lowerCaseQuery) || s.contactPerson.toLowerCase().includes(lowerCaseQuery));
            break;
        case 'karyawan':
            data = employees.filter(e => e.name.toLowerCase().includes(lowerCaseQuery) || e.contact.toLowerCase().includes(lowerCaseQuery));
            break;
    }

    // Sort the filtered data alphabetically by name
    data.sort((a, b) => a.name.localeCompare(b.name, 'id-ID', { sensitivity: 'base' }));

    return {
      paginatedData: data.slice(startIndex, startIndex + ITEMS_PER_PAGE),
      totalItems: data.length,
    };
  }, [activeTab, searchQuery, currentPage, products, categories, finishings, customers, suppliers, employees]);
  
  const renderActionButtons = (item: any, label: string) => {
    if (!canEdit && !canDelete) return null;
    return (
      <td className="py-4 px-4 whitespace-nowrap text-sm text-right">
        <div className="inline-flex items-center space-x-1.5">
          {canEdit && (
            <button
              type="button"
              onClick={() => handleOpenEditModal(item)}
              className="p-1.5 text-blue-600 hover:bg-blue-50 rounded"
              title="Ubah atau hapus data acuan yang dipilih sesuai hak akses"
            >
              <PencilIcon className="h-4 w-4" />
            </button>
          )}
          {canDelete && (
            <button
              type="button"
              onClick={() => handleDeleteRow(item.id, label)}
              className="p-1.5 text-red-600 hover:bg-red-50 rounded"
              title="Ubah atau hapus data acuan yang dipilih sesuai hak akses"
            >
              <TrashIcon className="h-4 w-4" />
            </button>
          )}
        </div>
      </td>
    );
  };

  const renderMobileCardActions = (item: any, label: string) => {
    if (!canEdit && !canDelete) return null;
    return (
      <div className="flex items-center gap-1.5 pt-2 border-t border-gray-100">
        {canEdit && (
          <button
            type="button"
            onClick={() => handleOpenEditModal(item)}
            className="flex-1 min-h-[36px] px-2.5 py-1.5 rounded-lg border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 text-xs font-semibold inline-flex items-center justify-center gap-1"
            title="Ubah data acuan"
          >
            <PencilIcon className="h-3.5 w-3.5" />
            <span>Edit</span>
          </button>
        )}
        {canDelete && (
          <button
            type="button"
            onClick={() => handleDeleteRow(item.id, label)}
            className="flex-1 min-h-[36px] px-2.5 py-1.5 rounded-lg border border-red-200 bg-red-50 text-red-700 hover:bg-red-100 text-xs font-semibold inline-flex items-center justify-center gap-1"
            title="Hapus data acuan"
          >
            <TrashIcon className="h-3.5 w-3.5" />
            <span>Hapus</span>
          </button>
        )}
      </div>
    );
  };

  const renderContent = () => {
    const showActions = canEdit || canDelete;
    const Table: React.FC<{headers: string[], children: React.ReactNode}> = ({headers, children}) => (
        <div className="hidden md:block overflow-x-auto"><table className="min-w-full bg-white"><thead className="bg-gray-100"><tr>{headers.map(h => (<th key={h} className={`py-3 px-4 text-xs font-medium text-gray-500 uppercase tracking-wider ${h === 'Aksi' ? 'text-right' : 'text-left'}`}>{h}</th>))}</tr></thead><tbody className="divide-y divide-gray-200">{children}</tbody></table></div>
    );
    const Td: React.FC<{children:React.ReactNode, className?: string}> = ({children, className}) => (<td className={`py-4 px-4 whitespace-nowrap text-sm ${className}`}>{children}</td>);
    const formatIdr = (val: number) =>
      new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(val);
    const MobileEmpty = () => (
      <div className="md:hidden text-center py-8 px-4 text-sm text-gray-500 bg-white rounded-xl border border-gray-200">
        Belum ada data yang sesuai pada tab ini.
      </div>
    );

    switch (activeTab) {
      case 'products': {
        const pageProducts = paginatedData as ProductData[];
        return (
          <>
            {pageProducts.length > 0 ? (
              <div className="md:hidden space-y-2.5">
                {pageProducts.map((product) => {
                  const effective = resolveEffectiveProductCost(product.id, productCostMetadata, productCostGroups);
                  const matchedCat = categories.find(c => c.name === product.category);
                  const catUnit = matchedCat?.unitType === 'Per Luas' ? 'm²' : 'pcs';
                  return (
                    <div
                      key={product.id}
                      className="bg-white border border-gray-200 rounded-xl p-3 shadow-sm space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-sm font-bold text-gray-900 leading-snug break-words min-w-0 flex-1">
                          {product.name}
                        </p>
                        <div className="flex flex-col items-end gap-1 flex-shrink-0">
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-gray-100 text-gray-700 max-w-[140px] truncate">
                            {product.category || '-'}
                          </span>
                          {!matchedCat && (
                            <span className="px-1.5 py-0.5 text-[10px] font-semibold rounded bg-amber-100 text-amber-800">
                              Belum terdaftar
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-1 text-[11px]">
                        <span className="px-1.5 py-0.5 rounded bg-gray-50 border border-gray-200 text-gray-700 tabular-nums">
                          EC: <b>{product.price.endCustomer / 1000}k</b>
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-gray-50 border border-gray-200 text-gray-700 tabular-nums">
                          R: <b>{product.price.retail / 1000}k</b>
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-gray-50 border border-gray-200 text-gray-700 tabular-nums">
                          G: <b>{product.price.grosir / 1000}k</b>
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-gray-50 border border-gray-200 text-gray-700 tabular-nums">
                          S: <b>{product.price.reseller / 1000}k</b>
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-gray-50 border border-gray-200 text-gray-700 tabular-nums">
                          C: <b>{product.price.corporate / 1000}k</b>
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs pt-0.5">
                        <span className="text-gray-500">Est. HPP:</span>
                        {effective.costPrice > 0 ? (
                          <div className="flex flex-wrap items-center justify-end gap-1">
                            <span className="font-semibold text-amber-700 tabular-nums">
                              {formatIdr(effective.costPrice)}/{catUnit}
                            </span>
                            {effective.source === 'group' && effective.group ? (
                              <span className="px-1.5 py-0.5 text-[10px] rounded bg-indigo-50 text-indigo-700 font-medium">
                                Grup: {effective.group.name}
                              </span>
                            ) : (
                              <span className="text-[10px] text-gray-400">(Manual)</span>
                            )}
                          </div>
                        ) : (
                          <span className="text-gray-400 italic">Belum diisi</span>
                        )}
                      </div>

                      {renderMobileCardActions(product, product.name)}
                    </div>
                  );
                })}
              </div>
            ) : (
              <MobileEmpty />
            )}

            <Table headers={[...( ["Nama Layanan/Produk", "Kategori", "Harga (EC/R/G/S/C)", "Est. HPP"] ), ...(showActions ? ["Aksi"] : [])]}>
            {pageProducts.map((product) => {
                const effective = resolveEffectiveProductCost(product.id, productCostMetadata, productCostGroups);
                const matchedCat = categories.find(c => c.name === product.category);
                const catUnit = matchedCat?.unitType === 'Per Luas' ? 'm²' : 'pcs';
                return (
                    <tr key={product.id} className="hover:bg-gray-50">
                        <Td className="font-medium text-gray-900">{product.name}</Td>
                        <Td className="text-gray-500">
                            <span>{product.category || '-'}</span>
                            {!matchedCat && (
                                <span
                                    className="ml-1.5 inline-block px-1.5 py-0.5 text-[10px] font-semibold rounded bg-amber-100 text-amber-800"
                                    title="Kategori produk ini belum terhubung ke daftar kategori aktif. Rapikan lewat Atur Kategori Massal."
                                >
                                    Belum terdaftar
                                </span>
                            )}
                        </Td>
                        <Td className="text-gray-500 text-xs">{`${product.price.endCustomer/1000}k / ${product.price.retail/1000}k / ${product.price.grosir/1000}k / ${product.price.reseller/1000}k / ${product.price.corporate/1000}k`}</Td>
                        <Td className="text-xs">
                            {effective.costPrice > 0 ? (
                                <div>
                                    <span className="font-semibold text-amber-700">
                                        {new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(effective.costPrice)}/{catUnit}
                                    </span>
                                    {effective.source === 'group' && effective.group ? (
                                        <span className="ml-1.5 inline-block px-1.5 py-0.5 text-[10px] rounded bg-indigo-50 text-indigo-700 font-medium">
                                            Grup: {effective.group.name}
                                        </span>
                                    ) : (
                                        <span className="ml-1 text-[10px] text-gray-400">(Manual)</span>
                                    )}
                                </div>
                            ) : (
                                <span className="text-gray-400 italic">Belum diisi</span>
                            )}
                        </Td>
                        {renderActionButtons(product, product.name)}
                    </tr>
                );
            })}
            </Table>
          </>
        );
      }
      case 'categories': {
        const pageCategories = paginatedData as CategoryData[];
        return (
          <>
            {pageCategories.length > 0 ? (
              <div className="md:hidden space-y-2">
                {pageCategories.map((cat) => (
                  <div
                    key={cat.id}
                    className="bg-white border border-gray-200 rounded-xl p-3 shadow-sm space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-bold text-gray-900 break-words min-w-0 flex-1">
                        {cat.name}
                      </p>
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-gray-100 text-gray-700 flex-shrink-0">
                        {cat.unitType}
                      </span>
                    </div>
                    {renderMobileCardActions(cat, cat.name)}
                  </div>
                ))}
              </div>
            ) : (
              <MobileEmpty />
            )}

            <Table headers={[...( ["Nama Kategori", "Tipe Satuan"] ), ...(showActions ? ["Aksi"] : [])]}>
                {pageCategories.map((cat) => (<tr key={cat.id} className="hover:bg-gray-50"><Td className="font-medium text-gray-900">{cat.name}</Td><Td className="text-gray-500">{cat.unitType}</Td>{renderActionButtons(cat, cat.name)}</tr>))}
            </Table>
          </>
        );
      }
      case 'finishings': {
        const pageFinishings = paginatedData as FinishingData[];
        return (
          <>
            {pageFinishings.length > 0 ? (
              <div className="md:hidden space-y-2.5">
                {pageFinishings.map((f) => {
                  const relatedCategories = f.categoryIds && f.categoryIds.length > 0
                    ? f.categoryIds.map(id => categories.find(c => c.id === id)?.name).filter(Boolean).join(', ')
                    : 'Semua Kategori';
                  const finCost = finishingCostMetadata[f.id]?.costPrice || 0;
                  return (
                    <div
                      key={f.id}
                      className="bg-white border border-gray-200 rounded-xl p-3 shadow-sm space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-sm font-bold text-gray-900 break-words min-w-0 flex-1">
                          {f.name}
                        </p>
                        <span className="text-xs font-bold text-gray-800 tabular-nums flex-shrink-0">
                          {formatIdr(f.price)}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-600">
                        <span>
                          HPP:{' '}
                          {finCost > 0 ? (
                            <b className="text-indigo-700 tabular-nums">{formatIdr(finCost)}</b>
                          ) : (
                            <span className="text-gray-400">-</span>
                          )}
                        </span>
                        <span className="text-[11px] text-gray-500 break-words">
                          {relatedCategories}
                        </span>
                      </div>
                      {renderMobileCardActions(f, f.name)}
                    </div>
                  );
                })}
              </div>
            ) : (
              <MobileEmpty />
            )}

            <Table headers={[...( ["Nama Finishing", "Harga Jual", "HPP Modal", "Kategori Terkait"] ), ...(showActions ? ["Aksi"] : [])]}>
                {pageFinishings.map((f) => {
                    const relatedCategories = f.categoryIds && f.categoryIds.length > 0
                        ? f.categoryIds.map(id => categories.find(c => c.id === id)?.name).filter(Boolean).join(', ')
                        : <span className="text-gray-400 italic">Semua Kategori</span>;
                    const finCost = finishingCostMetadata[f.id]?.costPrice || 0;

                    return (
                        <tr key={f.id} className="hover:bg-gray-50">
                            <Td className="font-medium text-gray-900">{f.name}</Td>
                            <Td className="text-gray-500">{new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(f.price)}</Td>
                            <Td className="text-gray-500 text-xs">
                                {finCost > 0
                                    ? <span className="font-medium text-indigo-700">{new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(finCost)}</span>
                                    : <span className="text-gray-400">-</span>}
                            </Td>
                            <Td className="text-gray-500 text-xs">{relatedCategories}</Td>
                            {renderActionButtons(f, f.name)}
                        </tr>
                    );
                })}
            </Table>
          </>
        );
      }
      case 'customers': {
        const pageCustomers = paginatedData as CustomerData[];
        const getLevelClass = (level: string) =>
          level === 'Corporate' ? 'bg-cyan-100 text-cyan-800' :
          level === 'Reseller' ? 'bg-teal-100 text-teal-800' :
          level === 'Grosir' ? 'bg-yellow-100 text-yellow-800' :
          level === 'Retail' ? 'bg-fuchsia-100 text-fuchsia-800' :
          'bg-pink-100 text-pink-800';
        return (
          <>
            {pageCustomers.length > 0 ? (
              <div className="md:hidden space-y-2.5">
                {pageCustomers.map((c) => (
                  <div
                    key={c.id}
                    className="bg-white border border-gray-200 rounded-xl p-3 shadow-sm space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-bold text-gray-900 break-words">{c.name}</p>
                        <p className="text-xs text-gray-600 mt-0.5 break-all">{c.contact || '-'}</p>
                      </div>
                      <span className={`px-2 py-0.5 inline-flex text-[11px] leading-4 font-semibold rounded-full flex-shrink-0 ${getLevelClass(c.level)}`}>
                        {c.level}
                      </span>
                    </div>
                    <p className="text-[11px] text-gray-500">
                      Bergabung: {new Date(c.joinDate).toLocaleDateString('id-ID')}
                    </p>
                    {renderMobileCardActions(c, c.name)}
                  </div>
                ))}
              </div>
            ) : (
              <MobileEmpty />
            )}

            <Table headers={[...( ["Nama Pelanggan", "Kontak", "Level Harga", "Tanggal Bergabung"] ), ...(showActions ? ["Aksi"] : [])]}>
                {pageCustomers.map((c) => (<tr key={c.id} className="hover:bg-gray-50"><Td className="font-medium text-gray-900">{c.name}</Td><Td className="text-gray-500">{c.contact}</Td><Td className="text-gray-500"><span className={`px-2 inline-flex text-xs leading-5 font-semibold rounded-full ${getLevelClass(c.level)}`}>{c.level}</span></Td><Td className="text-gray-500">{new Date(c.joinDate).toLocaleDateString('id-ID')}</Td>{renderActionButtons(c, c.name)}</tr>))}
            </Table>
          </>
        );
      }
      case 'suppliers': {
        const pageSuppliers = paginatedData as SupplierData[];
        return (
          <>
            {pageSuppliers.length > 0 ? (
              <div className="md:hidden space-y-2.5">
                {pageSuppliers.map((s) => (
                  <div
                    key={s.id}
                    className="bg-white border border-gray-200 rounded-xl p-3 shadow-sm space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-bold text-gray-900 break-words min-w-0 flex-1">
                        {s.name}
                      </p>
                      {s.specialty && (
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-gray-100 text-gray-700 flex-shrink-0 max-w-[140px] truncate">
                          {s.specialty}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-gray-600 space-y-0.5">
                      <p>PIC: <span className="font-medium text-gray-800">{s.contactPerson || '-'}</span></p>
                      <p>Telp: <span className="font-medium text-gray-800 break-all">{s.phone || '-'}</span></p>
                    </div>
                    {renderMobileCardActions(s, s.name)}
                  </div>
                ))}
              </div>
            ) : (
              <MobileEmpty />
            )}

            <Table headers={[...( ["Nama Supplier", "Narahubung", "Telepon", "Spesialisasi"] ), ...(showActions ? ["Aksi"] : [])]}>
              {pageSuppliers.map((s) => (<tr key={s.id} className="hover:bg-gray-50"><Td className="font-medium text-gray-900">{s.name}</Td><Td className="text-gray-500">{s.contactPerson}</Td><Td className="text-gray-500">{s.phone}</Td><Td className="text-gray-500">{s.specialty}</Td>{renderActionButtons(s, s.name)}</tr>))}
            </Table>
          </>
        );
      }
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
              {canDelete && selectedEmployees.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 bg-red-50 border border-red-200 px-4 py-2.5 rounded-lg">
                  <span className="text-sm font-medium text-red-800">
                    {selectedEmployees.length} karyawan dipilih
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedEmployeeIds([])}
                      className="text-xs text-gray-600 hover:text-gray-800 px-2.5 py-1.5 rounded border bg-white"
                    >
                      Batal Pilih
                    </button>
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

              {/* Mobile Cards Karyawan (< md) */}
              {pageEmployees.length > 0 ? (
                <div className="md:hidden space-y-2.5">
                  {canDelete && (
                    <label className="flex items-center gap-2.5 px-3 py-2 rounded-lg bg-white border border-gray-200 text-xs font-semibold text-gray-700">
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
                        className="h-4 w-4 rounded border-gray-300 text-pink-600 focus:ring-pink-500"
                      />
                      <span>Pilih semua karyawan di halaman ini</span>
                    </label>
                  )}
                  {pageEmployees.map((e) => {
                    const isChecked = selectedEmployeeIds.includes(e.id);
                    return (
                      <div
                        key={e.id}
                        className={`border rounded-xl p-3 shadow-sm space-y-2 ${
                          isChecked ? 'bg-pink-50/50 border-pink-300' : 'bg-white border-gray-200'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2.5 min-w-0 flex-1">
                            {canDelete && (
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={() =>
                                  setSelectedEmployeeIds(prev =>
                                    prev.includes(e.id) ? prev.filter(id => id !== e.id) : [...prev, e.id]
                                  )
                                }
                                aria-label={`Pilih karyawan ${e.name}`}
                                className="mt-0.5 h-4 w-4 rounded border-gray-300 text-pink-600 focus:ring-pink-500 flex-shrink-0"
                              />
                            )}
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-bold text-gray-900 break-words">{e.name}</p>
                              <p className="text-xs text-gray-600 mt-0.5 break-all">{e.contact || '-'}</p>
                            </div>
                          </div>
                          {e.division && (
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-gray-100 text-gray-700 flex-shrink-0">
                              {e.division}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-gray-500">
                          Bergabung: {new Date(e.joinDate).toLocaleDateString('id-ID')}
                        </p>
                        {renderMobileCardActions(e, e.name)}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <MobileEmpty />
              )}

              {/* Desktop Table Karyawan (md: ke atas — 100% utuh seperti semula) */}
              <div className="hidden md:block overflow-x-auto">
                <table className="min-w-full bg-white">
                  <thead className="bg-gray-100">
                    <tr>
                      {canDelete && (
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
                      )}
                      <th className="py-3 px-4 text-xs font-medium text-gray-500 uppercase tracking-wider text-left">Nama Karyawan</th>
                      <th className="py-3 px-4 text-xs font-medium text-gray-500 uppercase tracking-wider text-left">Kontak</th>
                      <th className="py-3 px-4 text-xs font-medium text-gray-500 uppercase tracking-wider text-left">Devisi</th>
                      <th className="py-3 px-4 text-xs font-medium text-gray-500 uppercase tracking-wider text-left">Tanggal Bergabung</th>
                      {showActions && <th className="py-3 px-4 text-xs font-medium text-gray-500 uppercase tracking-wider text-right">Aksi</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200">
                    {pageEmployees.map((e) => {
                      const isChecked = selectedEmployeeIds.includes(e.id);
                      return (
                        <tr key={e.id} className={`hover:bg-gray-50 ${isChecked ? 'bg-pink-50/40' : ''}`}>
                          {canDelete && (
                            <td className="py-4 px-4">
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={() => setSelectedEmployeeIds(prev => (prev.includes(e.id) ? prev.filter(id => id !== e.id) : [...prev, e.id]))}
                                aria-label={`Pilih karyawan ${e.name}`}
                                className="h-4 w-4 rounded border-gray-300 text-pink-600 focus:ring-pink-500"
                              />
                            </td>
                          )}
                          <Td className="font-medium text-gray-900">{e.name}</Td>
                          <Td className="text-gray-500">{e.contact}</Td>
                          <Td className="text-gray-500">{e.division}</Td>
                          <Td className="text-gray-500">{new Date(e.joinDate).toLocaleDateString('id-ID')}</Td>
                          {renderActionButtons(e, e.name)}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
        );
      }
    }
  };

  const MASTER_DATA_TAB_DESCRIPTIONS: Record<string, string> = {
    products: 'Atur daftar produk atau layanan, harga per level pelanggan, serta estimasi HPP.',
    categories: 'Kelompokkan jenis produk atau layanan agar pencatatan katalog lebih rapi.',
    finishings: 'Kelola pilihan jenis finishing cetak beserta tarif atau pengaturannya.',
    customers: 'Simpan data pelanggan beserta tingkat harga dan informasi kontak.',
    suppliers: 'Kelola data pemasok bahan atau barang untuk kebutuhan pembelian.',
    karyawan: 'Kelola data profil karyawan yang terhubung dengan operasional dan SDM.',
  };

  const TabButton: React.FC<{tabKey: string; label: string}> = ({ tabKey, label }) => (
    <button
      type="button"
      onClick={() => setActiveTab(tabKey)}
      title={MASTER_DATA_TAB_DESCRIPTIONS[tabKey]}
      className={`px-3 sm:px-4 py-2 min-h-[38px] text-xs sm:text-sm font-medium rounded-md whitespace-nowrap transition-colors duration-200 ${ activeTab === tabKey ? 'bg-pink-600 text-white shadow' : 'text-gray-600 hover:bg-gray-200' }`}
    >
      {label}
    </button>
  );
  
  const getModalTitle = () => {
      const prefix = editingItem ? 'Edit' : 'Tambah';
      const suffix = editingItem ? '' : ' Baru';
      switch (activeTab) {
          case 'products': return `${prefix} Produk${suffix}`;
          case 'categories': return `${prefix} Kategori${suffix}`;
          case 'finishings': return `${prefix} Finishing${suffix}`;
          case 'customers': return `${prefix} Pelanggan${suffix}`;
          case 'suppliers': return `${prefix} Supplier${suffix}`;
          case 'karyawan': return `${prefix} Karyawan${suffix}`;
          default: return `${prefix} Data`;
      }
  }

  const getSearchPlaceholder = () => {
      switch(activeTab) {
          case 'products': return 'Cari produk atau kategori...';
          case 'customers': return 'Cari nama atau kontak pelanggan...';
          case 'suppliers': return 'Cari nama atau narahubung supplier...';
          case 'karyawan': return 'Cari nama atau kontak karyawan...';
          default: return 'Cari...';
      }
  };

  const productBulkActionCount =
    activeTab === 'products' && canEdit
      ? Number(Boolean(onSaveProductCostGroup && onDeleteProductCostGroup)) +
        Number(Boolean(onBulkUpdateProductCosts)) +
        Number(Boolean(onBulkUpdateProductCategory))
      : 0;
  const shouldSpanAddButtonOnMobile = productBulkActionCount % 2 === 1;

  return (
    <div className="bg-white p-4 sm:p-6 rounded-xl shadow-md flex flex-col min-w-0">
      <div className="flex flex-wrap gap-3 justify-between items-start sm:items-center mb-4">
        <div className="min-w-0">
          <h2 className="text-xl font-bold text-gray-900">Manajemen Data Master</h2>
          <p className="text-xs sm:text-sm text-gray-500 mt-0.5">
            Kelola data acuan utama toko seperti produk, kategori, finishing, pelanggan, pemasok, dan karyawan.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-2 w-full sm:flex sm:flex-wrap sm:items-center sm:w-auto">
            {activeTab === 'products' && canEdit && onSaveProductCostGroup && onDeleteProductCostGroup && (
              <button
                type="button"
                onClick={() => setIsCostGroupsModalOpen(true)}
                title="Kelola pengelompokan modal bahan agar estimasi HPP bahan sejenis lebih teratur"
                className="bg-indigo-600 text-white px-3 sm:px-3.5 py-2 min-h-[40px] rounded-lg font-semibold text-xs sm:text-sm text-center leading-snug hover:bg-indigo-700 transition-colors"
              >
                Grup Modal Bahan{productCostGroups.length > 0 ? ` (${productCostGroups.length})` : ''}
              </button>
            )}
            {activeTab === 'products' && canEdit && onBulkUpdateProductCosts && (
              <button
                type="button"
                onClick={() => setIsBulkCostModalOpen(true)}
                title="Perbarui perhitungan atau pengaturan HPP beberapa produk sekaligus"
                className="bg-amber-600 text-white px-3 sm:px-3.5 py-2 min-h-[40px] rounded-lg font-semibold text-xs sm:text-sm text-center leading-snug hover:bg-amber-700 transition-colors"
              >
                Atur HPP Massal
              </button>
            )}
            {activeTab === 'products' && canEdit && onBulkUpdateProductCategory && (
              <button
                type="button"
                onClick={() => setIsBulkCategoryModalOpen(true)}
                title="Pindahkan banyak produk sekaligus ke kategori tujuan yang dipilih"
                className="bg-teal-600 text-white px-3 sm:px-3.5 py-2 min-h-[40px] rounded-lg font-semibold text-xs sm:text-sm text-center leading-snug hover:bg-teal-700 transition-colors"
              >
                Atur Kategori Massal
              </button>
            )}
            <button
              type="button"
              onClick={() => setIsImportExportModalOpen(true)}
              title="Impor data dari berkas atau ekspor data master ke format pendukung"
              className="bg-gray-600 text-white px-3 sm:px-4 py-2 min-h-[40px] rounded-lg font-semibold text-xs sm:text-sm text-center leading-snug hover:bg-gray-700 transition-colors"
            >
              Impor dan Ekspor Data
            </button>
            <button
              type="button"
              onClick={handleOpenAddModal}
              title="Tambah data baru sesuai tab data master yang sedang dibuka"
              className={`bg-pink-600 text-white px-3 sm:px-4 py-2 min-h-[40px] rounded-lg font-semibold text-xs sm:text-sm text-center leading-snug hover:bg-pink-700 transition-colors ${
                shouldSpanAddButtonOnMobile ? 'col-span-2 sm:col-span-1' : ''
              }`}
            >
              + Tambah Baru
            </button>
        </div>
      </div>
      
      {/* Mobile Tabs (< md): grid 2 kolom rapi seperti Produksi */}
      <div className="md:hidden grid grid-cols-2 gap-1.5 border-b border-gray-200 pb-2.5 mb-2.5" role="tablist" aria-label="Tabs Data Master">
        {accessibleTabs.map((tab, idx) => {
          const isLastOdd = accessibleTabs.length % 2 === 1 && idx === accessibleTabs.length - 1;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.key}
              onClick={() => setActiveTab(tab.key)}
              title={MASTER_DATA_TAB_DESCRIPTIONS[tab.key]}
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
      <div className="hidden md:flex flex-wrap items-center gap-1.5 sm:gap-2 border-b pb-2.5 mb-2.5">
        {accessibleTabs.map(tab => <TabButton key={tab.key} tabKey={tab.key} label={tab.label} />)}
      </div>
      {MASTER_DATA_TAB_DESCRIPTIONS[activeTab] && (
        <p className="text-xs text-gray-500 mb-3">{MASTER_DATA_TAB_DESCRIPTIONS[activeTab]}</p>
      )}

      <div className="flex flex-col md:flex-row md:flex-wrap md:items-center gap-2 mb-3">
        <div className="relative w-full md:w-auto flex-1 min-w-0 sm:min-w-[220px] max-w-md">
          <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
              <MagnifyingGlassIcon className="h-5 w-5 text-gray-400" />
          </div>
          <input
              type="text"
              placeholder={getSearchPlaceholder()}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !isDemoMode && onSearchMasterData) {
                  e.preventDefault();
                  void handleRunMasterServerSearch();
                }
              }}
              className="w-full pl-10 pr-4 py-2 border rounded-lg focus:ring-pink-500 focus:border-pink-500"
          />
        </div>
        {!isDemoMode && onSearchMasterData && (
          <button
            type="button"
            onClick={() => void handleRunMasterServerSearch()}
            disabled={isSearchingServer}
            title="Cari data produk atau layanan berdasarkan nama maupun kategori"
            className="w-full md:w-auto justify-center inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-lg bg-pink-600 text-white text-sm font-semibold hover:bg-pink-700 disabled:bg-pink-300 whitespace-nowrap"
          >
            {isSearchingServer ? (
              <span className="h-4 w-4 rounded-full border-2 border-white/40 border-t-white animate-spin" aria-hidden="true" />
            ) : (
              <MagnifyingGlassIcon className="h-4 w-4" />
            )}
            <span>{isSearchingServer ? 'Mencari...' : getSearchButtonLabel()}</span>
          </button>
        )}
      </div>
      {masterSearchStatus && (
        <div
          className={`mb-3 px-3 py-2 rounded-lg text-xs flex flex-wrap items-center justify-between gap-2 border ${
            masterSearchStatus.tone === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : masterSearchStatus.tone === 'error'
                ? 'bg-red-50 border-red-200 text-red-700'
                : masterSearchStatus.tone === 'empty'
                  ? 'bg-amber-50 border-amber-200 text-amber-800'
                  : 'bg-blue-50 border-blue-200 text-blue-800'
          }`}
        >
          <span>{masterSearchStatus.message}</span>
          {!isSearchingServer && (
            <button
              type="button"
              onClick={() => setMasterSearchStatus(null)}
              className="font-semibold underline opacity-80 hover:opacity-100"
            >
              Tutup
            </button>
          )}
        </div>
      )}

      <div className="p-1 sm:p-4 bg-gray-50 rounded-lg min-h-[20rem] flex-1">
        {renderContent()}
      </div>

      <Pagination
        totalItems={totalItems}
        itemsPerPage={ITEMS_PER_PAGE}
        currentPage={currentPage}
        onPageChange={setCurrentPage}
      />

      <Modal show={isModalOpen} onClose={handleCloseModal} title={getModalTitle()}>
        {renderModalContent()}
      </Modal>

      <Modal
        show={Boolean(employeeDeleteConfirm && employeeDeleteConfirm.length > 0)}
        onClose={() => { if (!isDeletingEmployees) setEmployeeDeleteConfirm(null); }}
        title={employeeDeleteConfirm && employeeDeleteConfirm.length > 1 ? `Hapus ${employeeDeleteConfirm.length} Karyawan` : 'Konfirmasi Hapus Karyawan'}
      >
        {employeeDeleteConfirm && (() => {
          const targetIds = new Set(employeeDeleteConfirm.map(e => e.id));
          const linkedSalaries = salaries.filter(s => targetIds.has(s.employeeId));
          const linkedSalaryIds = new Set(linkedSalaries.map(s => s.id));
          const linkedAttendanceCount = attendance.filter(a => linkedSalaryIds.has(a.salaryId)).length;
          const linkedPayrollCount = payrollRecords.filter(r => targetIds.has(r.employeeId)).length;
          const hasRelated = linkedSalaries.length > 0 || linkedAttendanceCount > 0 || linkedPayrollCount > 0;
          return (
            <div className="space-y-4 mt-4">
              <p className="text-sm text-gray-700">
                Anda akan menghapus <strong>{employeeDeleteConfirm.length} data karyawan</strong>:
                {' '}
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
          );
        })()}
      </Modal>

      {onBulkUpdateProductCosts && (
        <BulkCostAssignModal
          show={isBulkCostModalOpen}
          onClose={() => setIsBulkCostModalOpen(false)}
          products={products}
          categories={categories}
          productCostMetadata={productCostMetadata}
          costGroups={productCostGroups}
          onBulkApply={onBulkUpdateProductCosts}
          onOpenCostGroupsModal={() => setIsCostGroupsModalOpen(true)}
        />
      )}

      {onBulkUpdateProductCategory && (
        <BulkCategoryAssignModal
          show={isBulkCategoryModalOpen}
          onClose={() => setIsBulkCategoryModalOpen(false)}
          products={products}
          categories={categories}
          productCostMetadata={productCostMetadata}
          costGroups={productCostGroups}
          onBulkApply={onBulkUpdateProductCategory}
        />
      )}

      {onSaveProductCostGroup && onDeleteProductCostGroup && (
        <CostGroupsModal
          show={isCostGroupsModalOpen}
          onClose={() => setIsCostGroupsModalOpen(false)}
          groups={productCostGroups}
          productCostMetadata={productCostMetadata}
          onSaveGroup={onSaveProductCostGroup}
          onDeleteGroup={onDeleteProductCostGroup}
        />
      )}

      <ImportExportModal
        show={isImportExportModalOpen}
        onClose={() => setIsImportExportModalOpen(false)}
        products={products}
        productCostMetadata={productCostMetadata}
        productCostGroups={productCostGroups}
        categories={categories}
        finishings={finishings}
        customers={customers}
        suppliers={suppliers}
        employees={employees}
        canEdit={canEdit}
        isDemoMode={isDemoMode}
        onAddProduct={onAddProduct}
        onAddCategory={onAddCategory}
        onAddFinishing={onAddFinishing}
        onAddCustomer={onAddCustomer}
        onBulkImportCustomers={onBulkImportCustomers}
        onAddSupplier={onAddSupplier}
        onAddEmployee={onAddEmployee}
        storeInfo={storeInfo}
       />
    </div>
  );
};

export default MasterData;