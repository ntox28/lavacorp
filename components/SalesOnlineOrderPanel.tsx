import React, { useMemo, useState } from 'react';
import {
  CheckCircleIcon,
  ClipboardIcon,
  ExclamationTriangleIcon,
  ShoppingCartIcon,
} from './Icons';
import type { CustomerData, OrderItemData, ProductData } from '../types';
import {
  formatIdr,
} from '../src/utils/priceAssistantCalc';
import {
  normalizeIndonesianPhone,
  sanitizeSafeExternalUrl,
  suggestOnlineOrderCustomersByName,
  suggestOnlineOrderCustomersByPhone,
  type OnlineOrderCustomerMatch,
  type ParsedOnlineOrderDraft,
} from '../src/utils/onlineOrderParser';

const SAMPLE_ONLINE_ORDER_TEMPLATE = `[ONLINE ORDER - NALA MEDIA]
Ref: #ONL-20261214-001
Nama: Budi Santoso
WA: 081234567890
Pengambilan: Ambil di Workshop
Link Desain: https://drive.google.com/file/d/contoh/view

[ITEM]
1. Spanduk Promo Toko
Deskripsi: #ONL-20261214-001 - Spanduk Promo Toko
Ukuran: 200 x 100 cm
Jumlah: 2 pcs
Bahan/Finishing: Flexi 280 / Mata Ayam
Catatan: Warna merah dominan, lubang 4 sudut

Catatan Umum: Butuh selesai besok sore`;

interface SalesOnlineOrderPanelProps {
  rawText: string;
  onRawTextChange: (next: string) => void;
  onParseAndApply: (textOverride?: string) => void;
  onResetOnlineOrder: () => void;
  draft: ParsedOnlineOrderDraft;
  onDraftFieldChange: <K extends keyof ParsedOnlineOrderDraft>(
    field: K,
    value: ParsedOnlineOrderDraft[K]
  ) => void;
  customerMatch: OnlineOrderCustomerMatch;
  customers: CustomerData[];
  selectedCustomerName: string;
  onSelectCustomerName: (name: string) => void;
  selectedNewCustomerLevel: CustomerData['level'];
  onChangeNewCustomerLevel: (level: CustomerData['level']) => void;
  onQuickSaveCustomer?: (customer: Omit<CustomerData, 'id' | 'joinDate'>) => Promise<void> | void;
  orderItems: OrderItemData[];
  products: ProductData[];
  totalPrice: number;
  hasParsedOnce: boolean;
  onProceedToOrder: () => void;
  submitLabel?: string;
  submitHelperText?: string;
  isSubmitting?: boolean;
  hidePasteBoxByDefault?: boolean;
}

const CUSTOMER_LEVEL_OPTIONS: CustomerData['level'][] = [
  'End Customer',
  'Retail',
  'Grosir',
  'Reseller',
  'Corporate',
];

export const SalesOnlineOrderPanel: React.FC<SalesOnlineOrderPanelProps> = ({
  rawText,
  onRawTextChange,
  onParseAndApply,
  onResetOnlineOrder,
  draft,
  onDraftFieldChange,
  customerMatch,
  customers,
  selectedCustomerName,
  onSelectCustomerName,
  selectedNewCustomerLevel,
  onChangeNewCustomerLevel,
  onQuickSaveCustomer,
  orderItems,
  products,
  totalPrice,
  hasParsedOnce,
  onProceedToOrder,
  submitLabel,
  submitHelperText,
  isSubmitting = false,
  hidePasteBoxByDefault = false,
}) => {
  const [isSavingCustomer, setIsSavingCustomer] = useState(false);
  const [customerSaveNote, setCustomerSaveNote] = useState<string>('');
  const [customerActionNote, setCustomerActionNote] = useState<string>('');
  const [manualCustomerSearch, setManualCustomerSearch] = useState('');
  const [showPasteBox, setShowPasteBox] = useState(!hidePasteBoxByDefault);
  const [activeQuickSuggestField, setActiveQuickSuggestField] = useState<'name' | 'whatsapp' | null>(
    null
  );

  const safeDesignUrl = useMemo(
    () => sanitizeSafeExternalUrl(draft.designLink),
    [draft.designLink]
  );

  const validItemsCount = useMemo(
    () => orderItems.filter((it) => Boolean(it.productId)).length,
    [orderItems]
  );
  const missingProductCount = useMemo(
    () => orderItems.filter((it) => !it.productId).length,
    [orderItems]
  );

  const canonicalDraftWa = useMemo(
    () => normalizeIndonesianPhone(draft.whatsapp),
    [draft.whatsapp]
  );
  const hasValidDraftWa = canonicalDraftWa.length >= 8;

  const filteredQuickCustomers = useMemo(() => {
    const q = manualCustomerSearch.trim().toLowerCase();
    const qPhone = normalizeIndonesianPhone(manualCustomerSearch);
    if (!q) return [];
    return customers
      .filter((c) => {
        const nameMatch = c.name.toLowerCase().includes(q);
        const rawPhoneMatch = (c.contact || '').toLowerCase().includes(q);
        const canonicalPhoneMatch =
          qPhone.length >= 4 && normalizeIndonesianPhone(c.contact).includes(qPhone);
        return nameMatch || rawPhoneMatch || canonicalPhoneMatch;
      })
      .slice(0, 8);
  }, [customers, manualCustomerSearch]);

  const matchedMasterRecord = customerMatch.matchedCustomer;
  const isCustomerMatched = Boolean(matchedMasterRecord);

  const nameSuggestions = useMemo(() => {
    if (isCustomerMatched || activeQuickSuggestField !== 'name') return [];
    return suggestOnlineOrderCustomersByName(draft.customerName, draft.whatsapp, customers, 7);
  }, [isCustomerMatched, activeQuickSuggestField, draft.customerName, draft.whatsapp, customers]);

  const phoneSuggestions = useMemo(() => {
    if (isCustomerMatched || activeQuickSuggestField !== 'whatsapp') return [];
    return suggestOnlineOrderCustomersByPhone(draft.whatsapp, draft.customerName, customers, 7);
  }, [isCustomerMatched, activeQuickSuggestField, draft.whatsapp, draft.customerName, customers]);

  const handleSelectSuggestedCustomer = (c: CustomerData) => {
    const masterWaValid = normalizeIndonesianPhone(c.contact).length >= 8;
    onSelectCustomerName(c.name);
    setActiveQuickSuggestField(null);
    setManualCustomerSearch('');
    setCustomerSaveNote('');
    setCustomerActionNote(
      masterWaValid
        ? ''
        : `"${c.name}" belum memiliki No. WA valid di Master Data. Lengkapi kontak di Master Data atau tambah pelanggan baru.`
    );
  };

  const hasAnyDataToClear = Boolean(
    rawText.trim() ||
      draft.refCode.trim() ||
      draft.customerName.trim() ||
      draft.whatsapp.trim() ||
      draft.pickupMethod.trim() ||
      draft.designLink.trim() ||
      draft.generalNote.trim() ||
      selectedCustomerName ||
      hasParsedOnce ||
      manualCustomerSearch.trim() ||
      orderItems.length > 1 ||
      orderItems.some((it) => Boolean(it.productId || it.description.trim()))
  );

  const handleClearForm = () => {
    setActiveQuickSuggestField(null);
    setManualCustomerSearch('');
    setCustomerSaveNote('');
    setCustomerActionNote('');
    onResetOnlineOrder();
  };

  const handleQuickAddCustomer = async () => {
    if (!onQuickSaveCustomer) return;
    const cleanName = draft.customerName.trim();
    const cleanWa = normalizeIndonesianPhone(draft.whatsapp);
    if (!cleanName || cleanWa.length < 8) {
      setCustomerActionNote('Isi Nama Pelanggan dan No. WA valid (08...) sebelum menambah pelanggan.');
      return;
    }
    setIsSavingCustomer(true);
    setCustomerSaveNote('');
    setCustomerActionNote('');
    try {
      await onQuickSaveCustomer({
        name: cleanName,
        contact: cleanWa,
        email: '-',
        address: draft.pickupMethod.trim() || '-',
        level: selectedNewCustomerLevel,
      });
      onDraftFieldChange('customerName', cleanName);
      onDraftFieldChange('whatsapp', cleanWa);
      onSelectCustomerName(cleanName);
      setCustomerSaveNote(`"${cleanName}" (${cleanWa}) berhasil ditambahkan ke Master Pelanggan.`);
    } finally {
      setIsSavingCustomer(false);
    }
  };

  const canProceed = validItemsCount > 0 && isCustomerMatched;

  return (
    <div className="flex flex-col space-y-4 text-sm">
      {/* Header */}
      <div className="border-b pb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="p-1.5 rounded-lg bg-teal-100 text-teal-700">
            <ClipboardIcon className="h-5 w-5" />
          </span>
          <div>
            <h3 className="text-base font-bold text-gray-900">Konversi Online Order</h3>
            <p className="text-xs text-gray-500">
              Tempel teks ringkasan WA format baku lalu teruskan ke Buat Order.
            </p>
          </div>
        </div>
        <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-teal-50 text-teal-700 border border-teal-200">
          Enterprise
        </span>
      </div>

      {/* Paste Box */}
      {hidePasteBoxByDefault && !showPasteBox ? (
        <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-teal-50/60 border border-teal-200/80 text-xs">
          <span className="text-teal-900 font-medium">
            Data ringkasan pesanan Online Store sudah terisi otomatis.
          </span>
          <button
            type="button"
            onClick={() => setShowPasteBox(true)}
            className="text-[11px] font-bold text-teal-700 hover:underline whitespace-nowrap"
          >
            Lihat / Ubah Teks Mentah
          </button>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="online-order-paste" className="text-xs font-bold text-gray-800">
              Tempel Teks Ringkasan Pesanan Online
            </label>
            <div className="flex items-center gap-2">
              {hidePasteBoxByDefault && (
                <button
                  type="button"
                  onClick={() => setShowPasteBox(false)}
                  className="text-[11px] font-semibold text-gray-500 hover:underline"
                >
                  Sembunyikan
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setCustomerActionNote('');
                  onRawTextChange(SAMPLE_ONLINE_ORDER_TEMPLATE);
                  onParseAndApply(SAMPLE_ONLINE_ORDER_TEMPLATE);
                }}
                className="text-[11px] font-semibold text-teal-700 hover:underline"
              >
                Isi Contoh
              </button>
            </div>
          </div>
          <textarea
            id="online-order-paste"
            rows={6}
            value={rawText}
            onChange={(e) => onRawTextChange(e.target.value)}
            onPaste={(e) => {
              const pasted = e.clipboardData?.getData('text');
              if (pasted && pasted.trim()) {
                setCustomerActionNote('');
                window.setTimeout(() => onParseAndApply(pasted), 0);
              }
            }}
            placeholder={`Tempel format baku di sini...\n[ONLINE ORDER - NALA MEDIA]\nRef: #ONL-...\nNama: ...\nWA: ...\n[ITEM]\n1. ...`}
            className="w-full p-2.5 border border-teal-200 rounded-lg text-xs font-mono bg-teal-50/30 focus:bg-white focus:ring-2 focus:ring-teal-500 focus:border-teal-500"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] text-gray-500">
              Otomatis membaca saat ditempel, atau klik tombol konversi.
            </p>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleClearForm}
                disabled={!hasAnyDataToClear}
                className="px-2.5 py-1.5 rounded-lg border border-gray-300 bg-white text-gray-700 text-xs font-semibold hover:bg-red-50 hover:text-red-700 hover:border-red-200 disabled:opacity-45 disabled:hover:bg-white disabled:hover:text-gray-700 disabled:hover:border-gray-300 whitespace-nowrap transition-colors"
              >
                Bersihkan Form
              </button>
              <button
                type="button"
                onClick={() => {
                  setCustomerActionNote('');
                  onParseAndApply();
                }}
                disabled={!rawText.trim()}
                className="px-3 py-1.5 rounded-lg bg-teal-600 text-white text-xs font-bold hover:bg-teal-700 disabled:bg-gray-300 whitespace-nowrap"
              >
                Konversi ke Simulasi
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quick-Correction Metadata */}
      <div className="p-3 rounded-xl bg-gray-50 border border-gray-200 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-bold text-gray-800">Data Pelanggan &amp; Referensi (Koreksi Cepat)</p>
          {draft.refCode && (
            <span className="font-mono text-[11px] font-semibold px-2 py-0.5 rounded bg-white border border-gray-200 text-gray-700">
              {draft.refCode}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <div className="relative">
            <label className="block text-[11px] font-semibold text-gray-600">Nama Pelanggan</label>
            <input
              type="text"
              autoComplete="off"
              value={draft.customerName}
              onFocus={() => setActiveQuickSuggestField('name')}
              onBlur={() =>
                setActiveQuickSuggestField((curr) => (curr === 'name' ? null : curr))
              }
              onKeyDown={(e) => {
                if (e.key === 'Escape') setActiveQuickSuggestField(null);
              }}
              onChange={(e) => {
                setActiveQuickSuggestField('name');
                onDraftFieldChange('customerName', e.target.value);
              }}
              placeholder="Nama / panggilan dari WA"
              className="mt-0.5 w-full px-2.5 py-1.5 text-xs bg-white border border-gray-300 rounded-md focus:ring-1 focus:ring-teal-500 focus:border-teal-500"
            />
            {nameSuggestions.length > 0 && (
              <ul className="absolute z-30 mt-1 w-full bg-white border border-teal-200 rounded-md shadow-lg max-h-44 overflow-y-auto">
                <li className="px-2.5 py-1 text-[10px] font-semibold text-teal-700 bg-teal-50/80 border-b border-teal-100">
                  Cocokkan dengan Master Pelanggan:
                </li>
                {nameSuggestions.map(({ customer: c, hasValidPhone }) => (
                  <li
                    key={c.id}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handleSelectSuggestedCustomer(c);
                    }}
                    className="px-2.5 py-1.5 text-xs cursor-pointer hover:bg-teal-50 border-b border-gray-100 last:border-b-0"
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="font-semibold text-gray-800 truncate">{c.name}</span>
                      <span className="text-[10px] text-gray-500 shrink-0">{c.level}</span>
                    </div>
                    <div className="flex items-center justify-between gap-1.5 text-[11px]">
                      <span className="font-mono text-gray-600 truncate">{c.contact || '-'}</span>
                      {!hasValidPhone && (
                        <span className="text-[10px] font-semibold text-red-600 shrink-0">
                          WA belum valid
                        </span>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="relative">
            <label className="block text-[11px] font-semibold text-gray-600">Nomor WA / HP</label>
            <input
              type="text"
              autoComplete="off"
              value={draft.whatsapp}
              onFocus={() => setActiveQuickSuggestField('whatsapp')}
              onBlur={() =>
                setActiveQuickSuggestField((curr) => (curr === 'whatsapp' ? null : curr))
              }
              onKeyDown={(e) => {
                if (e.key === 'Escape') setActiveQuickSuggestField(null);
              }}
              onChange={(e) => {
                setActiveQuickSuggestField('whatsapp');
                onDraftFieldChange('whatsapp', e.target.value);
              }}
              placeholder="08..."
              className="mt-0.5 w-full px-2.5 py-1.5 text-xs bg-white border border-gray-300 rounded-md focus:ring-1 focus:ring-teal-500 focus:border-teal-500"
            />
            {phoneSuggestions.length > 0 && (
              <ul className="absolute z-30 mt-1 w-full bg-white border border-teal-200 rounded-md shadow-lg max-h-44 overflow-y-auto">
                <li className="px-2.5 py-1 text-[10px] font-semibold text-teal-700 bg-teal-50/80 border-b border-teal-100">
                  Pelanggan dengan No. WA mirip:
                </li>
                {phoneSuggestions.map(({ customer: c }) => (
                  <li
                    key={c.id}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handleSelectSuggestedCustomer(c);
                    }}
                    className="px-2.5 py-1.5 text-xs cursor-pointer hover:bg-teal-50 border-b border-gray-100 last:border-b-0"
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="font-semibold text-gray-800 truncate">{c.name}</span>
                      <span className="text-[10px] text-gray-500 shrink-0">{c.level}</span>
                    </div>
                    <p className="font-mono text-[11px] text-teal-700 truncate">
                      {c.contact || '-'}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-gray-600">Pengambilan / Kirim</label>
            <input
              type="text"
              value={draft.pickupMethod}
              onChange={(e) => onDraftFieldChange('pickupMethod', e.target.value)}
              placeholder="Ambil di Workshop / Kirim Kurir"
              className="mt-0.5 w-full px-2.5 py-1.5 text-xs bg-white border border-gray-300 rounded-md"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-gray-600">Kode Ref</label>
            <input
              type="text"
              value={draft.refCode}
              onChange={(e) => onDraftFieldChange('refCode', e.target.value)}
              placeholder="#ONL-..."
              className="mt-0.5 w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-gray-300 rounded-md"
            />
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between gap-2">
            <label className="block text-[11px] font-semibold text-gray-600">Link Desain (Google Drive)</label>
            {safeDesignUrl && (
              <a
                href={safeDesignUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[11px] font-semibold text-teal-700 hover:underline"
              >
                Buka Link Desain ↗
              </a>
            )}
          </div>
          <input
            type="text"
            value={draft.designLink}
            onChange={(e) => onDraftFieldChange('designLink', e.target.value)}
            placeholder="https://drive.google.com/..."
            className="mt-0.5 w-full px-2.5 py-1.5 text-xs bg-white border border-gray-300 rounded-md"
          />
          {draft.designLink.trim() && !safeDesignUrl && (
            <p className="text-[11px] text-amber-700 mt-0.5">
              Format URL belum valid (hanya tautan http/https yang dapat dibuka).
            </p>
          )}
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-gray-600">Catatan Umum</label>
          <input
            type="text"
            value={draft.generalNote}
            onChange={(e) => onDraftFieldChange('generalNote', e.target.value)}
            placeholder="Catatan umum dari pelanggan"
            className="mt-0.5 w-full px-2.5 py-1.5 text-xs bg-white border border-gray-300 rounded-md"
          />
        </div>
      </div>

      {/* Customer Master Matching Status */}
      <div
        className={`p-3 rounded-xl border space-y-2 ${
          matchedMasterRecord
            ? 'bg-emerald-50/70 border-emerald-200'
            : 'bg-red-50 border-red-300'
        }`}
      >
        {matchedMasterRecord ? (
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2 min-w-0">
              <CheckCircleIcon className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="text-xs font-bold text-emerald-900 truncate">
                  Pelanggan Terdaftar: {matchedMasterRecord.name}
                </p>
                <p className="text-[11px] text-emerald-800">
                  Level: <strong>{matchedMasterRecord.level}</strong> · Kontak:{' '}
                  {matchedMasterRecord.contact || '-'} (Nama &amp; WA Cocok)
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setCustomerActionNote('');
                onSelectCustomerName('');
              }}
              className="text-[11px] font-semibold text-emerald-700 hover:underline shrink-0"
            >
              Ganti
            </button>
          </div>
        ) : (
          <div className="space-y-2">
            <div className="flex items-start gap-2">
              <ExclamationTriangleIcon className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="text-xs font-bold text-red-900">
                  Data Pelanggan Belum Cocok atau Belum Terdaftar
                </p>
                <p className="text-[11px] text-red-800">
                  Nama &amp; No. WA/HP harus cocok dengan Master Pelanggan. Gunakan{' '}
                  <strong>Cari Pelanggan</strong> atau <strong>Tambah Pelanggan</strong> di bawah.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-semibold text-red-950">
                  Level Harga Simulasi
                </label>
                <select
                  value={selectedNewCustomerLevel}
                  onChange={(e) =>
                    onChangeNewCustomerLevel(e.target.value as CustomerData['level'])
                  }
                  className="mt-0.5 w-full px-2 py-1.5 text-xs bg-white border border-red-300 rounded-md"
                >
                  {CUSTOMER_LEVEL_OPTIONS.map((lvl) => (
                    <option key={lvl} value={lvl}>
                      {lvl}
                    </option>
                  ))}
                </select>
              </div>
              {onQuickSaveCustomer && (
                <div className="flex items-end">
                  <button
                    type="button"
                    disabled={isSavingCustomer || !draft.customerName.trim() || !hasValidDraftWa}
                    onClick={() => void handleQuickAddCustomer()}
                    className="w-full px-2.5 py-1.5 rounded-md bg-red-600 text-white text-xs font-bold hover:bg-red-700 disabled:bg-red-300"
                  >
                    {isSavingCustomer ? 'Menyimpan...' : '+ Tambah Pelanggan'}
                  </button>
                </div>
              )}
            </div>

            {onQuickSaveCustomer && Boolean(draft.customerName.trim()) && !hasValidDraftWa && (
              <p className="text-[11px] text-red-700">
                Lengkapi No. WA/HP valid (format 08...) di atas untuk mengaktifkan Tambah Pelanggan.
              </p>
            )}

            <div className="relative">
              <input
                type="text"
                value={manualCustomerSearch}
                onChange={(e) => setManualCustomerSearch(e.target.value)}
                placeholder="Cari Pelanggan terdaftar (nama / No. WA)..."
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-red-200 rounded-md focus:ring-1 focus:ring-red-400 focus:border-red-400"
              />
              {filteredQuickCustomers.length > 0 && (
                <ul className="absolute z-20 mt-1 w-full bg-white border border-gray-300 rounded-md shadow-lg max-h-40 overflow-y-auto">
                  {filteredQuickCustomers.map((c) => (
                    <li
                      key={c.id}
                      onMouseDown={() => {
                        const masterWaValid = normalizeIndonesianPhone(c.contact).length >= 8;
                        onSelectCustomerName(c.name);
                        setManualCustomerSearch('');
                        setCustomerSaveNote('');
                        setCustomerActionNote(
                          masterWaValid
                            ? ''
                            : `"${c.name}" belum memiliki No. WA valid di Master Data. Lengkapi kontak di Master Data atau tambah pelanggan baru.`
                        );
                      }}
                      className="px-2.5 py-1.5 text-xs cursor-pointer hover:bg-teal-50 flex items-center justify-between gap-2"
                    >
                      <span className="font-semibold text-gray-800 truncate">{c.name}</span>
                      <span className="text-[11px] text-gray-500 shrink-0">
                        {c.level} · {c.contact || '-'}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
        {customerActionNote && (
          <p className="text-[11px] font-semibold text-red-700">{customerActionNote}</p>
        )}
        {customerSaveNote && (
          <p className="text-[11px] font-semibold text-emerald-700">{customerSaveNote}</p>
        )}
      </div>

      {/* Conversion Summary & Proceed to Order */}
      <div className="p-3.5 rounded-xl bg-pink-50 border border-pink-200 space-y-2.5">
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold text-pink-900">
            Item Siap Transfer ({validItemsCount} / {orderItems.length})
          </span>
          <span className="font-bold text-pink-700 tabular-nums text-sm">
            {formatIdr(totalPrice)}
          </span>
        </div>

        {draft.estimatedTotal !== null && draft.estimatedTotal > 0 && (
          <p className="text-[11px] text-pink-900/90 tabular-nums">
            Estimasi di Teks Online Order: <strong>{formatIdr(draft.estimatedTotal)}</strong>
            {totalPrice > 0 && totalPrice !== draft.estimatedTotal
              ? ` (Selisih ${formatIdr(totalPrice - draft.estimatedTotal)} dibanding tarif POS)`
              : ''}
          </p>
        )}

        {hasParsedOnce && missingProductCount > 0 && (
          <p className="text-[11px] font-semibold text-amber-800 bg-amber-100/80 border border-amber-200 rounded-md px-2.5 py-1.5">
            {missingProductCount} item belum cocok otomatis dengan Master Bahan. Pilih bahan di formulir
            sebelah kiri sebelum menekan Lanjut ke Order.
          </p>
        )}

        {orderItems.length > 0 && (
          <div className="space-y-1 max-h-28 overflow-y-auto pr-1">
            {orderItems.map((it, idx) => {
              const prod = products.find((p) => p.id === it.productId);
              return (
                <div
                  key={it.id}
                  className="text-[11px] flex items-center justify-between gap-2 bg-white/80 rounded px-2 py-1 border border-pink-100"
                >
                  <span className="truncate text-gray-700">
                    #{idx + 1} {prod ? prod.name : '⚠ Pilih Bahan'} · {it.qty} pcs
                    {it.length && it.width ? ` (${it.length}×${it.width}m)` : ''}
                  </span>
                  <span className="text-gray-500 shrink-0 truncate max-w-[110px]">
                    {it.finishing}
                  </span>
                </div>
              );
            })}
          </div>
        )}

        <p className="text-[11px] text-pink-900/85">
          {submitHelperText ? (
            submitHelperText
          ) : (
            <>
              Mentransfer draf ke tab <strong>Buat Order</strong> untuk ditinjau (nota tidak
              disimpan otomatis sebelum Anda klik <strong>Simpan Order</strong>).
            </>
          )}
        </p>

        <button
          type="button"
          disabled={!canProceed || isSubmitting}
          onClick={onProceedToOrder}
          className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg text-xs font-bold text-white bg-pink-600 hover:bg-pink-700 disabled:bg-gray-300 disabled:cursor-not-allowed transition-colors"
        >
          <ShoppingCartIcon className="h-4 w-4" />
          <span>
            {isSubmitting
              ? 'Menyimpan ke POS...'
              : submitLabel || `Lanjut ke Order (${formatIdr(totalPrice)})`}
          </span>
        </button>
        {!isCustomerMatched && (
          <p className="text-[11px] font-semibold text-red-700 text-center">
            Tombol nonaktif hingga Nama &amp; No. WA cocok dengan pelanggan terdaftar.
          </p>
        )}
      </div>
    </div>
  );
};

export default SalesOnlineOrderPanel;
