import React, { useState, useMemo, useEffect } from 'react';
import {
  type InventoryItem,
  type InventoryCategory,
  type InventoryCondition,
  type InventoryItemMeta,
  type InventoryCheckStatus,
  type StockOpnameRecord,
  type StockOpnameSubmission,
  type NotificationSettings,
  type ProductCostGroup,
  type PurchaseRecord,
  type UserLevel,
  type WasteGroup,
  type WasteItemProfile,
  type WasteReason,
  type WasteRecord,
} from '../types';
import { MagnifyingGlassIcon, PlusCircleIcon, PencilIcon, TrashIcon, ExclamationTriangleIcon, CheckCircleIcon, EyeIcon } from './Icons';
import Pagination from './Pagination';
import { getUtcDateStr } from './cashFlowUtils';
import {
  WASTE_GROUPS,
  WASTE_GROUP_BADGE_CLASS,
  WASTE_GROUP_SHORT_HINT,
  WASTE_GROUP_UNIT_LABEL,
  canUserViewWasteFinancials,
  computeWasteLossAmount,
  formatWasteQtyLabel,
  getLatestPurchaseUnitPrice,
  inferWasteGroupFromInventory,
  resolveWasteRecordGroup,
} from './wasteUtils';

const ITEMS_PER_PAGE = 20;

type InventoryViewTab = InventoryCategory | 'Semua' | 'Opname' | 'Waste';
type InventoryQuickFilter = 'all' | 'unchecked7d' | 'lowStock' | 'needsAttention';
type OpnameScope = InventoryCategory | 'Semua' | 'BelumDicek7h';

const INVENTORY_TABS: { key: InventoryViewTab; label: string; hint: string }[] = [
  { key: 'Bahan Baku', label: 'Bahan Baku', hint: 'Flexy, Sticker, Kertas, Tinta, Laminasi' },
  { key: 'ATK', label: 'ATK', hint: 'Bolpoin, Penggaris, Penghapus, Cutter, Lakban' },
  { key: 'Kebersihan', label: 'Kebersihan', hint: 'Sapu Ijuk, Sapu Lidi, Pel, Pembersih' },
  { key: 'Lain-Lain', label: 'Lain-Lain', hint: 'Perlengkapan kantor & produksi lainnya' },
  { key: 'Semua', label: 'Semua', hint: 'Gabungan seluruh kategori' },
  { key: 'Opname', label: 'Opname / Cek Fisik', hint: 'Riwayat cek fisik cepat & selisih stok sistem vs fisik' },
  { key: 'Waste', label: 'Waste / Reprint', hint: 'Log ringan bahan terbuang, cetak ulang, atau reject (tanpa potong stok otomatis)' },
];

const WASTE_REASONS: WasteReason[] = [
  'Salah Cetak / Setting',
  'Bahan Rusak / Cacat',
  'Warna / Kualitas Kurang',
  'Revisi Pelanggan',
  'Potong / Finishing Gagal',
  'Lainnya',
];

const formatCurrencyIDR = (amount: number) =>
  new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(Number(amount) || 0);

const CATEGORY_BADGE_CLASS: Record<InventoryCategory, string> = {
  'Bahan Baku': 'bg-cyan-100 text-cyan-800',
  'ATK': 'bg-indigo-100 text-indigo-800',
  'Kebersihan': 'bg-emerald-100 text-emerald-800',
  'Lain-Lain': 'bg-slate-100 text-slate-800',
};

const CONDITION_BADGE_CLASS: Record<InventoryCondition, string> = {
  'Baik': 'bg-emerald-100 text-emerald-800',
  'Perlu Restock': 'bg-amber-100 text-amber-800',
  'Rusak / Perlu Ganti': 'bg-rose-100 text-rose-800',
};

const formatDateTimeID = (iso?: string): string => {
  if (!iso) return 'Belum pernah';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return 'Belum pernah';
  return d.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const getDaysDiffFromNow = (iso?: string): number | null => {
  if (!iso) return null;
  const d = new Date(iso);
  if (isNaN(d.getTime())) return null;
  const now = new Date();
  const startToday = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const startTarget = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  return Math.max(0, Math.floor((startToday - startTarget) / (1000 * 60 * 60 * 24)));
};

const formatDaysAgoLabel = (iso?: string): string => {
  const diff = getDaysDiffFromNow(iso);
  if (diff === null) return 'Belum pernah dicek';
  if (diff === 0) return 'Hari ini';
  if (diff === 1) return 'Kemarin (1 hari lalu)';
  return `${diff} hari lalu`;
};

const isItemUnchecked7d = (meta?: InventoryItemMeta): boolean => {
  const diff = getDaysDiffFromNow(meta?.updatedAt);
  return diff === null || diff >= 7;
};

const toLocalDateTimeInputValue = (date: Date): string => {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

const formatSignedDiffLabel = (diff: number, unit: string): string => {
  const rounded = Number((Number(diff) || 0).toFixed(2));
  if (rounded === 0) return 'Cocok (0)';
  const sign = rounded > 0 ? '+' : '';
  return `${sign}${rounded} ${unit}`;
};

// Modal for viewing history
const StockHistoryModal: React.FC<{
  item: InventoryItem;
  purchases: PurchaseRecord[];
  onClose: () => void;
}> = ({ item, purchases, onClose }) => {
  const [tab, setTab] = useState<'in' | 'out'>('out');
  const history = (item.usageHistory || []).slice(-20).reverse();
  const incomingHistory = useMemo(() => {
    const list: { date: string; invoiceNumber: string; supplierName: string; qty: number; unitPrice: number }[] = [];
    purchases.forEach(p => {
      p.items.forEach(pi => {
        if (pi.inventoryId === item.id) {
          list.push({
            date: p.date,
            invoiceNumber: p.invoiceNumber,
            supplierName: p.supplierName,
            qty: pi.qty,
            unitPrice: pi.unitPrice,
          });
        }
      });
    });
    return list.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [purchases, item.id]);

  return (
    <div className="fixed inset-0 bg-black bg-opacity-60 z-50 flex justify-center items-center p-4" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-2xl p-6 w-full max-w-xl max-h-[90vh] flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="flex justify-between items-center border-b pb-3 mb-4">
          <h3 className="text-xl font-bold text-gray-800">Riwayat Barang: {item.name}</h3>
          <button onClick={onClose} className="text-gray-500 hover:text-gray-800 text-2xl leading-none">&times;</button>
        </div>
        <div className="flex space-x-2 mb-4 border-b pb-2">
          <button
            onClick={() => setTab('out')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold ${tab === 'out' ? 'bg-pink-600 text-white' : 'bg-gray-100 text-gray-700'}`}
          >
            Pemakaian Keluar ({history.length})
          </button>
          <button
            onClick={() => setTab('in')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold ${tab === 'in' ? 'bg-emerald-600 text-white' : 'bg-gray-100 text-gray-700'}`}
          >
            Referensi Pembelian ({incomingHistory.length})
          </button>
        </div>
        {tab === 'in' && (
          <p className="text-xs text-gray-500 bg-gray-50 p-2 rounded mb-3">
            *Catatan referensi dari menu Pembelian (angka stok fisik tetap dikelola manual).
          </p>
        )}
        <div className="flex-1 overflow-y-auto pr-2">
          {tab === 'in' ? (
            incomingHistory.length > 0 ? (
              <table className="min-w-full">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="py-2 px-3 text-left text-xs font-medium text-gray-500 uppercase">Tanggal</th>
                    <th className="py-2 px-3 text-left text-xs font-medium text-gray-500 uppercase">Pemasok &amp; Faktur</th>
                    <th className="py-2 px-3 text-right text-xs font-medium text-gray-500 uppercase">Qty Beli</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {incomingHistory.map((rec, index) => (
                    <tr key={index}>
                      <td className="py-2 px-3 text-sm">{new Date(rec.date).toLocaleDateString('id-ID')}</td>
                      <td className="py-2 px-3 text-sm">
                        <p className="font-medium text-gray-800">{rec.supplierName}</p>
                        <p className="text-xs text-gray-500">{rec.invoiceNumber}</p>
                      </td>
                      <td className="py-2 px-3 text-sm font-bold text-emerald-700 text-right">{rec.qty} {item.unit}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="text-center text-gray-500 py-8">Belum ada riwayat pembelian barang ini.</p>
            )
          ) : history.length > 0 ? (
            <table className="min-w-full">
              <thead className="bg-gray-50">
                <tr>
                  <th className="py-2 px-3 text-left text-xs font-medium text-gray-500 uppercase">Tanggal</th>
                  <th className="py-2 px-3 text-left text-xs font-medium text-gray-500 uppercase">Jumlah Pemakaian</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {history.map((record, index) => (
                  <tr key={index}>
                    <td className="py-2 px-3 text-sm">{new Date(record.date).toLocaleDateString('id-ID')}</td>
                    <td className="py-2 px-3 text-sm font-semibold text-red-600">-{record.amountUsed} {item.unit}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="text-center text-gray-500 py-8">Belum ada riwayat pemakaian manual.</p>
          )}
        </div>
      </div>
    </div>
  );
};

// Modal for using stock
const UseStockModal: React.FC<{
  item: InventoryItem;
  onClose: () => void;
  onConfirm: (amount: number, usageDate: string) => void;
}> = ({ item, onClose, onConfirm }) => {
  const [amount, setAmount] = useState('');
  const [usageDate, setUsageDate] = useState(new Date().toISOString().substring(0, 10));

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const numAmount = parseFloat(amount);
    if (numAmount > 0) {
      onConfirm(numAmount, usageDate);
    }
  };

  return (
    <div className="fixed inset-0 bg-black bg-opacity-60 z-50 flex justify-center items-center p-4" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-2xl p-6 w-full max-w-md" onClick={e => e.stopPropagation()}>
        <div className="flex justify-between items-center border-b pb-3 mb-5">
          <h3 className="text-xl font-bold text-gray-800">Pakai Stok: {item.name}</h3>
          <button onClick={onClose} className="text-gray-500 hover:text-gray-800 text-2xl leading-none">&times;</button>
        </div>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="bg-gray-50 p-3 rounded-md">
            <p className="text-sm text-gray-600">Stok Saat Ini</p>
            <p className="text-lg font-bold">{item.stock} {item.unit}</p>
          </div>
          <div>
            <label className="block text-sm font-medium">Jumlah Pemakaian</label>
            <input
              type="number"
              value={amount}
              onChange={e => setAmount(e.target.value)}
              className="mt-1 w-full p-2 border rounded-md"
              required
              min="0.01"
              step="0.01"
              max={item.stock}
            />
          </div>
          <div>
            <label className="block text-sm font-medium">Tanggal Pemakaian</label>
            <input
              type="date"
              value={usageDate}
              onChange={e => setUsageDate(e.target.value)}
              className="mt-1 w-full p-2 border rounded-md"
              required
            />
          </div>
          <div className="border-t pt-4 flex justify-end space-x-2">
            <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg bg-gray-200 text-sm font-semibold">Batal</button>
            <button type="submit" className="bg-pink-600 text-white py-2 px-6 rounded-lg font-bold hover:bg-pink-700">Simpan</button>
          </div>
        </form>
      </div>
    </div>
  );
};

// Modal for Adding / Editing Inventory Item (Manual Stock + Condition + Category Tab)
const InventoryFormModal: React.FC<{
  item: InventoryItem | null;
  meta?: InventoryItemMeta;
  defaultCategory: InventoryCategory;
  onClose: () => void;
  onSave: (
    data: InventoryItem | Omit<InventoryItem, 'id'>,
    meta: Partial<InventoryItemMeta>
  ) => Promise<void>;
}> = ({ item, meta, defaultCategory, onClose, onSave }) => {
  const [name, setName] = useState(item?.name || '');
  const [sku, setSku] = useState(item?.sku || '');
  const [stock, setStock] = useState(item ? String(item.stock) : '0');
  const [unit, setUnit] = useState(item?.unit || (defaultCategory === 'Bahan Baku' ? 'Roll' : 'Pcs'));
  const [type, setType] = useState<'Bahan Baku' | 'Barang Jadi'>(item?.type || 'Bahan Baku');
  const [category, setCategory] = useState<InventoryCategory>(meta?.category || defaultCategory);
  const [condition, setCondition] = useState<InventoryCondition>(meta?.condition || 'Baik');
  const [notes, setNotes] = useState(meta?.notes || '');
  const [isSaving, setIsSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !unit.trim()) return;
    const stockNum = Math.max(0, parseFloat(stock) || 0);
    setIsSaving(true);
    try {
      const payloadBase = {
        name: name.trim(),
        sku: sku.trim() || `INV-${Date.now().toString().slice(-5)}`,
        stock: stockNum,
        unit: unit.trim(),
        type,
        usageHistory: item?.usageHistory || [],
      };
      const metaPayload: Partial<InventoryItemMeta> = {
        category,
        condition,
        notes: notes.trim() || undefined,
      };
      if (item) {
        await onSave({ ...payloadBase, id: item.id }, metaPayload);
      } else {
        await onSave(payloadBase, metaPayload);
      }
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black bg-opacity-60 z-50 flex justify-center items-center p-4" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-2xl p-6 w-full max-w-md max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="flex justify-between items-center border-b pb-3 mb-4">
          <h3 className="text-lg font-bold text-gray-800">
            {item ? `Update Stok & Kondisi: ${item.name}` : 'Tambah Barang Inventori'}
          </h3>
          <button onClick={onClose} className="text-gray-500 hover:text-gray-800 text-2xl leading-none">&times;</button>
        </div>
        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="block text-sm font-medium text-gray-700">Nama Barang / Bahan</label>
            <input
              type="text"
              value={name}
              onChange={e => setName(e.target.value)}
              className="mt-1 w-full p-2 border rounded-md text-sm"
              placeholder={
                category === 'ATK'
                  ? 'Contoh: Bolpoin Standard AE7'
                  : category === 'Kebersihan'
                  ? 'Contoh: Sapu Ijuk'
                  : 'Contoh: Flexy 260g 260cm'
              }
              required
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-gray-700">Kategori Tab</label>
              <select
                value={category}
                onChange={e => setCategory(e.target.value as InventoryCategory)}
                className="mt-1 w-full p-2 border rounded-md bg-white text-sm"
              >
                <option value="Bahan Baku">Bahan Baku</option>
                <option value="ATK">ATK</option>
                <option value="Kebersihan">Kebersihan</option>
                <option value="Lain-Lain">Lain-Lain</option>
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700">Kode / SKU</label>
              <input
                type="text"
                value={sku}
                onChange={e => setSku(e.target.value)}
                className="mt-1 w-full p-2 border rounded-md text-sm"
                placeholder="Kosongkan utk auto"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-gray-700">Stok Fisik Saat Ini</label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={stock}
                onChange={e => setStock(e.target.value)}
                className="mt-1 w-full p-2 border rounded-md text-sm font-bold"
                required
              />
              <p className="text-[11px] text-gray-400 mt-0.5">Mendukung desimal (misal 2.5 atau 120.5)</p>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700">Satuan</label>
              <input
                type="text"
                value={unit}
                onChange={e => setUnit(e.target.value)}
                className="mt-1 w-full p-2 border rounded-md text-sm"
                placeholder="Roll / m2 / Pcs / Rim"
                required
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-gray-700">Kondisi Barang</label>
              <select
                value={condition}
                onChange={e => setCondition(e.target.value as InventoryCondition)}
                className="mt-1 w-full p-2 border rounded-md bg-white text-sm"
              >
                <option value="Baik">Baik</option>
                <option value="Perlu Restock">Perlu Restock</option>
                <option value="Rusak / Perlu Ganti">Rusak / Perlu Ganti</option>
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700">Tipe Dasar</label>
              <select
                value={type}
                onChange={e => setType(e.target.value as 'Bahan Baku' | 'Barang Jadi')}
                className="mt-1 w-full p-2 border rounded-md bg-white text-sm"
              >
                <option value="Bahan Baku">Bahan Baku</option>
                <option value="Barang Jadi">Barang Jadi</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700">Catatan Kondisi (Opsional)</label>
            <input
              type="text"
              value={notes}
              onChange={e => setNotes(e.target.value)}
              className="mt-1 w-full p-2 border rounded-md text-sm"
              placeholder="Misal: Sisa setengah roll / gagang mulai retak"
            />
          </div>
          <div className="border-t pt-3 flex justify-end space-x-2">
            <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg bg-gray-200 text-sm font-semibold">Batal</button>
            <button type="submit" disabled={isSaving} className="bg-pink-600 text-white py-2 px-5 rounded-lg font-bold text-sm hover:bg-pink-700 disabled:bg-pink-300">
              {isSaving ? 'Menyimpan...' : 'Simpan'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// P2.1 + Opsi A: Modal ringan pencatatan Waste / Reprint / Reject (tanpa potong stok otomatis, privasi HPP/rupiah sesuai peran)
const WasteFormModal: React.FC<{
  inventory: InventoryItem[];
  inventoryMetadata: Record<number, InventoryItemMeta>;
  purchases: PurchaseRecord[];
  wasteItemProfiles: Record<number, WasteItemProfile>;
  productCostGroups: ProductCostGroup[];
  canViewFinancials: boolean;
  currentUserName?: string;
  onClose: () => void;
  onSave: (record: Omit<WasteRecord, 'id' | 'createdAt'>) => Promise<void>;
  onSaveWasteItemProfile?: (inventoryId: number, profile: Omit<WasteItemProfile, 'updatedAt' | 'updatedBy'>) => Promise<void>;
}> = ({
  inventory,
  inventoryMetadata,
  purchases,
  wasteItemProfiles,
  productCostGroups,
  canViewFinancials,
  currentUserName,
  onClose,
  onSave,
  onSaveWasteItemProfile,
}) => {
  const [date, setDate] = useState(getUtcDateStr());
  const [selectedInventoryId, setSelectedInventoryId] = useState<string>('');
  const [itemName, setItemName] = useState('');
  const [wasteGroup, setWasteGroup] = useState<WasteGroup>('Bahan Cetak Meteran');
  const [orderId, setOrderId] = useState('');
  const [lengthM, setLengthM] = useState('1');
  const [widthM, setWidthM] = useState('1');
  const [qtyCount, setQtyCount] = useState('1');
  const [unitCostInput, setUnitCostInput] = useState('');
  const [conversionInput, setConversionInput] = useState('');
  const [selectedCostGroupId, setSelectedCostGroupId] = useState('');
  const [manualLossOverride, setManualLossOverride] = useState<string | null>(null);
  const [saveProfileForItem, setSaveProfileForItem] = useState(false);
  const [reason, setReason] = useState<WasteReason>('Salah Cetak / Setting');
  const [notes, setNotes] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const selectedInvItem = useMemo(
    () => inventory.find(i => String(i.id) === selectedInventoryId),
    [inventory, selectedInventoryId]
  );

  const latestPurchaseInfo = useMemo(() => {
    if (!selectedInvItem) return null;
    return getLatestPurchaseUnitPrice(selectedInvItem.id, purchases);
  }, [selectedInvItem, purchases]);

  const resolveProfileUnitCost = (invId: number, group: WasteGroup): number => {
    const prof = wasteItemProfiles[invId];
    if (prof) {
      if (prof.unitCost > 0) return prof.unitCost;
      if (prof.costGroupId) {
        const cg = productCostGroups.find(g => g.id === prof.costGroupId);
        if (cg && cg.costPrice > 0) return cg.costPrice;
      }
      if (prof.conversionPerPurchaseUnit && prof.conversionPerPurchaseUnit > 0) {
        const lp = getLatestPurchaseUnitPrice(invId, purchases);
        if (lp && lp.unitPrice > 0) {
          return Math.round(lp.unitPrice / prof.conversionPerPurchaseUnit);
        }
      }
    }
    if (group === 'Barang Operasional') {
      const lp = getLatestPurchaseUnitPrice(invId, purchases);
      if (lp && lp.unitPrice > 0) return Math.round(lp.unitPrice);
    }
    return 0;
  };

  const handleInventoryChange = (val: string) => {
    setSelectedInventoryId(val);
    setManualLossOverride(null);
    const found = inventory.find(i => String(i.id) === val);
    if (!found) return;

    setItemName(found.name);
    const savedProfile = wasteItemProfiles[found.id];
    const inferredGroup = inferWasteGroupFromInventory(found, inventoryMetadata[found.id], savedProfile);
    setWasteGroup(inferredGroup);

    const resolvedRate = resolveProfileUnitCost(found.id, inferredGroup);
    setUnitCostInput(resolvedRate > 0 ? String(resolvedRate) : '');
    setConversionInput(
      savedProfile?.conversionPerPurchaseUnit && savedProfile.conversionPerPurchaseUnit > 0
        ? String(savedProfile.conversionPerPurchaseUnit)
        : ''
    );
    setSelectedCostGroupId(savedProfile?.costGroupId || '');
    setSaveProfileForItem(false);
  };

  const handleGroupChange = (nextGroup: WasteGroup) => {
    setWasteGroup(nextGroup);
    setManualLossOverride(null);
    if (selectedInvItem && nextGroup === 'Barang Operasional' && !unitCostInput) {
      const lp = getLatestPurchaseUnitPrice(selectedInvItem.id, purchases);
      if (lp && lp.unitPrice > 0) {
        setUnitCostInput(String(Math.round(lp.unitPrice)));
      }
    }
  };

  const handleCostGroupPick = (costGroupId: string) => {
    setSelectedCostGroupId(costGroupId);
    setManualLossOverride(null);
    const found = productCostGroups.find(g => g.id === costGroupId);
    if (found && found.costPrice > 0) {
      setUnitCostInput(String(Math.round(found.costPrice)));
    }
  };

  const handleApplyPurchaseConversion = () => {
    if (!latestPurchaseInfo || latestPurchaseInfo.unitPrice <= 0) return;
    const conv = Number(conversionInput);
    const divisor = wasteGroup === 'Barang Operasional' && (!conv || conv <= 0) ? 1 : conv;
    if (!divisor || divisor <= 0) return;
    const calculatedRate = Math.round(latestPurchaseInfo.unitPrice / divisor);
    setUnitCostInput(String(calculatedRate));
    setManualLossOverride(null);
  };

  const qtyCalculation = useMemo(
    () =>
      formatWasteQtyLabel(wasteGroup, {
        lengthM: Number(lengthM) || 0,
        widthM: Number(widthM) || 0,
        qtyCount: Number(qtyCount) || 0,
        unitName: selectedInvItem?.unit,
      }),
    [wasteGroup, lengthM, widthM, qtyCount, selectedInvItem?.unit]
  );

  const effectiveUnitCost = useMemo(() => {
    if (canViewFinancials) {
      return Math.max(0, Number(unitCostInput) || 0);
    }
    if (selectedInvItem) {
      return resolveProfileUnitCost(selectedInvItem.id, wasteGroup);
    }
    return 0;
  }, [canViewFinancials, unitCostInput, selectedInvItem, wasteGroup, wasteItemProfiles, productCostGroups, purchases]);

  const autoEstimatedLoss = useMemo(
    () => computeWasteLossAmount(qtyCalculation.computedUnits, effectiveUnitCost),
    [qtyCalculation.computedUnits, effectiveUnitCost]
  );

  const finalEstimatedLoss = useMemo(() => {
    if (canViewFinancials && manualLossOverride !== null) {
      return Math.max(0, Number(manualLossOverride) || 0);
    }
    return autoEstimatedLoss;
  }, [canViewFinancials, manualLossOverride, autoEstimatedLoss]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedItem = itemName.trim();
    if (!trimmedItem) {
      alert('Nama bahan / item terbuang wajib diisi.');
      return;
    }
    if (qtyCalculation.computedUnits <= 0) {
      alert(
        wasteGroup === 'Bahan Cetak Meteran'
          ? 'Panjang dan lebar bahan harus lebih besar dari 0.'
          : 'Jumlah bahan / unit harus lebih besar dari 0.'
      );
      return;
    }
    setIsSaving(true);
    try {
      const invId = selectedInventoryId ? Number(selectedInventoryId) : undefined;
      if (canViewFinancials && saveProfileForItem && invId && onSaveWasteItemProfile) {
        const numericRate = Math.max(0, Number(unitCostInput) || 0);
        const numericConv = Number(conversionInput) || 0;
        await onSaveWasteItemProfile(invId, {
          wasteGroup,
          unitCost: numericRate,
          ...(numericConv > 0 ? { conversionPerPurchaseUnit: numericConv } : {}),
          ...(selectedCostGroupId ? { costGroupId: selectedCostGroupId } : {}),
        });
      }
      await onSave({
        date: date || getUtcDateStr(),
        itemName: trimmedItem,
        inventoryId: invId,
        wasteGroup,
        orderId: orderId.trim() || undefined,
        qtyLabel: qtyCalculation.qtyLabel,
        ...(wasteGroup === 'Bahan Cetak Meteran'
          ? {
              lengthM: Math.max(0, Number(lengthM) || 0),
              widthM: Math.max(0, Number(widthM) || 0),
              qtyCount: Math.max(1, Number(qtyCount) || 1),
            }
          : {
              qtyCount: Math.max(0, Number(qtyCount) || 0),
            }),
        computedUnits: qtyCalculation.computedUnits,
        ...(effectiveUnitCost > 0 ? { appliedUnitCost: effectiveUnitCost } : {}),
        estimatedLoss: finalEstimatedLoss,
        reason,
        notes: notes.trim() || undefined,
        recordedBy: currentUserName,
      });
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  const unitLabel = WASTE_GROUP_UNIT_LABEL[wasteGroup];

  return (
    <div className="fixed inset-0 bg-black bg-opacity-60 z-50 flex justify-center items-center p-4" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-2xl p-6 w-full max-w-xl max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="flex justify-between items-center border-b pb-3 mb-4">
          <h3 className="text-lg font-bold text-gray-800">Catat Waste / Reprint / Reject</h3>
          <button type="button" onClick={onClose} className="text-gray-500 hover:text-gray-800 text-2xl leading-none">&times;</button>
        </div>
        <div className="mb-4 px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
          Log ringan untuk memantau bahan terbuang &amp; cetak ulang. <strong>Tidak memotong stok fisik gudang maupun saldo kas</strong> secara otomatis.
        </div>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">Tanggal</label>
              <input
                type="date"
                value={date}
                onChange={e => setDate(e.target.value)}
                required
                className="w-full p-2 border rounded-md text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">Alasan / Penyebab</label>
              <select
                value={reason}
                onChange={e => setReason(e.target.value as WasteReason)}
                className="w-full p-2 border rounded-md bg-white text-sm"
              >
                {WASTE_REASONS.map(r => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">Pilih dari Inventori (Opsional)</label>
              <select
                value={selectedInventoryId}
                onChange={e => handleInventoryChange(e.target.value)}
                className="w-full p-2 border rounded-md bg-white text-sm"
              >
                <option value="">-- Ketik Manual --</option>
                {inventory.map(inv => (
                  <option key={inv.id} value={inv.id}>{inv.name} ({inv.unit})</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">Nama Bahan / Item *</label>
              <input
                type="text"
                value={itemName}
                onChange={e => setItemName(e.target.value)}
                required
                placeholder="Misal: Flexy 280g, Art Paper A3+, Cutter..."
                className="w-full p-2 border rounded-md text-sm"
              />
            </div>
          </div>

          {/* Pilihan 3 Kelompok Waste */}
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1.5">Kelompok Bahan / Barang *</label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {WASTE_GROUPS.map(grp => {
                const active = wasteGroup === grp;
                return (
                  <button
                    key={grp}
                    type="button"
                    onClick={() => handleGroupChange(grp)}
                    className={`px-2.5 py-2 rounded-lg border text-xs font-semibold text-left transition-colors ${
                      active
                        ? 'bg-rose-50 border-rose-500 text-rose-900 ring-1 ring-rose-500'
                        : 'bg-white border-gray-200 text-gray-700 hover:bg-gray-50'
                    }`}
                  >
                    {grp}
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-gray-500 mt-1">{WASTE_GROUP_SHORT_HINT[wasteGroup]}</p>
          </div>

          {/* Input Ukuran / Jumlah sesuai Kelompok */}
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-3">
            {wasteGroup === 'Bahan Cetak Meteran' ? (
              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">Panjang (m) *</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={lengthM}
                    onChange={e => {
                      setLengthM(e.target.value);
                      setManualLossOverride(null);
                    }}
                    placeholder="3"
                    required
                    className="w-full p-2 border rounded-md bg-white text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">Lebar (m) *</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={widthM}
                    onChange={e => {
                      setWidthM(e.target.value);
                      setManualLossOverride(null);
                    }}
                    placeholder="1"
                    required
                    className="w-full p-2 border rounded-md bg-white text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">Jumlah (pcs)</label>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={qtyCount}
                    onChange={e => {
                      setQtyCount(e.target.value);
                      setManualLossOverride(null);
                    }}
                    placeholder="1"
                    className="w-full p-2 border rounded-md bg-white text-sm"
                  />
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    {wasteGroup === 'Bahan Cetak Lembaran'
                      ? 'Jumlah Lembar *'
                      : `Jumlah (${selectedInvItem?.unit || 'Unit'}) *`}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step={wasteGroup === 'Bahan Cetak Lembaran' ? '1' : '0.01'}
                    value={qtyCount}
                    onChange={e => {
                      setQtyCount(e.target.value);
                      setManualLossOverride(null);
                    }}
                    placeholder={wasteGroup === 'Bahan Cetak Lembaran' ? '10' : '1'}
                    required
                    className="w-full p-2 border rounded-md bg-white text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">No. Nota (Opsional)</label>
                  <input
                    type="text"
                    value={orderId}
                    onChange={e => setOrderId(e.target.value)}
                    placeholder="INV-..."
                    className="w-full p-2 border rounded-md bg-white text-sm"
                  />
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-700 pt-1 border-t border-slate-200/80">
              <span>
                Ringkasan Ukuran/Qty: <strong className="text-slate-900">{qtyCalculation.qtyLabel}</strong>
              </span>
              {wasteGroup === 'Bahan Cetak Meteran' && (
                <div className="flex items-center gap-1.5">
                  <span className="text-slate-500">No. Nota:</span>
                  <input
                    type="text"
                    value={orderId}
                    onChange={e => setOrderId(e.target.value)}
                    placeholder="INV-... (opsional)"
                    className="px-2 py-1 border rounded bg-white text-xs w-36"
                  />
                </div>
              )}
            </div>
          </div>

          {/* Bagian Estimasi Biaya: HANYA tampil untuk Owner / Admin (peran Produksi/non-keuangan bebas dari nominal rupiah & HPP) */}
          {canViewFinancials ? (
            <div className="p-3.5 rounded-lg bg-rose-50/60 border border-rose-200 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-rose-900">Estimasi Kerugian Bahan (Khusus Admin / Owner)</p>
                {selectedInvItem && wasteItemProfiles[selectedInvItem.id]?.unitCost ? (
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                    Tarif Acuan Tersimpan
                  </span>
                ) : null}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Tarif Acuan (Rp / {unitLabel})
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="100"
                    value={unitCostInput}
                    onChange={e => {
                      setUnitCostInput(e.target.value);
                      setManualLossOverride(null);
                    }}
                    placeholder="0"
                    className="w-full p-2 border rounded-md bg-white text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Total Estimasi Rugi (Rp)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="100"
                    value={manualLossOverride !== null ? manualLossOverride : String(autoEstimatedLoss)}
                    onChange={e => setManualLossOverride(e.target.value)}
                    placeholder="0"
                    className="w-full p-2 border rounded-md bg-white text-sm font-semibold text-rose-800"
                  />
                </div>
              </div>

              {/* Bantuan referensi cepat dari Riwayat Pembelian & Grup Biaya */}
              <div className="space-y-2 pt-1 border-t border-rose-200/70">
                {latestPurchaseInfo && (
                  <div className="flex flex-wrap items-center gap-2 text-xs text-gray-700">
                    <span>
                      Beli terakhir: <strong>{formatCurrencyIDR(latestPurchaseInfo.unitPrice)}</strong> / {latestPurchaseInfo.unit || selectedInvItem?.unit || 'satuan'}
                    </span>
                    {wasteGroup !== 'Barang Operasional' ? (
                      <>
                        <input
                          type="number"
                          min="1"
                          step="0.01"
                          value={conversionInput}
                          onChange={e => setConversionInput(e.target.value)}
                          placeholder={wasteGroup === 'Bahan Cetak Meteran' ? 'Luas/Roll (m²)' : 'Isi/Pack (lbr)'}
                          className="px-2 py-1 border rounded bg-white text-xs w-28"
                        />
                        <button
                          type="button"
                          onClick={handleApplyPurchaseConversion}
                          disabled={!conversionInput || Number(conversionInput) <= 0}
                          className="px-2 py-1 rounded bg-white border border-rose-300 text-rose-800 font-semibold hover:bg-rose-100 disabled:opacity-40"
                        >
                          Hitung Tarif
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={handleApplyPurchaseConversion}
                        className="px-2 py-1 rounded bg-white border border-rose-300 text-rose-800 font-semibold hover:bg-rose-100"
                      >
                        Pakai Harga Beli
                      </button>
                    )}
                  </div>
                )}

                {productCostGroups.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="text-xs text-gray-600 font-medium whitespace-nowrap">Grup Biaya:</label>
                    <select
                      value={selectedCostGroupId}
                      onChange={e => handleCostGroupPick(e.target.value)}
                      className="flex-1 min-w-[180px] p-1.5 border rounded bg-white text-xs"
                    >
                      <option value="">-- Ambil Referensi Grup Biaya (Opsional) --</option>
                      {productCostGroups.map(cg => (
                        <option key={cg.id} value={cg.id}>
                          {cg.name} ({cg.unitType} • {formatCurrencyIDR(cg.costPrice)})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {selectedInvItem && onSaveWasteItemProfile && (
                  <label className="flex items-center gap-2 text-xs text-gray-700 pt-0.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={saveProfileForItem}
                      onChange={e => setSaveProfileForItem(e.target.checked)}
                      className="rounded border-gray-300 text-rose-600 focus:ring-rose-500"
                    />
                    <span>Simpan kelompok &amp; tarif acuan ini untuk <strong>{selectedInvItem.name}</strong></span>
                  </label>
                )}
              </div>
            </div>
          ) : (
            <div className="px-3 py-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600">
              Cukup isi kelompok dan ukuran/jumlah bahan. Perhitungan nilai biaya dilakukan otomatis untuk catatan manajemen.
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">Catatan Singkat (Opsional)</label>
            <input
              type="text"
              value={notes}
              onChange={e => setNotes(e.target.value)}
              placeholder="Misal: Nozzle bergaris saat cetak spanduk, hasil potong miring..."
              className="w-full p-2 border rounded-md text-sm"
            />
          </div>

          <div className="border-t pt-3 flex justify-end gap-2">
            <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg bg-gray-200 text-sm font-semibold">Batal</button>
            <button type="submit" disabled={isSaving} className="bg-rose-600 text-white py-2 px-5 rounded-lg font-bold text-sm hover:bg-rose-700 disabled:opacity-50">
              {isSaving ? 'Menyimpan...' : 'Simpan Log Waste'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// Modal Pengaturan Tarif Acuan Waste per Item Inventori (Khusus Admin / Owner)
const WastePricingProfilesModal: React.FC<{
  inventory: InventoryItem[];
  inventoryMetadata: Record<number, InventoryItemMeta>;
  purchases: PurchaseRecord[];
  wasteItemProfiles: Record<number, WasteItemProfile>;
  productCostGroups: ProductCostGroup[];
  onSaveProfile: (inventoryId: number, profile: Omit<WasteItemProfile, 'updatedAt' | 'updatedBy'>) => Promise<void>;
  onDeleteProfile?: (inventoryId: number) => Promise<void>;
  onClose: () => void;
}> = ({
  inventory,
  inventoryMetadata,
  purchases,
  wasteItemProfiles,
  productCostGroups,
  onSaveProfile,
  onDeleteProfile,
  onClose,
}) => {
  const [search, setSearch] = useState('');
  const [editingInvId, setEditingInvId] = useState<number | null>(null);
  const [draftGroup, setDraftGroup] = useState<WasteGroup>('Bahan Cetak Meteran');
  const [draftUnitCost, setDraftUnitCost] = useState('');
  const [draftConversion, setDraftConversion] = useState('');
  const [draftCostGroupId, setDraftCostGroupId] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return inventory.filter(inv => {
      if (!q) return true;
      const cat = inventoryMetadata[inv.id]?.category || 'Bahan Baku';
      return (
        inv.name.toLowerCase().includes(q) ||
        (inv.sku || '').toLowerCase().includes(q) ||
        cat.toLowerCase().includes(q)
      );
    });
  }, [inventory, inventoryMetadata, search]);

  const startEdit = (inv: InventoryItem) => {
    const existing = wasteItemProfiles[inv.id];
    const group = inferWasteGroupFromInventory(inv, inventoryMetadata[inv.id], existing);
    setEditingInvId(inv.id);
    setDraftGroup(group);
    setDraftUnitCost(existing?.unitCost ? String(existing.unitCost) : '');
    setDraftConversion(existing?.conversionPerPurchaseUnit ? String(existing.conversionPerPurchaseUnit) : '');
    setDraftCostGroupId(existing?.costGroupId || '');
  };

  const handleSaveRow = async (inv: InventoryItem) => {
    setIsSaving(true);
    try {
      const rate = Math.max(0, Number(draftUnitCost) || 0);
      const conv = Number(draftConversion) || 0;
      await onSaveProfile(inv.id, {
        wasteGroup: draftGroup,
        unitCost: rate,
        ...(conv > 0 ? { conversionPerPurchaseUnit: conv } : {}),
        ...(draftCostGroupId ? { costGroupId: draftCostGroupId } : {}),
      });
      setEditingInvId(null);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black bg-opacity-60 z-50 flex justify-center items-center p-4" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-2xl p-6 w-full max-w-4xl max-h-[88vh] flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="flex justify-between items-start border-b pb-3 mb-3 gap-3">
          <div>
            <h3 className="text-lg font-bold text-gray-800">Tarif Acuan &amp; Kelompok Waste per Item</h3>
            <p className="text-xs text-gray-500 mt-0.5">
              Atur kelompok dan tarif dasar bahan sekali saja agar perhitungan estimasi kerugian otomatis saat staf mencatat waste (tanpa menampilkan angka biaya ke staf produksi).
            </p>
          </div>
          <button type="button" onClick={onClose} className="text-gray-500 hover:text-gray-800 text-2xl leading-none">&times;</button>
        </div>

        <div className="mb-3">
          <div className="relative">
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
              <MagnifyingGlassIcon className="h-4 w-4 text-gray-400" />
            </div>
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Cari nama barang inventori, SKU, atau kategori..."
              className="w-full pl-9 pr-3 py-2 border rounded-lg text-sm"
            />
          </div>
        </div>

        <div className="overflow-y-auto flex-1 border rounded-lg">
          <table className="min-w-full bg-white text-xs sm:text-sm">
            <thead className="bg-gray-50 sticky top-0 z-10">
              <tr>
                <th className="py-2.5 px-3 text-left font-semibold text-gray-600">Barang Inventori</th>
                <th className="py-2.5 px-3 text-left font-semibold text-gray-600">Kelompok Waste</th>
                <th className="py-2.5 px-3 text-right font-semibold text-gray-600">Tarif Acuan</th>
                <th className="py-2.5 px-3 text-center font-semibold text-gray-600">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {filteredItems.map(inv => {
                const saved = wasteItemProfiles[inv.id];
                const resolvedGroup = inferWasteGroupFromInventory(inv, inventoryMetadata[inv.id], saved);
                const latestPurchase = getLatestPurchaseUnitPrice(inv.id, purchases);
                const isEditing = editingInvId === inv.id;

                if (isEditing) {
                  return (
                    <tr key={inv.id} className="bg-rose-50/40">
                      <td colSpan={4} className="p-3.5 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold text-gray-900">{inv.name} ({inv.unit})</span>
                          {latestPurchase && (
                            <span className="text-xs text-gray-600">
                              Beli terakhir: <strong>{formatCurrencyIDR(latestPurchase.unitPrice)}</strong> / {latestPurchase.unit || inv.unit}
                            </span>
                          )}
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                          <div>
                            <label className="block text-[11px] font-semibold text-gray-600 mb-1">Kelompok Waste</label>
                            <select
                              value={draftGroup}
                              onChange={e => setDraftGroup(e.target.value as WasteGroup)}
                              className="w-full p-1.5 border rounded bg-white text-xs"
                            >
                              {WASTE_GROUPS.map(g => (
                                <option key={g} value={g}>{g}</option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-gray-600 mb-1">
                              Tarif (Rp / {WASTE_GROUP_UNIT_LABEL[draftGroup]})
                            </label>
                            <input
                              type="number"
                              min="0"
                              step="100"
                              value={draftUnitCost}
                              onChange={e => setDraftUnitCost(e.target.value)}
                              placeholder="0"
                              className="w-full p-1.5 border rounded bg-white text-xs"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-gray-600 mb-1">
                              {draftGroup === 'Bahan Cetak Meteran'
                                ? `Luas per ${inv.unit} (m²)`
                                : draftGroup === 'Bahan Cetak Lembaran'
                                ? `Isi per ${inv.unit} (lbr)`
                                : 'Konversi (Opsional)'}
                            </label>
                            <div className="flex gap-1">
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                value={draftConversion}
                                onChange={e => setDraftConversion(e.target.value)}
                                placeholder={draftGroup === 'Bahan Cetak Meteran' ? '160' : draftGroup === 'Bahan Cetak Lembaran' ? '500' : '1'}
                                className="w-full p-1.5 border rounded bg-white text-xs"
                              />
                              {latestPurchase && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const divisor = Number(draftConversion) > 0 ? Number(draftConversion) : 1;
                                    setDraftUnitCost(String(Math.round(latestPurchase.unitPrice / divisor)));
                                  }}
                                  className="px-2 py-1 rounded bg-white border border-rose-300 text-rose-700 text-[11px] font-semibold hover:bg-rose-50 whitespace-nowrap"
                                  title="Hitung dari harga beli terakhir dibagi konversi"
                                >
                                  Hitung
                                </button>
                              )}
                            </div>
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-gray-600 mb-1">Referensi Grup Biaya</label>
                            <select
                              value={draftCostGroupId}
                              onChange={e => {
                                setDraftCostGroupId(e.target.value);
                                const cg = productCostGroups.find(g => g.id === e.target.value);
                                if (cg && cg.costPrice > 0) {
                                  setDraftUnitCost(String(Math.round(cg.costPrice)));
                                }
                              }}
                              className="w-full p-1.5 border rounded bg-white text-xs"
                            >
                              <option value="">-- Opsional --</option>
                              {productCostGroups.map(cg => (
                                <option key={cg.id} value={cg.id}>
                                  {cg.name} ({formatCurrencyIDR(cg.costPrice)})
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                        <div className="flex justify-end gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => setEditingInvId(null)}
                            className="px-3 py-1.5 rounded bg-gray-200 text-gray-700 text-xs font-semibold"
                          >
                            Batal
                          </button>
                          <button
                            type="button"
                            disabled={isSaving}
                            onClick={() => void handleSaveRow(inv)}
                            className="px-3.5 py-1.5 rounded bg-rose-600 text-white text-xs font-bold hover:bg-rose-700 disabled:opacity-50"
                          >
                            {isSaving ? 'Menyimpan...' : 'Simpan Tarif'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                }

                return (
                  <tr key={inv.id} className="hover:bg-gray-50">
                    <td className="py-2.5 px-3">
                      <p className="font-semibold text-gray-800">{inv.name}</p>
                      <p className="text-[11px] text-gray-500">
                        {inventoryMetadata[inv.id]?.category || 'Bahan Baku'} · Satuan: {inv.unit}
                        {latestPurchase ? ` · Beli terakhir ${formatCurrencyIDR(latestPurchase.unitPrice)}` : ''}
                      </p>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${WASTE_GROUP_BADGE_CLASS[resolvedGroup]}`}>
                        {resolvedGroup}
                      </span>
                      {!saved && <p className="text-[10px] text-gray-400 mt-0.5">Otomatis</p>}
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      {saved && saved.unitCost > 0 ? (
                        <div>
                          <p className="font-semibold text-gray-900">
                            {formatCurrencyIDR(saved.unitCost)} / {WASTE_GROUP_UNIT_LABEL[resolvedGroup]}
                          </p>
                          {saved.conversionPerPurchaseUnit ? (
                            <p className="text-[10px] text-gray-500">
                              1 {inv.unit} = {saved.conversionPerPurchaseUnit} {WASTE_GROUP_UNIT_LABEL[resolvedGroup]}
                            </p>
                          ) : null}
                        </div>
                      ) : (
                        <span className="text-xs text-gray-400">Belum diatur</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-center whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => startEdit(inv)}
                          className="px-2.5 py-1 rounded bg-indigo-50 text-indigo-700 hover:bg-indigo-100 text-xs font-semibold"
                        >
                          {saved ? 'Ubah' : 'Atur'}
                        </button>
                        {saved && onDeleteProfile && (
                          <button
                            type="button"
                            onClick={() => void onDeleteProfile(inv.id)}
                            className="p-1 text-red-600 hover:bg-red-50 rounded"
                            title="Reset ke pengaturan otomatis"
                          >
                            <TrashIcon className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {filteredItems.length === 0 && (
            <div className="text-center py-8 text-sm text-gray-500">Tidak ada barang inventori yang cocok.</div>
          )}
        </div>

        <div className="pt-3 mt-3 border-t flex justify-end">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg bg-gray-800 text-white text-sm font-semibold hover:bg-gray-900">
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
};

interface BatchRowDraft {
  physicalStock: string;
  condition: InventoryCondition;
  notes: string;
}

const StockOpnameModal: React.FC<{
  inventory: InventoryItem[];
  inventoryMetadata: Record<number, InventoryItemMeta>;
  initialItem?: InventoryItem | null;
  initialScope?: OpnameScope;
  currentUserName?: string;
  onClose: () => void;
  onSubmit: (submission: StockOpnameSubmission) => Promise<void>;
}> = ({
  inventory,
  inventoryMetadata,
  initialItem = null,
  initialScope = 'Bahan Baku',
  currentUserName,
  onClose,
  onSubmit,
}) => {
  const [mode, setMode] = useState<'single' | 'batch'>(initialItem ? 'single' : 'batch');
  const [checkedAtLocal, setCheckedAtLocal] = useState<string>(() => toLocalDateTimeInputValue(new Date()));
  const [checkedBy, setCheckedBy] = useState<string>(currentUserName || '');
  const [applyStockAdjustment, setApplyStockAdjustment] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);

  // Single-item mode state
  const [selectedItemId, setSelectedItemId] = useState<number>(() => initialItem?.id ?? inventory[0]?.id ?? 0);
  const selectedItem = useMemo(
    () => inventory.find(i => i.id === selectedItemId) || null,
    [inventory, selectedItemId]
  );
  const [singlePhysicalStock, setSinglePhysicalStock] = useState<string>(() =>
    initialItem ? String(initialItem.stock) : inventory[0] ? String(inventory[0].stock) : ''
  );
  const [singleCondition, setSingleCondition] = useState<InventoryCondition>(() =>
    initialItem
      ? inventoryMetadata[initialItem.id]?.condition || 'Baik'
      : inventory[0]
      ? inventoryMetadata[inventory[0].id]?.condition || 'Baik'
      : 'Baik'
  );
  const [singleNotes, setSingleNotes] = useState<string>('');

  // Batch mode state
  const [batchScope, setBatchScope] = useState<OpnameScope>(initialScope);
  const [batchSearch, setBatchSearch] = useState<string>('');
  const [batchDrafts, setBatchDrafts] = useState<Record<number, BatchRowDraft>>({});

  const handleSelectSingleItem = (nextId: number) => {
    setSelectedItemId(nextId);
    const nextItem = inventory.find(i => i.id === nextId);
    if (nextItem) {
      setSinglePhysicalStock(String(nextItem.stock));
      setSingleCondition(inventoryMetadata[nextItem.id]?.condition || 'Baik');
      setSingleNotes('');
    }
  };

  const batchItems = useMemo(() => {
    const q = batchSearch.trim().toLowerCase();
    return inventory.filter(item => {
      const meta = inventoryMetadata[item.id];
      const cat: InventoryCategory = meta?.category || 'Bahan Baku';
      if (batchScope === 'BelumDicek7h') {
        if (!isItemUnchecked7d(meta)) return false;
      } else if (batchScope !== 'Semua' && cat !== batchScope) {
        return false;
      }
      if (q) {
        return (
          item.name.toLowerCase().includes(q) ||
          item.sku.toLowerCase().includes(q) ||
          cat.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [inventory, inventoryMetadata, batchScope, batchSearch]);

  const updateBatchDraft = (item: InventoryItem, patch: Partial<BatchRowDraft>) => {
    setBatchDrafts(prev => {
      const existing = prev[item.id] || {
        physicalStock: '',
        condition: inventoryMetadata[item.id]?.condition || 'Baik',
        notes: '',
      };
      return {
        ...prev,
        [item.id]: { ...existing, ...patch },
      };
    });
  };

  const handlePrefillVisibleWithSystemStock = () => {
    setBatchDrafts(prev => {
      const next = { ...prev };
      batchItems.forEach(item => {
        if (!next[item.id] || next[item.id].physicalStock.trim() === '') {
          next[item.id] = {
            physicalStock: String(item.stock),
            condition: next[item.id]?.condition || inventoryMetadata[item.id]?.condition || 'Baik',
            notes: next[item.id]?.notes || '',
          };
        }
      });
      return next;
    });
  };

  const preparedEntries = useMemo(() => {
    if (mode === 'single') {
      if (!selectedItem || singlePhysicalStock.trim() === '') return [];
      const parsed = Number(singlePhysicalStock);
      if (isNaN(parsed) || parsed < 0) return [];
      const physical = Number(parsed.toFixed(2));
      const system = Number(Number(selectedItem.stock || 0).toFixed(2));
      return [
        {
          item: selectedItem,
          systemStock: system,
          physicalStock: physical,
          diff: Number((physical - system).toFixed(2)),
          condition: singleCondition,
          notes: singleNotes.trim(),
        },
      ];
    }

    const list: Array<{
      item: InventoryItem;
      systemStock: number;
      physicalStock: number;
      diff: number;
      condition: InventoryCondition;
      notes: string;
    }> = [];

    inventory.forEach(item => {
      const draft = batchDrafts[item.id];
      if (!draft || draft.physicalStock.trim() === '') return;
      const parsed = Number(draft.physicalStock);
      if (isNaN(parsed) || parsed < 0) return;
      const physical = Number(parsed.toFixed(2));
      const system = Number(Number(item.stock || 0).toFixed(2));
      list.push({
        item,
        systemStock: system,
        physicalStock: physical,
        diff: Number((physical - system).toFixed(2)),
        condition: draft.condition,
        notes: draft.notes.trim(),
      });
    });
    return list;
  }, [mode, selectedItem, singlePhysicalStock, singleCondition, singleNotes, inventory, batchDrafts]);

  const diffEntries = useMemo(() => preparedEntries.filter(e => e.diff !== 0), [preparedEntries]);

  const singleDiff = useMemo(() => {
    if (!selectedItem || singlePhysicalStock.trim() === '') return null;
    const parsed = Number(singlePhysicalStock);
    if (isNaN(parsed) || parsed < 0) return null;
    return Number((Number(parsed.toFixed(2)) - Number(Number(selectedItem.stock || 0).toFixed(2))).toFixed(2));
  }, [selectedItem, singlePhysicalStock]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (preparedEntries.length === 0) {
      alert('Isi minimal 1 hasil stok fisik yang valid (angka >= 0).');
      return;
    }
    setIsSaving(true);
    try {
      const parsedDate = checkedAtLocal ? new Date(checkedAtLocal) : new Date();
      await onSubmit({
        entries: preparedEntries.map(entry => ({
          inventoryId: entry.item.id,
          physicalStock: entry.physicalStock,
          condition: entry.condition,
          notes: entry.notes || undefined,
        })),
        applyStockAdjustment,
        checkedAt: isNaN(parsedDate.getTime()) ? new Date().toISOString() : parsedDate.toISOString(),
        checkedBy: checkedBy.trim() || currentUserName || 'Petugas',
      });
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/60 flex justify-center items-center z-50 p-3 sm:p-4">
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 border-b border-gray-200 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-lg font-bold text-gray-800">Cek Fisik / Stock Opname Cepat</h3>
            <p className="text-xs text-gray-500">
              Catat hasil hitung fisik bahan/roll/stok, hitung selisih otomatis, dan sinkronkan stok bila diperlukan.
            </p>
          </div>
          <div className="inline-flex rounded-lg border border-gray-200 bg-gray-50 p-0.5 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setMode('single')}
              className={`px-3 py-1.5 rounded-md transition-colors ${
                mode === 'single' ? 'bg-white text-emerald-700 shadow-sm' : 'text-gray-600 hover:text-gray-800'
              }`}
            >
              1 Barang
            </button>
            <button
              type="button"
              onClick={() => setMode('batch')}
              className={`px-3 py-1.5 rounded-md transition-colors ${
                mode === 'batch' ? 'bg-white text-emerald-700 shadow-sm' : 'text-gray-600 hover:text-gray-800'
              }`}
            >
              Cek Cepat Batch
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
          <div className="p-5 space-y-4 overflow-y-auto flex-1">
            {/* Waktu & Pemeriksa */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-gray-50 p-3 rounded-lg border border-gray-200">
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">Tanggal &amp; Jam Cek Fisik</label>
                <input
                  type="datetime-local"
                  value={checkedAtLocal}
                  onChange={e => setCheckedAtLocal(e.target.value)}
                  required
                  className="w-full p-2 border rounded-lg bg-white text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">Pemeriksa</label>
                <input
                  type="text"
                  value={checkedBy}
                  onChange={e => setCheckedBy(e.target.value)}
                  placeholder="Nama petugas pemeriksa"
                  className="w-full p-2 border rounded-lg bg-white text-sm"
                />
              </div>
            </div>

            {inventory.length === 0 ? (
              <div className="text-center py-10 text-sm text-gray-500">
                Belum ada data barang di inventori untuk dilakukan cek fisik.
              </div>
            ) : mode === 'single' ? (
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">Pilih Barang / Bahan</label>
                  <select
                    value={selectedItemId}
                    onChange={e => handleSelectSingleItem(Number(e.target.value))}
                    className="w-full p-2.5 border rounded-lg bg-white text-sm font-medium"
                  >
                    {inventory.map(item => {
                      const cat = inventoryMetadata[item.id]?.category || 'Bahan Baku';
                      return (
                        <option key={item.id} value={item.id}>
                          {item.name} ({item.sku}) — {cat} · Stok sistem: {item.stock} {item.unit}
                        </option>
                      );
                    })}
                  </select>
                </div>

                {selectedItem && (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                        <p className="text-[11px] font-semibold uppercase text-slate-500">Stok Sistem</p>
                        <p className="text-lg font-extrabold text-slate-800 mt-1">
                          {selectedItem.stock} <span className="text-xs font-semibold text-slate-500">{selectedItem.unit}</span>
                        </p>
                      </div>
                      <div className="p-3 rounded-lg bg-white border border-emerald-300">
                        <label className="block text-[11px] font-semibold uppercase text-emerald-700 mb-1">
                          Hasil Stok Fisik ({selectedItem.unit})
                        </label>
                        <input
                          type="number"
                          step="any"
                          min="0"
                          value={singlePhysicalStock}
                          onChange={e => setSinglePhysicalStock(e.target.value)}
                          placeholder="0"
                          required
                          className="w-full p-1.5 border rounded font-bold text-base text-gray-900 focus:ring-emerald-500 focus:border-emerald-500"
                        />
                      </div>
                      <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex flex-col justify-between">
                        <p className="text-[11px] font-semibold uppercase text-slate-500">Selisih (Fisik - Sistem)</p>
                        <div className="mt-1">
                          {singleDiff === null ? (
                            <span className="text-xs text-gray-400">Masukkan angka fisik</span>
                          ) : (
                            <span
                              className={`inline-flex px-2.5 py-1 rounded-full text-xs font-bold ${
                                singleDiff === 0
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : singleDiff < 0
                                  ? 'bg-rose-100 text-rose-800'
                                  : 'bg-sky-100 text-sky-800'
                              }`}
                            >
                              {formatSignedDiffLabel(singleDiff, selectedItem.unit)}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">Kondisi Fisik</label>
                        <select
                          value={singleCondition}
                          onChange={e => setSingleCondition(e.target.value as InventoryCondition)}
                          className="w-full p-2 border rounded-lg bg-white text-sm"
                        >
                          <option value="Baik">Baik</option>
                          <option value="Perlu Restock">Perlu Restock</option>
                          <option value="Rusak / Perlu Ganti">Rusak / Perlu Ganti</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">Catatan Singkat (Opsional)</label>
                        <input
                          type="text"
                          value={singleNotes}
                          onChange={e => setSingleNotes(e.target.value)}
                          placeholder="Mis. 1 roll tersisa setengah, sudut bahan terlipat"
                          className="w-full p-2 border rounded-lg text-sm"
                        />
                      </div>
                    </div>
                  </>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={batchScope}
                      onChange={e => setBatchScope(e.target.value as OpnameScope)}
                      className="p-2 border rounded-lg bg-white text-xs sm:text-sm font-medium"
                    >
                      <option value="BelumDicek7h">Belum Dicek ≥ 7 Hari</option>
                      <option value="Bahan Baku">Bahan Baku</option>
                      <option value="ATK">ATK</option>
                      <option value="Kebersihan">Kebersihan</option>
                      <option value="Lain-Lain">Lain-Lain</option>
                      <option value="Semua">Semua Kategori</option>
                    </select>
                    <input
                      type="text"
                      value={batchSearch}
                      onChange={e => setBatchSearch(e.target.value)}
                      placeholder="Cari barang / SKU..."
                      className="p-2 border rounded-lg text-xs sm:text-sm w-44 sm:w-52"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handlePrefillVisibleWithSystemStock}
                      disabled={batchItems.length === 0}
                      className="px-2.5 py-1.5 rounded-lg border border-emerald-300 bg-emerald-50 text-emerald-800 text-xs font-semibold hover:bg-emerald-100 disabled:opacity-50"
                      title="Isi kolom fisik kosong dengan angka stok sistem agar tinggal ubah yang berselisih"
                    >
                      Isi Kosong = Sistem
                    </button>
                    <span className="text-xs font-semibold text-gray-600">
                      Diisi: <b className="text-emerald-700">{preparedEntries.length}</b> · Selisih: <b className="text-rose-700">{diffEntries.length}</b>
                    </span>
                  </div>
                </div>

                <div className="border border-gray-200 rounded-lg overflow-x-auto max-h-64 overflow-y-auto">
                  <table className="min-w-full text-xs">
                    <thead className="bg-gray-50 sticky top-0 z-10">
                      <tr>
                        <th className="py-2 px-3 text-left font-semibold text-gray-600">Barang / SKU</th>
                        <th className="py-2 px-2 text-right font-semibold text-gray-600 whitespace-nowrap">Sistem</th>
                        <th className="py-2 px-2 text-left font-semibold text-gray-600 whitespace-nowrap">Stok Fisik</th>
                        <th className="py-2 px-2 text-left font-semibold text-gray-600 whitespace-nowrap">Selisih</th>
                        <th className="py-2 px-2 text-left font-semibold text-gray-600 whitespace-nowrap">Kondisi</th>
                        <th className="py-2 px-2 text-left font-semibold text-gray-600">Catatan</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200">
                      {batchItems.map(item => {
                        const meta = inventoryMetadata[item.id];
                        const draft = batchDrafts[item.id];
                        const rawVal = draft?.physicalStock ?? '';
                        const parsed = rawVal.trim() !== '' ? Number(rawVal) : NaN;
                        const rowDiff = !isNaN(parsed) && parsed >= 0
                          ? Number((Number(parsed.toFixed(2)) - Number(Number(item.stock || 0).toFixed(2))).toFixed(2))
                          : null;
                        const rowCondition: InventoryCondition = draft?.condition || meta?.condition || 'Baik';
                        const overdue = isItemUnchecked7d(meta);

                        return (
                          <tr key={item.id} className={rawVal.trim() !== '' ? 'bg-emerald-50/40' : 'hover:bg-gray-50'}>
                            <td className="py-2 px-3">
                              <p className="font-semibold text-gray-800">{item.name}</p>
                              <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-gray-500">
                                <span>{item.sku}</span>
                                <span>·</span>
                                <span className={overdue ? 'text-rose-600 font-semibold' : ''}>
                                  {formatDaysAgoLabel(meta?.updatedAt)}
                                </span>
                              </div>
                            </td>
                            <td className="py-2 px-2 text-right font-bold text-gray-700 whitespace-nowrap">
                              {item.stock} {item.unit}
                            </td>
                            <td className="py-2 px-2 whitespace-nowrap">
                              <div className="flex items-center gap-1">
                                <input
                                  type="number"
                                  step="any"
                                  min="0"
                                  value={rawVal}
                                  onChange={e => updateBatchDraft(item, { physicalStock: e.target.value })}
                                  placeholder={String(item.stock)}
                                  className="w-20 p-1.5 border rounded bg-white text-xs font-semibold focus:ring-emerald-500 focus:border-emerald-500"
                                />
                                <span className="text-[11px] text-gray-500">{item.unit}</span>
                              </div>
                            </td>
                            <td className="py-2 px-2 whitespace-nowrap">
                              {rowDiff === null ? (
                                <span className="text-gray-400">-</span>
                              ) : (
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                                    rowDiff === 0
                                      ? 'bg-emerald-100 text-emerald-800'
                                      : rowDiff < 0
                                      ? 'bg-rose-100 text-rose-800'
                                      : 'bg-sky-100 text-sky-800'
                                  }`}
                                >
                                  {formatSignedDiffLabel(rowDiff, item.unit)}
                                </span>
                              )}
                            </td>
                            <td className="py-2 px-2 whitespace-nowrap">
                              <select
                                value={rowCondition}
                                onChange={e => updateBatchDraft(item, { condition: e.target.value as InventoryCondition })}
                                className="p-1 border rounded bg-white text-[11px]"
                              >
                                <option value="Baik">Baik</option>
                                <option value="Perlu Restock">Perlu Restock</option>
                                <option value="Rusak / Perlu Ganti">Rusak / Perlu Ganti</option>
                              </select>
                            </td>
                            <td className="py-2 px-2">
                              <input
                                type="text"
                                value={draft?.notes ?? ''}
                                onChange={e => updateBatchDraft(item, { notes: e.target.value })}
                                placeholder="Catatan singkat"
                                className="w-32 sm:w-40 p-1 border rounded bg-white text-[11px]"
                              />
                            </td>
                          </tr>
                        );
                      })}
                      {batchItems.length === 0 && (
                        <tr>
                          <td colSpan={6} className="py-8 text-center text-gray-500">
                            Tidak ada barang yang cocok pada cakupan ini.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
                <p className="text-[11px] text-gray-500">
                  Tip: Hanya baris yang kolom <b>Stok Fisik</b>-nya diisi yang akan direkam ke riwayat opname.
                </p>
              </div>
            )}

            {/* Opsi Sinkronisasi Stok + Pratinjau Selisih */}
            <div className={`p-3.5 rounded-xl border ${applyStockAdjustment ? 'bg-indigo-50 border-indigo-300' : 'bg-slate-50 border-slate-200'}`}>
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={applyStockAdjustment}
                  onChange={e => setApplyStockAdjustment(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                />
                <div className="text-xs">
                  <span className="font-bold text-gray-800">Sesuaikan stok sistem mengikuti hasil stok fisik</span>
                  <p className="text-gray-600 mt-0.5">
                    {applyStockAdjustment
                      ? diffEntries.length > 0
                        ? `Stok sistem akan diperbarui pada ${diffEntries.length} barang yang berselisih. HPP & transaksi penjualan/pembelian berjalan tidak ikut berubah.`
                        : 'Tidak ada selisih stok pada data yang diisi; hanya tanggal cek fisik & riwayat opname yang tersimpan.'
                      : 'Mode catat audit saja: riwayat opname & tanggal cek fisik tersimpan tanpa mengubah angka stok sistem (HPP & transaksi berjalan tetap aman).'}
                  </p>
                </div>
              </label>

              {applyStockAdjustment && diffEntries.length > 0 && (
                <div className="mt-2.5 pt-2.5 border-t border-indigo-200 flex flex-wrap gap-1.5">
                  {diffEntries.slice(0, 6).map(entry => (
                    <span
                      key={entry.item.id}
                      className="inline-flex items-center px-2 py-0.5 rounded bg-white border border-indigo-200 text-[11px] font-medium text-indigo-900"
                    >
                      <b>{entry.item.name}:</b>&nbsp;{entry.systemStock} → {entry.physicalStock} {entry.item.unit} (
                      {entry.diff > 0 ? `+${entry.diff}` : entry.diff})
                    </span>
                  ))}
                  {diffEntries.length > 6 && (
                    <span className="inline-flex items-center px-2 py-0.5 rounded bg-indigo-100 text-[11px] font-semibold text-indigo-800">
                      +{diffEntries.length - 6} barang lain
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Footer */}
          <div className="px-5 py-3.5 border-t border-gray-200 bg-gray-50 rounded-b-xl flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs text-gray-600">
              Siap simpan: <b>{preparedEntries.length}</b> barang
              {diffEntries.length > 0 && (
                <>
                  {' '}· <span className="text-rose-700 font-semibold">{diffEntries.length} berselisih</span>
                </>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                disabled={isSaving}
                className="px-4 py-2 rounded-lg bg-white border border-gray-300 text-gray-700 text-sm font-semibold hover:bg-gray-100 disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={isSaving || preparedEntries.length === 0}
                className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-bold hover:bg-emerald-700 disabled:opacity-50"
              >
                {isSaving ? 'Menyimpan...' : `Simpan Cek Fisik (${preparedEntries.length})`}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};

interface InventoryProps {
  inventory: InventoryItem[];
  purchases: PurchaseRecord[];
  inventoryMetadata: Record<number, InventoryItemMeta>;
  inventoryCheckStatus: InventoryCheckStatus;
  stockOpnameLogs?: StockOpnameRecord[];
  wasteRecords?: WasteRecord[];
  wasteItemProfiles?: Record<number, WasteItemProfile>;
  productCostGroups?: ProductCostGroup[];
  currentUserName?: string;
  userLevel?: UserLevel;
  isTenantOwner?: boolean;
  onUseStock: (itemId: number, amountUsed: number, usageDate: string) => void;
  onAddInventoryItem: (newItem: Omit<InventoryItem, 'id'>, meta?: Partial<InventoryItemMeta>) => Promise<void>;
  onUpdateInventoryItem: (updatedItem: InventoryItem, meta?: Partial<InventoryItemMeta>) => Promise<void>;
  onDeleteInventoryItem: (id: number) => Promise<void>;
  onConfirmInventoryCheck: (category?: InventoryCategory | 'Semua') => Promise<void>;
  onRecordStockOpname?: (submission: StockOpnameSubmission) => Promise<void>;
  onDeleteStockOpnameRecord?: (id: string) => Promise<void>;
  onAddWasteRecord?: (record: Omit<WasteRecord, 'id' | 'createdAt'>) => Promise<void>;
  onDeleteWasteRecord?: (id: string) => Promise<void>;
  onSaveWasteItemProfile?: (inventoryId: number, profile: Omit<WasteItemProfile, 'updatedAt' | 'updatedBy'>) => Promise<void>;
  onDeleteWasteItemProfile?: (inventoryId: number) => Promise<void>;
  notificationSettings: NotificationSettings;
}

const Inventory: React.FC<InventoryProps> = ({
  inventory,
  purchases,
  inventoryMetadata,
  inventoryCheckStatus,
  stockOpnameLogs = [],
  wasteRecords = [],
  wasteItemProfiles = {},
  productCostGroups = [],
  currentUserName,
  userLevel,
  isTenantOwner = false,
  onUseStock,
  onAddInventoryItem,
  onUpdateInventoryItem,
  onDeleteInventoryItem,
  onConfirmInventoryCheck,
  onRecordStockOpname,
  onDeleteStockOpnameRecord,
  onAddWasteRecord,
  onDeleteWasteRecord,
  onSaveWasteItemProfile,
  onDeleteWasteItemProfile,
  notificationSettings,
}) => {
  const canViewWasteFinancials = useMemo(
    () => canUserViewWasteFinancials(userLevel, isTenantOwner),
    [userLevel, isTenantOwner]
  );
  const [activeTab, setActiveTab] = useState<InventoryViewTab>('Bahan Baku');
  const [conditionFilter, setConditionFilter] = useState<'Semua' | InventoryCondition>('Semua');
  const [quickFilter, setQuickFilter] = useState<InventoryQuickFilter>('all');
  const [historyItem, setHistoryItem] = useState<InventoryItem | null>(null);
  const [useStockItem, setUseStockItem] = useState<InventoryItem | null>(null);
  const [editingItem, setEditingItem] = useState<InventoryItem | null>(null);
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [isAddWasteOpen, setIsAddWasteOpen] = useState(false);
  const [isWasteProfilesOpen, setIsWasteProfilesOpen] = useState(false);
  const [opnameModalState, setOpnameModalState] = useState<{
    open: boolean;
    item: InventoryItem | null;
    scope: OpnameScope;
  }>({ open: false, item: null, scope: 'Bahan Baku' });
  const [opnameMonthFilter, setOpnameMonthFilter] = useState<string>(getUtcDateStr().slice(0, 7));
  const [opnameCategoryFilter, setOpnameCategoryFilter] = useState<'Semua' | InventoryCategory>('Semua');
  const [opnameOnlyDiff, setOpnameOnlyDiff] = useState<boolean>(false);
  const [wasteMonthFilter, setWasteMonthFilter] = useState<string>(getUtcDateStr().slice(0, 7));
  const [wasteGroupFilter, setWasteGroupFilter] = useState<'Semua' | WasteGroup>('Semua');
  const [searchQuery, setSearchQuery] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [isConfirmingCheck, setIsConfirmingCheck] = useState(false);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, activeTab, conditionFilter, quickFilter, opnameMonthFilter, opnameCategoryFilter, opnameOnlyDiff, wasteMonthFilter, wasteGroupFilter]);

  const inventoryMap = useMemo(() => {
    const map = new Map<number, InventoryItem>();
    inventory.forEach(item => map.set(item.id, item));
    return map;
  }, [inventory]);

  const getItemCategory = (item: InventoryItem): InventoryCategory =>
    inventoryMetadata[item.id]?.category || 'Bahan Baku';

  const getItemCondition = (item: InventoryItem): InventoryCondition =>
    inventoryMetadata[item.id]?.condition || 'Baik';

  const currentMonthPrefix = getUtcDateStr().slice(0, 7);

  const categoryCounts = useMemo(() => {
    const counts: Record<InventoryViewTab, number> = {
      'Bahan Baku': 0,
      'ATK': 0,
      'Kebersihan': 0,
      'Lain-Lain': 0,
      'Semua': inventory.length,
      'Opname': stockOpnameLogs.filter(o => (o.checkedDate || '').startsWith(currentMonthPrefix)).length,
      'Waste': wasteRecords.filter(w => (w.date || '').startsWith(currentMonthPrefix)).length,
    };
    inventory.forEach(item => {
      const cat = inventoryMetadata[item.id]?.category || 'Bahan Baku';
      counts[cat] = (counts[cat] || 0) + 1;
    });
    return counts;
  }, [inventory, inventoryMetadata, stockOpnameLogs, wasteRecords, currentMonthPrefix]);

  const filteredOpnameLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...stockOpnameLogs]
      .filter(log => {
        if (opnameMonthFilter && opnameMonthFilter !== 'all' && !(log.checkedDate || '').startsWith(opnameMonthFilter)) {
          return false;
        }
        if (opnameCategoryFilter !== 'Semua' && log.category !== opnameCategoryFilter) {
          return false;
        }
        if (opnameOnlyDiff && Number(log.diff || 0) === 0) {
          return false;
        }
        if (q) {
          return (
            (log.itemName || '').toLowerCase().includes(q) ||
            (log.sku || '').toLowerCase().includes(q) ||
            (log.checkedBy || '').toLowerCase().includes(q) ||
            (log.notes || '').toLowerCase().includes(q) ||
            (log.category || '').toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => (b.checkedAt || '').localeCompare(a.checkedAt || ''));
  }, [stockOpnameLogs, opnameMonthFilter, opnameCategoryFilter, opnameOnlyDiff, searchQuery]);

  const paginatedOpnameLogs = useMemo(() => {
    const startIndex = (currentPage - 1) * ITEMS_PER_PAGE;
    return filteredOpnameLogs.slice(startIndex, startIndex + ITEMS_PER_PAGE);
  }, [filteredOpnameLogs, currentPage]);

  const opnameSummary = useMemo(() => {
    let diffCount = 0;
    let shortageCount = 0;
    let surplusCount = 0;
    let adjustedCount = 0;
    filteredOpnameLogs.forEach(log => {
      const d = Number(log.diff || 0);
      if (d !== 0) diffCount += 1;
      if (d < 0) shortageCount += 1;
      if (d > 0) surplusCount += 1;
      if (log.stockAdjusted) adjustedCount += 1;
    });
    return {
      periodCount: filteredOpnameLogs.length,
      allTimeCount: stockOpnameLogs.length,
      diffCount,
      shortageCount,
      surplusCount,
      adjustedCount,
    };
  }, [filteredOpnameLogs, stockOpnameLogs.length]);

  const wasteRecordsInMonth = useMemo(() => {
    return wasteRecords.filter(w => {
      if (wasteMonthFilter && wasteMonthFilter !== 'all' && !(w.date || '').startsWith(wasteMonthFilter)) {
        return false;
      }
      return true;
    });
  }, [wasteRecords, wasteMonthFilter]);

  const wasteGroupCountsInMonth = useMemo(() => {
    const counts: Record<WasteGroup, number> = {
      'Bahan Cetak Meteran': 0,
      'Bahan Cetak Lembaran': 0,
      'Barang Operasional': 0,
    };
    wasteRecordsInMonth.forEach(w => {
      const grp = resolveWasteRecordGroup(w, inventoryMap, inventoryMetadata, wasteItemProfiles);
      counts[grp] += 1;
    });
    return counts;
  }, [wasteRecordsInMonth, inventoryMap, inventoryMetadata, wasteItemProfiles]);

  const filteredWasteRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...wasteRecordsInMonth]
      .filter(w => {
        const grp = resolveWasteRecordGroup(w, inventoryMap, inventoryMetadata, wasteItemProfiles);
        if (wasteGroupFilter !== 'Semua' && grp !== wasteGroupFilter) {
          return false;
        }
        if (q) {
          return (
            (w.itemName || '').toLowerCase().includes(q) ||
            (w.orderId || '').toLowerCase().includes(q) ||
            (w.reason || '').toLowerCase().includes(q) ||
            (w.notes || '').toLowerCase().includes(q) ||
            grp.toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || '').localeCompare(a.createdAt || ''));
  }, [wasteRecordsInMonth, wasteGroupFilter, searchQuery, inventoryMap, inventoryMetadata, wasteItemProfiles]);

  const wasteSummary = useMemo(() => {
    const periodLoss = filteredWasteRecords.reduce((s, w) => s + Number(w.estimatedLoss || 0), 0);
    const allTimeLoss = wasteRecords.reduce((s, w) => s + Number(w.estimatedLoss || 0), 0);
    return {
      periodCount: filteredWasteRecords.length,
      periodLoss,
      allTimeCount: wasteRecords.length,
      allTimeLoss,
    };
  }, [filteredWasteRecords, wasteRecords]);

  const handleConfirmUseStock = (item: InventoryItem, amount: number, usageDate: string) => {
    onUseStock(item.id, amount, usageDate);
    setUseStockItem(null);
  };

  const handleConfirmCheckClick = async (category: InventoryCategory | 'Semua') => {
    setIsConfirmingCheck(true);
    try {
      await onConfirmInventoryCheck(category);
    } finally {
      setIsConfirmingCheck(false);
    }
  };

  const getStockBadge = (stock: number) => {
    if (stock <= notificationSettings.lowStockThreshold) {
      return { text: 'Stok Menipis', color: 'bg-red-100 text-red-800' };
    }
    return { text: 'Tersedia', color: 'bg-cyan-100 text-cyan-800' };
  };

  const itemsInActiveTab = useMemo(() => {
    if (activeTab === 'Waste' || activeTab === 'Opname') return [];
    if (activeTab === 'Semua') return inventory;
    return inventory.filter(item => getItemCategory(item) === activeTab);
  }, [inventory, inventoryMetadata, activeTab]);

  const quickFilterCounts = useMemo(() => {
    let unchecked7d = 0;
    let lowStock = 0;
    let needsAttention = 0;
    itemsInActiveTab.forEach(item => {
      if (isItemUnchecked7d(inventoryMetadata[item.id])) unchecked7d += 1;
      if (item.stock <= notificationSettings.lowStockThreshold) lowStock += 1;
      if (getItemCondition(item) !== 'Baik') needsAttention += 1;
    });
    return {
      all: itemsInActiveTab.length,
      unchecked7d,
      lowStock,
      needsAttention,
    };
  }, [itemsInActiveTab, inventoryMetadata, notificationSettings.lowStockThreshold]);

  const filteredInventory = useMemo(() => {
    const lowerCaseQuery = searchQuery.trim().toLowerCase();
    return itemsInActiveTab.filter(item => {
      const cond = getItemCondition(item);
      if (conditionFilter !== 'Semua' && cond !== conditionFilter) return false;
      if (quickFilter === 'unchecked7d' && !isItemUnchecked7d(inventoryMetadata[item.id])) return false;
      if (quickFilter === 'lowStock' && item.stock > notificationSettings.lowStockThreshold) return false;
      if (quickFilter === 'needsAttention' && cond === 'Baik') return false;
      if (lowerCaseQuery) {
        const notes = (inventoryMetadata[item.id]?.notes || '').toLowerCase();
        return (
          item.name.toLowerCase().includes(lowerCaseQuery) ||
          item.sku.toLowerCase().includes(lowerCaseQuery) ||
          notes.includes(lowerCaseQuery)
        );
      }
      return true;
    });
  }, [itemsInActiveTab, inventoryMetadata, conditionFilter, quickFilter, notificationSettings.lowStockThreshold, searchQuery]);

  const openOpnameModal = (item: InventoryItem | null = null, scopeOverride?: OpnameScope) => {
    const defaultScope: OpnameScope =
      scopeOverride ||
      (quickFilter === 'unchecked7d'
        ? 'BelumDicek7h'
        : activeTab === 'Semua' || activeTab === 'Waste' || activeTab === 'Opname'
        ? 'Bahan Baku'
        : activeTab);
    setOpnameModalState({ open: true, item, scope: defaultScope });
  };

  const paginatedInventory = useMemo(() => {
    const startIndex = (currentPage - 1) * ITEMS_PER_PAGE;
    return filteredInventory.slice(startIndex, startIndex + ITEMS_PER_PAGE);
  }, [filteredInventory, currentPage]);

  // Global & active-tab last check banner state
  const globalDiffDays = getDaysDiffFromNow(inventoryCheckStatus.lastCheckedAt);
  const bannerStyle = useMemo(() => {
    if (globalDiffDays === null || globalDiffDays >= 7) {
      return {
        wrapper: 'bg-rose-50 border-rose-300 text-rose-900',
        badge: 'bg-rose-600 text-white',
        label: globalDiffDays === null ? 'Belum Pernah Dicek' : `Terlambat (${globalDiffDays} hari belum dicek)`,
        isWarning: true,
      };
    }
    if (globalDiffDays >= 3) {
      return {
        wrapper: 'bg-amber-50 border-amber-300 text-amber-900',
        badge: 'bg-amber-500 text-white',
        label: `Perlu Cek Ulang (${globalDiffDays} hari lalu)`,
        isWarning: true,
      };
    }
    return {
      wrapper: 'bg-emerald-50 border-emerald-300 text-emerald-900',
      badge: 'bg-emerald-600 text-white',
      label: globalDiffDays === 0 ? 'Sudah Dicek Hari Ini' : `Baru Dicek (${globalDiffDays} hari lalu)`,
      isWarning: false,
    };
  }, [globalDiffDays]);

  return (
    <div className="space-y-4">
      {/* NOTIFIKASI STATUS TERAKHIR DIPERIKSA (DI ATAS SEMUA TAB) */}
      <div className={`p-4 rounded-xl border shadow-sm ${bannerStyle.wrapper}`}>
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex items-start space-x-3">
            <div className="mt-0.5 flex-shrink-0">
              {bannerStyle.isWarning ? (
                <ExclamationTriangleIcon className="h-6 w-6 text-rose-600" />
              ) : (
                <CheckCircleIcon className="h-6 w-6 text-emerald-600" />
              )}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-bold text-sm sm:text-base">Status Pemeriksaan Inventori Kantor &amp; Bahan</h3>
                <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${bannerStyle.badge}`}>
                  {bannerStyle.label}
                </span>
              </div>
              <p className="text-xs sm:text-sm mt-1">
                Terakhir diperiksa:{' '}
                <b>{formatDateTimeID(inventoryCheckStatus.lastCheckedAt)}</b>
                {inventoryCheckStatus.lastCheckedBy ? (
                  <>
                    {' '}oleh <b>{inventoryCheckStatus.lastCheckedBy}</b>
                  </>
                ) : null}
              </p>
              <div className="flex flex-wrap gap-2 mt-2">
                {(['Bahan Baku', 'ATK', 'Kebersihan', 'Lain-Lain'] as InventoryCategory[]).map(cat => {
                  const info = inventoryCheckStatus.byCategory?.[cat];
                  const d = getDaysDiffFromNow(info?.checkedAt);
                  const chipColor =
                    d === null || d >= 7
                      ? 'bg-white/80 border-rose-300 text-rose-800'
                      : d >= 3
                      ? 'bg-white/80 border-amber-300 text-amber-800'
                      : 'bg-white/80 border-emerald-300 text-emerald-800';
                  return (
                    <span
                      key={cat}
                      className={`text-[11px] px-2 py-0.5 rounded border font-medium ${chipColor}`}
                      title={info ? `Dicek ${formatDateTimeID(info.checkedAt)} oleh ${info.checkedBy}` : 'Belum pernah dicek'}
                    >
                      <b>{cat}:</b> {formatDaysAgoLabel(info?.checkedAt)}
                    </span>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 lg:flex-shrink-0">
            {activeTab !== 'Semua' && activeTab !== 'Waste' && activeTab !== 'Opname' && (
              <button
                type="button"
                disabled={isConfirmingCheck}
                onClick={() => handleConfirmCheckClick(activeTab)}
                className="px-3.5 py-2 rounded-lg bg-white border border-gray-300 text-gray-800 text-xs font-bold hover:bg-gray-50 shadow-sm disabled:opacity-50"
              >
                Tandai Tab &quot;{activeTab}&quot; Sudah Dicek
              </button>
            )}
            <button
              type="button"
              disabled={isConfirmingCheck}
              onClick={() => handleConfirmCheckClick('Semua')}
              className="px-3.5 py-2 rounded-lg bg-pink-600 text-white text-xs font-bold hover:bg-pink-700 shadow-sm disabled:opacity-50"
            >
              {isConfirmingCheck ? 'Menyimpan...' : 'Konfirmasi Semua Sudah Dicek Hari Ini'}
            </button>
          </div>
        </div>
      </div>

      {/* MAIN CARD + MULTI-TAB */}
      <div className="bg-white rounded-xl shadow-md">
        {/* Category Tabs */}
        <div className="px-6 pt-4 border-b border-gray-200">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
            <div>
              <h2 className="text-xl font-bold text-gray-800">Manajemen Stok / Inventori</h2>
              <p className="text-xs text-gray-500">
                Stok &amp; kondisi barang dikelola manual sesuai cek fisik (mendukung angka desimal / m² / roll).
              </p>
            </div>
            {activeTab === 'Waste' ? (
              <div className="flex flex-wrap items-center gap-2">
                {canViewWasteFinancials && onSaveWasteItemProfile && (
                  <button
                    type="button"
                    onClick={() => setIsWasteProfilesOpen(true)}
                    className="inline-flex items-center bg-white border border-gray-300 text-gray-800 px-3.5 py-2 rounded-lg font-semibold text-sm hover:bg-gray-50 transition-colors"
                  >
                    <PencilIcon className="h-4 w-4 mr-1.5 text-indigo-600" /> Atur Tarif Acuan
                  </button>
                )}
                {onAddWasteRecord && (
                  <button
                    type="button"
                    onClick={() => setIsAddWasteOpen(true)}
                    className="inline-flex items-center bg-rose-600 text-white px-4 py-2 rounded-lg font-bold text-sm hover:bg-rose-700 transition-colors"
                  >
                    <PlusCircleIcon className="h-5 w-5 mr-1.5" /> Catat Waste / Reprint
                  </button>
                )}
              </div>
            ) : activeTab === 'Opname' ? (
              <div className="flex flex-wrap items-center gap-2">
                {onRecordStockOpname && (
                  <button
                    type="button"
                    onClick={() => openOpnameModal(null, 'BelumDicek7h')}
                    className="inline-flex items-center bg-emerald-600 text-white px-4 py-2 rounded-lg font-bold text-sm hover:bg-emerald-700 transition-colors"
                  >
                    <CheckCircleIcon className="h-5 w-5 mr-1.5" /> Mulai Cek Fisik / Opname
                  </button>
                )}
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                {onRecordStockOpname && (
                  <button
                    type="button"
                    onClick={() => openOpnameModal(null)}
                    className="inline-flex items-center bg-emerald-600 text-white px-3.5 py-2 rounded-lg font-bold text-sm hover:bg-emerald-700 transition-colors"
                  >
                    <CheckCircleIcon className="h-4 w-4 mr-1.5" /> Cek Fisik / Opname
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsAddOpen(true)}
                  className="inline-flex items-center bg-pink-600 text-white px-4 py-2 rounded-lg font-bold text-sm hover:bg-pink-700 transition-colors"
                >
                  <PlusCircleIcon className="h-5 w-5 mr-1.5" /> Tambah Barang
                </button>
              </div>
            )}
          </div>

          {/* Mobile Tabs (< md): grid 2 kolom rapi seperti Produksi */}
          <div className="md:hidden grid grid-cols-2 gap-1.5 pb-2.5" role="tablist" aria-label="Tabs Kategori Inventori">
            {INVENTORY_TABS.map((tab, idx) => {
              const isActive = activeTab === tab.key;
              const isInvCat = tab.key !== 'Semua' && tab.key !== 'Waste' && tab.key !== 'Opname';
              const tabInfo = isInvCat ? inventoryCheckStatus.byCategory?.[tab.key as InventoryCategory] : undefined;
              const tabDays = isInvCat ? getDaysDiffFromNow(tabInfo?.checkedAt) : null;
              const needsAlert = isInvCat && (tabDays === null || tabDays >= 7);
              const isLastOdd = INVENTORY_TABS.length % 2 === 1 && idx === INVENTORY_TABS.length - 1;
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setActiveTab(tab.key)}
                  title={tab.hint}
                  className={`${isLastOdd ? 'col-span-2' : ''} min-h-[36px] px-2.5 py-1.5 rounded-lg border text-xs font-semibold flex items-center justify-between gap-1.5 transition-colors ${
                    isActive
                      ? tab.key === 'Waste'
                        ? 'bg-rose-600 text-white border-rose-600 shadow-sm'
                        : tab.key === 'Opname'
                          ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                          : 'bg-pink-600 text-white border-pink-600 shadow-sm'
                      : 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100'
                  }`}
                >
                  <span className="truncate">{tab.label}</span>
                  <span className="inline-flex items-center gap-1 flex-shrink-0">
                    <span
                      className={`px-1.5 py-0.5 text-[10px] rounded-full tabular-nums ${
                        isActive ? 'bg-white/20 text-white' : 'bg-gray-200 text-gray-700'
                      }`}
                    >
                      {categoryCounts[tab.key]}
                    </span>
                    {needsAlert && (
                      <span
                        className={`h-2 w-2 rounded-full inline-block ${isActive ? 'bg-amber-300' : 'bg-rose-500'}`}
                        title="Belum dicek atau sudah >= 7 hari"
                      />
                    )}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Desktop Tabs (md: ke atas — 100% utuh seperti semula) */}
          <nav className="hidden md:flex -mb-px space-x-5 overflow-x-auto" aria-label="Tabs Kategori Inventori">
            {INVENTORY_TABS.map(tab => {
              const isActive = activeTab === tab.key;
              const isInvCat = tab.key !== 'Semua' && tab.key !== 'Waste' && tab.key !== 'Opname';
              const tabInfo = isInvCat ? inventoryCheckStatus.byCategory?.[tab.key as InventoryCategory] : undefined;
              const tabDays = isInvCat ? getDaysDiffFromNow(tabInfo?.checkedAt) : null;
              const needsAlert = isInvCat && (tabDays === null || tabDays >= 7);
              return (
                <button
                  key={tab.key}
                  onClick={() => setActiveTab(tab.key)}
                  title={tab.hint}
                  className={`${
                    isActive
                      ? tab.key === 'Waste'
                        ? 'border-rose-600 text-rose-600'
                        : tab.key === 'Opname'
                        ? 'border-emerald-600 text-emerald-600'
                        : 'border-pink-600 text-pink-600'
                      : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
                  } whitespace-nowrap py-3 px-1 border-b-2 font-semibold text-sm flex items-center space-x-1.5 transition-colors`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`px-2 py-0.5 text-[11px] rounded-full ${
                      isActive
                        ? tab.key === 'Waste'
                          ? 'bg-rose-100 text-rose-700'
                          : tab.key === 'Opname'
                          ? 'bg-emerald-100 text-emerald-700'
                          : 'bg-pink-100 text-pink-700'
                        : 'bg-gray-100 text-gray-600'
                    }`}
                  >
                    {categoryCounts[tab.key]}
                  </span>
                  {needsAlert && (
                    <span
                      className="h-2 w-2 rounded-full bg-rose-500 inline-block"
                      title="Belum dicek atau sudah >= 7 hari"
                    />
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Filters & Table */}
        <div className="p-6">
          {activeTab === 'Waste' ? (
            <div className="space-y-4">
              {canViewWasteFinancials ? (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200">
                    <p className="text-rose-700 font-semibold">Kejadian Waste ({wasteMonthFilter === 'all' ? 'Semua Periode' : wasteMonthFilter})</p>
                    <p className="text-xl font-extrabold text-rose-900 mt-1">{wasteSummary.periodCount} kejadian</p>
                    <p className="text-[11px] text-rose-700 mt-1">
                      Meteran {wasteGroupCountsInMonth['Bahan Cetak Meteran']} · Lembaran {wasteGroupCountsInMonth['Bahan Cetak Lembaran']} · Operasional {wasteGroupCountsInMonth['Barang Operasional']}
                    </p>
                  </div>
                  <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200">
                    <p className="text-amber-800 font-semibold">Estimasi Kerugian Bahan (Periode)</p>
                    <p className="text-xl font-extrabold text-amber-900 mt-1">{formatCurrencyIDR(wasteSummary.periodLoss)}</p>
                    <p className="text-[11px] text-amber-700 mt-1">
                      {wasteGroupFilter === 'Semua' ? 'Gabungan semua kelompok' : wasteGroupFilter}
                    </p>
                  </div>
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                    <p className="text-slate-600 font-semibold">Akumulasi Total Tercatat</p>
                    <p className="text-xl font-extrabold text-slate-900 mt-1">{formatCurrencyIDR(wasteSummary.allTimeLoss)}</p>
                    <p className="text-[11px] text-slate-500 mt-1">{wasteSummary.allTimeCount} total log (non-stok, non-kas)</p>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                  <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200">
                    <p className="text-rose-700 font-semibold">Total Kejadian ({wasteMonthFilter === 'all' ? 'Semua' : wasteMonthFilter})</p>
                    <p className="text-xl font-extrabold text-rose-900 mt-1">{wasteSummary.periodCount} kejadian</p>
                  </div>
                  <div className="p-3.5 rounded-xl bg-sky-50 border border-sky-200">
                    <p className="text-sky-800 font-semibold">Bahan Cetak Meteran</p>
                    <p className="text-xl font-extrabold text-sky-900 mt-1">{wasteGroupCountsInMonth['Bahan Cetak Meteran']} log</p>
                  </div>
                  <div className="p-3.5 rounded-xl bg-violet-50 border border-violet-200">
                    <p className="text-violet-800 font-semibold">Bahan Cetak Lembaran</p>
                    <p className="text-xl font-extrabold text-violet-900 mt-1">{wasteGroupCountsInMonth['Bahan Cetak Lembaran']} log</p>
                  </div>
                  <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200">
                    <p className="text-amber-800 font-semibold">Barang Operasional</p>
                    <p className="text-xl font-extrabold text-amber-900 mt-1">{wasteGroupCountsInMonth['Barang Operasional']} log</p>
                  </div>
                </div>
              )}

              {/* Filter Pencarian, Kelompok Waste (3 grup), dan Bulan */}
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="relative w-full lg:w-1/3">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                    <MagnifyingGlassIcon className="h-5 w-5 text-gray-400" />
                  </div>
                  <input
                    type="text"
                    placeholder="Cari bahan, kelompok, nota, alasan..."
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                    className="w-full pl-10 pr-4 py-2 border rounded-lg focus:ring-rose-500 focus:border-rose-500 text-sm"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={wasteGroupFilter}
                    onChange={e => setWasteGroupFilter(e.target.value as 'Semua' | WasteGroup)}
                    className="p-2 border rounded-lg bg-white text-sm"
                    aria-label="Filter Kelompok Waste"
                  >
                    <option value="Semua">Semua Kelompok ({wasteRecordsInMonth.length})</option>
                    {WASTE_GROUPS.map(grp => (
                      <option key={grp} value={grp}>
                        {grp} ({wasteGroupCountsInMonth[grp]})
                      </option>
                    ))}
                  </select>
                  <span className="text-xs text-gray-500 font-medium">Bulan:</span>
                  <input
                    type="month"
                    value={wasteMonthFilter === 'all' ? '' : wasteMonthFilter}
                    onChange={e => setWasteMonthFilter(e.target.value || 'all')}
                    className="p-2 border rounded-lg bg-white text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setWasteMonthFilter(wasteMonthFilter === 'all' ? currentMonthPrefix : 'all')}
                    className="px-3 py-2 rounded-lg border text-xs font-semibold text-gray-700 hover:bg-gray-50"
                  >
                    {wasteMonthFilter === 'all' ? 'Bulan Ini' : 'Semua Bulan'}
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="min-w-full bg-white text-sm">
                  <thead className="bg-gray-50">
                    <tr>
                      <th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase">Tanggal</th>
                      <th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase">Bahan / Item</th>
                      <th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase">Kelompok</th>
                      <th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase">Ukuran / Qty</th>
                      <th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase">Alasan</th>
                      {canViewWasteFinancials && (
                        <th className="py-3 px-4 text-right text-xs font-medium text-gray-500 uppercase">Est. Rugi</th>
                      )}
                      <th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase">Pencatat</th>
                      {onDeleteWasteRecord && (
                        <th className="py-3 px-4 text-center text-xs font-medium text-gray-500 uppercase">Aksi</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200">
                    {filteredWasteRecords.map(rec => {
                      const recGroup = resolveWasteRecordGroup(rec, inventoryMap, inventoryMetadata, wasteItemProfiles);
                      return (
                        <tr key={rec.id} className="hover:bg-gray-50">
                          <td className="py-3 px-4 whitespace-nowrap text-gray-700">{rec.date}</td>
                          <td className="py-3 px-4">
                            <p className="font-semibold text-gray-800">{rec.itemName}</p>
                            <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500 mt-0.5">
                              {rec.orderId && <span className="font-mono bg-gray-100 px-1.5 py-0.5 rounded">{rec.orderId}</span>}
                              {rec.notes && <span className="italic">{rec.notes}</span>}
                            </div>
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <span className={`px-2 py-0.5 inline-flex text-xs font-semibold rounded-full ${WASTE_GROUP_BADGE_CLASS[recGroup]}`}>
                              {recGroup}
                            </span>
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap text-gray-700">{rec.qtyLabel || '-'}</td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <span className="px-2 py-0.5 inline-flex text-xs font-semibold rounded-full bg-rose-100 text-rose-800">
                              {rec.reason}
                            </span>
                          </td>
                          {canViewWasteFinancials && (
                            <td className="py-3 px-4 whitespace-nowrap text-right font-semibold text-rose-700">
                              {formatCurrencyIDR(rec.estimatedLoss)}
                            </td>
                          )}
                          <td className="py-3 px-4 whitespace-nowrap text-xs text-gray-500">{rec.recordedBy || '-'}</td>
                          {onDeleteWasteRecord && (
                            <td className="py-3 px-4 whitespace-nowrap text-center">
                              <button
                                type="button"
                                onClick={() => {
                                  if (window.confirm(`Hapus catatan waste "${rec.itemName}" (${rec.date})?`)) {
                                    void onDeleteWasteRecord(rec.id);
                                  }
                                }}
                                className="p-1 text-red-600 hover:bg-red-50 rounded"
                                title="Hapus Log Waste"
                              >
                                <TrashIcon className="h-4 w-4" />
                              </button>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {filteredWasteRecords.length === 0 && (
                  <div className="text-center py-12 text-gray-500 text-sm">
                    <p>Belum ada catatan waste / reprint yang cocok pada periode ini.</p>
                    {onAddWasteRecord && (
                      <button
                        type="button"
                        onClick={() => setIsAddWasteOpen(true)}
                        className="mt-2 text-rose-600 font-semibold hover:underline"
                      >
                        + Catat Waste / Reprint Pertama
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          ) : activeTab === 'Opname' ? (
            <div className="space-y-4">
              {/* Ringkasan Opname (murni operasional, tanpa nominal Rp/HPP) */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200">
                  <p className="text-emerald-800 font-semibold">
                    Total Cek Fisik ({opnameMonthFilter === 'all' ? 'Semua Periode' : opnameMonthFilter})
                  </p>
                  <p className="text-xl font-extrabold text-emerald-900 mt-1">{opnameSummary.periodCount} catatan</p>
                  <p className="text-[11px] text-emerald-700 mt-1">
                    {opnameSummary.allTimeCount} total riwayat tersimpan di cabang ini
                  </p>
                </div>
                <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200">
                  <p className="text-rose-800 font-semibold">Terdapat Selisih Stok</p>
                  <p className="text-xl font-extrabold text-rose-900 mt-1">{opnameSummary.diffCount} catatan</p>
                  <p className="text-[11px] text-rose-700 mt-1">
                    Kurang: {opnameSummary.shortageCount} · Lebih: {opnameSummary.surplusCount}
                  </p>
                </div>
                <div className="p-3.5 rounded-xl bg-indigo-50 border border-indigo-200">
                  <p className="text-indigo-800 font-semibold">Status Penyesuaian Stok</p>
                  <p className="text-xl font-extrabold text-indigo-900 mt-1">{opnameSummary.adjustedCount} disesuaikan</p>
                  <p className="text-[11px] text-indigo-700 mt-1">
                    Catat audit saja: {Math.max(0, opnameSummary.periodCount - opnameSummary.adjustedCount)} catatan
                  </p>
                </div>
              </div>

              {/* Filter Pencarian, Kategori, Bulan & Hanya Selisih */}
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="relative w-full lg:w-1/3">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                    <MagnifyingGlassIcon className="h-5 w-5 text-gray-400" />
                  </div>
                  <input
                    type="text"
                    placeholder="Cari barang, SKU, pemeriksa, catatan..."
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                    className="w-full pl-10 pr-4 py-2 border rounded-lg focus:ring-emerald-500 focus:border-emerald-500 text-sm"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setOpnameOnlyDiff(prev => !prev)}
                    className={`px-3 py-2 rounded-lg border text-xs font-bold transition-colors ${
                      opnameOnlyDiff
                        ? 'bg-rose-600 border-rose-600 text-white'
                        : 'bg-white border-gray-300 text-gray-700 hover:bg-gray-50'
                    }`}
                  >
                    {opnameOnlyDiff ? 'Menampilkan: Hanya Selisih' : 'Hanya Selisih'}
                  </button>
                  <select
                    value={opnameCategoryFilter}
                    onChange={e => setOpnameCategoryFilter(e.target.value as 'Semua' | InventoryCategory)}
                    className="p-2 border rounded-lg bg-white text-sm"
                    aria-label="Filter Kategori Opname"
                  >
                    <option value="Semua">Semua Kategori</option>
                    <option value="Bahan Baku">Bahan Baku</option>
                    <option value="ATK">ATK</option>
                    <option value="Kebersihan">Kebersihan</option>
                    <option value="Lain-Lain">Lain-Lain</option>
                  </select>
                  <input
                    type="month"
                    value={opnameMonthFilter === 'all' ? '' : opnameMonthFilter}
                    onChange={e => setOpnameMonthFilter(e.target.value || 'all')}
                    className="p-2 border rounded-lg bg-white text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setOpnameMonthFilter(opnameMonthFilter === 'all' ? currentMonthPrefix : 'all')}
                    className="px-3 py-2 rounded-lg border text-xs font-semibold text-gray-700 hover:bg-gray-50"
                  >
                    {opnameMonthFilter === 'all' ? 'Bulan Ini' : 'Semua Bulan'}
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="min-w-full bg-white text-sm">
                  <thead className="bg-gray-50">
                    <tr>
                      <th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase">Waktu Cek</th>
                      <th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase">Barang / SKU</th>
                      <th className="py-3 px-4 text-right text-xs font-medium text-gray-500 uppercase whitespace-nowrap">Sistem → Fisik</th>
                      <th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase">Selisih</th>
                      <th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase">Kondisi &amp; Catatan</th>
                      <th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase">Status Stok</th>
                      <th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase">Pemeriksa</th>
                      {onDeleteStockOpnameRecord && (
                        <th className="py-3 px-4 text-center text-xs font-medium text-gray-500 uppercase">Aksi</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200">
                    {paginatedOpnameLogs.map(log => (
                      <tr key={log.id} className="hover:bg-gray-50">
                        <td className="py-3 px-4 whitespace-nowrap text-xs text-gray-700">
                          {formatDateTimeID(log.checkedAt)}
                        </td>
                        <td className="py-3 px-4">
                          <p className="font-semibold text-gray-800">{log.itemName}</p>
                          <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-xs text-gray-500">
                            <span>{log.sku}</span>
                            <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-semibold ${CATEGORY_BADGE_CLASS[log.category] || 'bg-slate-100 text-slate-700'}`}>
                              {log.category}
                            </span>
                          </div>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap text-right text-xs">
                          <span className="text-gray-500">{log.systemStock}</span>
                          <span className="mx-1 text-gray-400">→</span>
                          <span className="font-bold text-gray-900">{log.physicalStock}</span>
                          <span className="ml-1 text-gray-500">{log.unit}</span>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span
                            className={`px-2 py-0.5 inline-flex text-xs font-bold rounded-full ${
                              log.diff === 0
                                ? 'bg-emerald-100 text-emerald-800'
                                : log.diff < 0
                                ? 'bg-rose-100 text-rose-800'
                                : 'bg-sky-100 text-sky-800'
                            }`}
                          >
                            {formatSignedDiffLabel(log.diff, log.unit)}
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          <span className={`px-2 py-0.5 inline-flex text-[11px] font-semibold rounded-full ${CONDITION_BADGE_CLASS[log.condition] || 'bg-slate-100 text-slate-700'}`}>
                            {log.condition}
                          </span>
                          {log.notes && <p className="text-xs text-gray-500 italic mt-0.5">{log.notes}</p>}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          {log.stockAdjusted ? (
                            <span className="px-2 py-0.5 inline-flex text-[11px] font-semibold rounded-full bg-indigo-100 text-indigo-800">
                              Stok Disesuaikan
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 inline-flex text-[11px] font-semibold rounded-full bg-slate-100 text-slate-700">
                              Catat Saja
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap text-xs text-gray-600">{log.checkedBy || '-'}</td>
                        {onDeleteStockOpnameRecord && (
                          <td className="py-3 px-4 whitespace-nowrap text-center">
                            <button
                              type="button"
                              onClick={() => {
                                if (window.confirm(`Hapus riwayat opname "${log.itemName}" (${formatDateTimeID(log.checkedAt)})?`)) {
                                  void onDeleteStockOpnameRecord(log.id);
                                }
                              }}
                              className="p-1 text-red-600 hover:bg-red-50 rounded"
                              title="Hapus Riwayat Opname"
                            >
                              <TrashIcon className="h-4 w-4" />
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
                {paginatedOpnameLogs.length === 0 && (
                  <div className="text-center py-12 text-gray-500 text-sm">
                    <p>Belum ada riwayat cek fisik / stock opname yang cocok pada periode ini.</p>
                    {onRecordStockOpname && (
                      <button
                        type="button"
                        onClick={() => openOpnameModal(null, 'BelumDicek7h')}
                        className="mt-2 text-emerald-600 font-semibold hover:underline"
                      >
                        + Mulai Cek Fisik Pertama
                      </button>
                    )}
                  </div>
                )}
              </div>

              <Pagination
                totalItems={filteredOpnameLogs.length}
                itemsPerPage={ITEMS_PER_PAGE}
                currentPage={currentPage}
                onPageChange={setCurrentPage}
              />
            </div>
          ) : (
            <>
          {/* Quick Filter Chips (1 baris rapi di mobile & desktop) */}
          <div className="flex items-center gap-2 overflow-x-auto whitespace-nowrap pb-1 mb-3">
            <button
              type="button"
              onClick={() => setQuickFilter('all')}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
                quickFilter === 'all'
                  ? 'bg-pink-600 text-white border-pink-600'
                  : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'
              }`}
            >
              Semua ({quickFilterCounts.all})
            </button>
            <button
              type="button"
              onClick={() => setQuickFilter(quickFilter === 'unchecked7d' ? 'all' : 'unchecked7d')}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
                quickFilter === 'unchecked7d'
                  ? 'bg-rose-600 text-white border-rose-600'
                  : quickFilterCounts.unchecked7d > 0
                  ? 'bg-rose-50 text-rose-800 border-rose-300 hover:bg-rose-100'
                  : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'
              }`}
            >
              Belum Dicek ≥ 7 Hari ({quickFilterCounts.unchecked7d})
            </button>
            <button
              type="button"
              onClick={() => setQuickFilter(quickFilter === 'lowStock' ? 'all' : 'lowStock')}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
                quickFilter === 'lowStock'
                  ? 'bg-amber-600 text-white border-amber-600'
                  : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'
              }`}
            >
              Stok Menipis ({quickFilterCounts.lowStock})
            </button>
            <button
              type="button"
              onClick={() => setQuickFilter(quickFilter === 'needsAttention' ? 'all' : 'needsAttention')}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
                quickFilter === 'needsAttention'
                  ? 'bg-indigo-600 text-white border-indigo-600'
                  : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'
              }`}
            >
              Perlu Restock / Rusak ({quickFilterCounts.needsAttention})
            </button>
            {quickFilter === 'unchecked7d' && quickFilterCounts.unchecked7d > 0 && onRecordStockOpname && (
              <button
                type="button"
                onClick={() => openOpnameModal(null, 'BelumDicek7h')}
                className="ml-auto px-3 py-1.5 rounded-full text-xs font-bold bg-emerald-600 text-white hover:bg-emerald-700 transition-colors"
              >
                Opname Semua Belum Dicek
              </button>
            )}
          </div>

          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-4">
            <div className="relative w-full md:w-1/3">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                <MagnifyingGlassIcon className="h-5 w-5 text-gray-400" />
              </div>
              <input
                type="text"
                placeholder="Cari nama barang, SKU, atau catatan..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="w-full pl-10 pr-4 py-2 border rounded-lg focus:ring-pink-500 focus:border-pink-500 text-sm"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-gray-500 font-medium">Filter Kondisi:</span>
              <select
                value={conditionFilter}
                onChange={e => setConditionFilter(e.target.value as 'Semua' | InventoryCondition)}
                className="p-2 border rounded-lg bg-white text-sm"
              >
                <option value="Semua">Semua Kondisi</option>
                <option value="Baik">Baik</option>
                <option value="Perlu Restock">Perlu Restock</option>
                <option value="Rusak / Perlu Ganti">Rusak / Perlu Ganti</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full bg-white text-sm">
              <thead className="bg-gray-50">
                <tr>
                  <th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Nama Barang</th>
                  <th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">SKU</th>
                  <th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Kategori</th>
                  <th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Stok Fisik</th>
                  <th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Kondisi &amp; Status</th>
                  <th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Update Terakhir</th>
                  <th className="py-3 px-4 text-center text-xs font-medium text-gray-500 uppercase tracking-wider">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {paginatedInventory.map(item => {
                  const meta = inventoryMetadata[item.id];
                  const category = getItemCategory(item);
                  const condition = getItemCondition(item);
                  const stockBadge = getStockBadge(item.stock);
                  const daysSinceCheck = getDaysDiffFromNow(meta?.updatedAt);
                  const isOverdueCheck = daysSinceCheck === null || daysSinceCheck >= 7;
                  return (
                    <tr key={item.id} className="hover:bg-gray-50">
                      <td className="py-3.5 px-4">
                        <p className="font-semibold text-gray-800">{item.name}</p>
                        {meta?.notes && <p className="text-xs text-gray-500 italic mt-0.5">{meta.notes}</p>}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap text-gray-600">{item.sku}</td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span className={`px-2 py-0.5 inline-flex text-xs font-semibold rounded-full ${CATEGORY_BADGE_CLASS[category]}`}>
                          {category}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap font-bold text-gray-800">
                        {`${item.stock} ${item.unit}`}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={`px-2 py-0.5 inline-flex text-xs font-semibold rounded-full ${CONDITION_BADGE_CLASS[condition]}`}>
                            {condition}
                          </span>
                          {item.stock <= notificationSettings.lowStockThreshold && (
                            <span className={`px-2 py-0.5 inline-flex text-xs font-semibold rounded-full ${stockBadge.color}`}>
                              {stockBadge.text}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap text-xs text-gray-500">
                        {meta?.updatedAt ? (
                          <div>
                            <p className="font-medium text-gray-700">{formatDateTimeID(meta.updatedAt)}</p>
                            <div className="flex items-center gap-1.5 mt-0.5">
                              {meta.updatedBy && <span className="text-[11px] text-gray-400">oleh {meta.updatedBy}</span>}
                              {isOverdueCheck && (
                                <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 text-[10px] font-bold">
                                  {daysSinceCheck}h lalu
                                </span>
                              )}
                            </div>
                          </div>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-semibold">
                            Belum pernah dicek
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap text-center">
                        <div className="inline-flex items-center space-x-1.5">
                          {onRecordStockOpname && (
                            <button
                              type="button"
                              onClick={() => openOpnameModal(item)}
                              className="inline-flex items-center px-2.5 py-1 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 rounded text-xs font-semibold"
                              title="Cek Fisik / Opname Cepat"
                            >
                              Cek Fisik
                            </button>
                          )}
                          <button
                            onClick={() => setEditingItem(item)}
                            className="inline-flex items-center px-2.5 py-1 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 rounded text-xs font-semibold"
                            title="Update Stok Fisik, Kategori & Kondisi"
                          >
                            <PencilIcon className="h-3.5 w-3.5 mr-1" /> Update
                          </button>
                          <button
                            onClick={() => setUseStockItem(item)}
                            className="px-2.5 py-1 bg-pink-50 text-pink-700 hover:bg-pink-100 rounded text-xs font-semibold"
                            title="Catat Pemakaian Stok"
                          >
                            Pakai
                          </button>
                          <button
                            onClick={() => setHistoryItem(item)}
                            className="p-1 text-blue-600 hover:bg-blue-50 rounded"
                            title="Lihat Riwayat"
                          >
                            <EyeIcon className="h-4 w-4" />
                          </button>
                          <button
                            onClick={() => {
                              if (window.confirm(`Hapus barang "${item.name}" dari Inventori?`)) {
                                onDeleteInventoryItem(item.id);
                              }
                            }}
                            className="p-1 text-red-600 hover:bg-red-50 rounded"
                            title="Hapus Barang"
                          >
                            <TrashIcon className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {paginatedInventory.length === 0 && (
              <div className="text-center py-14 text-gray-500">
                <p>
                  {quickFilter !== 'all'
                    ? 'Tidak ada barang yang cocok dengan filter cepat saat ini.'
                    : (
                      <>
                        Belum ada data barang pada tab <b>{activeTab}</b>
                        {conditionFilter !== 'Semua' ? ` dengan kondisi "${conditionFilter}"` : ''}.
                      </>
                    )}
                </p>
                {quickFilter !== 'all' ? (
                  <button
                    type="button"
                    onClick={() => setQuickFilter('all')}
                    className="mt-3 text-pink-600 font-semibold text-sm hover:underline"
                  >
                    Tampilkan Semua Barang
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setIsAddOpen(true)}
                    className="mt-3 text-pink-600 font-semibold text-sm hover:underline"
                  >
                    + Tambah barang di tab {activeTab === 'Semua' ? 'Bahan Baku' : activeTab}
                  </button>
                )}
              </div>
            )}
          </div>

          <Pagination
            totalItems={filteredInventory.length}
            itemsPerPage={ITEMS_PER_PAGE}
            currentPage={currentPage}
            onPageChange={setCurrentPage}
          />
            </>
          )}
        </div>
      </div>

      {opnameModalState.open && onRecordStockOpname && (
        <StockOpnameModal
          inventory={inventory}
          inventoryMetadata={inventoryMetadata}
          initialItem={opnameModalState.item}
          initialScope={opnameModalState.scope}
          currentUserName={currentUserName}
          onClose={() => setOpnameModalState({ open: false, item: null, scope: 'Bahan Baku' })}
          onSubmit={onRecordStockOpname}
        />
      )}
      {isAddWasteOpen && onAddWasteRecord && (
        <WasteFormModal
          inventory={inventory}
          inventoryMetadata={inventoryMetadata}
          purchases={purchases}
          wasteItemProfiles={wasteItemProfiles}
          productCostGroups={productCostGroups}
          canViewFinancials={canViewWasteFinancials}
          currentUserName={currentUserName}
          onClose={() => setIsAddWasteOpen(false)}
          onSave={onAddWasteRecord}
          onSaveWasteItemProfile={onSaveWasteItemProfile}
        />
      )}
      {isWasteProfilesOpen && canViewWasteFinancials && onSaveWasteItemProfile && (
        <WastePricingProfilesModal
          inventory={inventory}
          inventoryMetadata={inventoryMetadata}
          purchases={purchases}
          wasteItemProfiles={wasteItemProfiles}
          productCostGroups={productCostGroups}
          onSaveProfile={onSaveWasteItemProfile}
          onDeleteProfile={onDeleteWasteItemProfile}
          onClose={() => setIsWasteProfilesOpen(false)}
        />
      )}
      {historyItem && (
        <StockHistoryModal
          item={historyItem}
          purchases={purchases}
          onClose={() => setHistoryItem(null)}
        />
      )}
      {useStockItem && (
        <UseStockModal
          item={useStockItem}
          onClose={() => setUseStockItem(null)}
          onConfirm={(amount, usageDate) => handleConfirmUseStock(useStockItem, amount, usageDate)}
        />
      )}
      {(isAddOpen || editingItem) && (
        <InventoryFormModal
          item={editingItem}
          meta={editingItem ? inventoryMetadata[editingItem.id] : undefined}
          defaultCategory={activeTab === 'Semua' || activeTab === 'Waste' || activeTab === 'Opname' ? 'Bahan Baku' : activeTab}
          onClose={() => {
            setIsAddOpen(false);
            setEditingItem(null);
          }}
          onSave={async (data, meta) => {
            if ('id' in data) {
              await onUpdateInventoryItem(data, meta);
            } else {
              await onAddInventoryItem(data, meta);
            }
          }}
        />
      )}
    </div>
  );
};

export default Inventory;
