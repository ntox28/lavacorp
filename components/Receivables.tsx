
import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { type ReceivableItem, type BulkReceivableAllocation, type ProductionStatusDisplay, type PaymentStatus, type SavedOrder, type KanbanData, type ProductData, type FinishingData, type OrderItemData, type Payment, type CustomerData, type CategoryData, type ExpenseItem, type ExpenseMetadata, type SupplierBill, type BankInstallment, type PrivateExpenseItem, type PaymentMethod, type NotificationSettings, type NotificationItem, type LegacyReceivable, type CashDrawerState, type CashDrawerLog, type CashTransferRecord, type AccountBalanceMeta, type StoreInfo, type PlatformBranding, type UserLevel, type OwnerMonthlyClosing } from '../types';
import { CurrencyDollarIcon, CreditCardIcon, ChartBarIcon, EllipsisVerticalIcon, FilterIcon, MagnifyingGlassIcon, ReceiptTaxIcon, PencilIcon, CheckIcon, BellIcon, ExclamationTriangleIcon, ClipboardIcon, CalendarDaysIcon, ArrowUpTrayIcon, ArrowDownTrayIcon, PrinterIcon, TrashIcon, QrCodeIcon, PlusCircleIcon } from './Icons';
import { OWNER_HOLD_ACCOUNT_ID, OWNER_HOLD_ACCOUNT_NAME, formatInsufficientCashMessage, checkBackdateAgainstOpening, type StoreCashSnapshot } from './cashFlowUtils';
import { validateReceivablePaymentsBalanceImpact, validateSetorLogEditBalanceImpact } from './financialPeriodGuard';
import Pagination from './Pagination';
import { type HistorySearchSummary } from '../src/utils/supabaseRangeQuery';
import {
  calculateCanonicalOrderItemPrice,
  calculateOrderTotalFromItems,
  hasOrderItemSnapshot,
  resolveLockedOrderItemTotals,
  stampOrderItemsWithSnapshots,
} from './reportUtils';
import { escapeHtml, resolveReceiptFooter, resolveStoreBranding } from './storeBrandingUtils';
import {
  buildEscPosReceiptText,
  downloadHtmlAsPdf,
  generateQrDataUrl,
  isAndroidDevice,
  printHtmlViaIframe,
  printViaRawBT,
} from '../src/utils/pdfAndThermalPrint';
import TenantOrderMidtransPanel from './TenantOrderMidtransPanel';
import type { TenantOrderMidtransAvailabilityResponse } from '../shared/tenantAiTypes';

const ITEMS_PER_PAGE = 20;

type DisplayReceivable = ReceivableItem & { isUnprocessed?: boolean; isLegacy?: boolean; legacyData?: LegacyReceivable };

type ReceivableQuickFilter = 'all' | 'overdue' | 'due_today' | 'due_soon' | 'ready_pickup' | 'ready_unpaid';

// --- START: Reusable Components ---

const getLocalDateString = (date: Date = new Date()): string => {
  return date.toISOString().substring(0, 10);
};

const parseYmdToUtcDay = (ymd?: string): number | null => {
  if (!ymd) return null;
  const clean = ymd.slice(0, 10);
  const parts = clean.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return null;
  return Date.UTC(parts[0], parts[1] - 1, parts[2]);
};

const getDiffDaysFromToday = (targetYmd: string | undefined, todayYmd: string): number | null => {
  const targetMs = parseYmdToUtcDay(targetYmd);
  const todayMs = parseYmdToUtcDay(todayYmd);
  if (targetMs === null || todayMs === null) return null;
  return Math.round((targetMs - todayMs) / 86400000);
};

const getReceivableRemaining = (item: Pick<ReceivableItem, 'amount' | 'discount' | 'payments'>): number => {
  const paid = item.payments?.reduce((sum, p) => sum + p.amount, 0) || 0;
  return Math.max(0, item.amount - (item.discount || 0) - paid);
};

const formatCurrency = (value: number) => new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(value);
const formatDate = (dateString: string) => new Date(dateString).toLocaleDateString('id-ID', { day: '2-digit', month: '2-digit', year: 'numeric' });
const formatDateTime = (isoString: string) => {
  if (!isoString) return '-';
  const d = new Date(isoString);
  if (isNaN(d.getTime())) return isoString;
  return d.toLocaleString('id-ID', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};

interface StatCardProps {
  icon: React.ReactElement<{ className?: string }>;
  title: string;
  value: string;
  onClick?: () => void;
  gradient: string;
  tooltip?: string;
}

const StatCard: React.FC<StatCardProps> = ({ icon, title, value, onClick, gradient, tooltip }) => (
  <div 
    className={`min-w-0 p-2.5 md:p-6 rounded-xl shadow-md md:shadow-lg text-white ${gradient} ${onClick ? 'transition-all duration-300 cursor-pointer hover:shadow-xl hover:-translate-y-1' : ''}`}
    onClick={onClick}
    title={tooltip}
  >
    {/* Mobile (< md): judul+ikon sejajar atas, nominal lebar penuh 1 baris agar tidak patah */}
    <div className="md:hidden">
      <div className="flex items-center justify-between gap-1.5">
        <p className="text-[11px] font-medium text-white/90 leading-tight truncate">{title}</p>
        <div className="p-1 rounded-full bg-black/20 flex-shrink-0">
          {React.cloneElement(icon, { className: "h-3.5 w-3.5 text-white" })}
        </div>
      </div>
      <p className="text-[15px] sm:text-base font-bold text-white mt-1.5 whitespace-nowrap tabular-nums tracking-tight truncate leading-tight">
        {value}
      </p>
    </div>

    {/* Desktop (md: ke atas — 100% utuh seperti semula) */}
    <div className="hidden md:flex justify-between items-start gap-4">
        <div className="flex-1 min-w-0">
          <p className="text-lg font-medium text-white/90 truncate">{title}</p>
          <p className="text-2xl lg:text-3xl font-bold text-white mt-1 truncate">{value}</p>
        </div>
        <div className="p-3 rounded-full bg-black/20 flex-shrink-0">
          {React.cloneElement(icon, { className: "h-7 w-7 text-white" })}
        </div>
    </div>
  </div>
);



// New Payment Modal
const PaymentModal: React.FC<{
  order: DisplayReceivable;
  fullOrder: SavedOrder | undefined;
  products: ProductData[];
  finishings: FinishingData[];
  customers: CustomerData[];
  categories: CategoryData[];
  paymentMethods: PaymentMethod[];
  midtransAvailability?: TenantOrderMidtransAvailabilityResponse | null;
  isDemoMode?: boolean;
  getAccessToken?: () => Promise<string | null>;
  onPaymentSettled?: (orderId: string) => Promise<void> | void;
  onClose: () => void;
  onConfirmPayment: (orderId: string, paymentDetails: Payment, discountAmount: number, updatedItems?: OrderItemData[], newTotalAmount?: number) => Promise<void> | void;
}> = ({
  order,
  fullOrder,
  products,
  finishings,
  customers,
  categories,
  paymentMethods,
  midtransAvailability = null,
  isDemoMode = false,
  getAccessToken,
  onPaymentSettled,
  onClose,
  onConfirmPayment,
}) => {
  const [paymentAmount, setPaymentAmount] = useState<string>('');
  const [paymentDate, setPaymentDate] = useState(getLocalDateString());
  const [paymentMethodId, setPaymentMethodId] = useState(paymentMethods[0]?.id || '');
  const [editedItems, setEditedItems] = useState<OrderItemData[] | null>(fullOrder?.orderItems || null);
  const [hasModifiedItems, setHasModifiedItems] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const canUseMidtransOnline = Boolean(
    !isDemoMode &&
    !order.isLegacy &&
    midtransAvailability?.available &&
    midtransAvailability?.clientKey &&
    getAccessToken &&
    onPaymentSettled
  );
  const [paymentMode, setPaymentMode] = useState<'manual' | 'midtrans'>('manual');

  const productsMap = useMemo(() => new Map(products.map(p => [p.id, p])), [products]);
  const categoriesMap = useMemo(() => new Map(categories.map(c => [c.name, c])), [categories]);
  const customersMap = useMemo(() => new Map(customers.map(c => [c.name, c])), [customers]);
  const finishingsMap = useMemo(() => new Map(finishings.map(f => [f.name, f])), [finishings]);

  useEffect(() => {
    setEditedItems(fullOrder?.orderItems || null);
    setHasModifiedItems(false);
    setPaymentMode('manual');
  }, [order.id, fullOrder]);

  useEffect(() => {
    if (!canUseMidtransOnline && paymentMode === 'midtrans') {
      setPaymentMode('manual');
    }
  }, [canUseMidtransOnline, paymentMode]);

  const lockedBreakdown = useMemo(() => {
    if (!editedItems || editedItems.length === 0) {
      return { itemTotals: [] as number[], unroundedSum: order.amount, masterTotal: order.amount, hasPriceDrift: false };
    }
    return resolveLockedOrderItemTotals(
      editedItems,
      order.amount,
      order.customer,
      productsMap,
      categoriesMap,
      customersMap,
      finishingsMap
    );
  }, [editedItems, order.amount, order.customer, productsMap, categoriesMap, customersMap, finishingsMap]);

  const displayedItemTotals = useMemo(() => {
    if (!editedItems) return [] as number[];
    if (!hasModifiedItems) return lockedBreakdown.itemTotals;
    return editedItems.map(item =>
      calculateCanonicalOrderItemPrice(item, order.customer, productsMap, categoriesMap, customersMap, finishingsMap)
    );
  }, [editedItems, hasModifiedItems, lockedBreakdown.itemTotals, order.customer, productsMap, categoriesMap, customersMap, finishingsMap]);

  const currentTotalAmount = useMemo(() => {
    if (!editedItems || !hasModifiedItems) return order.amount;
    return calculateOrderTotalFromItems(editedItems, order.customer, productsMap, categoriesMap, customersMap, finishingsMap);
  }, [editedItems, hasModifiedItems, order.amount, order.customer, productsMap, categoriesMap, customersMap, finishingsMap]);

  const existingDiscount = Math.max(0, Number(order.discount || 0));

  const { totalPaid, totalSetelahDiskon, sisaTagihan } = useMemo(() => {
    const currentTotalPaid = order.payments?.reduce((sum, p) => sum + p.amount, 0) || 0;
    const currentTotalSetelahDiskon = Math.max(0, currentTotalAmount - existingDiscount);
    const currentSisaTagihan = Math.max(0, currentTotalSetelahDiskon - currentTotalPaid);
    return {
      totalPaid: currentTotalPaid,
      totalSetelahDiskon: currentTotalSetelahDiskon,
      sisaTagihan: currentSisaTagihan,
    };
  }, [order, existingDiscount, currentTotalAmount]);

  const numPaymentAmount = parseFloat(paymentAmount) || 0;
  const kembalian = numPaymentAmount > sisaTagihan ? numPaymentAmount - sisaTagihan : 0;

  const handlePriceOverride = (itemId: number) => {
      const idx = editedItems?.findIndex(i => i.id === itemId) ?? -1;
      if (idx < 0 || !editedItems) return;
      const item = editedItems[idx];

      const currentPrice = displayedItemTotals[idx] ?? 0;
      const newPriceStr = window.prompt(`Masukkan harga TOTAL baru untuk item ini:\n${item.description}`, currentPrice.toString());

      if (newPriceStr !== null) {
          const newPrice = parseFloat(newPriceStr);
          if (!isNaN(newPrice) && newPrice >= 0) {
              const nowIso = new Date().toISOString();
              setEditedItems(prev => prev!.map((it, itemIdx) => {
                  if (it.id === itemId) {
                      return { ...it, customPrice: newPrice, priceLockedAt: nowIso };
                  }
                  // Freeze sibling legacy items at their locked share so overriding 1 item never jumps sibling items to today's master prices
                  if (!hasModifiedItems && !hasOrderItemSnapshot(it)) {
                      return {
                          ...it,
                          lineTotalSnapshot: lockedBreakdown.itemTotals[itemIdx] ?? 0,
                          priceLockedAt: nowIso,
                      };
                  }
                  return it;
              }));
              setHasModifiedItems(true);
          } else {
              alert('Harga yang dimasukkan tidak valid.');
          }
      }
  };

  const handleRecalculateToMaster = () => {
      if (!editedItems) return;
      if (!window.confirm(`Hitung ulang seluruh item nota ${order.id} ke tarif Data Master saat ini (${formatCurrency(lockedBreakdown.masterTotal)})?`)) {
          return;
      }
      const restamped = stampOrderItemsWithSnapshots(
          editedItems,
          order.customer,
          productsMap,
          categoriesMap,
          customersMap,
          finishingsMap,
          { forceMaster: true }
      );
      setEditedItems(restamped);
      setHasModifiedItems(true);
  };


  const handleProcessPayment = async () => {
      const amountToPay = numPaymentAmount;
      const finalDiscount = existingDiscount;
      
      if (sisaTagihan <= 0 && amountToPay > 0) {
        alert("Tagihan ini sudah lunas. Tidak dapat menambahkan pembayaran baru.");
        return;
      }
      
      if (amountToPay <= 0) {
          alert("Jumlah pembayaran harus lebih dari nol.");
          return;
      }
      
      const selectedMethod = paymentMethods.find(m => m.id === paymentMethodId);
      if (!selectedMethod) {
          alert("Silakan pilih metode pembayaran yang valid.");
          return;
      }

      const amountToRecord = Math.min(amountToPay, sisaTagihan);
      if (isSubmitting) return;
      setIsSubmitting(true);
      try {
        await onConfirmPayment(
          order.id,
          {
            amount: amountToRecord,
            date: paymentDate,
            methodId: selectedMethod.id,
            methodName: selectedMethod.name,
          },
          finalDiscount,
          hasModifiedItems && editedItems ? editedItems : undefined,
          hasModifiedItems ? currentTotalAmount : undefined
        );
      } finally {
        setIsSubmitting(false);
      }
  };

  return (
    <div className="fixed inset-0 bg-black bg-opacity-60 z-50 flex justify-center items-center p-4" onClick={onClose}>
        <div className="bg-white rounded-xl shadow-2xl p-6 w-full max-w-3xl max-h-[90vh] flex flex-col" onClick={e => e.stopPropagation()}>
            <div className="flex justify-between items-center border-b pb-3 mb-4">
                <h3 className="text-xl font-bold text-gray-800">Proses Pembayaran</h3>
                <button onClick={onClose} className="text-gray-500 hover:text-gray-800 text-2xl leading-none">&times;</button>
            </div>

            <div className="flex-1 overflow-y-auto pr-2 space-y-6">
                <div className="flex justify-between text-sm">
                    <div>
                        <p className="text-gray-500">Pelanggan</p>
                        <p className="font-semibold text-gray-800">{order.customer}</p>
                    </div>
                    <div className="text-right">
                        <p className="text-gray-500">No. Nota</p>
                        <p className="font-semibold text-gray-800">{order.id}</p>
                    </div>
                </div>

                <div>
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                        <h4 className="font-semibold text-gray-700">Detail Pesanan</h4>
                    </div>
                    {editedItems && !hasModifiedItems && lockedBreakdown.hasPriceDrift && (
                        <div className="mb-3 p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2">
                            <span>
                                <strong>Harga Nota Lama Dikunci:</strong> Tarif master terbaru saat ini{' '}
                                <strong>{formatCurrency(lockedBreakdown.masterTotal)}</strong>, tagihan tetap mengacu ke nota asli{' '}
                                <strong>{formatCurrency(order.amount)}</strong>.
                            </span>
                            <button
                                type="button"
                                onClick={handleRecalculateToMaster}
                                className="px-2.5 py-1 rounded bg-amber-600 text-white font-semibold hover:bg-amber-700 whitespace-nowrap"
                            >
                                Hitung Ulang ke Tarif Baru
                            </button>
                        </div>
                    )}
                    <div className="overflow-x-auto border rounded-lg">
                        <table className="min-w-full text-sm">
                            <thead className="bg-gray-50">
                                <tr>
                                    <th className="py-2 px-3 text-left font-medium text-gray-600">Deskripsi</th>
                                    <th className="py-2 px-3 text-center font-medium text-gray-600">Qty</th>
                                    <th className="py-2 px-3 text-right font-medium text-gray-600">Total</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y">
                               {editedItems ? (
                                   editedItems.map((item, index) => {
                                        const product = products.find(p => p.id === item.productId);
                                        const itemTotal = displayedItemTotals[index] ?? 0;
                                        return (
                                            <tr key={item.id}>
                                                <td className="py-2 px-3">
                                                    <p className="font-semibold">{item.description || '-'}</p>
                                                    <p className="text-xs text-gray-500">{product?.name || 'N/A'}</p>
                                                </td>
                                                <td className="py-2 px-3 text-center">{item.qty} Pcs</td>
                                                <td className="py-2 px-3 text-right font-mono flex items-center justify-end gap-2">
                                                    <span>{new Intl.NumberFormat('id-ID').format(itemTotal)}</span>
                                                    <button onClick={() => handlePriceOverride(item.id)} title="Ubah Harga Item" className="p-1 text-gray-400 hover:text-blue-600">
                                                        <PencilIcon className="h-3 w-3" />
                                                    </button>
                                                </td>
                                            </tr>
                                        );
                                    })
                               ) : (
                                <tr>
                                    <td colSpan={3} className="py-3 px-3 italic text-gray-600">
                                        {order.legacyData?.description || 'Data order lama.'}
                                    </td>
                                </tr>
                               )}
                            </tbody>
                        </table>
                    </div>
                </div>

                {order.payments && order.payments.length > 0 && (
                  <div>
                    <h4 className="font-semibold text-gray-700 mb-2">Riwayat Pembayaran (DP)</h4>
                    <div className="border rounded-lg p-3 space-y-2 bg-gray-50 max-h-32 overflow-y-auto">
                      {order.payments.map((p, index) => (
                        <div key={index} className="flex justify-between items-center text-sm border-b last:border-b-0 pb-2 last:pb-0">
                          <div>
                            <p className="font-semibold text-gray-800">{new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(p.amount)}</p>
                            <p className="text-xs text-gray-500">{p.methodName}</p>
                          </div>
                          <p className="text-xs text-gray-500">{new Date(p.date).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' })}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="border-t pt-4 space-y-3 bg-gray-50 p-4 rounded-lg">
                    <div className="flex justify-between text-md">
                        <span className="text-gray-600">Total Tagihan</span>
                        <span className="font-semibold">{formatCurrency(currentTotalAmount)}</span>
                    </div>
                    
                    {existingDiscount > 0 && (
                        <>
                            <div className="flex justify-between text-sm text-gray-600">
                                <span>Diskon Lama (Riwayat)</span>
                                <span className="font-medium text-green-700">-{formatCurrency(existingDiscount)}</span>
                            </div>
                            <div className="flex justify-between text-md font-semibold border-t border-gray-300 pt-2">
                                <span className="text-gray-800">Total Tagihan Bersih</span>
                                <span>{formatCurrency(totalSetelahDiskon)}</span>
                            </div>
                        </>
                    )}
                    <div className="flex justify-between text-md">
                        <span className="text-gray-600">Sudah Dibayar</span>
                        <span>{formatCurrency(totalPaid)}</span>
                    </div>
                    <div className="flex justify-between text-xl font-bold p-2 bg-white border border-red-100 rounded-lg">
                        <span className="text-red-700">Sisa Tagihan</span>
                        <span className="text-red-700">{formatCurrency(sisaTagihan < 0 ? 0 : sisaTagihan)}</span>
                    </div>
                </div>
                
                <div className="border-t pt-4">
                    {canUseMidtransOnline && (
                        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                            <div className="inline-flex rounded-lg border border-gray-200 bg-gray-100 p-1">
                                <button
                                    type="button"
                                    onClick={() => setPaymentMode('manual')}
                                    className={`px-3 py-1.5 text-xs font-semibold rounded-md transition ${
                                        paymentMode === 'manual'
                                            ? 'bg-white text-gray-900 shadow-sm'
                                            : 'text-gray-600 hover:text-gray-900'
                                    }`}
                                >
                                    Pembayaran Manual (Kasir)
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setPaymentMode('midtrans')}
                                    className={`px-3 py-1.5 text-xs font-semibold rounded-md transition inline-flex items-center gap-1.5 ${
                                        paymentMode === 'midtrans'
                                            ? 'bg-indigo-600 text-white shadow-sm'
                                            : 'text-gray-600 hover:text-indigo-700'
                                    }`}
                                >
                                    <span>Bayar Online (Midtrans)</span>
                                    {midtransAvailability?.environment === 'sandbox' && (
                                        <span className={`text-[10px] px-1.5 py-0.5 rounded font-bold ${
                                            paymentMode === 'midtrans'
                                                ? 'bg-amber-300 text-amber-950'
                                                : 'bg-amber-100 text-amber-800'
                                        }`}>
                                            SANDBOX
                                        </span>
                                    )}
                                </button>
                            </div>
                        </div>
                    )}

                    {paymentMode === 'midtrans' && canUseMidtransOnline && midtransAvailability?.clientKey && getAccessToken && onPaymentSettled ? (
                        <TenantOrderMidtransPanel
                            orderId={order.id}
                            customerName={order.customer}
                            sisaTagihan={sisaTagihan}
                            totalPaid={totalPaid}
                            environment={midtransAvailability.environment}
                            clientKey={midtransAvailability.clientKey}
                            allowedPaymentMethods={midtransAvailability.allowedPaymentMethods}
                            feeConfig={midtransAvailability.feeConfig}
                            hasUnsavedPriceEdits={hasModifiedItems}
                            getAccessToken={getAccessToken}
                            onPaymentSettled={onPaymentSettled}
                        />
                    ) : (
                        <>
                            <h4 className="font-semibold text-gray-700 mb-3">Form Input Pembayaran</h4>
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-start">
                                <div className="md:col-span-1">
                                    <label className="block text-sm font-medium text-gray-700">Jumlah Pembayaran</label>
                                    <div className="flex items-center space-x-2 mt-1">
                                        <input 
                                            type="number" 
                                            value={paymentAmount}
                                            onChange={e => setPaymentAmount(e.target.value)}
                                            className="w-full p-2 border rounded-md" 
                                            placeholder="0"
                                        />
                                        <button 
                                            type="button"
                                            onClick={() => setPaymentAmount(sisaTagihan > 0 ? sisaTagihan.toString() : '0')}
                                            className="whitespace-nowrap bg-cyan-500 text-white px-4 py-2 rounded-lg font-semibold text-sm hover:bg-cyan-600 disabled:bg-cyan-300"
                                            disabled={sisaTagihan <= 0}
                                        >
                                            LUNAS
                                        </button>
                                    </div>
                                </div>
                                 <div className="md:col-span-1">
                                    <label className="block text-sm font-medium text-gray-700">Tanggal Pembayaran</label>
                                    <input type="date" value={paymentDate} onChange={e => setPaymentDate(e.target.value)} className="mt-1 w-full p-2 border rounded-md" />
                                </div>
                                <div className="md:col-span-1">
                                    <label className="block text-sm font-medium text-gray-700">Metode Pembayaran</label>
                                    <select value={paymentMethodId} onChange={e => setPaymentMethodId(e.target.value)} className="mt-1 w-full p-2 border bg-white rounded-md">
                                        {paymentMethods.map(method => (
                                            <option key={method.id} value={method.id}>{method.name}</option>
                                        ))}
                                    </select>
                                </div>
                            </div>
                        </>
                    )}
                </div>

                {paymentMode === 'manual' && kembalian > 0 && (
                    <div className="text-right bg-green-50 p-3 rounded-lg">
                        <p className="text-gray-500">Kembalian</p>
                        <p className="font-bold text-2xl text-green-600">{new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(kembalian)}</p>
                    </div>
                )}
            </div>

            <div className="border-t pt-4 mt-4 flex justify-end space-x-3">
                {paymentMode === 'midtrans' ? (
                    <button
                        type="button"
                        onClick={onClose}
                        className="bg-gray-200 text-gray-700 px-6 py-2 rounded-lg font-semibold hover:bg-gray-300"
                    >
                        Tutup
                    </button>
                ) : (
                    <>
                        <button
                            type="button"
                            onClick={onClose}
                            disabled={isSubmitting}
                            className="bg-gray-200 text-gray-700 px-6 py-2 rounded-lg font-semibold hover:bg-gray-300 disabled:opacity-60"
                        >
                            Batal
                        </button>
                        <button 
                            type="button"
                            onClick={handleProcessPayment} 
                            className="bg-pink-600 text-white px-6 py-2 rounded-lg font-bold hover:bg-pink-700 disabled:bg-pink-300"
                            disabled={isSubmitting || (numPaymentAmount <= 0 && sisaTagihan > 0)}
                        >
                            {isSubmitting ? 'Memproses Pembayaran...' : 'Proses Pembayaran'}
                        </button>
                    </>
                )}
            </div>
        </div>
    </div>
  );
};

// Edit Paid Payment Modal (Revisi Metode / Split Payment / Tanggal Bayar pada Transaksi Lunas)
interface EditablePaidRow {
  rowId: string;
  methodId: string;
  fallbackMethodName?: string;
  date: string;
  amount: string;
}

const EditPaidPaymentModal: React.FC<{
  order: DisplayReceivable;
  paymentMethods: PaymentMethod[];
  cashDrawerState: CashDrawerState;
  cashDrawerLogs: CashDrawerLog[];
  accountBalancesMeta: Record<string, AccountBalanceMeta>;
  ownerMonthlyClosings: OwnerMonthlyClosing[];
  storeCashSnapshot?: StoreCashSnapshot;
  onClose: () => void;
  onSavePaidPayments: (
    orderId: string,
    updatedPayments: Payment[],
    auditMeta?: { reason?: string; warningAcknowledged?: string[] }
  ) => Promise<boolean>;
}> = ({
  order,
  paymentMethods,
  cashDrawerState,
  cashDrawerLogs,
  accountBalancesMeta,
  ownerMonthlyClosings,
  storeCashSnapshot,
  onClose,
  onSavePaidPayments,
}) => {
  const effectiveMethods = useMemo<PaymentMethod[]>(
    () =>
      paymentMethods.length > 0
        ? paymentMethods
        : [{ id: 'cash-default', name: 'Tunai', type: 'Tunai', details: 'Pembayaran tunai di kasir' }],
    [paymentMethods]
  );

  const existingPayments = useMemo(() => order.payments || [], [order.payments]);
  const preservedRefunds = useMemo(
    () => existingPayments.filter((p) => Number(p.amount || 0) < 0),
    [existingPayments]
  );
  const originalPositivePayments = useMemo(
    () => existingPayments.filter((p) => Number(p.amount || 0) > 0),
    [existingPayments]
  );

  const targetPositiveTotal = useMemo(
    () => Math.round(originalPositivePayments.reduce((sum, p) => sum + Number(p.amount || 0), 0)),
    [originalPositivePayments]
  );
  const netBillAmount = Math.max(0, Math.round(Number(order.amount || 0) - Number(order.discount || 0)));

  const resolveInitialMethodId = useCallback(
    (p: Payment): { methodId: string; fallbackMethodName?: string } => {
      if (p.methodId && effectiveMethods.some((m) => m.id === p.methodId)) {
        return { methodId: p.methodId };
      }
      if (p.methodName) {
        const byName = effectiveMethods.find(
          (m) => m.name.toLowerCase() === p.methodName.toLowerCase()
        );
        if (byName) return { methodId: byName.id };
      }
      return {
        methodId: p.methodId || effectiveMethods[0]?.id || 'cash-default',
        fallbackMethodName: p.methodName || 'Metode Lama',
      };
    },
    [effectiveMethods]
  );

  const [rows, setRows] = useState<EditablePaidRow[]>(() =>
    originalPositivePayments.map((p, idx) => {
      const resolved = resolveInitialMethodId(p);
      return {
        rowId: `pay-row-${idx}-${Date.now()}`,
        methodId: resolved.methodId,
        fallbackMethodName: resolved.fallbackMethodName,
        date: (p.date || getLocalDateString()).slice(0, 10),
        amount: String(Math.round(Number(p.amount || 0))),
      };
    })
  );
  const [reason, setReason] = useState('');
  const [showWarningConfirm, setShowWarningConfirm] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const currentPositiveTotal = useMemo(
    () => rows.reduce((sum, r) => sum + Math.round(Number(r.amount || 0)), 0),
    [rows]
  );
  const diffAmount = targetPositiveTotal - currentPositiveTotal;

  const isCashMethodId = useCallback(
    (methodId: string, methodName?: string): boolean => {
      const found = effectiveMethods.find((m) => m.id === methodId);
      if (found) return found.type === 'Tunai';
      const lower = (methodName || '').toLowerCase();
      return lower.includes('tunai') || lower.includes('cash') || methodId === 'cash-default';
    },
    [effectiveMethods]
  );

  const getMethodLabel = useCallback(
    (methodId: string, fallbackName?: string): string => {
      return effectiveMethods.find((m) => m.id === methodId)?.name || fallbackName || 'Tunai';
    },
    [effectiveMethods]
  );

  const hasChanges = useMemo(() => {
    if (rows.length !== originalPositivePayments.length) return true;
    return rows.some((r, idx) => {
      const orig = originalPositivePayments[idx];
      if (!orig) return true;
      const origResolved = resolveInitialMethodId(orig);
      return (
        r.methodId !== origResolved.methodId ||
        r.date !== (orig.date || '').slice(0, 10) ||
        Math.round(Number(r.amount || 0)) !== Math.round(Number(orig.amount || 0))
      );
    });
  }, [rows, originalPositivePayments, resolveInitialMethodId]);

  const parsedNewPayments = useMemo<Payment[]>(() => {
    return rows.map((r) => ({
      amount: Math.round(Number(r.amount || 0)),
      date: r.date.slice(0, 10),
      methodId: r.methodId,
      methodName: getMethodLabel(r.methodId, r.fallbackMethodName),
    }));
  }, [rows, getMethodLabel]);

  const detectedWarnings = useMemo<string[]>(() => {
    if (!hasChanges || rows.length === 0) return [];
    const warnings: string[] = [];
    const seen = new Set<string>();
    const addWarning = (msg: string) => {
      if (msg && !seen.has(msg)) {
        seen.add(msg);
        warnings.push(msg);
      }
    };

    const closedMonthsMap = new Map<string, OwnerMonthlyClosing>();
    ownerMonthlyClosings.forEach((c) => {
      if (c.month) closedMonthsMap.set(c.month.slice(0, 7), c);
    });

    const allInvolvedEntries: Array<{ label: string; p: Payment }> = [
      ...originalPositivePayments.map((p) => ({ label: 'Pembayaran awal', p })),
      ...parsedNewPayments.map((p) => ({ label: 'Pembayaran baru', p })),
    ];

    const setorLogs = cashDrawerLogs.filter((l) => l.type === 'Setor');

    allInvolvedEntries.forEach(({ label, p }) => {
      if (!p.date) return;
      const ym = p.date.slice(0, 7);
      if (closedMonthsMap.has(ym)) {
        addWarning(
          `Periode Tutup Buku Owner: ${label} pada bulan ${ym} sudah ditutup bukunya. Koreksi akan tercatat di log aktivitas dan memperbarui ringkasan Owner.`
        );
      }

      const backdate = checkBackdateAgainstOpening({
        txDate: p.date,
        fundingAccountId: p.methodId,
        fundingAccountName: p.methodName,
        cashDrawerState,
        accountBalancesMeta,
        paymentMethods: effectiveMethods,
      });
      if (backdate.isBackdated) {
        addWarning(
          `Periode Saldo Awal / Setor Dana (${backdate.accountLabel}): tanggal ${formatDate(p.date)} berada pada/sebelum batas awal ${backdate.referenceDate ? formatDate(backdate.referenceDate) : '-'}.`
        );
      } else if (isCashMethodId(p.methodId, p.methodName)) {
        const coveredSetor = setorLogs.find(
          (log) => log.periodEndDate && p.date <= log.periodEndDate
        );
        if (coveredSetor) {
          addWarning(
            `Periode Setor Dana Laci: tanggal ${formatDate(p.date)} sudah tercakup riwayat setor laci s/d ${formatDate(coveredSetor.periodEndDate)}.`
          );
        }
      }
    });

    return warnings;
  }, [
    hasChanges,
    rows.length,
    ownerMonthlyClosings,
    originalPositivePayments,
    parsedNewPayments,
    cashDrawerState,
    cashDrawerLogs,
    accountBalancesMeta,
    effectiveMethods,
    isCashMethodId,
  ]);

  const balanceBlockCheck = useMemo(() => {
    if (!hasChanges || !storeCashSnapshot || rows.length === 0) return null;
    return validateReceivablePaymentsBalanceImpact({
      snapshot: storeCashSnapshot,
      existingPayments,
      nextPayments: [...parsedNewPayments, ...preservedRefunds],
      paymentMethods: effectiveMethods,
      cashDrawerState,
      accountBalancesMeta,
    });
  }, [
    hasChanges,
    storeCashSnapshot,
    rows.length,
    existingPayments,
    parsedNewPayments,
    preservedRefunds,
    effectiveMethods,
    cashDrawerState,
    accountBalancesMeta,
  ]);

  const handleUpdateRow = (rowId: string, patch: Partial<EditablePaidRow>) => {
    setFormError(null);
    setShowWarningConfirm(false);
    setRows((prev) => prev.map((r) => (r.rowId === rowId ? { ...r, ...patch } : r)));
  };

  const handleAddSplitRow = () => {
    setFormError(null);
    setShowWarningConfirm(false);
    const lastRow = rows[rows.length - 1];
    const altMethod =
      effectiveMethods.find((m) => m.id !== lastRow?.methodId) || effectiveMethods[0];
    setRows((prev) => [
      ...prev,
      {
        rowId: `pay-row-${prev.length}-${Date.now()}`,
        methodId: altMethod?.id || 'cash-default',
        date: lastRow?.date || getLocalDateString(),
        amount: diffAmount > 0 ? String(diffAmount) : '',
      },
    ]);
  };

  const handleRemoveRow = (rowId: string) => {
    if (rows.length <= 1) return;
    setFormError(null);
    setShowWarningConfirm(false);
    setRows((prev) => prev.filter((r) => r.rowId !== rowId));
  };

  const handleFillRemaining = (rowId: string) => {
    setFormError(null);
    setShowWarningConfirm(false);
    setRows((prev) => {
      const otherSum = prev
        .filter((r) => r.rowId !== rowId)
        .reduce((s, r) => s + Math.round(Number(r.amount || 0)), 0);
      const fillVal = Math.max(0, targetPositiveTotal - otherSum);
      return prev.map((r) => (r.rowId === rowId ? { ...r, amount: String(fillVal) } : r));
    });
  };

  const handleSubmit = async (confirmedWarnings = false) => {
    setFormError(null);
    if (targetPositiveTotal <= 0 || rows.length === 0) {
      setFormError('Transaksi ini tidak memiliki riwayat pembayaran yang dapat diedit.');
      return;
    }
    if (!hasChanges) {
      onClose();
      return;
    }
    for (let i = 0; i < rows.length; i += 1) {
      const r = rows[i];
      const amt = Math.round(Number(r.amount || 0));
      if (!r.methodId) {
        setFormError(`Baris #${i + 1}: Pilih metode pembayaran yang valid.`);
        return;
      }
      if (!r.date) {
        setFormError(`Baris #${i + 1}: Tanggal pembayaran wajib diisi.`);
        return;
      }
      if (!Number.isFinite(amt) || amt <= 0) {
        setFormError(`Baris #${i + 1}: Nominal harus lebih dari Rp 0.`);
        return;
      }
    }
    if (diffAmount !== 0) {
      setFormError(
        `Total rincian pembayaran (${formatCurrency(currentPositiveTotal)}) harus tepat sama dengan ${formatCurrency(targetPositiveTotal)}.`
      );
      return;
    }

    if (balanceBlockCheck && !balanceBlockCheck.ok) {
      setFormError(balanceBlockCheck.message || 'Saldo akun asal tidak mencukupi untuk koreksi pembayaran ini.');
      return;
    }

    if (detectedWarnings.length > 0 && !confirmedWarnings) {
      setShowWarningConfirm(true);
      return;
    }

    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      const finalPayments: Payment[] = [...parsedNewPayments, ...preservedRefunds];
      const ok = await onSavePaidPayments(order.id, finalPayments, {
        reason: reason.trim() || undefined,
        warningAcknowledged: detectedWarnings,
      });
      if (ok) {
        onClose();
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 bg-black/60 z-50 flex justify-center items-center p-4"
      onClick={isSubmitting ? undefined : onClose}
    >
      <div
        className="bg-white rounded-xl shadow-2xl p-5 sm:p-6 w-full max-w-2xl max-h-[92vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-between items-start gap-3 border-b pb-3 mb-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="text-lg font-bold text-gray-900">Edit Pembayaran (Lunas)</h3>
              <span className="px-2 py-0.5 text-[11px] font-semibold rounded-full bg-cyan-100 text-cyan-800">
                Lunas
              </span>
            </div>
            <p className="text-xs text-gray-500 mt-0.5 truncate">
              Ubah metode bayar, pecah metode (split), atau tanggal bayar dengan total tetap sesuai tagihan bersih.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="text-gray-500 hover:text-gray-800 text-2xl leading-none disabled:opacity-50"
            aria-label="Tutup modal edit pembayaran"
          >
            &times;
          </button>
        </div>

        <div className="flex-1 overflow-y-auto pr-1 space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 bg-gray-50 border border-gray-200 rounded-lg p-3 text-xs">
            <div className="min-w-0">
              <p className="text-gray-500">No. Nota</p>
              <p className="font-bold text-gray-900 truncate">{order.id}</p>
            </div>
            <div className="min-w-0">
              <p className="text-gray-500">Pelanggan</p>
              <p className="font-semibold text-gray-800 truncate">{order.customer}</p>
            </div>
            <div className="min-w-0">
              <p className="text-gray-500">Tagihan Bersih</p>
              <p className="font-semibold text-gray-800 tabular-nums">{formatCurrency(netBillAmount)}</p>
            </div>
            <div className="min-w-0">
              <p className="text-gray-500">Total Terkunci</p>
              <p className="font-bold text-emerald-700 tabular-nums">{formatCurrency(targetPositiveTotal)}</p>
            </div>
          </div>

          {preservedRefunds.length > 0 && (
            <div className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600">
              Terdapat {preservedRefunds.length} entri refund negatif (
              {formatCurrency(preservedRefunds.reduce((s, p) => s + Number(p.amount || 0), 0))}) yang dipertahankan otomatis.
            </div>
          )}

          {targetPositiveTotal <= 0 ? (
            <div className="p-4 rounded-lg bg-amber-50 border border-amber-200 text-sm text-amber-900">
              Nota ini tidak memiliki catatan transaksi pembayaran positif yang dapat direvisi.
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-sm font-semibold text-gray-800">
                  Rincian Metode &amp; Tanggal Pembayaran ({rows.length} baris)
                </h4>
                <button
                  type="button"
                  onClick={handleAddSplitRow}
                  disabled={isSubmitting}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 text-xs font-semibold whitespace-nowrap disabled:opacity-50"
                >
                  <PlusCircleIcon className="h-4 w-4" />
                  <span>Pecah Metode</span>
                </button>
              </div>

              <div className="space-y-2">
                {rows.map((row, idx) => {
                  const hasUnknownMethod = !effectiveMethods.some((m) => m.id === row.methodId);
                  return (
                    <div
                      key={row.rowId}
                      className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end p-3 rounded-lg border border-gray-200 bg-white"
                    >
                      <div className="sm:col-span-4">
                        <label className="block text-[11px] font-medium text-gray-600 mb-1">
                          Metode Bayar #{idx + 1}
                        </label>
                        <select
                          value={row.methodId}
                          disabled={isSubmitting}
                          onChange={(e) => handleUpdateRow(row.rowId, { methodId: e.target.value })}
                          className="w-full p-2 border border-gray-300 rounded-md bg-white text-sm"
                        >
                          {hasUnknownMethod && (
                            <option value={row.methodId}>
                              {row.fallbackMethodName || row.methodId} (Arsip)
                            </option>
                          )}
                          {effectiveMethods.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.name} ({m.type})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="sm:col-span-3">
                        <label className="block text-[11px] font-medium text-gray-600 mb-1">
                          Tanggal Bayar
                        </label>
                        <input
                          type="date"
                          value={row.date}
                          disabled={isSubmitting}
                          onChange={(e) => handleUpdateRow(row.rowId, { date: e.target.value })}
                          className="w-full p-2 border border-gray-300 rounded-md text-sm bg-white"
                        />
                      </div>

                      <div className="sm:col-span-4">
                        <div className="flex items-center justify-between mb-1">
                          <label className="block text-[11px] font-medium text-gray-600">
                            Nominal (Rp)
                          </label>
                          {rows.length > 1 && diffAmount !== 0 && (
                            <button
                              type="button"
                              onClick={() => handleFillRemaining(row.rowId)}
                              className="text-[11px] font-semibold text-pink-600 hover:underline"
                            >
                              Isi Sisa
                            </button>
                          )}
                        </div>
                        <input
                          type="number"
                          min="1"
                          value={row.amount}
                          disabled={isSubmitting || rows.length === 1}
                          onChange={(e) => handleUpdateRow(row.rowId, { amount: e.target.value })}
                          className={`w-full p-2 border rounded-md text-sm font-semibold tabular-nums ${
                            rows.length === 1 ? 'bg-gray-100 text-gray-700 border-gray-200' : 'bg-white border-gray-300'
                          }`}
                          placeholder="0"
                        />
                      </div>

                      <div className="sm:col-span-1 flex justify-end">
                        {rows.length > 1 ? (
                          <button
                            type="button"
                            onClick={() => handleRemoveRow(row.rowId)}
                            disabled={isSubmitting}
                            title="Hapus baris pecahan"
                            className="p-2 rounded-md text-rose-600 hover:bg-rose-50 disabled:opacity-40"
                            aria-label={`Hapus baris pembayaran ${idx + 1}`}
                          >
                            <TrashIcon className="h-4 w-4" />
                          </button>
                        ) : (
                          <span className="text-[11px] text-gray-400 px-1 py-2 whitespace-nowrap">Tetap</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div
                className={`p-3 rounded-lg border flex flex-wrap items-center justify-between gap-2 text-xs ${
                  diffAmount === 0
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-rose-50 border-rose-200 text-rose-900'
                }`}
              >
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span>
                    Total Input: <strong className="tabular-nums">{formatCurrency(currentPositiveTotal)}</strong>
                  </span>
                  <span>
                    Target: <strong className="tabular-nums">{formatCurrency(targetPositiveTotal)}</strong>
                  </span>
                </div>
                <span className="font-bold tabular-nums">
                  {diffAmount === 0
                    ? 'Cocok · Status Tetap Lunas'
                    : diffAmount > 0
                      ? `Kurang ${formatCurrency(diffAmount)}`
                      : `Kelebihan ${formatCurrency(Math.abs(diffAmount))}`}
                </span>
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">
                  Catatan / Alasan Koreksi (Opsional — tercatat di Log Aktivitas)
                </label>
                <input
                  type="text"
                  value={reason}
                  disabled={isSubmitting}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Contoh: Salah input Tunai, seharusnya Transfer BCA / split QRIS"
                  className="w-full p-2 border border-gray-300 rounded-md text-sm bg-white"
                />
              </div>
            </div>
          )}

          {(formError || (balanceBlockCheck && !balanceBlockCheck.ok)) && (
            <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
              {formError || balanceBlockCheck?.message}
            </div>
          )}

          {detectedWarnings.length > 0 && (
            <div
              className={`p-3.5 rounded-lg border space-y-2 text-xs ${
                showWarningConfirm
                  ? 'bg-amber-50 border-amber-400 ring-1 ring-amber-300 text-amber-950'
                  : 'bg-amber-50/70 border-amber-200 text-amber-900'
              }`}
            >
              <div className="flex items-center gap-2 font-bold">
                <ExclamationTriangleIcon className="h-4 w-4 text-amber-600 flex-shrink-0" />
                <span>
                  {showWarningConfirm
                    ? 'Konfirmasi Koreksi Periode Tertutup / Cut-off'
                    : 'Peringatan Periode Tertutup / Cut-off'}
                </span>
              </div>
              <ul className="list-disc pl-5 space-y-1">
                {detectedWarnings.map((w, idx) => (
                  <li key={idx}>{w}</li>
                ))}
              </ul>
              {showWarningConfirm && (
                <p className="text-[11px] text-amber-800 pt-1">
                  Perubahan ini tetap diperbolehkan dan akan dicatat lengkap ke Log Aktivitas beserta rekonsiliasi saldo.
                </p>
              )}
            </div>
          )}
        </div>

        <div className="border-t pt-4 mt-4 flex flex-wrap justify-end gap-2.5">
          {showWarningConfirm ? (
            <>
              <button
                type="button"
                onClick={() => setShowWarningConfirm(false)}
                disabled={isSubmitting}
                className="bg-gray-200 text-gray-700 px-4 py-2 rounded-lg text-sm font-semibold hover:bg-gray-300 disabled:opacity-50"
              >
                Kembali Edit
              </button>
              <button
                type="button"
                onClick={() => void handleSubmit(true)}
                disabled={isSubmitting || Boolean(balanceBlockCheck && !balanceBlockCheck.ok)}
                className="bg-amber-600 text-white px-5 py-2 rounded-lg text-sm font-bold hover:bg-amber-700 disabled:opacity-50"
              >
                {isSubmitting ? 'Menyimpan...' : 'Ya, Konfirmasi & Simpan Koreksi'}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={onClose}
                disabled={isSubmitting}
                className="bg-gray-200 text-gray-700 px-5 py-2 rounded-lg text-sm font-semibold hover:bg-gray-300 disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => void handleSubmit(false)}
                disabled={isSubmitting || targetPositiveTotal <= 0 || diffAmount !== 0 || !hasChanges || Boolean(balanceBlockCheck && !balanceBlockCheck.ok)}
                className="bg-pink-600 text-white px-5 py-2 rounded-lg text-sm font-bold hover:bg-pink-700 disabled:bg-pink-300 disabled:cursor-not-allowed"
              >
                {isSubmitting ? 'Menyimpan...' : 'Simpan Koreksi'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

// Upgraded Multi-Nota Bulk Payment Modal (Checklist + Cicil / Lunas Parsial)
const BulkPaymentModal: React.FC<{
  orders: DisplayReceivable[];
  ordersMap: Map<string, SavedOrder>;
  customerName: string;
  paymentMethods: PaymentMethod[];
  onClose: () => void;
  onConfirmBulkPayment: (
    allocations: BulkReceivableAllocation[],
    paymentDate: string,
    paymentMethodId: string
  ) => Promise<void> | void;
}> = ({ orders, ordersMap, customerName, paymentMethods, onClose, onConfirmBulkPayment }) => {
    const [paymentDate, setPaymentDate] = useState(getLocalDateString());
    const [paymentMethodId, setPaymentMethodId] = useState(paymentMethods[0]?.id || '');
    const [priority, setPriority] = useState<'oldestDate' | 'dueDate' | 'smallestFirst' | 'largestFirst'>('oldestDate');
    const [isSubmitting, setIsSubmitting] = useState(false);

    const basePayableItems = useMemo(() => {
        return orders
            .map(order => {
                const paid = order.payments?.reduce((pSum, p) => pSum + p.amount, 0) || 0;
                const remaining = Math.max(0, order.amount - (order.discount || 0) - paid);
                const fullOrder = ordersMap.get(order.id);
                const orderDate = order.isLegacy
                    ? (order.legacyData?.order_date || order.due)
                    : (fullOrder?.orderDate || order.due);
                return { order, remaining, orderDate };
            })
            .filter(item => item.remaining > 0);
    }, [orders, ordersMap]);

    // Default: semua nota belum lunas otomatis tercentang dulu saat modal dibuka
    const [checkedIds, setCheckedIds] = useState<string[]>(() =>
        basePayableItems.map(i => i.order.id)
    );
    const [isCustomAmount, setIsCustomAmount] = useState(false);
    const [payAmountInput, setPayAmountInput] = useState<string>(() => {
        const sum = basePayableItems.reduce((s, i) => s + i.remaining, 0);
        return sum > 0 ? String(sum) : '';
    });

    const sortedPayableItems = useMemo(() => {
        const list = [...basePayableItems];
        list.sort((a, b) => {
            if (priority === 'smallestFirst') return a.remaining - b.remaining;
            if (priority === 'largestFirst') return b.remaining - a.remaining;
            if (priority === 'dueDate') {
                return (a.order.due || '').localeCompare(b.order.due || '');
            }
            // oldestDate (FIFO)
            const dateCmp = (a.orderDate || '').localeCompare(b.orderDate || '');
            if (dateCmp !== 0) return dateCmp;
            return a.order.id.localeCompare(b.order.id, undefined, { numeric: true });
        });
        return list;
    }, [basePayableItems, priority]);

    const allocationData = useMemo(() => {
        const checkedItems = sortedPayableItems.filter(i => checkedIds.includes(i.order.id));
        const selectedTotalRemaining = checkedItems.reduce((s, i) => s + i.remaining, 0);
        const rawPay = Number(payAmountInput || 0);
        const effectivePay = Math.max(0, Math.min(rawPay, selectedTotalRemaining));

        let pool = effectivePay;
        const allocations = checkedItems.map(item => {
            const allocated = Math.min(item.remaining, pool);
            pool = Math.max(0, pool - allocated);
            const remainingAfter = Math.max(0, item.remaining - allocated);
            return {
                item,
                allocated,
                remainingAfter,
                willBePaidOff: allocated > 0 && remainingAfter <= 0,
            };
        });

        return {
            selectedTotalRemaining,
            allocations,
            effectivePay,
            rawPay,
        };
    }, [sortedPayableItems, checkedIds, payAmountInput]);

    const handleToggleCheck = (orderId: string) => {
        const nextChecked = checkedIds.includes(orderId)
            ? checkedIds.filter(id => id !== orderId)
            : [...checkedIds, orderId];
        setCheckedIds(nextChecked);

        if (!isCustomAmount) {
            const nextSum = basePayableItems
                .filter(i => nextChecked.includes(i.order.id))
                .reduce((s, i) => s + i.remaining, 0);
            setPayAmountInput(nextSum > 0 ? String(nextSum) : '');
        }
    };

    const handleToggleAll = () => {
        const allIds = sortedPayableItems.map(i => i.order.id);
        const allChecked = allIds.length > 0 && allIds.every(id => checkedIds.includes(id));
        const nextIds = allChecked ? [] : allIds;
        setCheckedIds(nextIds);
        if (!isCustomAmount) {
            const nextSum = allChecked
                ? 0
                : basePayableItems.reduce((s, i) => s + i.remaining, 0);
            setPayAmountInput(nextSum > 0 ? String(nextSum) : '');
        }
    };

    const handleConfirm = async (e: React.FormEvent) => {
        e.preventDefault();
        if (isSubmitting) return;
        const rawPay = Number(payAmountInput || 0);
        if (checkedIds.length === 0 || allocationData.allocations.length === 0) {
            alert('Centang minimal 1 nota yang akan dibayar.');
            return;
        }
        if (!rawPay || rawPay <= 0) {
            alert('Masukkan nominal pembayaran yang valid (> 0).');
            return;
        }
        if (rawPay > allocationData.selectedTotalRemaining) {
            alert(`Nominal pembayaran melebihi total sisa nota terpilih (${formatCurrency(allocationData.selectedTotalRemaining)}).`);
            return;
        }
        if (!paymentMethodId) {
            alert('Pilih metode pembayaran terlebih dahulu.');
            return;
        }

        const payload: BulkReceivableAllocation[] = allocationData.allocations
            .filter(a => a.allocated > 0)
            .map(a => ({
                orderId: a.item.order.id,
                amount: a.allocated,
                legacyItem: a.item.order.isLegacy ? a.item.order.legacyData : undefined,
            }));

        if (payload.length === 0) {
            alert('Tidak ada nominal pembayaran yang dapat dialokasikan.');
            return;
        }

        setIsSubmitting(true);
        try {
            await onConfirmBulkPayment(payload, paymentDate, paymentMethodId);
        } finally {
            setIsSubmitting(false);
        }
    };

    const allChecked = sortedPayableItems.length > 0 && sortedPayableItems.every(i => checkedIds.includes(i.order.id));
    const paidOffCount = allocationData.allocations.filter(a => a.willBePaidOff).length;
    const partialCount = allocationData.allocations.filter(a => a.allocated > 0 && !a.willBePaidOff).length;

    return (
        <div className="fixed inset-0 bg-black bg-opacity-60 z-50 flex justify-center items-center p-4" onClick={onClose}>
            <div className="bg-white rounded-xl shadow-2xl p-6 w-full max-w-3xl max-h-[92vh] flex flex-col" onClick={e => e.stopPropagation()}>
                <div className="flex justify-between items-start border-b pb-3 mb-4 gap-3">
                    <div>
                        <h3 className="text-lg font-bold text-gray-900">Proses Bayar Langsung / Multi-Nota</h3>
                        <p className="text-xs text-gray-500 mt-0.5">
                            Pelanggan: <b className="text-gray-800">{customerName}</b> &bull; Centang nota yang dibayar (bisa lunas penuh atau cicil sebagian).
                        </p>
                    </div>
                    <button type="button" onClick={onClose} className="text-gray-500 hover:text-gray-800 text-2xl leading-none">&times;</button>
                </div>

                <form onSubmit={handleConfirm} className="flex-1 overflow-y-auto space-y-4 pr-1">
                    <div className="flex flex-wrap justify-between items-center gap-2">
                        <span className="text-xs font-bold text-gray-700 uppercase">
                            1. Pilih Nota &amp; Urutan Prioritas Alokasi ({checkedIds.length}/{sortedPayableItems.length} dipilih)
                        </span>
                        <div className="flex flex-wrap items-center gap-2">
                            <select
                                value={priority}
                                onChange={e => setPriority(e.target.value as 'oldestDate' | 'dueDate' | 'smallestFirst' | 'largestFirst')}
                                className="p-1.5 border rounded-lg text-xs bg-white text-gray-700"
                            >
                                <option value="oldestDate">Urutkan: Order Terlama (FIFO)</option>
                                <option value="dueDate">Urutkan: Jatuh Tempo Terdekat</option>
                                <option value="smallestFirst">Urutkan: Sisa Terkecil Dahulu</option>
                                <option value="largestFirst">Urutkan: Sisa Terbesar Dahulu</option>
                            </select>
                            <button
                                type="button"
                                onClick={handleToggleAll}
                                className="px-2.5 py-1.5 rounded-lg bg-gray-100 hover:bg-gray-200 text-xs font-semibold text-gray-700 whitespace-nowrap"
                            >
                                {allChecked ? 'Kosongkan Centang' : 'Centang Semua'}
                            </button>
                        </div>
                    </div>

                    <div className="border rounded-lg overflow-x-auto max-h-60 overflow-y-auto">
                        <table className="min-w-full text-xs">
                            <thead className="bg-gray-50 sticky top-0 z-10 border-b">
                                <tr>
                                    <th className="py-2 px-2.5 text-center w-10">Pilih</th>
                                    <th className="py-2 px-2.5 text-left">No. Nota &amp; Tgl Order</th>
                                    <th className="py-2 px-2.5 text-left">Jatuh Tempo</th>
                                    <th className="py-2 px-2.5 text-right">Sisa Tagihan</th>
                                    <th className="py-2 px-2.5 text-right">Alokasi Bayar</th>
                                    <th className="py-2 px-2.5 text-center">Hasil Setelah Bayar</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y">
                                {sortedPayableItems.map(({ order, remaining, orderDate }) => {
                                    const isChecked = checkedIds.includes(order.id);
                                    const allocInfo = allocationData.allocations.find(a => a.item.order.id === order.id);
                                    const displayId = order.isLegacy && order.legacyData
                                        ? `Nota-${order.legacyData.nota_id.toString().padStart(5, '0')}`
                                        : order.id;

                                    return (
                                        <tr
                                            key={order.id}
                                            onClick={() => handleToggleCheck(order.id)}
                                            className={`cursor-pointer transition-colors ${isChecked ? 'bg-pink-50/70' : 'hover:bg-gray-50 opacity-70'}`}
                                        >
                                            <td className="py-2 px-2.5 text-center" onClick={e => e.stopPropagation()}>
                                                <input
                                                    type="checkbox"
                                                    checked={isChecked}
                                                    onChange={() => handleToggleCheck(order.id)}
                                                    className="h-4 w-4 text-pink-600 rounded cursor-pointer"
                                                />
                                            </td>
                                            <td className="py-2 px-2.5">
                                                <div className="flex items-center gap-1.5">
                                                    <span className="font-bold text-gray-800">{displayId}</span>
                                                    {order.isLegacy && (
                                                        <span className="text-[10px] font-semibold text-amber-700 bg-amber-100 px-1.5 py-0.5 rounded">Data Lama</span>
                                                    )}
                                                    {order.isUnprocessed && (
                                                        <span className="text-[10px] font-semibold text-blue-700 bg-blue-100 px-1.5 py-0.5 rounded">Antrian</span>
                                                    )}
                                                </div>
                                                <p className="text-[11px] text-gray-500 tabular-nums">
                                                    Order: {orderDate ? formatDate(orderDate) : '-'}
                                                </p>
                                            </td>
                                            <td className="py-2 px-2.5 whitespace-nowrap text-gray-600 tabular-nums">
                                                {order.due ? formatDate(order.due) : '-'}
                                            </td>
                                            <td className="py-2 px-2.5 text-right font-semibold text-red-600 whitespace-nowrap tabular-nums">
                                                {formatCurrency(remaining)}
                                            </td>
                                            <td className="py-2 px-2.5 text-right font-bold text-emerald-700 whitespace-nowrap tabular-nums">
                                                {isChecked ? formatCurrency(allocInfo?.allocated || 0) : '-'}
                                            </td>
                                            <td className="py-2 px-2.5 text-center whitespace-nowrap">
                                                {!isChecked ? (
                                                    <span className="text-gray-400">Tidak dipilih</span>
                                                ) : allocInfo?.willBePaidOff ? (
                                                    <span className="px-2 py-0.5 rounded bg-green-100 text-green-800 font-bold text-[10px]">
                                                        LUNAS
                                                    </span>
                                                ) : allocInfo && allocInfo.allocated > 0 ? (
                                                    <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 font-bold text-[10px] tabular-nums">
                                                        Cicil • Sisa {formatCurrency(allocInfo.remainingAfter)}
                                                    </span>
                                                ) : (
                                                    <span className="text-gray-400">Belum teralokasi</span>
                                                )}
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>

                    <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 flex flex-wrap justify-between items-center gap-2 text-sm">
                        <div className="text-amber-900">
                            <span>Total Sisa Nota Terpilih ({checkedIds.length} Nota):</span>
                            {(paidOffCount > 0 || partialCount > 0) && (
                                <span className="block text-[11px] text-amber-800">
                                    Simulasi: {paidOffCount} Lunas{partialCount > 0 ? `, ${partialCount} Cicil sebagian` : ''}
                                </span>
                            )}
                        </div>
                        <span className="font-extrabold text-red-600 text-base tabular-nums">
                            {formatCurrency(allocationData.selectedTotalRemaining)}
                        </span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                            <label className="block text-sm font-medium text-gray-700">Nominal Pembayaran (Rp)</label>
                            <div className="flex gap-2 mt-1">
                                <input
                                    type="number"
                                    min="1"
                                    max={allocationData.selectedTotalRemaining || undefined}
                                    value={payAmountInput}
                                    onChange={e => {
                                        setIsCustomAmount(true);
                                        setPayAmountInput(e.target.value);
                                    }}
                                    className="w-full p-2 border rounded-md text-sm font-bold tabular-nums"
                                    placeholder="Masukkan nominal bayar"
                                    required
                                />
                                <button
                                    type="button"
                                    onClick={() => {
                                        setIsCustomAmount(false);
                                        setPayAmountInput(
                                            allocationData.selectedTotalRemaining > 0
                                                ? String(allocationData.selectedTotalRemaining)
                                                : ''
                                        );
                                    }}
                                    className="whitespace-nowrap px-3 py-2 rounded-md bg-cyan-600 text-white text-xs font-bold hover:bg-cyan-700"
                                >
                                    Lunas Terpilih
                                </button>
                            </div>
                            <p className="text-[11px] text-gray-500 mt-1">
                                Biarkan penuh untuk melunasi semua nota terpilih, atau isi sebagian untuk cicilan otomatis sesuai urutan prioritas.
                            </p>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                                <label className="block text-sm font-medium text-gray-700">Tanggal Pembayaran</label>
                                <input
                                    type="date"
                                    value={paymentDate}
                                    onChange={e => setPaymentDate(e.target.value)}
                                    className="mt-1 w-full p-2 border rounded-md text-sm"
                                    required
                                />
                            </div>
                            <div>
                                <label className="block text-sm font-medium text-gray-700">Metode Pembayaran</label>
                                <select
                                    value={paymentMethodId}
                                    onChange={e => setPaymentMethodId(e.target.value)}
                                    className="mt-1 w-full p-2 border bg-white rounded-md text-sm"
                                >
                                    {paymentMethods.map(method => (
                                        <option key={method.id} value={method.id}>{method.name}</option>
                                    ))}
                                </select>
                            </div>
                        </div>
                    </div>

                    <div className="border-t pt-4 mt-4 flex justify-end space-x-3">
                        <button
                            type="button"
                            onClick={onClose}
                            disabled={isSubmitting}
                            className="bg-gray-200 text-gray-700 px-5 py-2 rounded-lg font-semibold hover:bg-gray-300 text-sm"
                        >
                            Batal
                        </button>
                        <button
                            type="submit"
                            disabled={isSubmitting || allocationData.allocations.length === 0 || Number(payAmountInput || 0) <= 0 || Number(payAmountInput || 0) > allocationData.selectedTotalRemaining}
                            className="bg-pink-600 text-white px-6 py-2 rounded-lg font-bold hover:bg-pink-700 disabled:bg-pink-300 disabled:cursor-not-allowed text-sm"
                        >
                            {isSubmitting ? 'Memproses...' : `Simpan Pembayaran (${formatCurrency(allocationData.effectivePay)})`}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
};

export type CashDrawerInitialResolutionType =
  | 'suntik_modal'
  | 'transfer_from_account'
  | 'owner_hold'
  | 'bank_account'
  | 'owner_prive'
  | 'return_owner_capital'
  | 'operational_expense'
  | 'correction_only';

export interface CashDrawerInitialAdjustmentResolution {
  type: CashDrawerInitialResolutionType;
  delta: number;
  syncToPhysicalNow?: boolean;
  sourceAccountId?: string;
  sourceAccountName?: string;
  targetAccountId?: string;
  targetAccountName?: string;
  recipient?: string;
  expenseName?: string;
  expenseCategory?: string;
}

const ADJUSTMENT_EXPENSE_CATEGORIES = [
  'Operasional Lainnya',
  'Bahan Baku',
  'Listrik, Air & Internet',
  'Perawatan & Service Mesin',
  'Transport & Pengiriman',
  'Konsumsi & Kebersihan',
  'Gaji Karyawan',
];

const InitialCashModal: React.FC<{
  currentAmount: number;
  currentStartDate: string;
  today: string;
  expectedCash: number;
  periodNetChange: number;
  nonCashAccounts: PaymentMethod[];
  rawTodayMetrics: {
    rawCashInToday: number;
    rawCashOutToday: number;
    rawTransferInToday: number;
    rawTransferOutToday: number;
  };
  onClose: () => void;
  onSave: (
    amount: number,
    periodStartDate: string,
    notes?: string,
    settledOverride?: {
      rawCashInToday: number;
      rawCashOutToday: number;
      rawTransferInToday: number;
      rawTransferOutToday: number;
    },
    resolution?: CashDrawerInitialAdjustmentResolution
  ) => Promise<boolean | void> | boolean | void;
}> = ({
  currentAmount,
  currentStartDate,
  today,
  expectedCash,
  periodNetChange,
  nonCashAccounts,
  rawTodayMetrics,
  onClose,
  onSave,
}) => {
  const [amount, setAmount] = useState(currentAmount.toString());
  const [periodStartDate, setPeriodStartDate] = useState(currentStartDate);
  const [notes, setNotes] = useState('');
  const [syncToPhysicalNow, setSyncToPhysicalNow] = useState(false);
  const [increaseResolution, setIncreaseResolution] = useState<'suntik_modal' | 'transfer_from_account' | 'correction_only'>('suntik_modal');
  const [decreaseResolution, setDecreaseResolution] = useState<
    'owner_hold' | 'bank_account' | 'owner_prive' | 'return_owner_capital' | 'operational_expense' | 'correction_only'
  >('owner_hold');
  const [sourceAccountId, setSourceAccountId] = useState<string>(OWNER_HOLD_ACCOUNT_ID);
  const [targetAccountId, setTargetAccountId] = useState<string>(nonCashAccounts[0]?.id || '');
  const [recipient, setRecipient] = useState<string>('Owner');
  const [expenseName, setExpenseName] = useState<string>('');
  const [expenseCategory, setExpenseCategory] = useState<string>('Operasional Lainnya');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  const numericAmount = parseFloat(amount);
  const hasValidNumber = !isNaN(numericAmount) && numericAmount >= 0;
  const validAmount = hasValidNumber ? numericAmount : 0;

  const baseReference = syncToPhysicalNow ? expectedCash : currentAmount;
  const delta = hasValidNumber ? validAmount - baseReference : 0;
  const absDelta = Math.abs(delta);
  const activeResolutionType: CashDrawerInitialResolutionType | null =
    delta > 0 ? increaseResolution : delta < 0 ? decreaseResolution : null;

  const projectedEndingCash = syncToPhysicalNow
    ? validAmount
    : periodStartDate === currentStartDate
      ? validAmount + periodNetChange
      : validAmount;

  const isNotesMandatory = delta !== 0 && activeResolutionType === 'correction_only';

  const sourceAccountsList = useMemo(
    () => [
      { id: OWNER_HOLD_ACCOUNT_ID, name: OWNER_HOLD_ACCOUNT_NAME },
      ...nonCashAccounts.map(acc => ({ id: acc.id, name: `${acc.name} (${acc.type})` })),
    ],
    [nonCashAccounts]
  );

  const handleToggleSyncNow = () => {
    setSyncToPhysicalNow(true);
    setPeriodStartDate(today);
    if (expectedCash < 0 || !amount.trim()) {
      setAmount('0');
    } else {
      setAmount(expectedCash.toString());
    }
    if (!notes.trim()) {
      setNotes(`Samakan saldo laci ke uang fisik real per ${formatDate(today)}`);
    }
  };

  const handleSave = async () => {
    if (!hasValidNumber || !periodStartDate) {
      alert('Masukkan jumlah kas awal / uang fisik dan tanggal mulai periode yang valid.');
      return;
    }

    let resolution: CashDrawerInitialAdjustmentResolution | undefined;
    if (delta !== 0 && activeResolutionType) {
      if (activeResolutionType === 'correction_only' && !notes.trim()) {
        alert('Keterangan wajib diisi untuk opsi Koreksi Saldo Awal Saja agar tercatat di riwayat audit.');
        return;
      }
      if (activeResolutionType === 'transfer_from_account') {
        const pickedSource = sourceAccountsList.find(a => a.id === sourceAccountId);
        if (!pickedSource) {
          alert('Pilih akun asal dana (Kas Dipegang Owner / Rekening Bank) terlebih dahulu.');
          return;
        }
        resolution = {
          type: 'transfer_from_account',
          delta,
          syncToPhysicalNow,
          sourceAccountId: pickedSource.id,
          sourceAccountName: pickedSource.id === OWNER_HOLD_ACCOUNT_ID
            ? OWNER_HOLD_ACCOUNT_NAME
            : (nonCashAccounts.find(a => a.id === pickedSource.id)?.name || pickedSource.name),
        };
      } else if (activeResolutionType === 'bank_account') {
        const pickedTarget = nonCashAccounts.find(a => a.id === targetAccountId);
        if (!pickedTarget) {
          alert('Pilih rekening bank tujuan setoran terlebih dahulu.');
          return;
        }
        resolution = {
          type: 'bank_account',
          delta,
          syncToPhysicalNow,
          targetAccountId: pickedTarget.id,
          targetAccountName: pickedTarget.name,
          recipient: recipient.trim() || pickedTarget.name,
        };
      } else if (activeResolutionType === 'owner_hold' || activeResolutionType === 'owner_prive') {
        resolution = {
          type: activeResolutionType,
          delta,
          syncToPhysicalNow,
          recipient: recipient.trim() || 'Owner',
          ...(activeResolutionType === 'owner_hold'
            ? { targetAccountId: OWNER_HOLD_ACCOUNT_ID, targetAccountName: OWNER_HOLD_ACCOUNT_NAME }
            : {}),
        };
      } else if (activeResolutionType === 'operational_expense') {
        if (!expenseName.trim()) {
          alert('Isi nama / keperluan pengeluaran operasional terlebih dahulu.');
          return;
        }
        resolution = {
          type: 'operational_expense',
          delta,
          syncToPhysicalNow,
          expenseName: expenseName.trim(),
          expenseCategory: expenseCategory.trim() || 'Operasional Lainnya',
        };
      } else {
        resolution = {
          type: activeResolutionType,
          delta,
          syncToPhysicalNow,
        };
      }
    }

    setIsSubmitting(true);
    try {
      const result = await onSave(
        numericAmount,
        syncToPhysicalNow ? today : periodStartDate,
        notes.trim() || undefined,
        syncToPhysicalNow ? rawTodayMetrics : undefined,
        resolution
      );
      if (result !== false) {
        onClose();
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black bg-opacity-60 z-50 flex justify-center items-center p-4" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-2xl p-6 w-full max-w-xl max-h-[92vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="flex justify-between items-center border-b pb-3 mb-4">
          <h3 className="text-xl font-bold text-gray-800">Atur &amp; Koreksi Kas Laci</h3>
          <button onClick={onClose} className="text-gray-500 hover:text-gray-800 text-2xl leading-none">&times;</button>
        </div>
        <div className="space-y-4">
          <div className={`p-3 rounded-lg border flex justify-between items-center text-sm ${
            expectedCash < 0 ? 'bg-red-50 border-red-300 text-red-800' : 'bg-gray-50 border-gray-200 text-gray-800'
          }`}>
            <div>
              <p className="font-semibold">Kas Akhir (Laci) Sistem Saat Ini</p>
              <p className="text-xs opacity-80">Periode sejak {formatDate(currentStartDate)} • Kas Awal: {formatCurrency(currentAmount)}</p>
            </div>
            <p className={`text-lg font-bold ${expectedCash < 0 ? 'text-red-700' : 'text-purple-700'}`}>
              {formatCurrency(expectedCash)}
            </p>
          </div>

          <div className="p-3 bg-sky-50 border border-sky-200 rounded-lg space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold text-sky-900">Koreksi Cepat Jika Laci Minus / Keliru</p>
              {!syncToPhysicalNow ? (
                <button
                  type="button"
                  onClick={handleToggleSyncNow}
                  className="px-3 py-1.5 text-xs font-bold bg-sky-600 text-white rounded-lg hover:bg-sky-700 shadow-sm"
                >
                  Samakan ke Saldo Fisik Sekarang
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setSyncToPhysicalNow(false);
                    setAmount(currentAmount.toString());
                    setPeriodStartDate(currentStartDate);
                  }}
                  className="px-2.5 py-1 text-xs font-semibold bg-white text-gray-700 border rounded-md hover:bg-gray-100"
                >
                  Batal Mode Cepat (Ubah Manual)
                </button>
              )}
            </div>
            <p className="text-[11px] text-sky-800">
              {syncToPhysicalNow
                ? 'Mode Koreksi Cepat aktif: selisih dihitung terhadap Kas Akhir Sistem saat ini tanpa menghapus riwayat transaksi lama.'
                : 'Gunakan saat penyelarasan akhir hari/setup awal agar saldo laci selalu cocok dengan uang fisik.'}
            </p>
          </div>

          <div>
            <label htmlFor="initial-cash" className="block text-sm font-medium text-gray-700">
              {syncToPhysicalNow ? 'Uang Fisik Real di Laci Saat Ini (Rp)' : 'Jumlah Kas Awal Laci (Rp)'}
            </label>
            <input
              type="number"
              id="initial-cash"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="mt-1 w-full p-2.5 border border-gray-300 rounded-md font-semibold"
              placeholder="e.g., 200000"
            />
          </div>

          {delta > 0 && (
            <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-emerald-900">
                  Selisih Naik +{formatCurrency(absDelta)} — Dari mana sumber dana tambahan ini?
                </p>
              </div>
              <div className="space-y-1.5 text-xs">
                <label className={`flex items-start gap-2 p-2 rounded-lg border cursor-pointer ${increaseResolution === 'suntik_modal' ? 'bg-white border-emerald-400 ring-1 ring-emerald-300' : 'bg-white/70 border-emerald-200'}`}>
                  <input type="radio" name="incRes" checked={increaseResolution === 'suntik_modal'} onChange={() => setIncreaseResolution('suntik_modal')} className="mt-0.5 text-emerald-600" />
                  <div>
                    <div className="font-bold text-gray-900">Suntik Modal Owner</div>
                    <p className="text-[11px] text-gray-600">Otomatis dicatat sebagai mutasi Suntik Modal ke Kas Laci &amp; masuk Rekap Modal Owner.</p>
                  </div>
                </label>

                <label className={`flex items-start gap-2 p-2 rounded-lg border cursor-pointer ${increaseResolution === 'transfer_from_account' ? 'bg-white border-emerald-400 ring-1 ring-emerald-300' : 'bg-white/70 border-emerald-200'}`}>
                  <input type="radio" name="incRes" checked={increaseResolution === 'transfer_from_account'} onChange={() => setIncreaseResolution('transfer_from_account')} className="mt-0.5 text-emerald-600" />
                  <div className="flex-1">
                    <div className="font-bold text-gray-900">Pindah Dana dari Rekening Bank / Kas Dipegang Owner</div>
                    <p className="text-[11px] text-gray-600">Saldo akun asal berkurang {formatCurrency(absDelta)}, Kas Laci bertambah (Total Kas Toko tetap utuh).</p>
                  </div>
                </label>

                {increaseResolution === 'transfer_from_account' && (
                  <div className="pl-6 pt-1">
                    <select
                      value={sourceAccountId}
                      onChange={e => setSourceAccountId(e.target.value)}
                      className="w-full p-2 border border-emerald-300 rounded-md bg-white text-xs font-medium"
                    >
                      {sourceAccountsList.map(acc => (
                        <option key={acc.id} value={acc.id}>{acc.name}</option>
                      ))}
                    </select>
                  </div>
                )}

                <label className={`flex items-start gap-2 p-2 rounded-lg border cursor-pointer ${increaseResolution === 'correction_only' ? 'bg-white border-emerald-400 ring-1 ring-emerald-300' : 'bg-white/70 border-emerald-200'}`}>
                  <input type="radio" name="incRes" checked={increaseResolution === 'correction_only'} onChange={() => setIncreaseResolution('correction_only')} className="mt-0.5 text-emerald-600" />
                  <div>
                    <div className="font-bold text-gray-900">Setup Awal / Koreksi Saldo Awal Saja</div>
                    <p className="text-[11px] text-gray-600">Hanya ubah Kas Awal &amp; catat log penyesuaian (tanpa mutasi baru; keterangan wajib diisi).</p>
                  </div>
                </label>
              </div>
            </div>
          )}

          {delta < 0 && (
            <div className="p-3.5 bg-amber-50 border border-amber-300 rounded-xl space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-amber-900">
                  Selisih Kurang -{formatCurrency(absDelta)} — Kemana perginya selisih dana ini?
                </p>
              </div>
              <div className="space-y-1.5 text-xs">
                <label className={`flex items-start gap-2 p-2 rounded-lg border cursor-pointer ${decreaseResolution === 'owner_hold' ? 'bg-white border-purple-400 ring-1 ring-purple-300' : 'bg-white/70 border-amber-200'}`}>
                  <input type="radio" name="decRes" checked={decreaseResolution === 'owner_hold'} onChange={() => setDecreaseResolution('owner_hold')} className="mt-0.5 text-purple-600" />
                  <div>
                    <div className="font-bold text-gray-900">Dibawa / Titip Owner (Masih Uang Toko)</div>
                    <p className="text-[11px] text-gray-600">Otomatis buat log Setor → saldo pindah ke Kas Dipegang Owner (Total Kas Toko tetap utuh).</p>
                  </div>
                </label>

                <label className={`flex items-start gap-2 p-2 rounded-lg border cursor-pointer ${decreaseResolution === 'bank_account' ? 'bg-white border-sky-400 ring-1 ring-sky-300' : 'bg-white/70 border-amber-200'}`}>
                  <input type="radio" name="decRes" checked={decreaseResolution === 'bank_account'} onChange={() => setDecreaseResolution('bank_account')} className="mt-0.5 text-sky-600" />
                  <div>
                    <div className="font-bold text-gray-900">Setor ke Rekening Bank Toko</div>
                    <p className="text-[11px] text-gray-600">Otomatis buat log Setor → saldo pindah menambah Rekening Bank pilihan.</p>
                  </div>
                </label>

                {decreaseResolution === 'bank_account' && (
                  <div className="pl-6 pt-1">
                    {nonCashAccounts.length > 0 ? (
                      <select
                        value={targetAccountId}
                        onChange={e => setTargetAccountId(e.target.value)}
                        className="w-full p-2 border border-sky-300 rounded-md bg-white text-xs font-medium"
                      >
                        {nonCashAccounts.map(acc => (
                          <option key={acc.id} value={acc.id}>{acc.name} ({acc.type})</option>
                        ))}
                      </select>
                    ) : (
                      <p className="text-[11px] text-red-600">Belum ada rekening bank aktif di Pengaturan Pembayaran.</p>
                    )}
                  </div>
                )}

                <label className={`flex items-start gap-2 p-2 rounded-lg border cursor-pointer ${decreaseResolution === 'owner_prive' ? 'bg-white border-rose-400 ring-1 ring-rose-300' : 'bg-white/70 border-amber-200'}`}>
                  <input type="radio" name="decRes" checked={decreaseResolution === 'owner_prive'} onChange={() => setDecreaseResolution('owner_prive')} className="mt-0.5 text-rose-600" />
                  <div>
                    <div className="font-bold text-gray-900">Diambil Permanen Owner (Prive / Keluar Usaha)</div>
                    <p className="text-[11px] text-gray-600">Otomatis buat log Setor Prive &amp; tercatat di Arus Kas / Owner Dashboard.</p>
                  </div>
                </label>

                {(decreaseResolution === 'owner_hold' || decreaseResolution === 'owner_prive') && (
                  <div className="pl-6 pt-0.5">
                    <input
                      type="text"
                      value={recipient}
                      onChange={e => setRecipient(e.target.value)}
                      placeholder="Nama penerima (default: Owner)"
                      className="w-full p-1.5 border border-gray-300 rounded-md bg-white text-xs"
                    />
                  </div>
                )}

                <label className={`flex items-start gap-2 p-2 rounded-lg border cursor-pointer ${decreaseResolution === 'return_owner_capital' ? 'bg-white border-amber-500 ring-1 ring-amber-300' : 'bg-white/70 border-amber-200'}`}>
                  <input type="radio" name="decRes" checked={decreaseResolution === 'return_owner_capital'} onChange={() => setDecreaseResolution('return_owner_capital')} className="mt-0.5 text-amber-600" />
                  <div>
                    <div className="font-bold text-gray-900">Mengembalikan Modal Owner (Kurangi Dana Talangan / Suntik Modal)</div>
                    <p className="text-[11px] text-gray-600">Turunkan Kas Awal &amp; catat mutasi Tarik Owner tanpa memotong saldo laci 2x.</p>
                  </div>
                </label>

                <label className={`flex items-start gap-2 p-2 rounded-lg border cursor-pointer ${decreaseResolution === 'operational_expense' ? 'bg-white border-orange-400 ring-1 ring-orange-300' : 'bg-white/70 border-amber-200'}`}>
                  <input type="radio" name="decRes" checked={decreaseResolution === 'operational_expense'} onChange={() => setDecreaseResolution('operational_expense')} className="mt-0.5 text-orange-600" />
                  <div>
                    <div className="font-bold text-gray-900">Pengeluaran Operasional (Lupa Dicatat)</div>
                    <p className="text-[11px] text-gray-600">Catat otomatis ke Pengeluaran dari Kas Laci sebesar {formatCurrency(absDelta)} &amp; masuk Laba Rugi.</p>
                  </div>
                </label>

                {decreaseResolution === 'operational_expense' && (
                  <div className="pl-6 pt-1 grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={expenseName}
                      onChange={e => setExpenseName(e.target.value)}
                      placeholder="Nama pengeluaran (wajib)..."
                      className="w-full p-1.5 border border-orange-300 rounded-md bg-white text-xs"
                    />
                    <select
                      value={expenseCategory}
                      onChange={e => setExpenseCategory(e.target.value)}
                      className="w-full p-1.5 border border-orange-300 rounded-md bg-white text-xs"
                    >
                      {ADJUSTMENT_EXPENSE_CATEGORIES.map(cat => (
                        <option key={cat} value={cat}>{cat}</option>
                      ))}
                    </select>
                  </div>
                )}

                <label className={`flex items-start gap-2 p-2 rounded-lg border cursor-pointer ${decreaseResolution === 'correction_only' ? 'bg-white border-gray-400 ring-1 ring-gray-300' : 'bg-white/70 border-amber-200'}`}>
                  <input type="radio" name="decRes" checked={decreaseResolution === 'correction_only'} onChange={() => setDecreaseResolution('correction_only')} className="mt-0.5 text-gray-600" />
                  <div>
                    <div className="font-bold text-gray-900">Koreksi Salah Input Awal Saja</div>
                    <p className="text-[11px] text-gray-600">Hanya ubah Kas Awal &amp; catat log penyesuaian (keterangan wajib diisi untuk audit).</p>
                  </div>
                </label>
              </div>
            </div>
          )}

          <div>
            <label htmlFor="period-start-date" className="block text-sm font-medium text-gray-700">Mulai Hitung Akumulasi Dari Tanggal</label>
            <input
              type="date"
              id="period-start-date"
              value={syncToPhysicalNow ? today : periodStartDate}
              max={getLocalDateString()}
              disabled={syncToPhysicalNow}
              onChange={(e) => setPeriodStartDate(e.target.value)}
              className="mt-1 w-full p-2 border border-gray-300 rounded-md disabled:bg-gray-100"
            />
            <p className="text-xs text-gray-500 mt-1">
              {syncToPhysicalNow
                ? 'Otomatis memakai tanggal hari ini karena mode Samakan ke Saldo Fisik Sekarang sedang aktif.'
                : 'Ubah tanggal ini jika ingin menghitung ulang akumulasi beberapa hari terakhir yang belum disetor.'}
            </p>
          </div>
          <div>
            <label htmlFor="initial-cash-notes" className="block text-sm font-medium text-gray-700">
              Keterangan {isNotesMandatory ? <span className="text-red-600 font-bold">(Wajib untuk Audit)</span> : '(Opsional)'}
            </label>
            <input
              type="text"
              id="initial-cash-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className={`mt-1 w-full p-2 border rounded-md text-sm ${isNotesMandatory && !notes.trim() ? 'border-red-400 bg-red-50/40' : 'border-gray-300'}`}
              placeholder={isNotesMandatory ? 'Wajib jelaskan alasan koreksi saldo awal...' : 'Contoh: Tambah pecahan kembalian / penyelarasan laci'}
            />
          </div>
          <div className="bg-purple-50 border border-purple-200 rounded-lg px-3 py-2 flex justify-between items-center text-xs">
            <span className="font-semibold text-purple-900">Preview Kas Akhir (Laci) Setelah Disimpan:</span>
            <span className={`text-base font-bold ${projectedEndingCash < 0 ? 'text-red-600' : 'text-purple-700'}`}>
              {formatCurrency(projectedEndingCash)}
            </span>
          </div>
        </div>
        <div className="mt-6 flex justify-end space-x-3 border-t pt-4">
          <button type="button" onClick={onClose} disabled={isSubmitting} className="bg-gray-200 text-gray-700 px-4 py-2 rounded-lg font-semibold text-sm hover:bg-gray-300 disabled:opacity-50">
            Batal
          </button>
          <button type="button" onClick={() => void handleSave()} disabled={isSubmitting} className="bg-pink-600 text-white px-4 py-2 rounded-lg font-bold text-sm hover:bg-pink-700 disabled:opacity-50">
            {isSubmitting ? 'Menyimpan...' : 'Simpan'}
          </button>
        </div>
      </div>
    </div>
  );
};

// --- START: SETOR KE OWNER MODAL ---
const DepositCashModal: React.FC<{
  periodStartDate: string;
  today: string;
  openingCash: number;
  cashInPeriod: number;
  cashOutPeriod: number;
  cashTransferNetPeriod: number;
  expectedCash: number;
  nonCashTotal: number;
  cashBreakdown: Record<string, number>;
  nonCashBreakdown: Record<string, number>;
  nonCashAccounts: PaymentMethod[];
  currentUserName?: string;
  onClose: () => void;
  onConfirmSetor: (payload: {
    depositAmount: number;
    physicalCash?: number;
    recipient: string;
    depositMode: 'owner_hold' | 'bank_account' | 'owner_prive';
    depositToAccountId?: string;
    depositToAccountName?: string;
    notes?: string;
  }) => Promise<void>;
}> = ({
  periodStartDate,
  today,
  openingCash,
  cashInPeriod,
  cashOutPeriod,
  cashTransferNetPeriod,
  expectedCash,
  nonCashTotal,
  nonCashBreakdown,
  nonCashAccounts,
  currentUserName,
  onClose,
  onConfirmSetor,
}) => {
  const [physicalCashInput, setPhysicalCashInput] = useState('');
  const [depositAmountInput, setDepositAmountInput] = useState(Math.max(0, expectedCash).toString());
  const [recipient, setRecipient] = useState('Owner');
  const [depositMode, setDepositMode] = useState<'owner_hold' | 'bank_account' | 'owner_prive'>('owner_hold');
  const [depositToAccountId, setDepositToAccountId] = useState(nonCashAccounts[0]?.id || '');
  const [notes, setNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const hasPhysicalCash = physicalCashInput.trim() !== '' && !isNaN(parseFloat(physicalCashInput));
  const physicalCash = hasPhysicalCash ? parseFloat(physicalCashInput) : undefined;
  const discrepancy = physicalCash !== undefined ? physicalCash - expectedCash : undefined;

  const baseCashInDrawer = physicalCash !== undefined ? physicalCash : expectedCash;
  const depositAmount = parseFloat(depositAmountInput) || 0;
  const remainingCash = baseCashInDrawer - depositAmount;

  const handleQuickLeave = (keepAmount: number) => {
    const suggested = Math.max(0, baseCashInDrawer - keepAmount);
    setDepositAmountInput(suggested.toString());
  };

  const handleSubmit = async () => {
    if (isNaN(depositAmount) || depositAmount < 0) {
      alert('Nominal setor tidak valid.');
      return;
    }
    if (remainingCash < 0) {
      alert(formatInsufficientCashMessage('Tunai + Kas Awal (Kas Laci)', baseCashInDrawer, depositAmount));
      return;
    }
    if (!recipient.trim()) {
      alert('Nama penerima setor harus diisi.');
      return;
    }
    if (depositMode === 'bank_account' && !depositToAccountId) {
      alert('Pilih rekening bank tujuan setoran.');
      return;
    }
    const destAccount = depositMode === 'bank_account'
      ? nonCashAccounts.find(a => a.id === depositToAccountId)
      : undefined;
    setIsSubmitting(true);
    try {
      await onConfirmSetor({
        depositAmount,
        physicalCash,
        recipient: recipient.trim(),
        depositMode,
        depositToAccountId: depositMode === 'owner_hold'
          ? OWNER_HOLD_ACCOUNT_ID
          : destAccount?.id,
        depositToAccountName: depositMode === 'owner_hold'
          ? OWNER_HOLD_ACCOUNT_NAME
          : destAccount?.name,
        notes: notes.trim() || undefined,
      });
      onClose();
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black bg-opacity-60 z-50 flex justify-center items-center p-4" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-2xl p-6 w-full max-w-2xl max-h-[90vh] flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="flex justify-between items-center border-b pb-3 mb-4">
          <div>
            <h3 className="text-xl font-bold text-gray-800">Setor Dana Kas Laci</h3>
            <p className="text-xs text-gray-500 mt-0.5">
              Periode akumulasi: <strong>{formatDate(periodStartDate)}</strong> s/d <strong>{formatDate(today)}</strong>
              {currentUserName ? ` • Operator: ${currentUserName}` : ''}
            </p>
          </div>
          <button onClick={onClose} className="text-gray-500 hover:text-gray-800 text-2xl leading-none">&times;</button>
        </div>

        <div className="flex-1 overflow-y-auto pr-1 space-y-4">
          {/* System Breakdown */}
          <div className="bg-purple-50 border border-purple-200 rounded-xl p-4 space-y-2 text-sm">
            <div className="flex justify-between text-gray-700">
              <span>Kas Awal Periode</span>
              <span className="font-semibold">{formatCurrency(openingCash)}</span>
            </div>
            <div className="flex justify-between text-emerald-700">
              <span>(+) Pemasukan Tunai Masuk Laci</span>
              <span className="font-semibold">+ {formatCurrency(cashInPeriod)}</span>
            </div>
            <div className="flex justify-between text-rose-700">
              <span>(-) Pengeluaran dari Kas Laci</span>
              <span className="font-semibold">- {formatCurrency(cashOutPeriod)}</span>
            </div>
            {cashTransferNetPeriod !== 0 && (
              <div className={`flex justify-between ${cashTransferNetPeriod >= 0 ? 'text-blue-700' : 'text-amber-700'}`}>
                <span>({cashTransferNetPeriod >= 0 ? '+' : '-'}) Mutasi Laci / Pindah Akun</span>
                <span className="font-semibold">
                  {cashTransferNetPeriod >= 0 ? `+ ${formatCurrency(cashTransferNetPeriod)}` : `- ${formatCurrency(Math.abs(cashTransferNetPeriod))}`}
                </span>
              </div>
            )}
            <div className="border-t border-purple-200 pt-2 flex justify-between items-center">
              <span className="font-bold text-purple-900">Saldo Seharusnya di Laci (Sistem)</span>
              <span className="text-xl font-bold text-purple-700">{formatCurrency(expectedCash)}</span>
            </div>
          </div>

          {nonCashTotal > 0 && (
            <div className="bg-sky-50 border border-sky-200 rounded-lg p-3 text-xs text-sky-900">
              <div className="flex justify-between font-semibold mb-1">
                <span>Info Pemasukan Non-Tunai Periode Ini (Tidak Masuk Laci Fisik):</span>
                <span>{formatCurrency(nonCashTotal)}</span>
              </div>
              <div className="flex flex-wrap gap-2 text-[11px] text-sky-700">
                {Object.entries(nonCashBreakdown).map(([name, amt]) => (
                  <span key={name} className="bg-white/80 px-2 py-0.5 rounded border border-sky-200">
                    {name}: <strong>{formatCurrency(amt as number)}</strong>
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Physical Cash Count */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700">
                Hitung Uang Fisik di Laci (Opsional)
              </label>
              <input
                type="number"
                value={physicalCashInput}
                onChange={(e) => setPhysicalCashInput(e.target.value)}
                placeholder={`Default sistem: ${expectedCash}`}
                className="mt-1 w-full p-2.5 border border-gray-300 rounded-lg text-sm focus:ring-pink-500 focus:border-pink-500"
              />
              <p className="text-xs text-gray-500 mt-1">Isi jika ingin mencatat selisih kas fisik vs sistem.</p>
            </div>

            <div className="flex flex-col justify-center">
              {discrepancy !== undefined ? (
                <div className={`p-3 rounded-lg border text-sm ${
                  discrepancy === 0
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : discrepancy > 0
                      ? 'bg-blue-50 border-blue-200 text-blue-800'
                      : 'bg-red-50 border-red-200 text-red-800'
                }`}>
                  <p className="text-xs font-medium">Selisih (Fisik - Sistem)</p>
                  <p className="text-lg font-bold">
                    {discrepancy === 0
                      ? 'Cocok (Rp 0)'
                      : `${discrepancy > 0 ? '+' : ''}${formatCurrency(discrepancy)}`}
                  </p>
                </div>
              ) : (
                <div className="p-3 rounded-lg border border-gray-200 bg-gray-50 text-xs text-gray-600">
                  Tanpa input uang fisik, sistem menganggap uang fisik sesuai saldo sistem ({formatCurrency(expectedCash)}).
                </div>
              )}
            </div>
          </div>

          {/* Deposit Amount */}
          <div>
            <label className="block text-sm font-medium text-gray-700">Nominal Dana Disetor (Rp)</label>
            <input
              type="number"
              value={depositAmountInput}
              onChange={(e) => setDepositAmountInput(e.target.value)}
              className="mt-1 w-full p-2.5 border border-gray-300 rounded-lg text-lg font-bold text-gray-800 focus:ring-pink-500 focus:border-pink-500"
            />
            <div className="flex flex-wrap gap-2 mt-2">
              <button type="button" onClick={() => handleQuickLeave(0)} className="px-2.5 py-1 text-xs font-semibold bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-md border">
                Setor Semua
              </button>
              <button type="button" onClick={() => handleQuickLeave(100000)} className="px-2.5 py-1 text-xs font-semibold bg-pink-50 hover:bg-pink-100 text-pink-700 rounded-md border border-pink-200">
                Sisakan Rp 100.000
              </button>
              <button type="button" onClick={() => handleQuickLeave(200000)} className="px-2.5 py-1 text-xs font-semibold bg-pink-50 hover:bg-pink-100 text-pink-700 rounded-md border border-pink-200">
                Sisakan Rp 200.000
              </button>
              <button type="button" onClick={() => handleQuickLeave(500000)} className="px-2.5 py-1 text-xs font-semibold bg-pink-50 hover:bg-pink-100 text-pink-700 rounded-md border border-pink-200">
                Sisakan Rp 500.000
              </button>
            </div>
          </div>

          <div className={`p-3 rounded-lg border flex justify-between items-center ${remainingCash < 0 ? 'bg-red-50 border-red-300 text-red-700' : 'bg-amber-50 border-amber-200 text-amber-900'}`}>
            <div>
              <p className="text-sm font-semibold">Sisa Uang di Laci (Menjadi Kas Awal Periode Baru)</p>
              <p className="text-xs opacity-80">Uang kembalian/modal yang tetap tinggal di laci kasir.</p>
            </div>
            <p className="text-xl font-bold">{formatCurrency(remainingCash)}</p>
          </div>

          {/* Deposit Purpose / Destination */}
          <div className="space-y-2">
            <label className="block text-sm font-semibold text-gray-700">Tujuan / Status Dana Disetor</label>
            <div className="grid grid-cols-1 gap-2">
              <label className={`flex items-start gap-2.5 p-3 rounded-lg border cursor-pointer transition-colors ${
                depositMode === 'owner_hold' ? 'bg-purple-50 border-purple-400 ring-1 ring-purple-300' : 'bg-white border-gray-200 hover:bg-gray-50'
              }`}>
                <input
                  type="radio"
                  name="depositMode"
                  checked={depositMode === 'owner_hold'}
                  onChange={() => setDepositMode('owner_hold')}
                  className="mt-0.5 text-purple-600 focus:ring-purple-500"
                />
                <div className="text-xs">
                  <div className="font-bold text-gray-900">Dibawa / Titip Owner (Masih Uang Toko)</div>
                  <p className="text-gray-600 mt-0.5">
                    Uang sementara dibawa/disimpan owner atau brankas. Saldo berpindah ke kantong <strong>Kas Dipegang Owner</strong> — tetap aset toko (tidak memotong Saldo Usaha) &amp; bisa dipindah ke Rekening Bank kapan saja tanpa menjadi dana talangan.
                  </p>
                </div>
              </label>

              <label className={`flex items-start gap-2.5 p-3 rounded-lg border cursor-pointer transition-colors ${
                depositMode === 'bank_account' ? 'bg-sky-50 border-sky-400 ring-1 ring-sky-300' : 'bg-white border-gray-200 hover:bg-gray-50'
              }`}>
                <input
                  type="radio"
                  name="depositMode"
                  checked={depositMode === 'bank_account'}
                  onChange={() => setDepositMode('bank_account')}
                  className="mt-0.5 text-sky-600 focus:ring-sky-500"
                />
                <div className="text-xs flex-1">
                  <div className="font-bold text-gray-900">Langsung Setor ke Rekening Bank Toko</div>
                  <p className="text-gray-600 mt-0.5">
                    Uang laci langsung masuk menambah saldo rekening bank toko di Arus Kas.
                  </p>
                </div>
              </label>

              <label className={`flex items-start gap-2.5 p-3 rounded-lg border cursor-pointer transition-colors ${
                depositMode === 'owner_prive' ? 'bg-rose-50 border-rose-400 ring-1 ring-rose-300' : 'bg-white border-gray-200 hover:bg-gray-50'
              }`}>
                <input
                  type="radio"
                  name="depositMode"
                  checked={depositMode === 'owner_prive'}
                  onChange={() => setDepositMode('owner_prive')}
                  className="mt-0.5 text-rose-600 focus:ring-rose-500"
                />
                <div className="text-xs">
                  <div className="font-bold text-gray-900">Diambil Permanen Owner (Prive / Keluar Usaha)</div>
                  <p className="text-gray-600 mt-0.5">
                    Uang diambil permanen oleh owner untuk keperluan pribadi. Akan memotong total Saldo Akhir Kas Usaha.
                  </p>
                </div>
              </label>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700">Disetor Kepada</label>
              <input
                type="text"
                value={recipient}
                onChange={(e) => setRecipient(e.target.value)}
                className="mt-1 w-full p-2 border border-gray-300 rounded-md text-sm"
                placeholder="Owner / Admin Keuangan"
              />
            </div>
            {depositMode === 'bank_account' ? (
              <div>
                <label className="block text-sm font-medium text-gray-700">Pilih Rekening Bank Tujuan</label>
                <select
                  value={depositToAccountId}
                  onChange={(e) => setDepositToAccountId(e.target.value)}
                  className="mt-1 w-full p-2 border border-sky-300 rounded-md bg-sky-50/40 text-sm"
                >
                  {nonCashAccounts.length === 0 && <option value="">Belum ada rekening non-tunai</option>}
                  {nonCashAccounts.map(acc => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name} ({acc.type})
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div>
                <label className="block text-sm font-medium text-gray-700">Catatan Setoran (Opsional)</label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="mt-1 w-full p-2 border border-gray-300 rounded-md text-sm"
                  placeholder={depositMode === 'owner_hold' ? 'Contoh: Dibawa owner malam ini, besok setor BCA' : 'Contoh: Prive owner'}
                />
              </div>
            )}
          </div>
          {depositMode === 'bank_account' && (
            <div>
              <label className="block text-sm font-medium text-gray-700">Catatan Setoran (Opsional)</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="mt-1 w-full p-2 border border-gray-300 rounded-md text-sm"
                placeholder="Contoh: Setoran laci 4 hari / setor tunai ke BCA"
              />
            </div>
          )}
        </div>

        <div className="border-t pt-4 mt-5 flex justify-end space-x-3">
          <button onClick={onClose} disabled={isSubmitting} className="bg-gray-200 text-gray-700 px-5 py-2 rounded-lg font-semibold text-sm hover:bg-gray-300">
            Batal
          </button>
          <button
            onClick={handleSubmit}
            disabled={isSubmitting || remainingCash < 0 || depositAmount < 0}
            className="bg-purple-600 text-white px-5 py-2 rounded-lg font-bold text-sm hover:bg-purple-700 disabled:bg-purple-300"
          >
            {isSubmitting ? 'Menyimpan...' : `Konfirmasi Setor (${formatCurrency(depositAmount)})`}
          </button>
        </div>
      </div>
    </div>
  );
};
// --- END: SETOR KE OWNER MODAL ---

// --- START: EDIT SETOR LOG MODAL ---
const EditSetorLogModal: React.FC<{
  log: CashDrawerLog;
  nonCashAccounts: PaymentMethod[];
  paymentMethods: PaymentMethod[];
  accountBalancesMeta: Record<string, AccountBalanceMeta>;
  ownerMonthlyClosings: OwnerMonthlyClosing[];
  storeCashSnapshot?: StoreCashSnapshot;
  onClose: () => void;
  onSave: (
    logId: string,
    payload: {
      depositMode: 'owner_hold' | 'bank_account' | 'owner_prive';
      depositToAccountId?: string;
      depositToAccountName?: string;
      recipient: string;
      notes?: string;
    },
    auditMeta?: { reason?: string; warningAcknowledged?: string[] }
  ) => Promise<boolean>;
}> = ({ log, nonCashAccounts, paymentMethods, accountBalancesMeta, ownerMonthlyClosings, storeCashSnapshot, onClose, onSave }) => {
  const resolvedInitialMode: 'owner_hold' | 'bank_account' | 'owner_prive' =
    log.depositMode === 'owner_hold' || log.depositToAccountId === OWNER_HOLD_ACCOUNT_ID
      ? 'owner_hold'
      : log.depositMode === 'bank_account' || (!log.depositMode && Boolean(log.depositToAccountId))
      ? 'bank_account'
      : 'owner_prive';

  const [depositMode, setDepositMode] = useState<'owner_hold' | 'bank_account' | 'owner_prive'>(resolvedInitialMode);
  const [depositToAccountId, setDepositToAccountId] = useState<string>(
    resolvedInitialMode === 'bank_account'
      ? log.depositToAccountId || nonCashAccounts[0]?.id || ''
      : nonCashAccounts[0]?.id || ''
  );
  const [recipient, setRecipient] = useState(log.recipient || 'Owner');
  const [notes, setNotes] = useState(log.notes || '');
  const [reason, setReason] = useState('');
  const [showWarningConfirm, setShowWarningConfirm] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const periodWarnings = useMemo<string[]>(() => {
    const warnings: string[] = [];
    const seen = new Set<string>();
    const pushWarn = (msg: string) => {
      if (msg && !seen.has(msg)) {
        seen.add(msg);
        warnings.push(msg);
      }
    };

    const destChanged =
      depositMode !== resolvedInitialMode ||
      (depositMode === 'bank_account' && (depositToAccountId || '') !== (log.depositToAccountId || ''));

    if (!destChanged) return [];

    const closedMonths = new Set(
      (ownerMonthlyClosings || []).map(c => (c.month || '').slice(0, 7)).filter(Boolean)
    );
    const monthsToCheck = Array.from(
      new Set([log.periodEndDate?.slice(0, 7), log.timestamp?.slice(0, 7)].filter(Boolean) as string[])
    );
    monthsToCheck.forEach(ym => {
      if (closedMonths.has(ym)) {
        pushWarn(
          `Periode Tutup Buku Owner: bulan ${ym} sudah ditutup bukunya. Koreksi tetap dapat disimpan dan akan dicatat di log aktivitas.`
        );
      }
    });

    return warnings;
  }, [
    depositMode,
    depositToAccountId,
    resolvedInitialMode,
    log,
    ownerMonthlyClosings,
  ]);

  const balanceBlockCheck = useMemo(() => {
    if (!storeCashSnapshot) return null;
    return validateSetorLogEditBalanceImpact({
      snapshot: storeCashSnapshot,
      log,
      nextDepositMode: depositMode,
      nextDepositToAccountId: depositMode === 'bank_account' ? depositToAccountId : undefined,
      accountBalancesMeta,
      paymentMethods,
    });
  }, [storeCashSnapshot, log, depositMode, depositToAccountId, accountBalancesMeta, paymentMethods]);

  const submitEdit = async (confirmedWarnings = false) => {
    if (isSaving) return;
    setFormError(null);
    if (depositMode === 'bank_account' && !depositToAccountId) {
      setFormError('Pilih rekening bank tujuan setoran terlebih dahulu.');
      return;
    }
    if (balanceBlockCheck && !balanceBlockCheck.ok) {
      setFormError(balanceBlockCheck.message || 'Saldo akun tujuan sebelumnya tidak mencukupi.');
      return;
    }
    if (periodWarnings.length > 0 && !confirmedWarnings) {
      setShowWarningConfirm(true);
      return;
    }
    const targetAcc = nonCashAccounts.find(a => a.id === depositToAccountId);
    setIsSaving(true);
    try {
      const ok = await onSave(
        log.id,
        {
          depositMode,
          depositToAccountId: depositMode === 'bank_account' ? depositToAccountId : undefined,
          depositToAccountName: depositMode === 'bank_account' ? targetAcc?.name : undefined,
          recipient: recipient.trim() || 'Owner',
          notes: notes.trim() || undefined,
        },
        {
          reason: reason.trim() || undefined,
          warningAcknowledged: periodWarnings,
        }
      );
      if (ok !== false) {
        onClose();
      }
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black bg-opacity-70 z-[60] flex justify-center items-center p-4" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-2xl p-6 w-full max-w-md max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="flex justify-between items-center border-b pb-3 mb-4">
          <h3 className="text-lg font-bold text-gray-800">Edit Tujuan Setor Dana Laci</h3>
          <button onClick={onClose} className="text-2xl text-gray-500 leading-none">&times;</button>
        </div>

        <div className="mb-3 p-2.5 bg-purple-50 border border-purple-200 rounded-lg text-xs text-purple-900">
          Disetor <b>{formatCurrency(log.depositAmount)}</b> (Sisa laci <b>{formatCurrency(log.remainingCash)}</b> • {formatDate(log.periodStartDate)}–{formatDate(log.periodEndDate)}) dikunci agar saldo laci tetap sinkron.
        </div>

        <form
          onSubmit={e => {
            e.preventDefault();
            void submitEdit(false);
          }}
          className="space-y-3"
        >
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-gray-700">Tujuan / Status Dana Disetor</label>
            <label className={`flex items-center gap-2 p-2.5 rounded-lg border cursor-pointer text-xs ${
              depositMode === 'owner_hold' ? 'bg-purple-50 border-purple-400 font-semibold' : 'bg-white border-gray-200'
            }`}>
              <input
                type="radio"
                name="editSetorMode"
                checked={depositMode === 'owner_hold'}
                onChange={() => {
                  setDepositMode('owner_hold');
                  setShowWarningConfirm(false);
                  setFormError(null);
                }}
              />
              <span>Titip Owner (Kas Dipegang Owner — Uang Toko)</span>
            </label>
            <label className={`flex items-center gap-2 p-2.5 rounded-lg border cursor-pointer text-xs ${
              depositMode === 'bank_account' ? 'bg-sky-50 border-sky-400 font-semibold' : 'bg-white border-gray-200'
            }`}>
              <input
                type="radio"
                name="editSetorMode"
                checked={depositMode === 'bank_account'}
                onChange={() => {
                  setDepositMode('bank_account');
                  if (!depositToAccountId && nonCashAccounts[0]) setDepositToAccountId(nonCashAccounts[0].id);
                  setShowWarningConfirm(false);
                  setFormError(null);
                }}
              />
              <span>Langsung Setor ke Rekening Bank Toko</span>
            </label>
            <label className={`flex items-center gap-2 p-2.5 rounded-lg border cursor-pointer text-xs ${
              depositMode === 'owner_prive' ? 'bg-rose-50 border-rose-400 font-semibold' : 'bg-white border-gray-200'
            }`}>
              <input
                type="radio"
                name="editSetorMode"
                checked={depositMode === 'owner_prive'}
                onChange={() => {
                  setDepositMode('owner_prive');
                  setShowWarningConfirm(false);
                  setFormError(null);
                }}
              />
              <span>Diambil Permanen Owner (Prive / Keluar Usaha)</span>
            </label>
          </div>

          {depositMode === 'bank_account' && (
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">Rekening Bank Tujuan</label>
              <select
                value={depositToAccountId}
                onChange={e => {
                  setDepositToAccountId(e.target.value);
                  setShowWarningConfirm(false);
                  setFormError(null);
                }}
                className="w-full p-2 border border-sky-300 rounded-md bg-sky-50/40 text-sm"
              >
                {nonCashAccounts.length === 0 && <option value="">Belum ada rekening non-tunai</option>}
                {nonCashAccounts.map(acc => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name} ({acc.type})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">Disetor Kepada</label>
            <input
              type="text"
              value={recipient}
              onChange={e => setRecipient(e.target.value)}
              className="w-full p-2 border rounded-md text-sm"
              placeholder="Owner / Admin Keuangan"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">Catatan Setoran</label>
            <input
              type="text"
              value={notes}
              onChange={e => setNotes(e.target.value)}
              className="w-full p-2 border rounded-md text-sm"
              placeholder="Catatan tambahan"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Alasan Koreksi (Opsional — Dicatat ke Log)</label>
            <input
              type="text"
              value={reason}
              onChange={e => setReason(e.target.value)}
              className="w-full p-2 border rounded-md text-xs"
              placeholder="Contoh: Ternyata disetor langsung ke BCA, bukan titip owner"
            />
          </div>

          {(formError || (balanceBlockCheck && !balanceBlockCheck.ok)) && (
            <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-700 font-medium">
              {formError || balanceBlockCheck?.message}
            </div>
          )}

          {showWarningConfirm && periodWarnings.length > 0 && (
            <div className="p-3 bg-amber-50 border border-amber-300 rounded-lg text-xs text-amber-900 space-y-2">
              <p className="font-bold">Perhatian Periode Tertutup:</p>
              <ul className="list-disc pl-4 space-y-1">
                {periodWarnings.map((w, idx) => (
                  <li key={idx}>{w}</li>
                ))}
              </ul>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowWarningConfirm(false)}
                  className="px-3 py-1.5 rounded bg-white border border-amber-300 text-amber-900 font-semibold"
                >
                  Periksa Lagi
                </button>
                <button
                  type="button"
                  disabled={isSaving || Boolean(balanceBlockCheck && !balanceBlockCheck.ok)}
                  onClick={() => void submitEdit(true)}
                  className="px-3 py-1.5 rounded bg-amber-600 text-white font-bold hover:bg-amber-700 disabled:opacity-50"
                >
                  Lanjutkan Simpan Koreksi
                </button>
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-3 border-t">
            <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg bg-gray-200 text-sm font-semibold">
              Batal
            </button>
            <button type="submit" disabled={isSaving || Boolean(balanceBlockCheck && !balanceBlockCheck.ok)} className="px-4 py-2 rounded-lg bg-pink-600 text-white text-sm font-bold hover:bg-pink-700 disabled:opacity-50">
              {isSaving ? 'Menyimpan...' : 'Simpan Koreksi'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
// --- END: EDIT SETOR LOG MODAL ---

// --- START: CASH DRAWER HISTORY MODAL ---
const CashDrawerHistoryModal: React.FC<{
  logs: CashDrawerLog[];
  nonCashAccounts?: PaymentMethod[];
  paymentMethods?: PaymentMethod[];
  accountBalancesMeta?: Record<string, AccountBalanceMeta>;
  ownerMonthlyClosings?: OwnerMonthlyClosing[];
  storeCashSnapshot?: StoreCashSnapshot;
  canEditSetor?: boolean;
  onClose: () => void;
  onUpdateLog?: (
    logId: string,
    payload: {
      depositMode: 'owner_hold' | 'bank_account' | 'owner_prive';
      depositToAccountId?: string;
      depositToAccountName?: string;
      recipient: string;
      notes?: string;
    },
    auditMeta?: { reason?: string; warningAcknowledged?: string[] }
  ) => Promise<boolean>;
  onDeleteLog: (logId: string) => Promise<void>;
}> = ({
  logs,
  nonCashAccounts = [],
  paymentMethods = [],
  accountBalancesMeta = {},
  ownerMonthlyClosings = [],
  storeCashSnapshot,
  canEditSetor = false,
  onClose,
  onUpdateLog,
  onDeleteLog,
}) => {
  const [filterType, setFilterType] = useState<'Semua' | 'Setor' | 'Penyesuaian Kas Awal'>('Semua');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [editingLog, setEditingLog] = useState<CashDrawerLog | null>(null);

  const filteredLogs = useMemo(() => {
    return logs.filter(l => filterType === 'Semua' || l.type === filterType);
  }, [logs, filterType]);

  const summary = useMemo(() => {
    const setorLogs = filteredLogs.filter(l => l.type === 'Setor');
    return {
      totalDeposited: setorLogs.reduce((s, l) => s + l.depositAmount, 0),
      totalDiscrepancy: setorLogs.reduce((s, l) => s + (l.discrepancy || 0), 0),
      countSetor: setorLogs.length,
    };
  }, [filteredLogs]);

  const handleDeleteClick = async (e: React.MouseEvent, log: CashDrawerLog) => {
    e.stopPropagation();
    const isLatest = logs[0]?.id === log.id;
    const msg = isLatest
      ? `Batalkan log terbaru (${log.type} - ${formatDateTime(log.timestamp)}) dan kembalikan posisi Kas Akhir (Laci) ke kondisi sebelumnya?`
      : `Hapus catatan riwayat (${log.type} - ${formatDateTime(log.timestamp)}) ini?`;
    if (window.confirm(msg)) {
      await onDeleteLog(log.id);
    }
  };

  return (
    <div className="fixed inset-0 bg-black bg-opacity-60 z-50 flex justify-center items-center p-4" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-2xl p-6 w-full max-w-4xl max-h-[90vh] flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="flex justify-between items-center border-b pb-3 mb-4">
          <div>
            <h3 className="text-xl font-bold text-gray-800">Log Kas Laci & Riwayat Setoran</h3>
            <p className="text-xs text-gray-500 mt-0.5">Rekam jejak setor dana (titipan owner / bank / prive) dan penyesuaian kas awal periode.</p>
          </div>
          <button onClick={onClose} className="text-gray-500 hover:text-gray-800 text-2xl leading-none">&times;</button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
          <div className="p-3 bg-purple-50 border border-purple-200 rounded-lg">
            <p className="text-xs text-purple-700">Total Disetor</p>
            <p className="text-lg font-bold text-purple-800">{formatCurrency(summary.totalDeposited)}</p>
          </div>
          <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg">
            <p className="text-xs text-blue-700">Frekuensi Setor</p>
            <p className="text-lg font-bold text-blue-800">{summary.countSetor} Kali</p>
          </div>
          <div className={`p-3 border rounded-lg ${summary.totalDiscrepancy === 0 ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-amber-50 border-amber-200 text-amber-800'}`}>
            <p className="text-xs">Akumulasi Selisih Fisik</p>
            <p className="text-lg font-bold">{summary.totalDiscrepancy >= 0 ? `+${formatCurrency(summary.totalDiscrepancy)}` : formatCurrency(summary.totalDiscrepancy)}</p>
          </div>
        </div>

        <div className="flex items-center justify-between mb-3">
          <div className="flex space-x-2">
            {(['Semua', 'Setor', 'Penyesuaian Kas Awal'] as const).map(t => (
              <button
                key={t}
                onClick={() => setFilterType(t)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                  filterType === t ? 'bg-pink-600 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                }`}
              >
                {t}
              </button>
            ))}
          </div>
          <span className="text-xs text-gray-500">Menampilkan {filteredLogs.length} catatan</span>
        </div>

        <div className="flex-1 overflow-y-auto border rounded-lg">
          {filteredLogs.length > 0 ? (
            <table className="min-w-full text-sm">
              <thead className="bg-gray-50 sticky top-0">
                <tr>
                  <th className="py-2.5 px-3 text-left text-xs font-semibold text-gray-600">Waktu</th>
                  <th className="py-2.5 px-3 text-left text-xs font-semibold text-gray-600">Tipe & Periode</th>
                  <th className="py-2.5 px-3 text-right text-xs font-semibold text-gray-600">Saldo Sistem</th>
                  <th className="py-2.5 px-3 text-right text-xs font-semibold text-gray-600">Disetor</th>
                  <th className="py-2.5 px-3 text-right text-xs font-semibold text-gray-600">Sisa Laci</th>
                  <th className="py-2.5 px-3 text-left text-xs font-semibold text-gray-600">Selisih / Penerima</th>
                  <th className="py-2.5 px-3 text-center text-xs font-semibold text-gray-600">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {filteredLogs.map(log => {
                  const isExpanded = expandedId === log.id;
                  const isLatest = logs[0]?.id === log.id;
                  const isOwnerHold = log.depositMode === 'owner_hold' || log.depositToAccountId === OWNER_HOLD_ACCOUNT_ID;
                  const isBank = (log.depositMode === 'bank_account') || (!isOwnerHold && !!log.depositToAccountId);
                  return (
                    <React.Fragment key={log.id}>
                      <tr
                        onClick={() => setExpandedId(isExpanded ? null : log.id)}
                        className="hover:bg-gray-50 cursor-pointer"
                      >
                        <td className="py-2.5 px-3 whitespace-nowrap text-xs text-gray-700">
                          <div className="font-semibold">{formatDateTime(log.timestamp)}</div>
                          {log.operator && <div className="text-gray-400">Oleh: {log.operator}</div>}
                        </td>
                        <td className="py-2.5 px-3 text-xs">
                          <span className={`inline-block px-2 py-0.5 rounded-full font-semibold ${
                            log.type === 'Setor' ? 'bg-purple-100 text-purple-800' : 'bg-amber-100 text-amber-800'
                          }`}>
                            {log.type}
                          </span>
                          <div className="text-gray-500 mt-1">
                            {formatDate(log.periodStartDate)} – {formatDate(log.periodEndDate)}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap text-xs">
                          <div className="font-semibold text-gray-800">{formatCurrency(log.expectedCash)}</div>
                          {log.physicalCash !== undefined && (
                            <div className="text-gray-500">Fisik: {formatCurrency(log.physicalCash)}</div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap font-bold text-purple-700">
                          {log.type === 'Setor' ? formatCurrency(log.depositAmount) : '-'}
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap font-semibold text-gray-700">
                          {formatCurrency(log.remainingCash)}
                        </td>
                        <td className="py-2.5 px-3 text-xs">
                          {log.type === 'Setor' ? (
                            <>
                              <div className="font-medium text-gray-700">
                                Ke: {log.recipient || 'Owner'}
                                {isOwnerHold ? (
                                  <span className="ml-1.5 inline-block px-1.5 py-0.5 rounded bg-purple-100 text-purple-800 text-[10px] font-semibold">
                                    Titipan Owner (Uang Toko)
                                  </span>
                                ) : isBank && log.depositToAccountName ? (
                                  <span className="ml-1.5 inline-block px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 text-[10px] font-semibold">
                                    → {log.depositToAccountName}
                                  </span>
                                ) : (
                                  <span className="ml-1.5 inline-block px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 text-[10px] font-semibold">
                                    Prive / Keluar Usaha
                                  </span>
                                )}
                              </div>
                              {log.discrepancy !== undefined && log.discrepancy !== 0 && (
                                <span className={`inline-block mt-0.5 px-1.5 py-0.5 rounded text-[11px] font-semibold ${
                                  log.discrepancy > 0 ? 'bg-blue-100 text-blue-700' : 'bg-red-100 text-red-700'
                                }`}>
                                  Selisih: {log.discrepancy > 0 ? '+' : ''}{formatCurrency(log.discrepancy)}
                                </span>
                              )}
                            </>
                          ) : (
                            <span className="text-gray-600">{log.notes || 'Penyesuaian kas awal'}</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-center whitespace-nowrap">
                          <div className="inline-flex items-center space-x-1">
                            {log.type === 'Setor' && canEditSetor && onUpdateLog && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setEditingLog(log);
                                }}
                                className="p-1.5 text-gray-400 hover:text-indigo-600 hover:bg-indigo-50 rounded"
                                title="Edit Tujuan / Rekening Setor Dana"
                              >
                                <PencilIcon className="h-4 w-4" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={(e) => handleDeleteClick(e, log)}
                              className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded"
                              title={isLatest ? 'Batalkan Log Terbaru & Pulihkan Laci' : 'Hapus Catatan Log'}
                            >
                              <TrashIcon className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr className="bg-gray-50">
                          <td colSpan={7} className="px-4 py-3 text-xs text-gray-700 space-y-2">
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                              <div>Kas Awal: <strong>{formatCurrency(log.openingCash)}</strong></div>
                              <div>Tunai Masuk: <strong className="text-emerald-700">+{formatCurrency(log.cashInTotal)}</strong></div>
                              <div>Keluar Laci: <strong className="text-rose-700">-{formatCurrency(log.cashOutTotal)}</strong></div>
                              <div>Non-Tunai: <strong className="text-sky-700">{formatCurrency(log.nonCashTotal)}</strong></div>
                            </div>
                            {log.notes && <p className="text-gray-600">Catatan: <em>{log.notes}</em></p>}
                            {log.breakdownByMethod && Object.keys(log.breakdownByMethod).length > 0 && (
                              <div className="flex flex-wrap gap-1.5 pt-1">
                                {Object.entries(log.breakdownByMethod).map(([m, a]) => (
                                  <span key={m} className="bg-white border px-2 py-0.5 rounded text-[11px]">
                                    {m}: <strong>{formatCurrency(a as number)}</strong>
                                  </span>
                                ))}
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <div className="text-center py-12 text-gray-500 text-sm">Belum ada log kas atau riwayat setoran.</div>
          )}
        </div>
      </div>

      {editingLog && onUpdateLog && (
        <EditSetorLogModal
          log={editingLog}
          nonCashAccounts={nonCashAccounts}
          paymentMethods={paymentMethods}
          accountBalancesMeta={accountBalancesMeta}
          ownerMonthlyClosings={ownerMonthlyClosings}
          storeCashSnapshot={storeCashSnapshot}
          onClose={() => setEditingLog(null)}
          onSave={onUpdateLog}
        />
      )}
    </div>
  );
};
// --- END: CASH DRAWER HISTORY MODAL ---

// --- START: NEW SUMMARY MODAL ---
const SummaryInfoModal: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  title: string;
  type: 'payments' | 'receivables' | 'expenses' | 'finalCash' | 'initialCashInfo';
  onOpenSetor?: () => void;
  onOpenHistory?: () => void;
  onOpenInitialCash?: () => void;
  data: {
    payments?: { customer: string, orderId: string, methodName: string, amount: number, isCash?: boolean }[];
    receivables?: (ReceivableItem & { remaining: number })[];
    expenses?: ExpenseItem[];
    finalCashBreakdown?: { [key: string]: number };
    nonCashBreakdown?: { [key: string]: number };
    finalCashTotal?: number;
    openingCash?: number;
    cashInPeriod?: number;
    cashOutPeriod?: number;
    cashTransferNetPeriod?: number;
    nonCashTotal?: number;
    periodStartDate?: string;
    periodEndDate?: string;
  };
}> = ({ isOpen, onClose, title, type, data, onOpenSetor, onOpenHistory, onOpenInitialCash }) => {
  if (!isOpen) return null;

  const renderContent = () => {
    switch(type) {
      case 'initialCashInfo':
        return (
          <div className="space-y-4">
            <div className="p-4 bg-amber-50 border-l-4 border-amber-400 text-amber-800 rounded-r-lg">
              <p className="font-semibold">Informasi Kas Awal Periode Laci</p>
              <p className="text-sm mt-1">
                Kas Awal sebesar <strong>{formatCurrency(data.openingCash || 0)}</strong> adalah modal/sisa kas di laci sejak tanggal{' '}
                <strong>{data.periodStartDate ? formatDate(data.periodStartDate) : '-'}</strong>. Nilai ini akan terus berakumulasi dengan transaksi tunai harian sampai Anda menekan tombol <strong>Setor Dana</strong>.
              </p>
            </div>
            <div className="flex justify-end space-x-2">
              {onOpenHistory && (
                <button onClick={() => { onClose(); onOpenHistory(); }} className="px-4 py-2 text-sm font-semibold bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg">
                  Lihat Log Kas & Setoran
                </button>
              )}
              {onOpenInitialCash && (
                <button onClick={() => { onClose(); onOpenInitialCash(); }} className="px-4 py-2 text-sm font-semibold bg-pink-600 hover:bg-pink-700 text-white rounded-lg">
                  Ubah Kas Awal
                </button>
              )}
            </div>
          </div>
        );
      case 'payments':
        return (
          <table className="min-w-full text-sm">
            <thead className="bg-gray-50"><tr><th className="py-2 px-3 text-left">Pelanggan</th><th className="py-2 px-3 text-left">No Nota</th><th className="py-2 px-3 text-left">Sumber Dana</th><th className="py-2 px-3 text-right">Nominal</th></tr></thead>
            <tbody className="divide-y">{data.payments?.map((p, i) => (
              <tr key={i}>
                <td className="py-2 px-3">{p.customer}</td>
                <td className="py-2 px-3">{p.orderId}</td>
                <td className="py-2 px-3">
                  <span>{p.methodName}</span>
                  <span className={`ml-2 text-[10px] px-1.5 py-0.5 rounded font-semibold ${p.isCash ? 'bg-emerald-100 text-emerald-700' : 'bg-sky-100 text-sky-700'}`}>
                    {p.isCash ? 'Tunai (Laci)' : 'Non-Tunai'}
                  </span>
                </td>
                <td className="py-2 px-3 text-right">{formatCurrency(p.amount)}</td>
              </tr>
            ))}</tbody>
          </table>
        );
      case 'receivables':
        return (
          <table className="min-w-full text-sm">
            <thead className="bg-gray-50"><tr><th className="py-2 px-3 text-left">Pelanggan</th><th className="py-2 px-3 text-left">No Nota</th><th className="py-2 px-3 text-left">Status Produksi</th><th className="py-2 px-3 text-right">Sisa Tagihan</th></tr></thead>
            <tbody className="divide-y">{data.receivables?.map(r => (<tr key={r.id}><td className="py-2 px-3">{r.customer}</td><td className="py-2 px-3">{r.id}</td><td className="py-2 px-3">{r.productionStatus}</td><td className="py-2 px-3 text-right">{formatCurrency(Number(r.remaining))}</td></tr>))}</tbody>
          </table>
        );
      case 'expenses':
        return data.expenses && data.expenses.length > 0 ? (
          <table className="min-w-full text-sm">
            <thead className="bg-gray-50"><tr><th className="py-2 px-3 text-left">Nama</th><th className="py-2 px-3 text-left">Kategori</th><th className="py-2 px-3 text-right">Jumlah</th></tr></thead>
            <tbody className="divide-y">{data.expenses.map(e => (<tr key={e.id}><td className="py-2 px-3">{e.name}</td><td className="py-2 px-3">{e.category}</td><td className="py-2 px-3 text-right">{formatCurrency(e.amount)}</td></tr>))}</tbody>
          </table>
        ) : <p className="text-center text-gray-500 py-8 text-sm">Belum ada pengeluaran dari Kas Laci hari ini.</p>;
      case 'finalCash':
        return (
          <div className="space-y-4">
            <div className="p-4 bg-gradient-to-br from-fuchsia-50 to-purple-50 border border-purple-200 rounded-xl text-center">
              <p className="text-xs font-semibold text-purple-700 uppercase tracking-wide">
                Akumulasi Periode: {data.periodStartDate ? formatDate(data.periodStartDate) : '-'} s/d {data.periodEndDate ? formatDate(data.periodEndDate) : '-'}
              </p>
              <p className="text-3xl font-bold text-purple-700 mt-1">{formatCurrency(data.finalCashTotal || 0)}</p>
              <p className="text-xs text-purple-600 mt-1">Uang Tunai Seharusnya Ada di Laci Saat Ini</p>
            </div>

            <div className="bg-gray-50 border rounded-lg p-4 space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-gray-600">Kas Awal / Sisa Setoran Sebelumnya</span>
                <span className="font-semibold text-gray-800">{formatCurrency(data.openingCash || 0)}</span>
              </div>
              <div className="flex justify-between text-emerald-700">
                <span>(+) Pemasukan Tunai Masuk Laci (Periode)</span>
                <span className="font-semibold">+ {formatCurrency(data.cashInPeriod || 0)}</span>
              </div>
              <div className="flex justify-between text-rose-700">
                <span>(-) Pengeluaran dari Kas Laci (Periode)</span>
                <span className="font-semibold">- {formatCurrency(data.cashOutPeriod || 0)}</span>
              </div>
              {(data.cashTransferNetPeriod || 0) !== 0 && (
                <div className={`flex justify-between ${(data.cashTransferNetPeriod || 0) >= 0 ? 'text-blue-700' : 'text-amber-700'}`}>
                  <span>({(data.cashTransferNetPeriod || 0) >= 0 ? '+' : '-'}) Mutasi Laci / Pindah Akun</span>
                  <span className="font-semibold">
                    {(data.cashTransferNetPeriod || 0) >= 0
                      ? `+ ${formatCurrency(data.cashTransferNetPeriod || 0)}`
                      : `- ${formatCurrency(Math.abs(data.cashTransferNetPeriod || 0))}`}
                  </span>
                </div>
              )}
              <div className="border-t pt-2 flex justify-between font-bold text-gray-900">
                <span>Total Kas Akhir Laci</span>
                <span>{formatCurrency(data.finalCashTotal || 0)}</span>
              </div>
            </div>

            {data.finalCashBreakdown && Object.keys(data.finalCashBreakdown).length > 0 && (
              <div>
                <h4 className="font-semibold mb-2 text-sm text-gray-700">Rincian Tunai Masuk (Periode Ini):</h4>
                <div className="space-y-1.5">
                  {Object.entries(data.finalCashBreakdown).map(([method, amount]) => (
                    <div key={method} className="flex justify-between text-sm p-2 bg-emerald-50/60 border border-emerald-100 rounded-md">
                      <span className="text-gray-700">{method}</span>
                      <span className="font-semibold text-emerald-800">{formatCurrency(amount as number)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div>
              <h4 className="font-semibold mb-2 text-sm text-gray-700">
                Pemasukan Non-Tunai Periode Ini (Masuk Rekening / QRIS, Tidak ke Laci):
              </h4>
              {data.nonCashBreakdown && Object.keys(data.nonCashBreakdown).length > 0 ? (
                <div className="space-y-1.5">
                  {Object.entries(data.nonCashBreakdown).map(([method, amount]) => (
                    <div key={method} className="flex justify-between text-sm p-2 bg-sky-50 border border-sky-100 rounded-md">
                      <span className="text-sky-900">{method}</span>
                      <span className="font-semibold text-sky-800">{formatCurrency(amount as number)}</span>
                    </div>
                  ))}
                  <div className="flex justify-between text-xs font-bold text-sky-900 px-2 pt-1">
                    <span>Total Non-Tunai Periode Ini</span>
                    <span>{formatCurrency(data.nonCashTotal || 0)}</span>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-gray-500 bg-gray-50 p-2 rounded">Belum ada pembayaran Non-Tunai pada periode ini.</p>
              )}
            </div>

            <div className="flex justify-end space-x-2 pt-3 border-t">
              {onOpenHistory && (
                <button
                  onClick={() => { onClose(); onOpenHistory(); }}
                  className="px-4 py-2 text-sm font-semibold bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg"
                >
                  Log Kas & Setoran
                </button>
              )}
              {onOpenSetor && (
                <button
                  onClick={() => { onClose(); onOpenSetor(); }}
                  className="px-4 py-2 text-sm font-bold bg-purple-600 hover:bg-purple-700 text-white rounded-lg"
                >
                  Setor Dana
                </button>
              )}
            </div>
          </div>
        );
      default:
        return <p>Tidak ada data untuk ditampilkan.</p>;
    }
  };

  return (
    <div className="fixed inset-0 bg-black bg-opacity-60 z-50 flex justify-center items-center p-4" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-2xl p-6 w-full max-w-2xl max-h-[90vh] flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="flex justify-between items-center border-b pb-3 mb-4">
          <h3 className="text-xl font-bold text-gray-800">{title}</h3>
          <button onClick={onClose} className="text-gray-500 hover:text-gray-800 text-2xl leading-none">&times;</button>
        </div>
        <div className="flex-1 overflow-y-auto pr-2">
          {renderContent()}
        </div>
      </div>
    </div>
  );
};
// --- END: NEW SUMMARY MODAL ---

// --- START: RECEIVABLES NOTIFICATION POPUP ---
const ReceivablesNotificationPopup: React.FC<{ 
    notifications: NotificationItem[];
    onDismiss: (id: string) => void;
    onClosePopup: () => void;
}> = ({ notifications, onDismiss, onClosePopup }) => {
    
    const timeAgo = (isoDate: string) => {
        const seconds = Math.floor((new Date().getTime() - new Date(isoDate).getTime()) / 1000);
        let interval = seconds / 31536000;
        if (interval > 1) return Math.floor(interval) + " tahun lalu";
        interval = seconds / 2592000;
        if (interval > 1) return Math.floor(interval) + " bulan lalu";
        interval = seconds / 86400;
        if (interval > 1) return Math.floor(interval) + " hari lalu";
        interval = seconds / 3600;
        if (interval > 1) return Math.floor(interval) + " jam lalu";
        interval = seconds / 60;
        if (interval > 1) return Math.floor(interval) + " menit lalu";
        return "Baru saja";
    };
    
    return (
    <div 
        className="absolute top-full right-0 mt-2 w-[min(20rem,calc(100vw-1.5rem))] max-w-sm bg-white rounded-lg shadow-lg border z-50"
        aria-label="Notification Popup"
    >
        <div className="p-3 border-b">
            <h3 className="font-semibold text-gray-800">Notifikasi Piutang</h3>
        </div>
        <div className="py-2 max-h-96 overflow-y-auto">
            {notifications.length > 0 ? (
                notifications.map(item => (
                    <div 
                        key={item.id} 
                        className="px-3 py-1"
                    >
                        <div className={`flex items-start p-2 rounded-md relative group`}>
                            <div className="flex-shrink-0 mt-1">{item.icon}</div>
                            <div className="ml-3 flex-1">
                                <p className="text-sm text-gray-700 leading-tight">{item.text}</p>
                                <p className="text-xs text-gray-500 mt-1">{timeAgo(item.time)}</p>
                            </div>
                            <button 
                                onClick={(e) => {
                                    e.stopPropagation();
                                    onDismiss(item.id);
                                }} 
                                className="absolute top-1 right-1 text-gray-400 hover:text-gray-600 opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity text-lg" 
                                aria-label="Tutup notifikasi"
                            >
                                &times;
                            </button>
                        </div>
                    </div>
                ))
            ) : (
                <div className="text-center py-10 text-gray-500">
                    <p>Tidak ada notifikasi piutang.</p>
                </div>
            )}
        </div>
    </div>
)};
// --- END: RECEIVABLES NOTIFICATION POPUP ---

const BulkDueDateModal: React.FC<{
  itemCount: number;
  onClose: () => void;
  onConfirm: (newDueDate: string) => Promise<void> | void;
}> = ({ itemCount, onClose, onConfirm }) => {
    const [newDueDate, setNewDueDate] = useState(getLocalDateString());
    const [isSubmitting, setIsSubmitting] = useState(false);

    const handleConfirm = async () => {
        if (isSubmitting) return;
        setIsSubmitting(true);
        try {
            await onConfirm(newDueDate);
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <div className="fixed inset-0 bg-black bg-opacity-60 z-50 flex justify-center items-center p-4" onClick={isSubmitting ? undefined : onClose}>
            <div className="bg-white rounded-xl shadow-2xl p-6 w-full max-w-lg" onClick={e => e.stopPropagation()}>
                <div className="flex justify-between items-center border-b pb-3 mb-4">
                    <h3 className="text-xl font-bold text-gray-800">Ubah Jatuh Tempo Massal</h3>
                    <button onClick={onClose} disabled={isSubmitting} className="text-gray-500 hover:text-gray-800 text-2xl leading-none disabled:opacity-50">&times;</button>
                </div>

                <div className="space-y-4">
                    <p>Anda akan mengubah tanggal jatuh tempo untuk <strong>{itemCount} nota</strong> yang belum lunas (sesuai filter).</p>
                    
                    <div>
                        <label className="block text-sm font-medium text-gray-700">Tanggal Jatuh Tempo Baru</label>
                        <input 
                            type="date" 
                            value={newDueDate} 
                            disabled={isSubmitting}
                            onChange={e => setNewDueDate(e.target.value)} 
                            className="mt-1 w-full p-2 border rounded-md disabled:opacity-60" 
                        />
                    </div>
                </div>

                <div className="border-t pt-4 mt-6 flex justify-end space-x-3">
                    <button onClick={onClose} disabled={isSubmitting} className="bg-gray-200 text-gray-700 px-6 py-2 rounded-lg font-semibold hover:bg-gray-300 disabled:opacity-60">Batal</button>
                    <button onClick={handleConfirm} disabled={isSubmitting} className="bg-pink-600 text-white px-6 py-2 rounded-lg font-bold hover:bg-pink-700 disabled:bg-pink-300">
                        {isSubmitting ? 'Menyimpan...' : 'Simpan Perubahan'}
                    </button>
                </div>
            </div>
        </div>
    );
};


interface ReceivablesProps {
  receivables: ReceivableItem[];
  unprocessedOrders: SavedOrder[];
  allOrders: SavedOrder[];
  boardData: KanbanData;
  products: ProductData[];
  finishings: FinishingData[];
  customers: CustomerData[];
  categories: CategoryData[];
  expenses: ExpenseItem[];
  expenseMetadata?: Record<number, ExpenseMetadata>;
  supplierBills?: SupplierBill[];
  bankInstallments?: BankInstallment[];
  privateExpenses?: PrivateExpenseItem[];
  initialCash: number;
  cashDrawerState: CashDrawerState;
  cashDrawerLogs: CashDrawerLog[];
  cashTransfers?: CashTransferRecord[];
  accountBalancesMeta?: Record<string, AccountBalanceMeta>;
  ownerMonthlyClosings?: OwnerMonthlyClosing[];
  storeCashSnapshot?: StoreCashSnapshot;
  currentUserName?: string;
  userLevel?: UserLevel;
  isTenantOwner?: boolean;
  paymentMethods: PaymentMethod[];
  storeInfo?: StoreInfo;
  onUpdateInitialCash: (amount: number) => void;
  onUpdateCashDrawerInitial: (
    amount: number,
    periodStartDate?: string,
    notes?: string,
    settledOverride?: {
      rawCashInToday: number;
      rawCashOutToday: number;
      rawTransferInToday: number;
      rawTransferOutToday: number;
    },
    resolution?: CashDrawerInitialAdjustmentResolution
  ) => Promise<boolean | void>;
  onSetorCash: (payload: {
    depositAmount: number;
    physicalCash?: number;
    recipient: string;
    depositMode?: 'owner_hold' | 'bank_account' | 'owner_prive';
    depositToAccountId?: string;
    depositToAccountName?: string;
    notes?: string;
    summary: {
      periodStartDate: string;
      periodEndDate: string;
      openingCash: number;
      cashInTotal: number;
      cashOutTotal: number;
      nonCashTotal: number;
      expectedCash: number;
      rawCashInToday: number;
      rawCashOutToday: number;
      rawTransferInToday: number;
      rawTransferOutToday: number;
      breakdownByMethod: Record<string, number>;
    };
  }) => Promise<void>;
  onUpdateCashDrawerLog?: (
    logId: string,
    payload: {
      depositMode: 'owner_hold' | 'bank_account' | 'owner_prive';
      depositToAccountId?: string;
      depositToAccountName?: string;
      recipient: string;
      notes?: string;
    },
    auditMeta?: { reason?: string; warningAcknowledged?: string[] }
  ) => Promise<boolean>;
  onDeleteCashDrawerLog: (logId: string) => Promise<void>;
  onProcessPayment: (orderId: string, paymentDetails: Payment, newDiscount?: number, updatedItems?: OrderItemData[], newTotalAmount?: number) => Promise<void> | void;
  onPayUnprocessedOrder: (orderId: string, paymentDetails: Payment, newDiscount: number, updatedItems?: OrderItemData[], newTotalAmount?: number) => Promise<void> | void;
  onBulkProcessPayment: (allocations: BulkReceivableAllocation[], paymentDate: string, paymentMethodId: string) => Promise<void> | void;
  onUpdatePaidPayments?: (
    orderId: string,
    updatedPayments: Payment[],
    auditMeta?: { reason?: string; warningAcknowledged?: string[] }
  ) => Promise<boolean>;
  onUpdateDueDate: (orderId: string, newDueDate: string) => void;
  onBulkUpdateDueDate: (orderIds: string[], newDueDate: string) => Promise<void> | void;
  notificationSettings: NotificationSettings;
  legacyReceivables: LegacyReceivable[];
  onPayLegacyReceivable: (legacyItem: LegacyReceivable, paymentDetails: Payment, newDiscount: number) => Promise<void> | void;
  platformBranding?: PlatformBranding;
  isDemoMode?: boolean;
  tenantPublicSlug?: string | null;
  isFullHistoryLoaded?: boolean;
  externalSearchPreset?: { query: string; nonce: number } | null;
  onSearchHistory?: (params: {
    query?: string;
    customer?: string;
    status?: string;
    startDate?: string;
    endDate?: string;
    limit?: number;
  }) => Promise<HistorySearchSummary>;
  onOpenQRScanner?: () => void;
  getAccessToken?: () => Promise<string | null>;
  onRefreshReceivable?: (orderId: string) => Promise<void>;
}

const normalizeReceivablesSearchQuery = (raw: string): string => {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const url = new URL(trimmed);
      const entries = Array.from(url.searchParams.entries());
      for (const key of ['inv', 'nota', 'order', 'id']) {
        const matched = entries.find(([k, v]) => k.toLowerCase() === key && v.trim());
        if (matched) return matched[1].trim();
      }
    } catch {
      // Fallback to raw trimmed string
    }
  }
  return trimmed;
};

const priceLevelMap: Record<CustomerData['level'], keyof ProductData['price']> = {
    'End Customer': 'endCustomer',
    'Retail': 'retail',
    'Grosir': 'grosir',
    'Reseller': 'reseller',
    'Corporate': 'corporate'
};


const Receivables: React.FC<ReceivablesProps> = ({ 
    receivables, unprocessedOrders, allOrders, boardData, products, finishings, customers, categories, expenses, expenseMetadata = {}, supplierBills = [], bankInstallments = [], privateExpenses = [], initialCash, cashDrawerState, cashDrawerLogs, cashTransfers = [], accountBalancesMeta = {}, ownerMonthlyClosings = [], storeCashSnapshot, currentUserName, userLevel, isTenantOwner = false, paymentMethods, storeInfo, platformBranding,
    onProcessPayment, onPayUnprocessedOrder, onBulkProcessPayment, onUpdatePaidPayments, onUpdateInitialCash, onUpdateCashDrawerInitial, onSetorCash, onUpdateCashDrawerLog, onDeleteCashDrawerLog, onUpdateDueDate, onBulkUpdateDueDate, notificationSettings,
    legacyReceivables, onPayLegacyReceivable,
    isDemoMode = false, tenantPublicSlug = null, isFullHistoryLoaded = false, externalSearchPreset = null, onSearchHistory, onOpenQRScanner, getAccessToken, onRefreshReceivable
}) => {
  const canViewBillingInfo = Boolean(isTenantOwner || userLevel === 'Admin' || userLevel === 'Kasir');
  const [midtransAvailability, setMidtransAvailability] = useState<TenantOrderMidtransAvailabilityResponse | null>(null);

  useEffect(() => {
    if (isDemoMode || !getAccessToken || !canViewBillingInfo) {
      setMidtransAvailability(null);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const token = await getAccessToken();
        if (!token || cancelled) return;
        const resp = await fetch('/api/tenant/order-payments/availability', {
          method: 'GET',
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!resp.ok || cancelled) return;
        const data = (await resp.json()) as TenantOrderMidtransAvailabilityResponse;
        if (!cancelled) {
          setMidtransAvailability(data);
        }
      } catch {
        // Non-fatal: keep manual payment flow active
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isDemoMode, getAccessToken, canViewBillingInfo]);
  const storeBrand = resolveStoreBranding(storeInfo);
  const storeName = storeBrand.displayName;

  const buildPublicTrackingUrl = (invoiceId: string, itemIsLegacy?: boolean): string | null => {
    if (isDemoMode || itemIsLegacy) return null;
    const slugSource = (tenantPublicSlug || storeName || '').trim();
    if (!slugSource) return null;
    const baseLanding = typeof import.meta.env?.VITE_LANDING_PAGE_URL === 'string' && import.meta.env.VITE_LANDING_PAGE_URL.trim()
      ? import.meta.env.VITE_LANDING_PAGE_URL.trim()
      : 'https://app.nalamedia.com';
    return `${baseLanding.replace(/\/+$/, '')}/cek-order?toko=${encodeURIComponent(slugSource)}&inv=${encodeURIComponent(invoiceId)}`;
  };
  const storeShortTitle = storeBrand.receiptHeaderTitle;
  const storeAddress = storeBrand.address;
  const storePhone = storeBrand.phone;
  const storeEmail = storeBrand.email;
  const storeOpenHours = storeBrand.openHours;
  const storeLogoUrl = storeBrand.logoUrl;
  const storeSlogan = storeBrand.customSlogan;
  const nonCashMethods = useMemo(
    () => paymentMethods.filter(m => m.type !== 'Tunai'),
    [paymentMethods]
  );
  const [selectedOrder, setSelectedOrder] = useState<DisplayReceivable | null>(null);
  const [editingPaidOrder, setEditingPaidOrder] = useState<DisplayReceivable | null>(null);
  const [actionsMenu, setActionsMenu] = useState<string | null>(null);
  const [mobileActionsCardId, setMobileActionsCardId] = useState<string | null>(null);
  const actionsMenuRef = useRef<HTMLDivElement>(null);
  const [isFilterVisible, setIsFilterVisible] = useState(true);
  const [isBulkPayModalOpen, setBulkPayModalOpen] = useState(false);
  const [isInitialCashModalOpen, setInitialCashModalOpen] = useState(false);
  const [isSetorModalOpen, setSetorModalOpen] = useState(false);
  const [isHistoryModalOpen, setHistoryModalOpen] = useState(false);
  const [isBulkDueDateModalOpen, setBulkDueDateModalOpen] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [summaryModal, setSummaryModal] = useState<{
    type: 'payments' | 'receivables' | 'expenses' | 'finalCash' | 'initialCashInfo' | null;
    title: string;
  }>({ type: null, title: '' });
  const [editingDueDateId, setEditingDueDateId] = useState<string | null>(null);
  const [newDueDate, setNewDueDate] = useState('');
  
  // States for local notifications
  const [receivableNotifications, setReceivableNotifications] = useState<NotificationItem[]>([]);
  const [isNotificationsOpen, setNotificationsOpen] = useState(false);
  const notificationRef = useRef<HTMLDivElement>(null);
  const [copyToast, setCopyToast] = useState<{ message: string; phone?: string; customer?: string } | null>(null);
  const [docPreviewModal, setDocPreviewModal] = useState<{ title: string; filename: string; html: string } | null>(null);
  const [isDownloadingDocPdf, setIsDownloadingDocPdf] = useState(false);
  const docPreviewIframeRef = useRef<HTMLIFrameElement>(null);

  // Default filter: 30 hari terakhir & Semua Status
  const defaultStartDate = useMemo(() => {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() - 30);
    return getLocalDateString(d);
  }, []);

  // Filter states: Default 30 hari terakhir dan Semua Status
  const [filterSearch, setFilterSearch] = useState('');
  const [filterCustomer, setFilterCustomer] = useState('');
  const [customerSearchText, setCustomerSearchText] = useState('');
  const [isCustomerDropdownOpen, setIsCustomerDropdownOpen] = useState(false);
  const [hasTypedCustomerFilter, setHasTypedCustomerFilter] = useState(false);
  const [filterStatus, setFilterStatus] = useState<string>('');
  const [filterStartDate, setFilterStartDate] = useState(defaultStartDate);
  const [filterEndDate, setFilterEndDate] = useState('');
  const [quickFilter, setQuickFilter] = useState<ReceivableQuickFilter>('all');
  const [isSearchingHistory, setIsSearchingHistory] = useState(false);
  const [historySearchStatus, setHistorySearchStatus] = useState<{
    tone: 'info' | 'success' | 'empty' | 'error';
    message: string;
  } | null>(null);

  const dueSoonThresholdDays = Math.max(1, Number(notificationSettings?.receivableDueSoonDays ?? 3));
  const todayYmd = getLocalDateString();

  useEffect(() => {
    setCustomerSearchText(filterCustomer);
  }, [filterCustomer]);

  // Indexed Map untuk lookup order secara instan O(1) tanpa perulangan linier 15.000 data
  const ordersMap = useMemo(() => {
    const map = new Map<string, SavedOrder>();
    for (let i = 0; i < allOrders.length; i++) {
      map.set(allOrders[i].id, allOrders[i]);
    }
    return map;
  }, [allOrders]);

  const productsMap = useMemo(() => new Map(products.map(p => [p.id, p])), [products]);
  const categoriesMap = useMemo(() => new Map(categories.map(c => [c.name, c])), [categories]);
  const customersMap = useMemo(() => new Map(customers.map(c => [c.name, c])), [customers]);
  const finishingsMap = useMemo(() => new Map(finishings.map(f => [f.name, f])), [finishings]);

  const allDisplayItems: DisplayReceivable[] = useMemo(() => {
    const processedItems: DisplayReceivable[] = receivables.map(r => ({ ...r, isUnprocessed: false, isLegacy: false }));
    const receivableIds = new Set(receivables.map(r => r.id));

    const unprocessedOnlyItems: DisplayReceivable[] = unprocessedOrders
        .filter(order => !receivableIds.has(order.id))
        .map(order => ({
            id: order.id,
            customer: order.customer,
            amount: order.totalPrice,
            due: order.orderDate,
            paymentStatus: 'Belum Lunas',
            productionStatus: 'Dalam Antrian',
            payments: [],
            discount: 0,
            isUnprocessed: true,
            isLegacy: false,
        }));

    const legacyItems: DisplayReceivable[] = legacyReceivables.map(legacy => ({
        id: `legacy-${legacy.nota_id}`, // Use custom nota_id for display ID
        customer: legacy.customer,
        amount: legacy.amount,
        due: legacy.order_date,
        paymentStatus: 'Belum Lunas',
        productionStatus: 'Data Lama',
        payments: [],
        discount: 0,
        isUnprocessed: false,
        isLegacy: true,
        legacyData: legacy,
    }));

    return [...processedItems, ...unprocessedOnlyItems, ...legacyItems];
  }, [receivables, unprocessedOrders, legacyReceivables]);

  useEffect(() => {
    setCurrentPage(1);
  }, [filterSearch, filterCustomer, filterStatus, filterStartDate, filterEndDate, quickFilter]);

  useEffect(() => {
    if (!canViewBillingInfo && quickFilter !== 'all' && quickFilter !== 'ready_pickup') {
      setQuickFilter('all');
    }
  }, [canViewBillingInfo, quickFilter]);

  const customerFilterOptions = useMemo(() => {
    const map = new Map<string, { name: string; totalCount: number; unpaidCount: number; unpaidAmount: number }>();
    allDisplayItems.forEach(item => {
      const cur = map.get(item.customer) || {
        name: item.customer,
        totalCount: 0,
        unpaidCount: 0,
        unpaidAmount: 0,
      };
      cur.totalCount += 1;
      if (item.paymentStatus === 'Belum Lunas') {
        const paid = item.payments?.reduce((s, p) => s + p.amount, 0) || 0;
        const rem = Math.max(0, item.amount - (item.discount || 0) - paid);
        if (rem > 0) {
          cur.unpaidCount += 1;
          cur.unpaidAmount += rem;
        }
      }
      map.set(item.customer, cur);
    });
    return Array.from(map.values()).sort((a, b) =>
      a.name.localeCompare(b.name, 'id', { sensitivity: 'base' })
    );
  }, [allDisplayItems]);

  const liveSelectedOrder = useMemo(() => {
    if (!selectedOrder) return null;
    return allDisplayItems.find(item => item.id === selectedOrder.id) || selectedOrder;
  }, [selectedOrder, allDisplayItems]);

  const filteredCustomerOptions = useMemo(() => {
    if (!hasTypedCustomerFilter) return customerFilterOptions;
    const query = customerSearchText.trim().toLowerCase();
    if (!query) return customerFilterOptions;
    return customerFilterOptions.filter(c => c.name.toLowerCase().includes(query));
  }, [customerFilterOptions, customerSearchText, hasTypedCustomerFilter]);

  const matchesQuickFilter = useCallback(
    (item: DisplayReceivable, mode: ReceivableQuickFilter): boolean => {
      if (mode === 'all') return true;
      if (!canViewBillingInfo && mode !== 'ready_pickup') return true;
      const isUnpaid = item.paymentStatus === 'Belum Lunas';
      const isReadyPickup = item.productionStatus === 'Siap Ambil';
      const diffDays = getDiffDaysFromToday(item.due, todayYmd);

      switch (mode) {
        case 'overdue':
          return isUnpaid && diffDays !== null && diffDays < 0;
        case 'due_today':
          return isUnpaid && diffDays === 0;
        case 'due_soon':
          return isUnpaid && diffDays !== null && diffDays >= 0 && diffDays <= dueSoonThresholdDays;
        case 'ready_pickup':
          return isReadyPickup;
        case 'ready_unpaid':
          return isReadyPickup && isUnpaid;
        default:
          return true;
      }
    },
    [todayYmd, dueSoonThresholdDays, canViewBillingInfo]
  );

  const quickFilterCounts = useMemo(() => {
    const lowerCaseSearch = filterSearch.trim().toLowerCase();
    let overdue = 0;
    let dueToday = 0;
    let dueSoon = 0;
    let readyPickup = 0;
    let readyUnpaid = 0;

    for (let i = 0; i < allDisplayItems.length; i += 1) {
      const item = allDisplayItems[i];
      if (lowerCaseSearch && !item.id.toLowerCase().includes(lowerCaseSearch) && !item.customer.toLowerCase().includes(lowerCaseSearch)) {
        continue;
      }
      if (filterCustomer && item.customer !== filterCustomer) {
        continue;
      }

      const isReadyPickup = item.productionStatus === 'Siap Ambil';
      if (isReadyPickup) {
        readyPickup += 1;
      }
      if (canViewBillingInfo) {
        const isUnpaid = item.paymentStatus === 'Belum Lunas';
        const diffDays = getDiffDaysFromToday(item.due, todayYmd);
        if (isUnpaid && diffDays !== null) {
          if (diffDays < 0) overdue += 1;
          if (diffDays === 0) dueToday += 1;
          if (diffDays >= 0 && diffDays <= dueSoonThresholdDays) dueSoon += 1;
        }
        if (isReadyPickup && isUnpaid) {
          readyUnpaid += 1;
        }
      }
    }

    return { overdue, dueToday, dueSoon, readyPickup, readyUnpaid };
  }, [allDisplayItems, filterSearch, filterCustomer, todayYmd, dueSoonThresholdDays, canViewBillingInfo]);

  const handleSelectQuickFilter = useCallback(
    (nextMode: ReceivableQuickFilter) => {
      if (!canViewBillingInfo && nextMode !== 'all' && nextMode !== 'ready_pickup') {
        return;
      }
      if (nextMode === 'all' || nextMode === quickFilter) {
        setQuickFilter('all');
        setFilterStatus('');
        setFilterStartDate(defaultStartDate);
        setFilterEndDate('');
        return;
      }
      setQuickFilter(nextMode);
      // Buka batas tanggal otomatis agar nota lama (>30 hari) yang lewat tempo / siap ambil tidak tersembunyi
      setFilterStartDate('');
      setFilterEndDate('');
      if (nextMode === 'ready_pickup') {
        setFilterStatus('');
      } else {
        setFilterStatus('Belum Lunas');
      }
    },
    [quickFilter, defaultStartDate, canViewBillingInfo]
  );

  const filteredItems = useMemo(() => {
    const lowerCaseSearch = normalizeReceivablesSearchQuery(filterSearch).toLowerCase();
    const isQuickActive = quickFilter !== 'all';

    return allDisplayItems.filter(item => {
      // Lookup O(1) cepat menggunakan Map
      const order = ordersMap.get(item.id);
      const orderDate = item.isLegacy ? item.legacyData?.order_date : (order?.orderDate || item.due);

      if (lowerCaseSearch && !item.id.toLowerCase().includes(lowerCaseSearch) && !item.customer.toLowerCase().includes(lowerCaseSearch)) {
        return false;
      }
      if (filterCustomer && item.customer !== filterCustomer) {
        return false;
      }
      if (isQuickActive) {
        if (!matchesQuickFilter(item, quickFilter)) {
          return false;
        }
      } else {
        if (filterStatus && item.paymentStatus !== filterStatus) {
          return false;
        }
        if (filterStartDate && orderDate && orderDate < filterStartDate) {
          return false;
        }
        if (filterEndDate && orderDate && orderDate > filterEndDate) {
          return false;
        }
      }
      return true;
    }).sort((a, b) => {
        if (quickFilter === 'overdue' || quickFilter === 'due_today' || quickFilter === 'due_soon') {
          const dueCmp = (a.due || '9999-12-31').localeCompare(b.due || '9999-12-31');
          if (dueCmp !== 0) return dueCmp;
        }

        // Primary sort: non-legacy items first
        if (a.isLegacy && !b.isLegacy) return 1;
        if (!a.isLegacy && b.isLegacy) return -1;
        
        // Secondary sort: by ID (nota number) descending
        const idA = a.isLegacy ? a.legacyData!.id.toString() : a.id;
        const idB = b.isLegacy ? b.legacyData!.id.toString() : b.id;
        return idB.localeCompare(idA, undefined, { numeric: true });
    });
  }, [allDisplayItems, ordersMap, filterSearch, filterCustomer, filterStatus, filterStartDate, filterEndDate, quickFilter, matchesQuickFilter]);
  
  const paginatedItems = useMemo(() => {
    const startIndex = (currentPage - 1) * ITEMS_PER_PAGE;
    return filteredItems.slice(startIndex, startIndex + ITEMS_PER_PAGE);
  }, [filteredItems, currentPage]);

  const unpaidFilteredItems = useMemo(() => {
    return filteredItems.filter(r => r.paymentStatus === 'Belum Lunas');
  }, [filteredItems]);
  
  // Reset ke filter default: SEMUA status (Lunas & Belum Lunas) dalam 30 hari terakhir agar tetap cepat & anti-freeze
  const handleDefaultFilters = () => {
    setQuickFilter('all');
    setFilterSearch('');
    setFilterCustomer('');
    setFilterStatus('');
    setFilterStartDate(defaultStartDate);
    setFilterEndDate('');
    setHistorySearchStatus(null);
  };

  const handleFilterUnpaidLast30Days = () => {
    setQuickFilter('all');
    setFilterSearch('');
    setFilterCustomer('');
    setFilterStatus('Belum Lunas');
    setFilterStartDate(defaultStartDate);
    setFilterEndDate('');
    setHistorySearchStatus(null);
  };

  const handleSearchAcrossHistory = useCallback(async (
    overrideQuery?: string,
    options?: { skipArchiveIfLocalMatch?: boolean }
  ) => {
    const rawQuery = (overrideQuery !== undefined ? overrideQuery : filterSearch).trim();
    const activeQuery = normalizeReceivablesSearchQuery(rawQuery);
    const activeCustomer = overrideQuery !== undefined ? '' : filterCustomer;
    const isKeywordLookup = Boolean(activeQuery);

    if (isKeywordLookup) {
      // Saat mencari nota (termasuk hasil Scan QR / Ctrl+K), buka filter tanggal & status agar nota Lunas/lama langsung tampil
      setQuickFilter('all');
      setFilterStatus('');
      setFilterStartDate('');
      setFilterEndDate('');
      if (overrideQuery !== undefined || activeQuery !== rawQuery) {
        setFilterSearch(activeQuery);
        if (overrideQuery !== undefined) {
          setFilterCustomer('');
        }
      }
    }

    if (options?.skipArchiveIfLocalMatch && isKeywordLookup) {
      const lower = activeQuery.toLowerCase();
      const localMatches = allDisplayItems.filter(
        (item) =>
          item.id.toLowerCase().includes(lower) || item.customer.toLowerCase().includes(lower)
      );
      if (localMatches.length > 0) {
        setHistorySearchStatus({
          tone: 'success',
          message: `Menampilkan ${localMatches.length} nota untuk "${activeQuery}".`,
        });
        return;
      }
    }

    if (isDemoMode || !onSearchHistory) {
      setHistorySearchStatus({
        tone: 'info',
        message: 'Mode Demo sudah memuat seluruh data simulasi di layar.',
      });
      return;
    }

    if (!activeQuery && !activeCustomer && !filterStartDate && !filterEndDate) {
      setHistorySearchStatus({
        tone: 'info',
        message: 'Ketik No. Nota (mis. INV-1234), pilih pelanggan, atau tentukan rentang tanggal untuk mencari di riwayat lama.',
      });
      return;
    }

    setIsSearchingHistory(true);
    setHistorySearchStatus({
      tone: 'info',
      message: isKeywordLookup
        ? `Mencari "${activeQuery}" di seluruh riwayat database...`
        : 'Memuat data sesuai filter dari riwayat database...',
    });
    try {
      const res = await onSearchHistory({
        query: activeQuery || undefined,
        customer: activeCustomer || undefined,
        status: isKeywordLookup ? undefined : (filterStatus || undefined),
        startDate: isKeywordLookup ? undefined : (filterStartDate || undefined),
        endDate: isKeywordLookup ? undefined : (filterEndDate || undefined),
        limit: 200,
      });
      setHistorySearchStatus({
        tone: res.foundCount > 0 ? 'success' : 'empty',
        message: res.message || (res.foundCount > 0 ? `Ditemukan ${res.foundCount} nota.` : 'Tidak ditemukan data di riwayat.'),
      });
    } catch (err) {
      console.error('Error searching receivables history:', err);
      setHistorySearchStatus({
        tone: 'error',
        message: 'Gagal mencari data di riwayat database. Silakan coba lagi.',
      });
    } finally {
      setIsSearchingHistory(false);
    }
  }, [allDisplayItems, filterSearch, filterCustomer, filterStatus, filterStartDate, filterEndDate, isDemoMode, onSearchHistory]);

  useEffect(() => {
    if (!externalSearchPreset?.query) return;
    setIsFilterVisible(true);
    void handleSearchAcrossHistory(externalSearchPreset.query, { skipArchiveIfLocalMatch: true });
  }, [externalSearchPreset?.nonce]);

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (actionsMenuRef.current && !actionsMenuRef.current.contains(event.target as Node)) {
        setActionsMenu(null);
      }
      if (notificationRef.current && !notificationRef.current.contains(event.target as Node)) {
        setNotificationsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // --- Notification Generation for Receivables ---
  useEffect(() => {
    const generateNotifications = () => {
        const newNotifications: NotificationItem[] = [];
        const now = new Date();
        const today = new Date();
        today.setHours(0, 0, 0, 0);

        receivables.forEach(r => {
            if (r.paymentStatus === 'Belum Lunas') {
                const dueDate = new Date(r.due);
                dueDate.setHours(0, 0, 0, 0);
                const diffTime = dueDate.getTime() - today.getTime();
                const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

                if (notificationSettings.receivableOverdueAlert && diffDays < 0) {
                     newNotifications.push({
                        id: `overdue-${r.id}`,
                        icon: <ExclamationTriangleIcon className="h-5 w-5 text-red-500" />,
                        text: `Piutang '${r.customer}' (${r.id}) telah jatuh tempo.`,
                        time: now.toISOString(),
                        type: 'warning',
                    });
                } 
                else if (notificationSettings.receivableDueSoonAlert && diffDays >= 0 && diffDays <= notificationSettings.receivableDueSoonDays) {
                    newNotifications.push({
                        id: `due-soon-${r.id}`,
                        icon: <CreditCardIcon className="h-5 w-5 text-amber-500" />,
                        text: `Piutang '${r.customer}' (${r.id}) akan jatuh tempo dalam ${diffDays} hari.`,
                        time: now.toISOString(),
                        type: 'info',
                    });
                }
            }
        });
        
        setReceivableNotifications(newNotifications.sort((a,b) => b.time.localeCompare(a.time)));
    };
    generateNotifications();
  }, [receivables, notificationSettings]);

  const handleDismissNotification = useCallback((id: string) => {
      setReceivableNotifications(prev => prev.filter(n => n.id !== id));
  }, []);


  // Stats for cards & cumulative cash drawer
  const today = getLocalDateString();
  const periodStartDate = cashDrawerState.periodStartDate || today;
  const effectiveOpeningCash = cashDrawerState.openingCash ?? initialCash;

  const isCashPayment = useCallback((p: { methodId?: string; methodName?: string }): boolean => {
      if (p.methodId) {
          const matched = paymentMethods.find(m => m.id === p.methodId);
          if (matched) return matched.type === 'Tunai';
      }
      if (p.methodName) {
          const matchedByName = paymentMethods.find(m => m.name.toLowerCase() === p.methodName!.toLowerCase());
          if (matchedByName) return matchedByName.type === 'Tunai';
          const lower = p.methodName.toLowerCase();
          return lower.includes('tunai') || lower.includes('cash');
      }
      return true;
  }, [paymentMethods]);
  
  const paymentsToday = useMemo(() => {
    return receivables.reduce((total, receivable) => {
        const paymentsOnToday = receivable.payments?.filter(p => p.date === today) || [];
        const sumOfPayments = paymentsOnToday.reduce((sum, p) => sum + p.amount, 0);
        return total + sumOfPayments;
    }, 0);
  }, [receivables, today]);

  const receivablesTodayUnpaid = useMemo(() => {
      const todayOrderIds = new Set(allOrders.filter(o => o.orderDate === today).map(o => o.id));
      return allDisplayItems
          .filter(r => todayOrderIds.has(r.id) && r.paymentStatus === 'Belum Lunas')
          .reduce((sum, r) => {
              const totalPaid = r.payments?.reduce((pSum, p) => pSum + p.amount, 0) || 0;
              const remaining = r.amount - (r.discount || 0) - totalPaid;
              return sum + (remaining > 0 ? remaining : 0);
          }, 0);
  }, [allDisplayItems, allOrders, today]);

  const kasLaciOutflowsAll = useMemo(() => {
      const list: ExpenseItem[] = [];
      expenses.forEach(e => {
          const funding = expenseMetadata[e.id]?.fundingSource || 'Kas Laci';
          if (funding === 'Kas Laci') {
              list.push(e);
          }
      });
      supplierBills.forEach(bill => {
          bill.payments.forEach((p, idx) => {
              if (p.fundingSource === 'Kas Laci') {
                  list.push({
                      id: Number(`91${idx}${bill.supplierId}`) || Date.now() + idx,
                      name: `Bayar Tagihan ${bill.supplierName} (${bill.invoiceNumber})`,
                      category: 'Cicilan Pemasok (Kas Laci)',
                      amount: p.amount,
                      date: p.date,
                  });
              }
          });
      });
      bankInstallments.forEach(inst => {
          inst.payments.forEach((p, idx) => {
              if (p.fundingSource === 'Kas Laci') {
                  list.push({
                      id: Number(`92${idx}`) || Date.now() + idx,
                      name: `Cicilan Bank: ${inst.name}`,
                      category: 'Cicilan Bank (Kas Laci)',
                      amount: p.totalPaid,
                      date: p.date,
                  });
              }
          });
      });
      privateExpenses.forEach((pe, idx) => {
          if (pe.fundingSource === 'Kas Laci') {
              list.push({
                  id: Number(`93${idx}`) || Date.now() + idx,
                  name: pe.name,
                  category: `Pribadi/Lain-lain (Kas Laci)`,
                  amount: pe.amount,
                  date: pe.date,
              });
          }
      });
      return list;
  }, [expenses, expenseMetadata, supplierBills, bankInstallments, privateExpenses]);

  const expensesTodayDetails = useMemo(() => {
      return kasLaciOutflowsAll.filter(e => e.date === today);
  }, [kasLaciOutflowsAll, today]);

  const expensesToday = useMemo(() => {
      return expensesTodayDetails.reduce((sum, e) => sum + e.amount, 0);
  }, [expensesTodayDetails]);

  const cashMethodIds = useMemo(() => {
      const ids = new Set(paymentMethods.filter(m => m.type === 'Tunai').map(m => m.id));
      if (ids.size === 0) ids.add('cash-default');
      return ids;
  }, [paymentMethods]);

  const nonCashAccounts = useMemo(
      () => paymentMethods.filter(m => m.type !== 'Tunai'),
      [paymentMethods]
  );

  const cashDrawerMetrics = useMemo(() => {
      let rawCashInPeriod = 0;
      let rawCashInToday = 0;
      let nonCashPeriodTotal = 0;
      const cashBreakdown: Record<string, number> = {};
      const nonCashBreakdown: Record<string, number> = {};
      const allBreakdown: Record<string, number> = {};

      receivables.forEach(r => {
          r.payments?.forEach(p => {
              const cash = isCashPayment(p);
              if (p.date === today && cash) {
                  rawCashInToday += p.amount;
              }
              if (p.date >= periodStartDate && p.date <= today) {
                  allBreakdown[p.methodName] = (allBreakdown[p.methodName] || 0) + p.amount;
                  if (cash) {
                      rawCashInPeriod += p.amount;
                      cashBreakdown[p.methodName] = (cashBreakdown[p.methodName] || 0) + p.amount;
                  } else {
                      nonCashPeriodTotal += p.amount;
                      nonCashBreakdown[p.methodName] = (nonCashBreakdown[p.methodName] || 0) + p.amount;
                  }
              }
          });
      });

      let rawCashOutPeriod = 0;
      let rawCashOutToday = 0;
      kasLaciOutflowsAll.forEach(e => {
          if (e.date === today) {
              rawCashOutToday += e.amount;
          }
          if (e.date >= periodStartDate && e.date <= today) {
              rawCashOutPeriod += e.amount;
          }
      });

      let rawTransferInPeriod = 0;
      let rawTransferOutPeriod = 0;
      let rawTransferInToday = 0;
      let rawTransferOutToday = 0;
      cashTransfers.forEach(t => {
          const toIsCash = !!t.toAccountId && cashMethodIds.has(t.toAccountId);
          const fromIsCash = !!t.fromAccountId && cashMethodIds.has(t.fromAccountId);
          if (t.date === today) {
              if (toIsCash) rawTransferInToday += t.netAmount;
              if (fromIsCash) rawTransferOutToday += t.amount;
          }
          if (t.date >= periodStartDate && t.date <= today) {
              if (toIsCash) rawTransferInPeriod += t.netAmount;
              if (fromIsCash) rawTransferOutPeriod += t.amount;
          }
      });

      const cashInPeriod = Math.max(0, rawCashInPeriod - (cashDrawerState.settledCashInOnStartDate || 0));
      const cashOutPeriod = Math.max(0, rawCashOutPeriod - (cashDrawerState.settledCashOutOnStartDate || 0));
      const transferInPeriod = Math.max(0, rawTransferInPeriod - (cashDrawerState.settledCashTransferInOnStartDate || 0));
      const transferOutPeriod = Math.max(0, rawTransferOutPeriod - (cashDrawerState.settledCashTransferOutOnStartDate || 0));
      const cashTransferNetPeriod = transferInPeriod - transferOutPeriod;
      const finalCash = effectiveOpeningCash + cashInPeriod - cashOutPeriod + cashTransferNetPeriod;

      return {
          cashInPeriod,
          cashOutPeriod,
          cashTransferNetPeriod,
          rawCashInToday,
          rawCashOutToday,
          rawTransferInToday,
          rawTransferOutToday,
          nonCashPeriodTotal,
          cashBreakdown,
          nonCashBreakdown,
          allBreakdown,
          finalCash,
      };
  }, [receivables, kasLaciOutflowsAll, cashTransfers, cashMethodIds, isCashPayment, periodStartDate, today, cashDrawerState, effectiveOpeningCash]);

  const finalCash = cashDrawerMetrics.finalCash;

  const handleOpenPaymentModal = (order: DisplayReceivable) => {
    setSelectedOrder(order);
  };

  const handleClosePaymentModal = () => {
    setSelectedOrder(null);
  };
  
  const handleConfirmPayment = async (orderId: string, paymentDetails: Payment, discountAmount: number, updatedItems?: OrderItemData[], newTotalAmount?: number) => {
    const backdateCheck = checkBackdateAgainstOpening({
      txDate: paymentDetails.date,
      fundingAccountId: paymentDetails.methodId,
      fundingAccountName: paymentDetails.methodName,
      cashDrawerState,
      accountBalancesMeta,
      paymentMethods,
    });
    if (backdateCheck.isBackdated && !window.confirm(backdateCheck.warningMessage)) {
      return;
    }
    if (selectedOrder?.isLegacy && selectedOrder.legacyData) {
      await onPayLegacyReceivable(selectedOrder.legacyData, paymentDetails, discountAmount);
    } else if (selectedOrder?.isUnprocessed) {
      await onPayUnprocessedOrder(orderId, paymentDetails, discountAmount, updatedItems, newTotalAmount);
    } else {
      await onProcessPayment(orderId, paymentDetails, discountAmount, updatedItems, newTotalAmount);
    }
    handleClosePaymentModal();
  };
  
  const handleConfirmBulkPayment = async (
    allocations: BulkReceivableAllocation[],
    paymentDate: string,
    paymentMethodId: string
  ) => {
    if (allocations.length > 0) {
        const matchedMethod = paymentMethods.find(m => m.id === paymentMethodId);
        const backdateCheck = checkBackdateAgainstOpening({
          txDate: paymentDate,
          fundingAccountId: paymentMethodId,
          fundingAccountName: matchedMethod?.name,
          cashDrawerState,
          accountBalancesMeta,
          paymentMethods,
        });
        if (backdateCheck.isBackdated && !window.confirm(backdateCheck.warningMessage)) {
          return;
        }
        await onBulkProcessPayment(allocations, paymentDate, paymentMethodId);
    }
    setBulkPayModalOpen(false);
  };
  
  const handleConfirmBulkDueDateUpdate = async (newDueDate: string) => {
    const orderIdsToUpdate = unpaidFilteredItems.map(o => o.id);
    if (orderIdsToUpdate.length > 0) {
        await onBulkUpdateDueDate(orderIdsToUpdate, newDueDate);
    }
    setBulkDueDateModalOpen(false);
  };

  // --- START: Data calculations for Summary Modal ---
  const paymentsTodayDetails = useMemo(() => {
      const details: { customer: string, orderId: string, methodName: string, amount: number, isCash: boolean }[] = [];
      receivables.forEach(r => {
          r.payments?.forEach(p => {
              if (p.date === today) {
                  details.push({ customer: r.customer, orderId: r.id, methodName: p.methodName, amount: p.amount, isCash: isCashPayment(p) });
              }
          });
      });
      return details;
  }, [receivables, today, isCashPayment]);

  const receivablesTodayUnpaidDetails = useMemo(() => {
      const todayOrderIds = new Set(allOrders.filter(o => o.orderDate === today).map(o => o.id));
      return receivables
          .filter(r => todayOrderIds.has(r.id) && r.paymentStatus === 'Belum Lunas')
          .map(r => {
              const totalPaid = r.payments?.reduce((pSum, p) => pSum + p.amount, 0) || 0;
              const remaining = r.amount - (r.discount || 0) - totalPaid;
              return { ...r, remaining };
          })
          .filter(r => r.remaining > 0);
  }, [receivables, allOrders, today]);
  // --- END: Data calculations for Summary Modal ---

  const handlePrintReceipt = async (order: ReceivableItem) => {
    const fullOrder = ordersMap.get(order.id);
    if (!fullOrder) {
        alert("Detail order tidak ditemukan!");
        return;
    }
    const isLegacyOrder = Boolean((order as DisplayReceivable).isLegacy);
    const qrTrackingUrl = buildPublicTrackingUrl(order.id, isLegacyOrder);
    const qrPayload = qrTrackingUrl || order.id;
    const qrDataUrl = await generateQrDataUrl(qrPayload, 256, {
      margin: 2,
      errorCorrectionLevel: 'L',
    });
    const qrCaption = qrTrackingUrl ? 'Scan untuk lacak pesanan' : `Scan Nota: ${order.id}`;
    const receiptFooter = resolveReceiptFooter({
      storeFooter: storeInfo?.receiptFooter,
      platformFooter: platformBranding?.receiptFooter,
    });

    const totalPaid = order.payments?.reduce((sum, p) => sum + p.amount, 0) || 0;
    const subtotal = order.amount;
    const remainingAmount = subtotal - (order.discount || 0) - totalPaid;

    const { itemTotals } = resolveLockedOrderItemTotals(
        fullOrder.orderItems,
        subtotal,
        order.customer,
        productsMap,
        categoriesMap,
        customersMap,
        finishingsMap
    );

    const itemsHtml = fullOrder.orderItems.map((item, index) => {
        const product = products.find(p => p.id === item.productId);
        const category = categories.find(c => c.name === product?.category);
        const isArea = category?.unitType === 'Per Luas';
        const displayTotal = itemTotals[index] ?? 0;

        const detailsParts = [];
        if (isArea && parseFloat(item.length) > 0 && parseFloat(item.width) > 0) {
            detailsParts.push(`${item.length}m X ${item.width}m`);
        }
        detailsParts.push(`${item.qty} Pcs`);

        
        const detailsLine = detailsParts.join(' | ');

        const materialAndFinishing = [
            product?.name || 'N/A',
            (item.finishing && item.finishing !== 'Tanpa Finishing') ? item.finishing : ''
        ].filter(Boolean).join(' | ');

        return `
            <div style="margin-bottom: 4px;">
                <div class="bold">${index + 1}. ${item.description || product?.name || 'N/A'}</div>
                <div class="details-line">&nbsp;&nbsp;&nbsp;${materialAndFinishing}</div>
                <div class="details-line">&nbsp;&nbsp;&nbsp;${detailsLine} = ${new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(displayTotal)}</div>

            </div>
        `;
    }).join('');
    
    const discountRow = (order.discount || 0) > 0 ? `
        <tr>
            <td class="label">Diskon:</td>
            <td class="value">-${new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(order.discount!)}</td>
        </tr>
    ` : '';

    const receiptTitleFontSize =
      storeShortTitle.length > 13 ? '17px' : storeShortTitle.length > 10 ? '20px' : '24px';

    const printContent = `
        <html>
            <head>
                <title>Struk ${order.id}</title>
                <style>
  @page { size: 80mm auto; margin: 0; }
  body {
    font-family: sans-serif;
    font-size: 12px;
    color: #000;
    margin: 0;
    padding: 0; /* biar mepet kertas */
    width: 80mm; /* penuh selebar kertas */
    line-height: 1.3;
  }
  .container { width: 100%; box-sizing: border-box; }
  .center { text-align: center; }
  .bold { font-weight: bold; }
  .uppercase { text-transform: uppercase; }
  .h1 { font-size: ${receiptTitleFontSize}; font-weight: bold; margin: 0; padding: 0 2mm; line-height: 1.15; letter-spacing: -0.2px; max-width: 100%; box-sizing: border-box; overflow-wrap: break-word; word-break: break-word; }
  .larger-text { font-size: 14px; }
  .address { font-size: 11px; }
  .divider { border: 0; border-top: 1px dashed black; margin: 5px 0; }
  .details-line { line-height: 1.2; }
  .summary-table { width: 100%; }
  .summary-table td { padding: 1px 0; }
  .summary-table .label { text-align: left; }
  .summary-table .value { text-align: right; }
  p, div { margin: 0; padding: 0; word-wrap: break-word; }
</style>
            </head>
            <body>
                <div class="container">
                    <div class="center">
                        <div class="h1">${escapeHtml(storeShortTitle)}</div>
                    </div>
                    <div class="center">
                        ${storeAddress ? `<p class="address">${escapeHtml(storeAddress)}</p>` : ''}
                        ${storePhone ? `<p>Whatsapp: <b>${escapeHtml(storePhone)}</b></p>` : ''}
                        ${storeEmail ? `<p>Email: ${escapeHtml(storeEmail)}</p>` : ''}
                    </div>
                    <div class="divider"></div>
                    <div class="center">
                      <p class="larger-text bold uppercase">${escapeHtml(order.customer)}</p>
                    </div>
                    <div class="divider"></div>
                    <div>No. Nota : ${escapeHtml(order.id)}</div>
                    <div>Tanggal : ${new Date(fullOrder.orderDate).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}</div>
                    <div>Kasir : ${escapeHtml(currentUserName || 'Kasir')}</div>
                    <div class="divider"></div>
                    <p class="bold">No. Detail Pesanan</p>
                    <div class="divider"></div>
                    ${itemsHtml}
                    <div class="divider"></div>
                    <table class="summary-table">
                        <tr>
                            <td class="label bold">Subtotal:</td>
                            <td class="value bold">${new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(subtotal)}</td>
                        </tr>
                    </table>
                    <div class="divider"></div>
                    <table class="summary-table">
                        ${discountRow}
                        <tr>
                            <td class="label">Bayar:</td>
                            <td class="value">${new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(totalPaid)}</td>
                        </tr>
                        <tr>
                            <td class="label bold">Sisa:</td>
                            <td class="value bold">${new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(remainingAmount)}</td>
                        </tr>
                    </table>
                    ${nonCashMethods.length > 0 ? `
                    <div class="divider"></div>
                    <div class="center">
                        <p class="bold">Pembayaran Via Transfer</p>
                        ${nonCashMethods.map(m => `<p>${escapeHtml(m.name)}: ${escapeHtml(m.details)}</p>`).join('')}
                    </div>` : ''}
                    <div class="divider"></div>
                    <div class="center">
                        <p class="bold">PERHATIAN</p>
                        <p>Komplain lebih dari 1 hari tidak kami layani</p>
                        ${nonCashMethods.length > 0 ? '<p>Pembayaran hanya melalui rekening di atas.</p>' : ''}
                        <p class="bold">Terima Kasih</p>
                    </div>
                    ${qrDataUrl ? `
                    <div class="divider"></div>
                    <div class="center" style="margin-top:6px;">
                        <img src="${qrDataUrl}" alt="QR ${escapeHtml(order.id)}" style="width:32mm;height:32mm;display:block;margin:4px auto;image-rendering:pixelated;" />
                        <p style="font-size:10px;font-weight:bold;">${escapeHtml(qrCaption)}</p>
                    </div>` : ''}
                    ${receiptFooter.enabled && (receiptFooter.title || receiptFooter.subtitle) ? `
                    <div class="divider"></div>
                    <div class="center" style="margin-top:3px;font-size:10px;line-height:1.3;">
                        ${receiptFooter.title ? `<p>${escapeHtml(receiptFooter.title)}</p>` : ''}
                        ${receiptFooter.subtitle ? `<p class="bold">${escapeHtml(receiptFooter.subtitle)}</p>` : ''}
                    </div>` : ''}
                </div>
            </body>
        </html>
    `;
    await printHtmlViaIframe(printContent);
  };

  const handlePrintReceiptRawBT = (order: ReceivableItem) => {
    const fullOrder = ordersMap.get(order.id);
    if (!fullOrder) {
        alert("Detail order tidak ditemukan!");
        return;
    }
    const totalPaid = order.payments?.reduce((sum, p) => sum + p.amount, 0) || 0;
    const subtotal = order.amount;
    const discount = order.discount || 0;
    const netTotal = Math.max(0, subtotal - discount);
    const remainingAmount = Math.max(0, netTotal - totalPaid);

    const { itemTotals } = resolveLockedOrderItemTotals(
        fullOrder.orderItems,
        subtotal,
        order.customer,
        productsMap,
        categoriesMap,
        customersMap,
        finishingsMap
    );

    const escPosItems = fullOrder.orderItems.map((item, index) => {
        const product = products.find((p) => p.id === item.productId);
        const category = categories.find((c) => c.name === product?.category);
        const isArea = category?.unitType === 'Per Luas';
        const parts: string[] = [];
        if (isArea && parseFloat(item.length) > 0 && parseFloat(item.width) > 0) {
            parts.push(`${item.length}x${item.width}m`);
        }
        parts.push(`${item.qty} pcs`);
        if (item.finishing && item.finishing !== 'Tanpa Finishing') {
            parts.push(item.finishing);
        }
        return {
            name: `${index + 1}. ${item.description || product?.name || 'Item'}`,
            detail: parts.join(' | '),
            subtotal: itemTotals[index] ?? 0,
        };
    });

    const payload = buildEscPosReceiptText({
        storeName: storeShortTitle || storeName,
        storeAddress: storeAddress || undefined,
        storePhone: storePhone || undefined,
        orderId: order.id,
        customerName: order.customer,
        orderDate: new Date(fullOrder.orderDate).toLocaleDateString('id-ID', {
            day: 'numeric',
            month: 'short',
            year: 'numeric',
        }),
        cashierName: currentUserName || 'Kasir',
        items: escPosItems,
        subtotal,
        discount,
        total: netTotal,
        paid: totalPaid,
        remaining: remainingAmount,
        statusLabel: order.paymentStatus,
    });
    printViaRawBT(payload);
  };
  
  const handlePrintDotMatrixNota = (order: ReceivableItem) => {
    const fullOrder = ordersMap.get(order.id);
    if (!fullOrder) {
        alert("Detail order tidak ditemukan!");
        return;
    }

    const formatDate = (dateString: string) => new Date(dateString).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
    const totalPaid = order.payments?.reduce((sum, p) => sum + p.amount, 0) || 0;
    const remainingAmount = order.amount - (order.discount || 0) - totalPaid;

    const { itemTotals } = resolveLockedOrderItemTotals(
        fullOrder.orderItems,
        order.amount,
        order.customer,
        productsMap,
        categoriesMap,
        customersMap,
        finishingsMap
    );

    const itemsHtml = fullOrder.orderItems.map((item, index) => {
        const product = products.find(p => p.id === item.productId);
        const category = categories.find(c => c.name === product?.category);
        const isArea = category?.unitType === 'Per Luas';
        const itemTotal = itemTotals[index] ?? 0;

        const materialAndFinishing = [
            product?.name || 'N/A',
            (item.finishing && item.finishing !== 'Tanpa Finishing') ? item.finishing : ''
        ].filter(Boolean).join(' - ');

        return `
            <tr>
                <td style="text-align: center;">${index + 1}</td>
                <td>${escapeHtml(item.description || '-')}</td>
                <td>${escapeHtml(materialAndFinishing)}</td>
                <td>${isArea ? `${escapeHtml(String(item.length))}x${escapeHtml(String(item.width))}` : '-'}</td>
                <td style="text-align: center;">${item.qty}</td>
                <td class="currency">${new Intl.NumberFormat('id-ID').format(itemTotal)}</td>
            </tr>
        `;
    }).join('');

    const printContent = `
        <html>
            <head>
                <title>&nbsp;</title>
                <style>
                    @page {
                        size: 241mm 279mm;
                        margin: 0;
                    }
                    body {
                        font-family: sans-serif;
                        font-size: 9pt;
                        color: #000;
                        line-height: 1.2;
                    }
                    .nota-container {
                        width: 100%;
                        max-width: 220mm;
                        margin: auto;
                    }
                    .sub-header, .footer, .signatures {
                        display: flex;
                        justify-content: space-between;
                    }
                    .divider {
                        border: 0;
                        border-top: 1px dashed black;
                        margin: 0;
                    }
                    .sub-header { font-size: 8pt; }
                    .sub-header .nota-no {
                        font-weight: bold;
                        text-align: right;
                    }
                    table { margin-top: 0;
                        width: 100%;
                        border-collapse: collapse;
                        margin: 8px 0;
                        font-size: 8pt;
                    }
                    th {
                        border: 1px solid #555;
                        padding: 3px 4px;
                        text-align: left;
                        vertical-align: top;
                        background-color: #f0f0f0;
                    }
                    td {
                        border: 1px solid transparent;
                        padding: 3px 4px;
                        text-align: left;
                        vertical-align: top;
                    }
                    td.currency { text-align: right; }
                    .footer {
                        align-items: flex-end;
                        margin-top: 0;
                    }
                    .divider {
                        border: 0;
                        border-top: 1px dashed black;
                        margin: 0;
                    }
                    .footer-left {
                        font-size: 7pt;
                        max-width: 60%;
                    }
                    .footer-left p { margin: 0; }
                    .footer-right {
                        text-align: right;
                        font-size: 8pt;
                        min-width: 150px;
                    }
                    .summary-item {
                        display: flex;
                        justify-content: space-between;
                        margin-bottom: 1px;
                    }
                    .summary-divider {
                        border-top: 1px solid black;
                        margin: 4px 0;
                        width: 100%;
                    }
                    .signatures {
                        margin-top: 0;
                        display: flex;
                        justify-content: space-around;
                        text-align: center;
                        font-size: 8pt;
                    }
                </style>
            </head>
            <body>
                <div class="nota-container">
                    <div style="display: flex; justify-content: space-between; align-items: flex-start; padding-bottom: 8px; border-bottom: 1px dashed black;">
                        <div style="width: 60%;">
                            <h1 style="font-size: 16pt; font-weight: bold; margin: 0; padding: 0; line-height: 1.1;">
                                <span style="color: #000000;">${escapeHtml(storeName)}</span>
                            </h1>
                            ${storeSlogan ? `<p style="font-size: 8pt; font-weight: 600; margin: 2px 0 0 0;">${escapeHtml(storeSlogan)}</p>` : ''}
                            <p style="font-size: 8pt; margin-top: 4px; line-height: 1.2; margin: 0;">
                                ${storeAddress ? `${escapeHtml(storeAddress)}<br/>` : ''}
                                ${[storeEmail ? `Email: ${escapeHtml(storeEmail)}` : '', storePhone ? `Telp/WA: ${escapeHtml(storePhone)}` : ''].filter(Boolean).join(' | ')}
                            </p>
                        </div>
                        <div style="width: 40%; text-align: right; font-size: 10pt; line-height: 1.4;">
                            <p style="margin: 0;">Tanggal: ${formatDate(fullOrder.orderDate)}</p>
                            <p style="margin: 4px 0 0 0;">Kepada Yth,</p>
                            <p style="font-weight: bold; margin: 0; color: #000000;">${escapeHtml(order.customer)}</p>
                        </div>
                    </div>
                    <div class="sub-header">
                        <div class="kasir-info">
                            <p>NOTA :</p>
                        </div>
                        <div class="nota-no">
                            <p>${escapeHtml(order.id)}</p>
                        </div>
                    </div>
                    <table>
                        <thead>
                            <tr>
                                <th style="text-align: center;">No</th>
                                <th>Deskripsi</th>
                                <th>Bahan</th>
                                <th>Ukuran</th>
                                <th style="text-align: center;">Qty</th>
                                <th class="currency">Total</th>
                            </tr>
                        </thead>
                        <tbody>${itemsHtml}</tbody>
                    </table>
                    <div class="summary-divider"></div>
                    <div class="footer">
                        <div class="footer-left">
                            <p><strong>PERHATIAN:</strong></p>
                            ${nonCashMethods.length > 0 ? `
                              <p>Pembayaran resmi hanya melalui rekening terdaftar:</p>
                              <p>${nonCashMethods.map(m => `<strong>${escapeHtml(m.name)}:</strong> ${escapeHtml(m.details)}`).join(' | ')}</p>
                              <p>Pembayaran selain Nomor Rekening di atas bukan tanggung jawab kami.</p>
                            ` : '<p>Harap periksa nota &amp; pesanan Anda. Terima kasih.</p>'}
                        </div>
                        <div class="footer-right">
                            <div class="summary-item"><span>Sub Total :</span><span>${new Intl.NumberFormat('id-ID').format(order.amount)}</span></div>
                             ${(order.discount || 0) > 0 ? `<div class="summary-item"><span>Diskon :</span><span>-${new Intl.NumberFormat('id-ID').format(order.discount!)}</span></div>` : ''}
                            <div class="summary-item"><span>Bayar :</span><span>${new Intl.NumberFormat('id-ID').format(totalPaid)}</span></div>
                            <div class="summary-divider"></div>
                            <div class="summary-item"><span>Sisa :</span><span>${new Intl.NumberFormat('id-ID').format(remainingAmount)}</span></div>
                        </div>
                    </div>
                    <div class="signatures">
                        <div>Hormat Kami,</div>
                        <div>Penerima,</div>
                    </div>
                </div>
            </body>
        </html>
    `;
    
    void printHtmlViaIframe(printContent);
  };


  const buildWhatsAppMessage = (order: ReceivableItem) => {
    const fullOrder = ordersMap.get(order.id);
    const customerData = customers.find(c => c.name === order.customer);

    if (!fullOrder) {
        return null;
    }

    let phone = customerData?.contact ? customerData.contact.replace(/\D/g, '') : '';
    if (phone.startsWith('0')) {
        phone = '62' + phone.substring(1);
    }

    const { itemTotals } = resolveLockedOrderItemTotals(
        fullOrder.orderItems,
        order.amount,
        order.customer,
        productsMap,
        categoriesMap,
        customersMap,
        finishingsMap
    );

    const storeHeaderLines = [
        `*${storeName}*`,
        storeAddress || null,
        storePhone ? `Telp: ${storePhone}` : null,
    ].filter(Boolean).join('\n');
    const divider = '--------------------------------';
    
    const notaInfo = [
        `No Nota  : *${order.id}*`,
        `Tanggal  : ${new Date(fullOrder.orderDate).toLocaleDateString('id-ID', { day: '2-digit', month: '2-digit', year: 'numeric' })}`,
        `Kasir    : ${currentUserName || 'Kasir'}`,
        `Pelanggan: ${order.customer}`
    ].join('\n');

    const itemsInfo = fullOrder.orderItems.map((item, index) => {
        const product = products.find(p => p.id === item.productId);
        const category = categories.find(c => c.name === product?.category);
        const isArea = category?.unitType === 'Per Luas';
        const itemTotal = itemTotals[index] ?? 0;

        const pricePerUnit = item.qty > 0 ? itemTotal / item.qty : 0;

        const description = item.description || product?.name || 'Item';
        const size = isArea && parseFloat(item.length) > 0 && parseFloat(item.width) > 0 ? `${item.length}m x ${item.width}m\n` : '';
        const calculation = `  ${item.qty} x ${new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(pricePerUnit)} = ${new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(itemTotal)}`;
        
        return `${description}\n${size}${calculation}`;
    }).join(`\n${divider}\n`);
    
    const totalPaid = order.payments?.reduce((sum, p) => sum + p.amount, 0) || 0;
    const remainingAmount = order.amount - (order.discount || 0) - totalPaid;

    const summaryInfo = [
        `Total    : *${new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(order.amount)}*`,
        `Bayar    : ${new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(totalPaid)}`,
        `Sisa     : *${new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(remainingAmount)}*`
    ].join('\n');
    
    const thankYou = `Terima kasih atas pesanannya!`;

    const message = [
        storeHeaderLines,
        divider,
        notaInfo,
        divider,
        itemsInfo,
        divider,
        summaryInfo,
        divider,
        thankYou
    ].join('\n');

    return { message, phone, customerName: order.customer, contact: customerData?.contact };
  };

  const handleCopyWhatsApp = (order: ReceivableItem) => {
    const res = buildWhatsAppMessage(order);
    if (!res) {
        alert("Detail order tidak ditemukan.");
        return;
    }

    navigator.clipboard.writeText(res.message)
      .then(() => {
        setCopyToast({
            message: `Teks nota ${order.id} berhasil disalin! Silakan beralih ke tab WhatsApp Web dan tekan Ctrl+V (Paste) di chat pelanggan.`,
            phone: res.contact || res.phone,
            customer: res.customerName
        });
        setTimeout(() => setCopyToast(null), 6000);
      })
      .catch((err) => {
        console.error("Gagal menyalin teks: ", err);
        alert("Gagal menyalin ke clipboard.");
      });

    setActionsMenu(null);
  };

  const handleCopyOrderInfo = (order: ReceivableItem) => {
    const fullOrder = ordersMap.get(order.id);
    const customerData = customers.find(c => c.name === order.customer);

    if (!fullOrder) {
      alert("Detail order tidak ditemukan.");
      return;
    }

    // Format rincian item
    const itemsList = fullOrder.orderItems.map((item, idx) => {
      const product = products.find(p => p.id === item.productId);
      const category = categories.find(c => c.name === product?.category);
      const isArea = category?.unitType === 'Per Luas';
      const sizeStr = isArea && parseFloat(item.length) > 0 && parseFloat(item.width) > 0 ? ` (${item.length}x${item.width}m)` : '';
      const name = item.description || product?.name || 'Item Pesanan';
      return `  ${idx + 1}. ${name}${sizeStr} - ${item.qty} Pcs`;
    }).join('\n');

    // Status Produksi & Keterangan
    let statusProduksiText = `*${order.productionStatus}*`;
    let statusKeterangan = '';

    switch (order.productionStatus) {
      case 'Siap Ambil':
        statusProduksiText = '✅ *SIAP DIAMBIL*';
        statusKeterangan = [
          `Pesanan Anda sudah selesai diproses dan siap diambil di ${storeName}:`,
          storeAddress ? `📍 *${storeAddress}*` : null,
          storeOpenHours ? `🕒 Jam Buka: ${storeOpenHours}` : null,
          ``,
          `Jika ingin diambil oleh kurir/ojol atau ada pertanyaan, silakan hubungi kami.`,
        ].filter(item => item !== null).join('\n');
        break;
      case 'Proses Cetak':
        statusProduksiText = '⚙️ *PROSES CETAK & FINISHING*';
        statusKeterangan = `Pesanan Anda saat ini sedang dalam proses cetak & finishing di workshop kami. Kami akan infokan kembali begitu pesanan selesai dan siap diambil.`;
        break;
      case 'Dalam Antrian':
        statusProduksiText = '⏳ *DALAM ANTRIAN CETAK*';
        statusKeterangan = `Pesanan Anda sudah masuk dalam antrian cetak dan akan segera kami proses sesuai jadwal kerja.`;
        break;
      case 'Telah Dikirim':
        statusProduksiText = '📦 *TELAH DIKIRIM / DISERAHKAN*';
        statusKeterangan = `Pesanan Anda sudah diserahkan / dikirimkan. Terima kasih banyak telah mempercayakan kebutuhan cetak Anda di ${storeName}!`;
        break;
      default:
        statusProduksiText = `*${order.productionStatus}*`;
        statusKeterangan = `Untuk info lebih lanjut silakan tanyakan kepada Admin kami.`;
        break;
    }

    // Status Pembayaran
    const totalPaid = order.payments?.reduce((sum, p) => sum + p.amount, 0) || 0;
    const remainingAmount = order.amount - (order.discount || 0) - totalPaid;
    let paymentStatusText = '';
    if (remainingAmount <= 0) {
      paymentStatusText = '*LUNAS* ✅';
    } else {
      paymentStatusText = `*Belum Lunas* (Sisa Tagihan: *${new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(remainingAmount)}*)`;
    }

    const tglOrder = new Date(fullOrder.orderDate).toLocaleDateString('id-ID', { day: '2-digit', month: '2-digit', year: 'numeric' });
    const divider = '--------------------------------';

    const isLegacyOrder = Boolean((order as DisplayReceivable).isLegacy);
    const trackingUrl = (isDemoMode || isLegacyOrder || order.productionStatus === 'Telah Dikirim') ? null : buildPublicTrackingUrl(order.id, isLegacyOrder);

    const messageParts: (string | null | undefined)[] = [
      `Halo Kak *${order.customer}*,`,
      ``,
      `Update pesanan Anda di *${storeName}*:`,
      divider,
      `No. Nota    : *${order.id}*`,
      `Tgl Order   : ${tglOrder}`,
      `Rincian     :\n${itemsList}`,
      `Status      : ${statusProduksiText}`,
      `Pembayaran  : ${paymentStatusText}`,
      divider,
      statusKeterangan,
      ``,
    ];

    if (trackingUrl) {
      messageParts.push(`Cek status pesanan online:`);
      messageParts.push(trackingUrl);
      messageParts.push(``);
    }

    messageParts.push(`Terima kasih! 🙏`);

    const message = messageParts.filter(item => item !== null && item !== undefined).join('\n');

    navigator.clipboard.writeText(message)
      .then(() => {
        setCopyToast({
          message: `Info order nota ${order.id} untuk ${order.customer} berhasil disalin! Silakan paste (Ctrl+V) di chat WhatsApp pelanggan.`,
          phone: customerData?.contact || undefined,
          customer: order.customer
        });
        setTimeout(() => setCopyToast(null), 6000);
      })
      .catch((err) => {
        console.error("Gagal menyalin teks: ", err);
        alert("Gagal menyalin info order ke clipboard.");
      });

    setActionsMenu(null);
  };

  const handleSendWhatsApp = (order: ReceivableItem) => {
    const res = buildWhatsAppMessage(order);
    if (!res || !res.phone) {
        alert("Informasi pelanggan atau nomor telepon tidak lengkap untuk membuka WhatsApp.");
        return;
    }

    const encodedMessage = encodeURIComponent(res.message);
    const whatsappUrl = `https://api.whatsapp.com/send/?phone=${res.phone}&text=${encodedMessage}`;

    window.open(whatsappUrl, '_blank');
    setActionsMenu(null);
  };
  
  const buildInvoiceHtml = (order: ReceivableItem): string | null => {
    const fullOrder = ordersMap.get(order.id);
    const customer = customers.find(c => c.name === order.customer);

    if (!fullOrder) {
        alert("Data order tidak lengkap.");
        return null;
    }

    const formatDateLong = (dateString: string) => new Date(dateString).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
    const totalPaid = order.payments?.reduce((sum, p) => sum + p.amount, 0) || 0;
    const totalTagihan = order.amount;
    const sisaTagihan = totalTagihan - (order.discount || 0) - totalPaid;

    const banks = paymentMethods.filter(m => m.type === 'Transfer Bank' || m.type === 'QRIS' || m.type === 'E-Wallet');

    const { itemTotals } = resolveLockedOrderItemTotals(
        fullOrder.orderItems,
        totalTagihan,
        order.customer,
        productsMap,
        categoriesMap,
        customersMap,
        finishingsMap
    );

    const itemsHtml = fullOrder.orderItems.map((item, index) => {
        const product = products.find(p => p.id === item.productId);
        const category = categories.find(c => c.name === product?.category);
        const isAreaBased = category?.unitType === 'Per Luas';
        const displayJumlah = itemTotals[index] ?? 0;
        const hargaSatuanFinal = item.qty > 0 ? displayJumlah / item.qty : 0;

        const materialAndFinishing = [
            product?.name || 'Item',
            (item.finishing && item.finishing !== 'Tanpa Finishing') ? item.finishing : ''
        ].filter(Boolean).join(' - ');

        return `
            <tr>
                <td class="col-center muted">${index + 1}</td>
                <td>
                    <div class="item-title">${escapeHtml(item.description || product?.name || 'Item')}</div>
                    <div class="item-sub">${escapeHtml(materialAndFinishing)}</div>
                </td>
                <td class="col-center muted">${isAreaBased ? `${escapeHtml(String(item.length))}x${escapeHtml(String(item.width))} m` : '-'}</td>
                <td class="col-center muted">${item.qty}</td>
                <td class="col-right muted">${formatCurrency(hargaSatuanFinal)}</td>
                <td class="col-right strong">${formatCurrency(displayJumlah)}</td>
            </tr>
        `;
    }).join('');

    const discountRow = (order.discount || 0) > 0 ? `
        <div class="sum-row">
            <span class="muted">Diskon</span>
            <span class="discount">-${formatCurrency(order.discount!)}</span>
        </div>
    ` : '';

    return `
        <!DOCTYPE html>
        <html lang="id">
        <head>
            <meta charset="UTF-8">
            <meta name="viewport" content="width=device-width, initial-scale=1.0">
            <title>Invoice ${escapeHtml(order.id)}</title>
            <style>
                * { box-sizing: border-box; }
                body {
                    margin: 0;
                    padding: 20px;
                    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
                    color: #1f2937;
                    background: #ffffff;
                    font-size: 13px;
                    line-height: 1.45;
                }
                .invoice-card {
                    max-width: 760px;
                    margin: 0 auto;
                    background: #ffffff;
                }
                .inv-header {
                    display: flex;
                    justify-content: space-between;
                    align-items: flex-start;
                    gap: 16px;
                    padding-bottom: 14px;
                    border-bottom: 2px solid #e5e7eb;
                }
                .brand-wrap {
                    display: flex;
                    align-items: flex-start;
                    gap: 12px;
                    max-width: 66%;
                }
                .brand-logo {
                    width: 48px;
                    height: 48px;
                    border-radius: 8px;
                    object-fit: contain;
                    border: 1px solid #e5e7eb;
                    background: #f9fafb;
                    flex-shrink: 0;
                }
                .brand-name { font-size: 20px; font-weight: 700; color: #111827; margin: 0; }
                .brand-slogan { font-size: 11px; font-weight: 600; color: #db2777; margin: 2px 0 0; }
                .brand-meta { font-size: 11px; color: #6b7280; margin: 6px 0 0; }
                .inv-title-wrap { text-align: right; }
                .inv-title { font-size: 26px; font-weight: 800; color: #1f2937; margin: 0; letter-spacing: 0.5px; }
                .inv-no { font-size: 13px; color: #6b7280; margin: 4px 0 0; }
                .inv-meta {
                    display: flex;
                    justify-content: space-between;
                    align-items: flex-start;
                    margin-top: 16px;
                    font-size: 13px;
                }
                .meta-label { font-weight: 700; color: #4b5563; margin: 0 0 2px; }
                .meta-cust { font-weight: 600; color: #111827; margin: 0; }
                .meta-sub { font-size: 11px; color: #6b7280; margin: 2px 0 0; }
                table { width: 100%; border-collapse: collapse; margin-top: 20px; font-size: 12.5px; }
                thead th {
                    background: #f9fafb;
                    color: #4b5563;
                    font-weight: 600;
                    padding: 10px 8px;
                    text-align: left;
                    border-bottom: 1px solid #e5e7eb;
                }
                tbody td {
                    padding: 10px 8px;
                    border-bottom: 1px solid #f3f4f6;
                    vertical-align: top;
                }
                .col-center { text-align: center !important; }
                .col-right { text-align: right !important; }
                .muted { color: #4b5563; }
                .strong { font-weight: 600; color: #111827; }
                .item-title { font-weight: 600; color: #111827; }
                .item-sub { font-size: 11px; color: #6b7280; margin-top: 2px; }
                .summary-wrap { display: flex; justify-content: flex-end; margin-top: 16px; }
                .summary-box { width: 320px; max-width: 100%; }
                .sum-row {
                    display: flex;
                    justify-content: space-between;
                    padding: 7px 0;
                    border-bottom: 1px solid #e5e7eb;
                }
                .discount { color: #ef4444; font-weight: 600; }
                .paid { color: #10b981; font-weight: 600; }
                .sum-final {
                    display: flex;
                    justify-content: space-between;
                    padding: 10px 12px;
                    background: #f9fafb;
                    border-radius: 6px;
                    margin-top: 8px;
                    font-size: 15px;
                    font-weight: 700;
                }
                .sum-final-amount { color: #db2777; }
                .inv-footer {
                    margin-top: 28px;
                    padding-top: 14px;
                    border-top: 1px solid #e5e7eb;
                    font-size: 11px;
                    color: #6b7280;
                }
                .bank-list { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 4px; }
                @media print {
                    body { padding: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
                }
            </style>
        </head>
        <body>
            <div class="invoice-card">
                <header class="inv-header">
                    <div class="brand-wrap">
                        ${storeLogoUrl ? `<img src="${escapeHtml(storeLogoUrl)}" alt="${escapeHtml(storeName)}" class="brand-logo" />` : ''}
                        <div>
                            <h1 class="brand-name">${escapeHtml(storeName)}</h1>
                            ${storeSlogan ? `<p class="brand-slogan">${escapeHtml(storeSlogan)}</p>` : ''}
                            <p class="brand-meta">
                                ${storeAddress ? `${escapeHtml(storeAddress)}<br/>` : ''}
                                ${[storeEmail ? `Email: ${escapeHtml(storeEmail)}` : '', storePhone ? `Telp/WA: ${escapeHtml(storePhone)}` : ''].filter(Boolean).join(' | ')}
                            </p>
                        </div>
                    </div>
                    <div class="inv-title-wrap">
                        <h2 class="inv-title">INVOICE</h2>
                        <p class="inv-no">${escapeHtml(order.id)}</p>
                    </div>
                </header>

                <section class="inv-meta">
                    <div>
                        <p class="meta-label">Ditagihkan kepada:</p>
                        <p class="meta-cust">${escapeHtml(customer?.name || order.customer || 'N/A')}</p>
                        ${customer?.contact ? `<p class="meta-sub">${escapeHtml(customer.contact)}</p>` : ''}
                    </div>
                    <div style="text-align:right;">
                        <p style="margin:0;"><span class="meta-label">Tanggal:</span> ${formatDateLong(fullOrder.orderDate)}</p>
                    </div>
                </section>

                <table>
                    <thead>
                        <tr>
                            <th class="col-center" style="width:7%;">No.</th>
                            <th style="width:41%;">Deskripsi</th>
                            <th class="col-center" style="width:15%;">Ukuran</th>
                            <th class="col-center" style="width:8%;">Qty</th>
                            <th class="col-right" style="width:14%;">Harga Satuan</th>
                            <th class="col-right" style="width:15%;">Jumlah</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${itemsHtml}
                    </tbody>
                </table>

                <section class="summary-wrap">
                    <div class="summary-box">
                        <div class="sum-row">
                            <span class="muted">Subtotal</span>
                            <span class="strong">${formatCurrency(totalTagihan)}</span>
                        </div>
                        ${discountRow}
                        <div class="sum-row">
                            <span class="muted">Sudah Dibayar</span>
                            <span class="paid">${formatCurrency(totalPaid)}</span>
                        </div>
                        <div class="sum-final">
                            <span>Sisa Tagihan</span>
                            <span class="sum-final-amount">${formatCurrency(sisaTagihan)}</span>
                        </div>
                    </div>
                </section>

                <footer class="inv-footer">
                    <p style="font-weight:700; margin:0 0 2px;">Informasi Pembayaran:</p>
                    <p style="margin:0;">Pembayaran resmi hanya melalui rekening yang tertera di bawah ini.</p>
                    <div class="bank-list">
                        ${banks.map(b => `<span><strong>${escapeHtml(b.name)}:</strong> ${escapeHtml(b.details)}</span>`).join('')}
                    </div>
                </footer>
            </div>
        </body>
        </html>
    `;
  };

  const handlePreviewInvoice = (order: ReceivableItem) => {
    const html = buildInvoiceHtml(order);
    if (!html) return;
    setDocPreviewModal({
        title: `Invoice ${order.id}`,
        filename: `invoice-${order.id}.pdf`,
        html,
    });
  };

  const handleDownloadInvoicePdfDirect = async (order: ReceivableItem) => {
    const html = buildInvoiceHtml(order);
    if (!html || isDownloadingDocPdf) return;
    setIsDownloadingDocPdf(true);
    try {
        const res = await downloadHtmlAsPdf({
            html,
            filename: `invoice-${order.id}.pdf`,
            orientation: 'portrait',
        });
        if (!res.ok) {
            alert(res.error || 'Gagal menyimpan file PDF invoice.');
        }
    } finally {
        setIsDownloadingDocPdf(false);
    }
  };

  const handleTriggerDocPreviewPrint = () => {
    if (!docPreviewModal) return;
    const win = docPreviewIframeRef.current?.contentWindow;
    if (win) {
        win.focus();
        win.print();
    } else {
        void printHtmlViaIframe(docPreviewModal.html);
    }
  };

  const handleSaveDocPreviewPdf = async () => {
    if (!docPreviewModal || isDownloadingDocPdf) return;
    setIsDownloadingDocPdf(true);
    try {
        const res = await downloadHtmlAsPdf({
            html: docPreviewModal.html,
            filename: docPreviewModal.filename,
            orientation: 'portrait',
        });
        if (!res.ok) {
            alert(res.error || 'Gagal menyimpan file PDF.');
        }
    } finally {
        setIsDownloadingDocPdf(false);
    }
  };

  const getPaymentStatusColor = (status: PaymentStatus) => {
    switch (status) {
      case 'Lunas': return 'bg-cyan-100 text-cyan-800';
      case 'Belum Lunas':
      default:
        return 'bg-yellow-100 text-yellow-800';
    }
  };

  const getProductionStatusColor = (status: ProductionStatusDisplay) => {
    switch (status) {
      case 'Telah Dikirim': return 'bg-gray-100 text-gray-800';
      case 'Siap Ambil': return 'bg-teal-100 text-teal-800';
      case 'Proses Cetak': return 'bg-pink-100 text-pink-800';
      case 'Data Lama': return 'bg-indigo-100 text-indigo-800';
      case 'Dalam Antrian':
      default:
        return 'bg-fuchsia-100 text-fuchsia-800';
    }
  };

  const handleStartEditDueDate = (item: ReceivableItem) => {
      setEditingDueDateId(item.id);
      setNewDueDate(item.due);
  };

  const handleSaveDueDate = (orderId: string) => {
      onUpdateDueDate(orderId, newDueDate);
      setEditingDueDateId(null);
  };
    const handlePrintCustomerReport = () => {
        if (!filterCustomer) {
            alert("Silakan pilih pelanggan dari filter terlebih dahulu.");
            return;
        }
        
        const reportPeriod = `Periode: ${filterStartDate ? formatDate(filterStartDate) : '...'} - ${filterEndDate ? formatDate(filterEndDate) : '...'}`;
        const reportTitle = 'Laporan Piutang Pelanggan';
        const reportItems = filteredItems.filter(r => r.customer === filterCustomer);

        const invoiceBlocks = reportItems.map(receivable => {
            const fullOrder = ordersMap.get(receivable.id);
            const orderDate = fullOrder ? fullOrder.orderDate : (receivable.isLegacy ? receivable.legacyData?.order_date : new Date().toISOString());
            const displayId = receivable.isLegacy && receivable.legacyData ? receivable.legacyData.nota_id : receivable.id;
            
            const paid = receivable.payments?.reduce((sum, p) => sum + p.amount, 0) || 0;
            const remaining = receivable.amount - (receivable.discount || 0) - paid;

            const invoiceHeader = `
                <div style="margin-top: 20px; margin-bottom: 5px; font-weight: bold; font-size: 11pt; border-bottom: 1px dashed #ccc; padding-bottom: 4px;">
                    No. Nota : ${displayId} <span style="font-weight: normal; margin-left: 10px;">(Tanggal Order : ${formatDate(orderDate as string)})</span>
                </div>`;

            let itemRows = '';
            
            if (fullOrder) {
                const { itemTotals } = resolveLockedOrderItemTotals(
                    fullOrder.orderItems,
                    receivable.amount,
                    receivable.customer,
                    productsMap,
                    categoriesMap,
                    customersMap,
                    finishingsMap
                );

                itemRows = fullOrder.orderItems.map((item, index) => {
                    const product = products.find(p => p.id === item.productId);
                    const category = categories.find(c => c.name === product?.category);
                    const isArea = category?.unitType === 'Per Luas';
                    const itemTotal = itemTotals[index] ?? 0;

                    const sizeStr = isArea ? `${item.length}m x ${item.width}m` : '';
                    const finishStr = item.finishing && item.finishing !== 'Tanpa Finishing' ? item.finishing : '';
                    const detailsString = [sizeStr, finishStr].filter(Boolean).join(' | ');
                    
                    const isFirstItem = index === 0;
                    const rowSpan = fullOrder.orderItems.length;

                    return `
                        <tr>
                            <td style="vertical-align: top; padding: 5px;">
                                <div style="font-weight: bold;">${item.description || ''}</div>
                                <div style="font-size: 9pt; color: #555;">${product?.name || 'Item'}</div>
                                <div style="font-size: 9pt; color: #555;">${detailsString || 'Polos'}</div>
                            </td>
                            <td style="text-align:center; vertical-align: top; padding: 5px;">${item.qty}</td>
                            <td class="currency" style="vertical-align: top; padding: 5px;">${formatCurrency(itemTotal)}</td>
                            ${isFirstItem ? `<td class="currency" rowspan="${rowSpan}" style="vertical-align: top; padding: 5px; font-weight: bold; border-left: 1px solid #eee;">${formatCurrency(receivable.amount)}</td>` : ''}
                            ${isFirstItem ? `<td class="currency" rowspan="${rowSpan}" style="vertical-align: top; padding: 5px; font-weight: bold; color: #d32f2f; border-left: 1px solid #eee;">${formatCurrency(remaining)}</td>` : ''}
                        </tr>
                    `;
                }).join('');
            } else if (receivable.isLegacy && receivable.legacyData) {
                 const item = receivable.legacyData;
                 const sizeStr = (item.length && item.width) ? `${item.length}m x ${item.width}m` : '';
                 
                 itemRows = `
                    <tr>
                        <td style="vertical-align: top; padding: 5px;">
                            <div style="font-weight: bold;">${item.description}</div>
                            <div style="font-size: 9pt; color: #555;">Data Lama</div>
                            <div style="font-size: 9pt; color: #555;">${sizeStr}</div>
                        </td>
                        <td style="text-align:center; vertical-align: top; padding: 5px;">${item.qty}</td>
                        <td class="currency" style="vertical-align: top; padding: 5px;">${formatCurrency(item.amount)}</td>
                        <td class="currency" style="vertical-align: top; padding: 5px; font-weight: bold; border-left: 1px solid #eee;">${formatCurrency(item.amount)}</td>
                        <td class="currency" style="vertical-align: top; padding: 5px; font-weight: bold; color: #d32f2f; border-left: 1px solid #eee;">${formatCurrency(remaining)}</td>
                    </tr>
                 `;
            }

            return `
                <div style="margin-bottom: 15px; page-break-inside: avoid;">
                    ${invoiceHeader}
                    <table style="width: 100%; border-collapse: collapse; margin-bottom: 5px; border: 1px solid #ddd;">
                        <thead>
                            <tr style="background-color: #f2f2f2; border-bottom: 1px solid #aaa;">
                                <th style="text-align: left; padding: 6px;">Deskripsi item</th>
                                <th style="text-align: center; width: 50px; padding: 6px;">Qty</th>
                                <th class="currency" style="width: 100px; padding: 6px;">Total Per item</th>
                                <th class="currency" style="width: 100px; padding: 6px;">Total Tagihan</th>
                                <th class="currency" style="width: 100px; padding: 6px;">Sisa</th>
                            </tr>
                        </thead>
                        <tbody>${itemRows}</tbody>
                    </table>
                </div>
            `;
        }).join('');

        const totalSisa = reportItems.reduce((sum, r) => {
            const paid = r.payments?.reduce((pSum, p) => pSum + p.amount, 0) || 0;
            const remaining = r.amount - (r.discount || 0) - paid;
            return sum + remaining;
        }, 0);

        const summaryHtml = `
            <div class="summary-box">
                <table style="width: 300px; float: right; border: none;">
                    <tr><td style="border:none; font-size: 12pt;">Total Sisa Tagihan:</td><td style="border:none; font-size: 12pt;" class="currency"><strong>${formatCurrency(totalSisa)}</strong></td></tr>
                </table>
            </div>`;

        const printContent = `
            <html>
                <head>
                    <title>${reportTitle} - ${filterCustomer}</title>
                    <style>
                        body { font-family: Arial, sans-serif; font-size: 9pt; color: #333; }
                        .page { width: 190mm; min-height: 270mm; padding: 10mm; margin: 5mm auto; background: white; }
                        .header, .customer-info, .summary { display: flex; justify-content: space-between; align-items: flex-start; }
                        .header h1 { font-size: 16pt; margin: 0; } .header h2 { font-size: 12pt; margin: 0; color: #555; }
                        hr { border: 0; border-top: 1px solid #ccc; margin: 8px 0; }
                        table { width: 100%; border-collapse: collapse; }
                        th, td { padding: 4px; text-align: left; vertical-align: top; border-bottom: 1px solid #eee; }
                        .currency { text-align: right; }
                        .summary-box { text-align: right; margin-top: 20px; padding-top: 10px; border-top: 2px solid #333; clear: both; }
                        small { color: #555; font-size: 8pt; }
                        @media print { .page { margin: 0; border: initial; border-radius: initial; width: initial; min-height: initial; box-shadow: initial; background: initial; page-break-inside: avoid; } }
                    </style>
                </head>
                <body>
                    <div class="page">
                        <div class="header">
                            <div>
                                <h2>${escapeHtml(storeName)}</h2>
                                ${storeAddress ? `<p style="font-size:8pt; margin:0;">${escapeHtml(storeAddress)}</p>` : ''}
                                ${storePhone ? `<p style="font-size:8pt; margin:0;">Telp/WA: ${escapeHtml(storePhone)}</p>` : ''}
                            </div>
                            <h1>${reportTitle}</h1>
                        </div>
                        <hr>
                        <div class="customer-info">
                            <strong>${escapeHtml(filterCustomer)}</strong>
                            <span>${reportPeriod}</span>
                        </div>
                        <hr>
                        
                        ${invoiceBlocks}

                        ${summaryHtml}
                        
                        ${nonCashMethods.length > 0 ? `
                        <div style="clear: both; margin-top: 40px; font-size: 9pt;">
                            <hr>
                            <strong>Informasi Pembayaran:</strong><br>
                            ${nonCashMethods.map(m => `${escapeHtml(m.name)}: ${escapeHtml(m.details)}`).join(' | ')}
                        </div>` : ''}
                    </div>
                </body>
            </html>`;
        
        const safeCustomerSlug = filterCustomer.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
        setDocPreviewModal({
            title: `${reportTitle} - ${filterCustomer}`,
            filename: `laporan-piutang-${safeCustomerSlug || 'pelanggan'}.pdf`,
            html: printContent,
        });
    };


  return (
    <>
      <div className="hidden md:block bg-white rounded-xl shadow-sm border border-gray-200 px-4 py-3.5 sm:px-6 sm:py-4 mb-6">
        <h2 className="text-xl font-bold text-gray-900">Pembayaran</h2>
        <p className="text-xs sm:text-sm text-gray-600 mt-0.5">
          Kelola tagihan, pelunasan nota, piutang pelanggan, serta kas laci dan setoran harian.
        </p>
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-2.5 md:gap-6 mb-4 md:mb-8">
        <StatCard 
            icon={<CurrencyDollarIcon />} 
            title="Kas Awal Periode" 
            value={formatCurrency(effectiveOpeningCash)}
            gradient="bg-gradient-to-br from-gray-500 to-gray-600"
            onClick={() => setSummaryModal({ type: 'initialCashInfo', title: `Kas Awal (Sejak ${formatDate(periodStartDate)})` })}
            tooltip="Saldo kas awal di laci pada awal periode berjalan"
        />
        <StatCard 
            icon={<CreditCardIcon />} 
            title="Pembayaran Hari Ini" 
            value={formatCurrency(paymentsToday)}
            gradient="bg-gradient-to-br from-green-500 to-emerald-500"
            onClick={() => setSummaryModal({ type: 'payments', title: 'Ringkasan Pembayaran Hari Ini' })}
            tooltip="Total pembayaran tagihan dan transaksi yang diterima pada hari ini"
        />
        <StatCard 
            icon={<ChartBarIcon />} 
            title="Piutang Hari Ini" 
            value={formatCurrency(receivablesTodayUnpaid)}
            gradient="bg-gradient-to-br from-amber-500 to-orange-500"
            onClick={() => setSummaryModal({ type: 'receivables', title: 'Piutang Order Hari Ini (Belum Lunas)' })}
            tooltip="Total nilai piutang atau tagihan baru yang tercatat pada hari ini"
        />
        <StatCard 
            icon={<ReceiptTaxIcon />} 
            title="Pengeluaran Laci Hari Ini" 
            value={formatCurrency(expensesToday)}
            gradient="bg-gradient-to-br from-rose-500 to-red-500"
            onClick={() => setSummaryModal({ type: 'expenses', title: 'Pengeluaran dari Kas Laci Hari Ini' })}
            tooltip="Total dana yang keluar dari kas laci untuk kebutuhan hari ini"
        />
        <div className="col-span-2 md:col-span-1">
          <StatCard 
              icon={<CurrencyDollarIcon />} 
              title="Kas Akhir (Laci)" 
              value={formatCurrency(finalCash)}
              gradient="bg-gradient-to-br from-fuchsia-500 to-purple-500"
              onClick={() => setSummaryModal({ type: 'finalCash', title: 'Rincian Kas Akhir Laci (Akumulatif)' })}
              tooltip="Perkiraan saldo kas yang tersisa di laci saat ini"
          />
        </div>
    </div>

      <div className="bg-white p-3.5 sm:p-6 rounded-xl shadow-md min-w-0">
        <div className="flex flex-wrap justify-between items-center gap-3 mb-4">
            <div className="min-w-0">
              <h2 className="text-xl font-bold">Daftar Pembayaran / Piutang</h2>
              <p className="text-xs text-gray-500 mt-0.5">
                Pantau status pembayaran nota, jatuh tempo, dan proses pelunasan tagihan pelanggan.
              </p>
            </div>
            <div className="flex items-center space-x-2">
                <div className="relative" ref={notificationRef}>
                  <button 
                    onClick={() => setNotificationsOpen(prev => !prev)}
                    className="relative p-2 text-gray-500 hover:text-gray-700 hover:bg-gray-100 rounded-full focus:outline-none"
                    aria-label="Notifikasi Piutang"
                    aria-haspopup="true"
                    aria-expanded={isNotificationsOpen}
                  >
                    <BellIcon />
                    {receivableNotifications.length > 0 && (
                      <span className="absolute top-0 right-0 h-2.5 w-2.5 mt-1 mr-1 bg-red-500 rounded-full border-2 border-white"></span>
                    )}
                  </button>
                  {isNotificationsOpen && (
                    <ReceivablesNotificationPopup 
                      notifications={receivableNotifications} 
                      onDismiss={handleDismissNotification} 
                      onClosePopup={() => setNotificationsOpen(false)}
                    />
                  )}
                </div>
                <button 
                  onClick={() => setIsFilterVisible(!isFilterVisible)}
                  className={`flex items-center space-x-2 px-4 py-2 rounded-lg text-sm font-semibold transition-colors ${
                    (filterStatus || filterStartDate || filterEndDate || filterCustomer || filterSearch)
                      ? 'bg-pink-100 text-pink-700 hover:bg-pink-200 border border-pink-300'
                      : 'text-gray-600 bg-gray-100 hover:bg-gray-200'
                  }`}
                >
                  <FilterIcon className="h-4 w-4" />
                  <span>Filter</span>
                  {(filterStatus || filterStartDate) && (
                    <span className="ml-1 px-1.5 py-0.5 text-xs bg-pink-600 text-white rounded-full font-bold">Aktif</span>
                  )}
                </button>
            </div>
        </div>

        <div className="flex flex-wrap md:flex-nowrap items-center gap-1.5 md:gap-2 md:overflow-x-auto md:whitespace-nowrap pb-1.5 mb-3">
          {([
            {
              key: 'all' as ReceivableQuickFilter,
              label: 'Semua',
              count: null,
              activeClass: 'bg-gray-800 text-white border-gray-800',
              idleClass: 'bg-gray-100 text-gray-700 border-gray-200 hover:bg-gray-200',
              badgeActive: 'bg-white/20 text-white',
              badgeIdle: 'bg-gray-200 text-gray-700',
            },
            {
              key: 'overdue' as ReceivableQuickFilter,
              label: 'Lewat Jatuh Tempo',
              count: quickFilterCounts.overdue,
              activeClass: 'bg-rose-600 text-white border-rose-600',
              idleClass: quickFilterCounts.overdue > 0 ? 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100' : 'bg-gray-50 text-gray-500 border-gray-200 hover:bg-gray-100',
              badgeActive: 'bg-white/20 text-white',
              badgeIdle: quickFilterCounts.overdue > 0 ? 'bg-rose-100 text-rose-800' : 'bg-gray-200 text-gray-600',
            },
            {
              key: 'due_today' as ReceivableQuickFilter,
              label: 'Jatuh Tempo Hari Ini',
              count: quickFilterCounts.dueToday,
              activeClass: 'bg-orange-600 text-white border-orange-600',
              idleClass: quickFilterCounts.dueToday > 0 ? 'bg-orange-50 text-orange-700 border-orange-200 hover:bg-orange-100' : 'bg-gray-50 text-gray-500 border-gray-200 hover:bg-gray-100',
              badgeActive: 'bg-white/20 text-white',
              badgeIdle: quickFilterCounts.dueToday > 0 ? 'bg-orange-100 text-orange-800' : 'bg-gray-200 text-gray-600',
            },
            {
              key: 'due_soon' as ReceivableQuickFilter,
              label: `Mepet (≤${dueSoonThresholdDays}h)`,
              count: quickFilterCounts.dueSoon,
              activeClass: 'bg-amber-600 text-white border-amber-600',
              idleClass: quickFilterCounts.dueSoon > 0 ? 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100' : 'bg-gray-50 text-gray-500 border-gray-200 hover:bg-gray-100',
              badgeActive: 'bg-white/20 text-white',
              badgeIdle: quickFilterCounts.dueSoon > 0 ? 'bg-amber-100 text-amber-900' : 'bg-gray-200 text-gray-600',
            },
            {
              key: 'ready_pickup' as ReceivableQuickFilter,
              label: 'Siap Ambil',
              count: quickFilterCounts.readyPickup,
              activeClass: 'bg-teal-600 text-white border-teal-600',
              idleClass: quickFilterCounts.readyPickup > 0 ? 'bg-teal-50 text-teal-700 border-teal-200 hover:bg-teal-100' : 'bg-gray-50 text-gray-500 border-gray-200 hover:bg-gray-100',
              badgeActive: 'bg-white/20 text-white',
              badgeIdle: quickFilterCounts.readyPickup > 0 ? 'bg-teal-100 text-teal-800' : 'bg-gray-200 text-gray-600',
            },
            {
              key: 'ready_unpaid' as ReceivableQuickFilter,
              label: 'Siap Ambil & Belum Lunas',
              count: quickFilterCounts.readyUnpaid,
              activeClass: 'bg-pink-600 text-white border-pink-600',
              idleClass: quickFilterCounts.readyUnpaid > 0 ? 'bg-pink-50 text-pink-700 border-pink-200 hover:bg-pink-100' : 'bg-gray-50 text-gray-500 border-gray-200 hover:bg-gray-100',
              badgeActive: 'bg-white/20 text-white',
              badgeIdle: quickFilterCounts.readyUnpaid > 0 ? 'bg-pink-100 text-pink-800' : 'bg-gray-200 text-gray-600',
            },
          ])
            .filter(chip => canViewBillingInfo || chip.key === 'all' || chip.key === 'ready_pickup')
            .map(chip => {
            const isActive = quickFilter === chip.key;
            return (
              <button
                key={chip.key}
                type="button"
                onClick={() => handleSelectQuickFilter(chip.key)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors shrink-0 ${
                  isActive ? chip.activeClass : chip.idleClass
                }`}
              >
                <span>{chip.label}</span>
                {chip.count !== null && (
                  <span className={`px-1.5 py-0.5 rounded-md text-[11px] font-bold tabular-nums ${isActive ? chip.badgeActive : chip.badgeIdle}`}>
                    {chip.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {quickFilter !== 'all' && (
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-gray-600 bg-gray-50 border border-gray-200 rounded-lg px-3 py-1.5">
            <span>
              Filter cepat aktif: <b className="text-gray-800">{filteredItems.length} nota</b> (batas tanggal 30 hari dibuka otomatis agar nota lama tetap terlihat).
            </span>
            <button
              type="button"
              onClick={() => handleSelectQuickFilter('all')}
              className="text-pink-600 font-semibold hover:underline whitespace-nowrap"
            >
              Reset ke Default
            </button>
          </div>
        )}

        {isFilterVisible && (
            <div className="bg-gray-50 p-4 rounded-lg mb-4 border">
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-6 gap-3">
                    <div className="flex items-center gap-1.5 md:col-span-2">
                        <input
                            type="text"
                            placeholder="Cari No. Nota (mis. INV-1234) / pelanggan..."
                            value={filterSearch}
                            onChange={e => setFilterSearch(e.target.value)}
                            onKeyDown={e => {
                                if (e.key === 'Enter') {
                                    e.preventDefault();
                                    void handleSearchAcrossHistory();
                                }
                            }}
                            className="w-full min-w-0 p-2 border rounded-md text-sm bg-white"
                        />
                        {onOpenQRScanner && (
                            <button
                                type="button"
                                onClick={onOpenQRScanner}
                                title="Scan QR nota untuk mengisi pencarian otomatis (terintegrasi Ctrl+K & arsip >30 hari)"
                                aria-label="Scan QR Nota"
                                className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-md border border-pink-200 bg-pink-50 text-pink-700 hover:bg-pink-100 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
                            >
                                <QrCodeIcon className="h-4 w-4" />
                                <span className="hidden sm:inline">Scan QR</span>
                            </button>
                        )}
                        {!isDemoMode && onSearchHistory && (
                            <button
                                type="button"
                                onClick={() => void handleSearchAcrossHistory()}
                                disabled={isSearchingHistory}
                                title="Tampilkan riwayat pembayaran dan tagihan sesuai kata kunci atau filter yang dipilih"
                                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md bg-pink-600 text-white text-xs font-semibold hover:bg-pink-700 disabled:bg-pink-300 whitespace-nowrap shrink-0"
                            >
                                {isSearchingHistory ? (
                                    <span className="h-3.5 w-3.5 rounded-full border-2 border-white/40 border-t-white animate-spin" aria-hidden="true" />
                                ) : (
                                    <MagnifyingGlassIcon className="h-3.5 w-3.5" />
                                )}
                                <span>{isSearchingHistory ? 'Mencari...' : 'Cari Riwayat'}</span>
                            </button>
                        )}
                    </div>
                    <div className="relative">
                        <input
                            type="text"
                            value={customerSearchText}
                            onChange={e => {
                                const val = e.target.value;
                                setCustomerSearchText(val);
                                setHasTypedCustomerFilter(true);
                                setIsCustomerDropdownOpen(true);
                                if (val === '') {
                                    setFilterCustomer('');
                                }
                            }}
                            onFocus={() => {
                                setHasTypedCustomerFilter(false);
                                setIsCustomerDropdownOpen(true);
                            }}
                            onBlur={() => {
                                setTimeout(() => {
                                    setIsCustomerDropdownOpen(false);
                                    setHasTypedCustomerFilter(false);
                                    setCustomerSearchText(filterCustomer);
                                }, 150);
                            }}
                            onKeyDown={e => {
                                if (e.key === 'Escape') {
                                    setIsCustomerDropdownOpen(false);
                                    setHasTypedCustomerFilter(false);
                                    setCustomerSearchText(filterCustomer);
                                } else if (e.key === 'Enter' && isCustomerDropdownOpen) {
                                    e.preventDefault();
                                    if (!customerSearchText.trim()) {
                                        setFilterCustomer('');
                                        setCustomerSearchText('');
                                        setIsCustomerDropdownOpen(false);
                                        setHasTypedCustomerFilter(false);
                                    } else if (filteredCustomerOptions.length > 0) {
                                        const picked = filteredCustomerOptions[0].name;
                                        setFilterCustomer(picked);
                                        setCustomerSearchText(picked);
                                        setIsCustomerDropdownOpen(false);
                                        setHasTypedCustomerFilter(false);
                                    }
                                }
                            }}
                            placeholder="Semua Pelanggan (ketik cari...)"
                            autoComplete="off"
                            className={`w-full p-2 border rounded-md bg-white text-sm ${filterCustomer || customerSearchText ? 'pr-7' : ''}`}
                        />
                        {(filterCustomer || customerSearchText) && (
                            <button
                                type="button"
                                onMouseDown={e => {
                                    e.preventDefault();
                                    setFilterCustomer('');
                                    setCustomerSearchText('');
                                    setHasTypedCustomerFilter(false);
                                    setIsCustomerDropdownOpen(false);
                                }}
                                title="Tampilkan Semua Pelanggan"
                                className="absolute inset-y-0 right-1.5 flex items-center px-1 text-gray-400 hover:text-gray-700 text-base leading-none"
                            >
                                &times;
                            </button>
                        )}
                        {isCustomerDropdownOpen && (
                            <ul className="absolute z-30 w-full bg-white border border-gray-300 rounded-md shadow-lg max-h-64 overflow-y-auto mt-1 text-sm">
                                <li
                                    onMouseDown={() => {
                                        setFilterCustomer('');
                                        setCustomerSearchText('');
                                        setHasTypedCustomerFilter(false);
                                        setIsCustomerDropdownOpen(false);
                                    }}
                                    className={`px-3 py-2 cursor-pointer border-b border-gray-100 font-semibold ${
                                        filterCustomer === '' ? 'bg-pink-50 text-pink-700' : 'text-gray-700 hover:bg-pink-50'
                                    }`}
                                >
                                    Semua Pelanggan ({customerFilterOptions.length})
                                </li>
                                {filteredCustomerOptions.length === 0 ? (
                                    <li className="px-3 py-2 text-xs text-gray-500">
                                        Pelanggan tidak ditemukan
                                    </li>
                                ) : (
                                    filteredCustomerOptions.map(c => (
                                        <li
                                            key={c.name}
                                            onMouseDown={() => {
                                                setFilterCustomer(c.name);
                                                setCustomerSearchText(c.name);
                                                setHasTypedCustomerFilter(false);
                                                setIsCustomerDropdownOpen(false);
                                            }}
                                            className={`px-3 py-2 cursor-pointer flex items-center justify-between gap-2 ${
                                                filterCustomer === c.name ? 'bg-pink-100 text-pink-900 font-semibold' : 'hover:bg-pink-50 text-gray-800'
                                            }`}
                                        >
                                            <span className="truncate">{c.name}</span>
                                            {c.unpaidCount > 0 && (
                                                <span className="text-[11px] text-rose-600 font-medium whitespace-nowrap shrink-0 tabular-nums">
                                                    {c.unpaidCount} blm lunas
                                                </span>
                                            )}
                                        </li>
                                    ))
                                )}
                            </ul>
                        )}
                    </div>
                    <select
                        value={filterStatus}
                        onChange={e => {
                            const val = e.target.value;
                            setFilterStatus(val);
                            if (quickFilter !== 'all') setQuickFilter('all');
                        }}
                        className="p-2 border rounded-md bg-white text-sm"
                    >
                        <option value="">Semua Status</option>
                        <option value="Lunas">Lunas</option>
                        <option value="Belum Lunas">Belum Lunas</option>
                    </select>
                    <input
                        type="date"
                        value={filterStartDate}
                        onChange={e => {
                            setFilterStartDate(e.target.value);
                            if (quickFilter !== 'all') setQuickFilter('all');
                        }}
                        className="p-2 border rounded-md text-sm text-gray-500 bg-white"
                    />
                    <input
                        type="date"
                        value={filterEndDate}
                        onChange={e => {
                            setFilterEndDate(e.target.value);
                            if (quickFilter !== 'all') setQuickFilter('all');
                        }}
                        className="p-2 border rounded-md text-sm text-gray-500 bg-white"
                    />
                </div>
                {historySearchStatus && (
                    <div
                        className={`mt-3 px-3 py-2 rounded-md text-xs flex flex-wrap items-center justify-between gap-2 border ${
                            historySearchStatus.tone === 'success'
                                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                : historySearchStatus.tone === 'error'
                                  ? 'bg-red-50 border-red-200 text-red-700'
                                  : historySearchStatus.tone === 'empty'
                                    ? 'bg-amber-50 border-amber-200 text-amber-800'
                                    : 'bg-blue-50 border-blue-200 text-blue-800'
                        }`}
                    >
                        <div className="flex items-center gap-2">
                            {isSearchingHistory && (
                                <span className="h-3.5 w-3.5 rounded-full border-2 border-blue-300 border-t-blue-700 animate-spin shrink-0" aria-hidden="true" />
                            )}
                            <span>{historySearchStatus.message}</span>
                        </div>
                        {!isSearchingHistory && (
                            <button
                                type="button"
                                onClick={() => setHistorySearchStatus(null)}
                                className="text-xs font-semibold underline opacity-80 hover:opacity-100"
                            >
                                Tutup
                            </button>
                        )}
                    </div>
                )}
                {!isDemoMode && !isFullHistoryLoaded && !historySearchStatus && filterStartDate && filterStartDate < defaultStartDate && onSearchHistory && (
                    <div className="mt-3 px-3 py-2 rounded-md text-xs bg-amber-50 border border-amber-200 text-amber-900 flex flex-wrap items-center justify-between gap-2">
                        <span>Rentang tanggal lebih lama dari 30 hari terakhir. Klik tombol di samping untuk memuat data riwayat pada periode tersebut.</span>
                        <button
                            type="button"
                            onClick={() => void handleSearchAcrossHistory()}
                            disabled={isSearchingHistory}
                            className="px-2.5 py-1 rounded bg-amber-600 text-white font-semibold hover:bg-amber-700 disabled:opacity-50 whitespace-nowrap"
                        >
                            Muat Periode Ini
                        </button>
                    </div>
                )}
                <div className="flex flex-wrap justify-between items-center mt-3 gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                         <button 
                            onClick={() => setInitialCashModalOpen(true)}
                            title="Atur atau perbarui saldo kas awal laci untuk periode kas saat ini"
                            className="bg-gray-600 text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-gray-700"
                        >
                            Kas Awal
                        </button>
                        <button
                            onClick={() => setSetorModalOpen(true)}
                            className="bg-purple-600 text-white px-4 py-2 rounded-lg text-sm font-bold hover:bg-purple-700 flex items-center space-x-1.5 shadow-sm"
                            title="Setor dana kas laci ke owner atau rekening bank dan mulai periode baru"
                        >
                            <ArrowUpTrayIcon className="h-4 w-4" />
                            <span>Setor Dana</span>
                        </button>
                        <button
                            onClick={() => setHistoryModalOpen(true)}
                            className="bg-indigo-50 text-indigo-700 border border-indigo-200 px-3.5 py-2 rounded-lg text-sm font-semibold hover:bg-indigo-100 flex items-center space-x-1.5"
                            title="Lihat riwayat pencatatan kas awal dan penyetoran dana laci"
                        >
                            <CalendarDaysIcon className="h-4 w-4" />
                            <span>Log Kas & Setoran ({cashDrawerLogs.length})</span>
                        </button>
                        <button 
                            onClick={() => setBulkPayModalOpen(true)}
                            className="bg-green-600 text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-green-700 disabled:bg-green-300 disabled:cursor-not-allowed"
                            disabled={!filterCustomer || unpaidFilteredItems.length === 0}
                            title="Proses pembayaran tagihan pelanggan secara langsung atau massal"
                        >
                            Bayar Langsung ({unpaidFilteredItems.length} Nota)
                        </button>
                        {filterStatus !== 'Lunas' && (
                             <button 
                                onClick={() => setBulkDueDateModalOpen(true)}
                                title="Perbarui tanggal jatuh tempo pada nota tagihan yang dipilih"
                                className="bg-amber-500 text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-amber-600 disabled:bg-amber-300 disabled:cursor-not-allowed"
                                disabled={unpaidFilteredItems.length === 0}
                            >
                                Ubah Jatuh Tempo ({unpaidFilteredItems.length} Nota)
                            </button>
                        )}
                        <button 
                            onClick={handlePrintCustomerReport}
                            title="Lihat rekapitulasi tagihan dan riwayat pembayaran per pelanggan"
                            className="bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-blue-700 disabled:bg-blue-300 disabled:cursor-not-allowed"
                            disabled={!filterCustomer}
                        >
                            Laporan Pelanggan
                        </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                        <button
                            onClick={handleDefaultFilters}
                            title="Reset ke tampilan bawaan: Semua Status dalam 30 hari terakhir"
                            className="text-xs text-gray-700 hover:text-pink-600 font-medium bg-gray-100 hover:bg-gray-200 px-2.5 py-1 rounded border"
                        >
                            Default (30 Hari Semua)
                        </button>
                        <span className="hidden sm:inline text-gray-300">|</span>
                        <button
                            onClick={handleFilterUnpaidLast30Days}
                            title="Saring khusus nota Belum Lunas dalam 30 hari terakhir"
                            className="text-xs text-pink-600 font-semibold hover:underline"
                        >
                            Belum Lunas (30 Hari)
                        </button>
                    </div>
                </div>
            </div>
        )}
        
        {/* Mobile Card List (< md) — bebas scroll horizontal, tanpa bergantung hover, patuh canViewBillingInfo */}
        <div className="md:hidden space-y-2.5">
          {paginatedItems.length > 0 ? (
            paginatedItems.map(item => {
              const order = ordersMap.get(item.id);
              const rawDate = item.isLegacy ? item.legacyData?.order_date : (order?.orderDate || item.due);
              const orderDate = rawDate ? new Date(rawDate).toLocaleDateString('id-ID') : 'N/A';
              const dueDiffDays =
                canViewBillingInfo && item.paymentStatus === 'Belum Lunas'
                  ? getDiffDaysFromToday(item.due, todayYmd)
                  : null;
              const remainingAmount =
                canViewBillingInfo && item.paymentStatus === 'Belum Lunas'
                  ? getReceivableRemaining(item)
                  : 0;
              const isActionsExpanded = mobileActionsCardId === item.id;

              return (
                <div
                  key={item.id}
                  className="bg-white border border-gray-200 rounded-xl p-3 shadow-sm space-y-2.5"
                >
                  {/* Header: No. Nota, Pelanggan & Status */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-gray-900 truncate">{item.id}</p>
                      <p className="text-sm font-semibold text-gray-800 leading-snug break-words mt-0.5">
                        {item.customer}
                      </p>
                      <p className="text-[11px] text-gray-500 mt-0.5">Order: {orderDate}</p>
                    </div>
                    <div className="flex flex-col items-end gap-1 flex-shrink-0">
                      <span
                        className={`px-2 py-0.5 inline-flex text-[11px] leading-4 font-semibold rounded-full ${getProductionStatusColor(item.productionStatus)}`}
                      >
                        {item.productionStatus}
                      </span>
                      {canViewBillingInfo && (
                        <span
                          className={`px-2 py-0.5 inline-flex text-[11px] leading-4 font-semibold rounded-full ${getPaymentStatusColor(item.paymentStatus)}`}
                        >
                          {item.paymentStatus}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Informasi Tagihan & Jatuh Tempo (khusus peran berhak canViewBillingInfo) */}
                  {canViewBillingInfo && (
                    <div className="bg-gray-50 rounded-lg p-2.5 border border-gray-100 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-[11px] text-gray-500">Total Tagihan</p>
                          <p className="text-sm font-bold text-gray-900 tabular-nums">
                            {formatCurrency(item.amount)}
                          </p>
                          {item.paymentStatus === 'Belum Lunas' &&
                            remainingAmount > 0 &&
                            remainingAmount < item.amount && (
                              <p className="text-[11px] font-semibold text-rose-600 tabular-nums">
                                Sisa {formatCurrency(remainingAmount)}
                              </p>
                            )}
                        </div>
                        <div className="text-right min-w-0">
                          <p className="text-[11px] text-gray-500">Jatuh Tempo</p>
                          {editingDueDateId === item.id ? (
                            <div className="flex items-center justify-end gap-1 mt-1">
                              <input
                                type="date"
                                value={newDueDate}
                                onChange={(e) => setNewDueDate(e.target.value)}
                                className="p-1 border rounded-md text-xs bg-white w-[126px]"
                              />
                              <button
                                type="button"
                                onClick={() => handleSaveDueDate(item.id)}
                                className="min-h-[30px] min-w-[30px] inline-flex items-center justify-center text-green-700 bg-green-100 rounded-md"
                                aria-label="Simpan jatuh tempo"
                              >
                                <CheckIcon className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingDueDateId(null)}
                                className="min-h-[30px] min-w-[30px] inline-flex items-center justify-center text-red-700 bg-red-100 rounded-md text-base leading-none"
                                aria-label="Batal ubah jatuh tempo"
                              >
                                &times;
                              </button>
                            </div>
                          ) : (
                            <div className="flex flex-wrap items-center justify-end gap-1 mt-0.5">
                              <span
                                className={`text-xs font-semibold tabular-nums ${
                                  item.paymentStatus === 'Lunas' ? 'text-gray-400 line-through' : 'text-gray-800'
                                }`}
                              >
                                {new Date(item.due).toLocaleDateString('id-ID')}
                              </span>
                              {dueDiffDays !== null && dueDiffDays < 0 && (
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-100 text-rose-700">
                                  Lewat {Math.abs(dueDiffDays)}h
                                </span>
                              )}
                              {dueDiffDays === 0 && (
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-orange-100 text-orange-700">
                                  Hari ini
                                </span>
                              )}
                              {dueDiffDays !== null && dueDiffDays > 0 && dueDiffDays <= dueSoonThresholdDays && (
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800">
                                  H-{dueDiffDays}
                                </span>
                              )}
                              {item.paymentStatus !== 'Lunas' && (
                                <button
                                  type="button"
                                  onClick={() => handleStartEditDueDate(item)}
                                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] leading-tight font-semibold text-blue-700 bg-blue-50 border border-blue-200 whitespace-nowrap"
                                  aria-label={`Ubah jatuh tempo ${item.id}`}
                                >
                                  <PencilIcon className="h-2.5 w-2.5 flex-shrink-0" />
                                  <span>Ubah</span>
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Baris Tombol Aksi Mobile (Ringkas 1 Baris, Tidak Membungkus 3 Baris) */}
                  {(() => {
                    const canPayUnpaid = canViewBillingInfo && item.paymentStatus === 'Belum Lunas';
                    const canEditPaid = Boolean(
                      canViewBillingInfo &&
                        item.paymentStatus === 'Lunas' &&
                        !item.isLegacy &&
                        !item.isUnprocessed &&
                        onUpdatePaidPayments
                    );
                    const hasPrimaryAction = canPayUnpaid || canEditPaid;
                    if (!hasPrimaryAction && item.isLegacy) return null;
                    return (
                      <div
                        className={`grid gap-1.5 pt-0.5 ${
                          hasPrimaryAction && !item.isLegacy ? 'grid-cols-2' : 'grid-cols-1'
                        }`}
                      >
                        {canPayUnpaid && (
                          <button
                            type="button"
                            onClick={() => handleOpenPaymentModal(item)}
                            className="h-8 px-2.5 rounded-lg bg-pink-600 hover:bg-pink-700 active:bg-pink-800 text-white text-[11px] font-semibold whitespace-nowrap inline-flex items-center justify-center transition-colors"
                          >
                            Bayar
                          </button>
                        )}
                        {canEditPaid && (
                          <button
                            type="button"
                            onClick={() => setEditingPaidOrder(item)}
                            className="h-8 px-2.5 rounded-lg border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[11px] font-semibold whitespace-nowrap inline-flex items-center justify-center gap-1 transition-colors"
                          >
                            <PencilIcon className="h-3 w-3 flex-shrink-0" />
                            <span>Edit Bayar</span>
                          </button>
                        )}
                        {!item.isLegacy && (
                          <button
                            type="button"
                            onClick={() =>
                              setMobileActionsCardId(prev => (prev === item.id ? null : item.id))
                            }
                            aria-expanded={isActionsExpanded}
                            className={`h-8 px-2.5 rounded-lg border text-[11px] font-semibold whitespace-nowrap inline-flex items-center justify-center gap-1 transition-colors ${
                              isActionsExpanded
                                ? 'bg-gray-800 text-white border-gray-800'
                                : 'bg-gray-50 text-gray-700 border-gray-300 hover:bg-gray-100'
                            }`}
                          >
                            <EllipsisVerticalIcon className="h-3.5 w-3.5 flex-shrink-0" />
                            <span>{isActionsExpanded ? 'Tutup Opsi' : 'Opsi Nota'}</span>
                          </button>
                        )}
                      </div>
                    );
                  })()}

                  {/* Panel Opsi Inline di Dalam Kartu (Ringkas 1 Baris per Tombol) */}
                  {!item.isLegacy && isActionsExpanded && (
                    <div className="grid grid-cols-2 gap-1.5 pt-2 border-t border-gray-100">
                      <button
                        type="button"
                        onClick={() => {
                          void handlePrintReceipt(item);
                          setMobileActionsCardId(null);
                        }}
                        className="h-8 px-2 rounded-lg border border-gray-200 bg-white text-gray-700 text-[11px] font-medium whitespace-nowrap truncate hover:bg-gray-50"
                      >
                        Cetak Struk
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          handlePrintDotMatrixNota(item);
                          setMobileActionsCardId(null);
                        }}
                        className="h-8 px-2 rounded-lg border border-gray-200 bg-white text-gray-700 text-[11px] font-medium whitespace-nowrap truncate hover:bg-gray-50"
                      >
                        Cetak Nota
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          handleCopyWhatsApp(item);
                          setMobileActionsCardId(null);
                        }}
                        className="h-8 px-2 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-800 text-[11px] font-semibold whitespace-nowrap inline-flex items-center justify-center gap-1"
                      >
                        <ClipboardIcon className="h-3 w-3 flex-shrink-0" />
                        <span>Salin WA</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          handleCopyOrderInfo(item);
                          setMobileActionsCardId(null);
                        }}
                        className="h-8 px-2 rounded-lg border border-blue-200 bg-blue-50 text-blue-800 text-[11px] font-semibold whitespace-nowrap inline-flex items-center justify-center gap-1"
                      >
                        <BellIcon className="h-3 w-3 flex-shrink-0" />
                        <span>Info Order</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          handleSendWhatsApp(item);
                          setMobileActionsCardId(null);
                        }}
                        className="h-8 px-2 rounded-lg border border-gray-200 bg-gray-50 text-gray-700 text-[11px] font-medium whitespace-nowrap truncate"
                      >
                        Buka WA
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          handlePreviewInvoice(item);
                          setMobileActionsCardId(null);
                        }}
                        className="h-8 px-2 rounded-lg border border-gray-200 bg-white text-gray-700 text-[11px] font-medium whitespace-nowrap truncate hover:bg-gray-50"
                      >
                        Preview Invoice
                      </button>
                      <button
                        type="button"
                        disabled={isDownloadingDocPdf}
                        onClick={() => {
                          void handleDownloadInvoicePdfDirect(item);
                          setMobileActionsCardId(null);
                        }}
                        className="h-8 px-2 rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-800 text-[11px] font-semibold whitespace-nowrap inline-flex items-center justify-center gap-1 disabled:opacity-50"
                      >
                        <ArrowDownTrayIcon className="h-3 w-3 flex-shrink-0" />
                        <span>Simpan PDF</span>
                      </button>
                      {isAndroidDevice() && (
                        <button
                          type="button"
                          onClick={() => {
                            handlePrintReceiptRawBT(item);
                            setMobileActionsCardId(null);
                          }}
                          className="h-8 px-2 rounded-lg border border-slate-300 bg-slate-100 text-slate-800 text-[11px] font-semibold whitespace-nowrap truncate hover:bg-slate-200"
                          title="Cetak struk thermal langsung via RawBT Android"
                        >
                          Thermal RawBT
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          ) : (
            <div className="text-center py-8 px-4 text-gray-500 bg-gray-50 rounded-xl border border-gray-200">
              <p className="text-sm">Tidak ada data piutang yang cocok dengan filter saat ini.</p>
              {!isDemoMode && !isFullHistoryLoaded && onSearchHistory && (filterSearch.trim() || filterCustomer || (filterStartDate && filterStartDate < defaultStartDate)) && (
                <button
                  type="button"
                  onClick={() => void handleSearchAcrossHistory()}
                  disabled={isSearchingHistory}
                  className="mt-3 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-pink-600 text-white text-xs font-semibold hover:bg-pink-700 disabled:bg-pink-300"
                >
                  <MagnifyingGlassIcon className="h-3.5 w-3.5" />
                  <span>
                    {isSearchingHistory
                      ? 'Mencari di riwayat database...'
                      : `Cari "${filterSearch.trim() || filterCustomer || 'periode ini'}" di riwayat database`}
                  </span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Desktop Table (md: ke atas — 100% utuh seperti semula) */}
        <div className="hidden md:block overflow-x-auto">
          <table className="min-w-full bg-white">
            <thead className="bg-gray-50">
              <tr>
                <th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">No. Nota</th>
                <th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Pelanggan</th>
                <th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Tanggal Order</th>
                <th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Status Produksi</th>
                <th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Jatuh Tempo</th>
                <th className="py-3 px-4 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Total Tagihan</th>
                <th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Status Bayar</th>
                <th className="py-3 px-4 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {paginatedItems.length > 0 ? paginatedItems.map(item => {
                const order = ordersMap.get(item.id);
                const rawDate = item.isLegacy ? item.legacyData?.order_date : (order?.orderDate || item.due);
                const orderDate = rawDate ? new Date(rawDate).toLocaleDateString('id-ID') : 'N/A';
                const dueDiffDays = canViewBillingInfo && item.paymentStatus === 'Belum Lunas' ? getDiffDaysFromToday(item.due, todayYmd) : null;
                const remainingAmount = canViewBillingInfo && item.paymentStatus === 'Belum Lunas' ? getReceivableRemaining(item) : 0;

                return (
                  <tr key={item.id} className="hover:bg-gray-50">
                    <td className="py-4 px-4 whitespace-nowrap font-medium text-gray-800">{item.id}</td>
                    <td className="py-4 px-4 whitespace-nowrap">{item.customer}</td>
                    <td className="py-4 px-4 whitespace-nowrap text-sm">{orderDate}</td>
                    <td className="py-4 px-4 whitespace-nowrap">
                      <span className={`px-2 inline-flex text-xs leading-5 font-semibold rounded-full ${getProductionStatusColor(item.productionStatus)}`}>
                        {item.productionStatus}
                      </span>
                    </td>
                    <td className="py-4 px-4 whitespace-nowrap text-sm">
                      {editingDueDateId === item.id ? (
                        <div className="flex items-center space-x-2">
                          <input
                            type="date"
                            value={newDueDate}
                            onChange={(e) => setNewDueDate(e.target.value)}
                            className="p-1 border rounded-md"
                          />
                          <button onClick={() => handleSaveDueDate(item.id)} className="p-1 text-green-600 hover:bg-green-100 rounded-full"><CheckIcon className="h-4 w-4" /></button>
                          <button onClick={() => setEditingDueDateId(null)} className="p-1 text-red-600 hover:bg-red-100 rounded-full">&times;</button>
                        </div>
                      ) : (
                        <div className={`flex items-center space-x-1.5 group ${item.paymentStatus === 'Lunas' ? 'text-gray-400' : ''}`}>
                          <span className={item.paymentStatus === 'Lunas' ? 'line-through' : ''}>
                            {new Date(item.due).toLocaleDateString('id-ID')}
                          </span>
                          {canViewBillingInfo && dueDiffDays !== null && dueDiffDays < 0 && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-100 text-rose-700">
                              Lewat {Math.abs(dueDiffDays)}h
                            </span>
                          )}
                          {canViewBillingInfo && dueDiffDays === 0 && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-orange-100 text-orange-700">
                              Hari ini
                            </span>
                          )}
                          {canViewBillingInfo && dueDiffDays !== null && dueDiffDays > 0 && dueDiffDays <= dueSoonThresholdDays && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800">
                              H-{dueDiffDays}
                            </span>
                          )}
                          {item.paymentStatus !== 'Lunas' && (
                            <button onClick={() => handleStartEditDueDate(item)} className="p-1 text-gray-400 hover:text-blue-600 opacity-0 group-hover:opacity-100 transition-opacity">
                              <PencilIcon className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      )}
                    </td>
                     <td className="py-4 px-4 whitespace-nowrap text-right font-semibold">
                      <div>{formatCurrency(item.amount)}</div>
                      {canViewBillingInfo && item.paymentStatus === 'Belum Lunas' && remainingAmount > 0 && remainingAmount < item.amount && (
                        <div className="text-[11px] font-semibold text-rose-600">
                          Sisa {formatCurrency(remainingAmount)}
                        </div>
                      )}
                    </td>
                    <td className="py-4 px-4 whitespace-nowrap">
                       <div className="flex items-center space-x-2">
                          <span className={`px-2 inline-flex text-xs leading-5 font-semibold rounded-full ${getPaymentStatusColor(item.paymentStatus)}`}>
                            {item.paymentStatus}
                          </span>
                          {item.paymentStatus === 'Belum Lunas' && (
                              <button onClick={() => handleOpenPaymentModal(item)} className="text-pink-600 hover:text-pink-900 font-semibold text-xs px-2 py-1 rounded-md hover:bg-pink-50">Bayar</button>
                          )}
                          {canViewBillingInfo && item.paymentStatus === 'Lunas' && !item.isLegacy && !item.isUnprocessed && onUpdatePaidPayments && (
                              <button
                                type="button"
                                onClick={() => setEditingPaidOrder(item)}
                                title="Edit metode, pecah metode (split), atau tanggal pembayaran"
                                className="inline-flex items-center gap-1 text-indigo-600 hover:text-indigo-900 font-semibold text-xs px-2 py-1 rounded-md hover:bg-indigo-50"
                              >
                                <PencilIcon className="h-3.5 w-3.5" />
                                <span>Edit</span>
                              </button>
                          )}
                      </div>
                    </td>
                    <td className="py-4 px-4 whitespace-nowrap text-right text-sm font-medium">
                       <div className="relative inline-block text-left">
                          <button
                              type="button"
                              onClick={() => setActionsMenu(actionsMenu === item.id ? null : item.id)}
                              className="p-1.5 text-gray-500 rounded-full hover:bg-gray-200 focus:outline-none"
                              aria-haspopup="true"
                              aria-expanded={actionsMenu === item.id}
                              disabled={item.isLegacy}
                          >
                              <span className="sr-only">Opsi</span>
                              <EllipsisVerticalIcon className="h-5 w-5" />
                          </button>

                          {actionsMenu === item.id && (
                              <div
                                  ref={actionsMenuRef}
                                  className="origin-top-right absolute right-0 mt-2 w-56 rounded-md shadow-lg bg-white ring-1 ring-black ring-opacity-5 z-10"
                                  role="menu"
                                  aria-orientation="vertical"
                              >
                                  <div className="py-1" role="none">
                                      <a href="#" onClick={(e) => { e.preventDefault(); void handlePrintReceipt(item); setActionsMenu(null); }} className="text-gray-700 block px-4 py-2 text-sm hover:bg-gray-100" role="menuitem">Cetak Struk</a>
                                      <a href="#" onClick={(e) => { e.preventDefault(); handlePrintDotMatrixNota(item); setActionsMenu(null); }} className="text-gray-700 block px-4 py-2 text-sm hover:bg-gray-100" role="menuitem">Cetak Nota (dot matrix)</a>
                                      <a href="#" onClick={(e) => { e.preventDefault(); handleCopyWhatsApp(item); }} className="text-emerald-700 font-semibold block px-4 py-2 text-sm hover:bg-emerald-50 flex items-center" role="menuitem">
                                          <ClipboardIcon className="h-4 w-4 mr-2 text-emerald-600" />
                                          Salin Pesan WhatsApp
                                      </a>
                                      <a href="#" onClick={(e) => { e.preventDefault(); handleCopyOrderInfo(item); }} className="text-blue-700 font-semibold block px-4 py-2 text-sm hover:bg-blue-50 flex items-center" role="menuitem">
                                          <BellIcon className="h-4 w-4 mr-2 text-blue-600" />
                                          Salin Info Order
                                      </a>
                                      <a href="#" onClick={(e) => { e.preventDefault(); handleSendWhatsApp(item); }} className="text-gray-500 block px-4 py-1.5 text-xs hover:bg-gray-100" role="menuitem">
                                          Buka WhatsApp (Tab Baru)
                                      </a>
                                      <a href="#" onClick={(e) => { e.preventDefault(); handlePreviewInvoice(item); setActionsMenu(null); }} className="text-gray-700 block px-4 py-2 text-sm hover:bg-gray-100" role="menuitem">Lihat & Cetak Invoice</a>
                                  </div>
                              </div>
                          )}
                      </div>
                    </td>
                  </tr>
                );
              }) : (
                <tr>
                  <td colSpan={8} className="text-center py-10 text-gray-500">
                    <p>Tidak ada data piutang yang cocok dengan filter saat ini.</p>
                    {!isDemoMode && !isFullHistoryLoaded && onSearchHistory && (filterSearch.trim() || filterCustomer || (filterStartDate && filterStartDate < defaultStartDate)) && (
                      <button
                        type="button"
                        onClick={() => void handleSearchAcrossHistory()}
                        disabled={isSearchingHistory}
                        className="mt-3 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-pink-600 text-white text-xs font-semibold hover:bg-pink-700 disabled:bg-pink-300"
                      >
                        <MagnifyingGlassIcon className="h-3.5 w-3.5" />
                        <span>
                          {isSearchingHistory
                            ? 'Mencari di riwayat database...'
                            : `Cari "${filterSearch.trim() || filterCustomer || 'periode ini'}" di seluruh riwayat database`}
                        </span>
                      </button>
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <Pagination
          totalItems={filteredItems.length}
          itemsPerPage={ITEMS_PER_PAGE}
          currentPage={currentPage}
          onPageChange={setCurrentPage}
        />
      </div>
      {liveSelectedOrder && (
        <PaymentModal 
          order={liveSelectedOrder}
          fullOrder={ordersMap.get(liveSelectedOrder.id)}
          products={products}
          finishings={finishings}
          customers={customers}
          categories={categories}
          paymentMethods={paymentMethods}
          midtransAvailability={midtransAvailability}
          isDemoMode={isDemoMode}
          getAccessToken={getAccessToken}
          onPaymentSettled={onRefreshReceivable}
          onClose={handleClosePaymentModal}
          onConfirmPayment={handleConfirmPayment}
        />
      )}
      {editingPaidOrder && onUpdatePaidPayments && (
        <EditPaidPaymentModal
          order={editingPaidOrder}
          paymentMethods={paymentMethods}
          cashDrawerState={cashDrawerState}
          cashDrawerLogs={cashDrawerLogs}
          accountBalancesMeta={accountBalancesMeta}
          ownerMonthlyClosings={ownerMonthlyClosings}
          storeCashSnapshot={storeCashSnapshot}
          onClose={() => setEditingPaidOrder(null)}
          onSavePaidPayments={onUpdatePaidPayments}
        />
      )}
      {isBulkPayModalOpen && (
        <BulkPaymentModal
            orders={unpaidFilteredItems}
            ordersMap={ordersMap}
            customerName={filterCustomer}
            paymentMethods={paymentMethods}
            onClose={() => setBulkPayModalOpen(false)}
            onConfirmBulkPayment={handleConfirmBulkPayment}
        />
      )}
       {isInitialCashModalOpen && (
        <InitialCashModal
            currentAmount={effectiveOpeningCash}
            currentStartDate={periodStartDate}
            today={today}
            expectedCash={finalCash}
            periodNetChange={cashDrawerMetrics.cashInPeriod - cashDrawerMetrics.cashOutPeriod + cashDrawerMetrics.cashTransferNetPeriod}
            nonCashAccounts={nonCashAccounts}
            rawTodayMetrics={{
              rawCashInToday: cashDrawerMetrics.rawCashInToday,
              rawCashOutToday: cashDrawerMetrics.rawCashOutToday,
              rawTransferInToday: cashDrawerMetrics.rawTransferInToday,
              rawTransferOutToday: cashDrawerMetrics.rawTransferOutToday,
            }}
            onClose={() => setInitialCashModalOpen(false)}
            onSave={async (amount, startDate, notes, settledOverride, resolution) => {
              return await onUpdateCashDrawerInitial(amount, startDate, notes, settledOverride, resolution);
            }}
        />
    )}
    {isSetorModalOpen && (
        <DepositCashModal
            periodStartDate={periodStartDate}
            today={today}
            openingCash={effectiveOpeningCash}
            cashInPeriod={cashDrawerMetrics.cashInPeriod}
            cashOutPeriod={cashDrawerMetrics.cashOutPeriod}
            cashTransferNetPeriod={cashDrawerMetrics.cashTransferNetPeriod}
            expectedCash={cashDrawerMetrics.finalCash}
            nonCashTotal={cashDrawerMetrics.nonCashPeriodTotal}
            cashBreakdown={cashDrawerMetrics.cashBreakdown}
            nonCashBreakdown={cashDrawerMetrics.nonCashBreakdown}
            nonCashAccounts={nonCashAccounts}
            currentUserName={currentUserName}
            onClose={() => setSetorModalOpen(false)}
            onConfirmSetor={async ({ depositAmount, physicalCash, recipient, depositMode, depositToAccountId, depositToAccountName, notes }) => {
              await onSetorCash({
                depositAmount,
                physicalCash,
                recipient,
                depositMode,
                depositToAccountId,
                depositToAccountName,
                notes,
                summary: {
                  periodStartDate,
                  periodEndDate: today,
                  openingCash: effectiveOpeningCash,
                  cashInTotal: cashDrawerMetrics.cashInPeriod,
                  cashOutTotal: cashDrawerMetrics.cashOutPeriod,
                  nonCashTotal: cashDrawerMetrics.nonCashPeriodTotal,
                  expectedCash: cashDrawerMetrics.finalCash,
                  rawCashInToday: cashDrawerMetrics.rawCashInToday,
                  rawCashOutToday: cashDrawerMetrics.rawCashOutToday,
                  rawTransferInToday: cashDrawerMetrics.rawTransferInToday,
                  rawTransferOutToday: cashDrawerMetrics.rawTransferOutToday,
                  breakdownByMethod: cashDrawerMetrics.allBreakdown,
                },
              });
            }}
        />
    )}
    {isHistoryModalOpen && (
        <CashDrawerHistoryModal
            logs={cashDrawerLogs}
            nonCashAccounts={nonCashMethods}
            paymentMethods={paymentMethods}
            accountBalancesMeta={accountBalancesMeta}
            ownerMonthlyClosings={ownerMonthlyClosings}
            storeCashSnapshot={storeCashSnapshot}
            canEditSetor={canViewBillingInfo}
            onClose={() => setHistoryModalOpen(false)}
            onUpdateLog={onUpdateCashDrawerLog}
            onDeleteLog={onDeleteCashDrawerLog}
        />
    )}
    {summaryModal.type && (
        <SummaryInfoModal
            isOpen={!!summaryModal.type}
            onClose={() => setSummaryModal({ type: null, title: '' })}
            title={summaryModal.title}
            type={summaryModal.type}
            onOpenSetor={() => setSetorModalOpen(true)}
            onOpenHistory={() => setHistoryModalOpen(true)}
            onOpenInitialCash={() => setInitialCashModalOpen(true)}
            data={{
                payments: paymentsTodayDetails,
                receivables: receivablesTodayUnpaidDetails,
                expenses: expensesTodayDetails,
                finalCashBreakdown: cashDrawerMetrics.cashBreakdown,
                nonCashBreakdown: cashDrawerMetrics.nonCashBreakdown,
                finalCashTotal: finalCash,
                openingCash: effectiveOpeningCash,
                cashInPeriod: cashDrawerMetrics.cashInPeriod,
                cashOutPeriod: cashDrawerMetrics.cashOutPeriod,
                cashTransferNetPeriod: cashDrawerMetrics.cashTransferNetPeriod,
                nonCashTotal: cashDrawerMetrics.nonCashPeriodTotal,
                periodStartDate,
                periodEndDate: today,
            }}
        />
    )}
    {isBulkDueDateModalOpen && (
        <BulkDueDateModal
            itemCount={unpaidFilteredItems.length}
            onClose={() => setBulkDueDateModalOpen(false)}
            onConfirm={handleConfirmBulkDueDateUpdate}
        />
    )}
    {docPreviewModal && (
      <div
        className="fixed inset-0 bg-black/70 z-[70] flex justify-center items-center p-3 sm:p-4"
        onClick={() => setDocPreviewModal(null)}
      >
        <div
          className="bg-white rounded-xl shadow-2xl w-full max-w-4xl h-[90vh] flex flex-col overflow-hidden"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex flex-wrap justify-between items-center gap-2.5 px-4 sm:px-6 py-3.5 border-b bg-slate-50">
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-bold text-slate-900 truncate">{docPreviewModal.title}</h3>
              <p className="text-[11px] sm:text-xs text-slate-500">
                Simpan PDF untuk mengunduh file langsung, atau Cetak untuk mengirim ke printer.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={isDownloadingDocPdf}
                onClick={() => void handleSaveDocPreviewPdf()}
                className="inline-flex items-center px-3.5 py-2 rounded-lg bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700 disabled:bg-indigo-300 shadow"
              >
                <ArrowDownTrayIcon className="h-4 w-4 mr-1.5" />
                {isDownloadingDocPdf ? 'Membuat PDF...' : 'Simpan PDF'}
              </button>
              <button
                type="button"
                onClick={handleTriggerDocPreviewPrint}
                className="inline-flex items-center px-4 py-2 rounded-lg bg-pink-600 text-white text-xs font-bold hover:bg-pink-700 shadow"
              >
                <PrinterIcon className="h-4 w-4 mr-1.5" />
                Cetak
              </button>
              <button
                type="button"
                onClick={() => setDocPreviewModal(null)}
                className="px-3 py-2 rounded-lg bg-slate-200 text-slate-700 text-xs font-semibold hover:bg-slate-300"
              >
                Tutup
              </button>
            </div>
          </div>
          <div className="flex-1 bg-slate-200 p-2 sm:p-4 overflow-hidden">
            <iframe
              ref={docPreviewIframeRef}
              title={docPreviewModal.title}
              srcDoc={docPreviewModal.html}
              className="w-full h-full bg-white rounded-lg shadow border border-slate-300"
            />
          </div>
        </div>
      </div>
    )}
    {copyToast && (
      <div className="fixed bottom-6 right-6 z-50 max-w-md bg-emerald-900 text-white p-4 rounded-2xl shadow-2xl border-2 border-emerald-400 flex items-start space-x-3">
        <div className="p-2 bg-emerald-700 rounded-xl flex-shrink-0 mt-0.5">
          <CheckIcon className="h-5 w-5 text-emerald-200" />
        </div>
        <div className="flex-1 text-sm">
          <p className="font-bold text-white text-sm">Pesan Berhasil Disalin ke Clipboard!</p>
          <p className="mt-1 text-xs text-emerald-100 leading-relaxed">{copyToast.message}</p>
          {copyToast.phone && (
            <p className="mt-2 text-xs text-emerald-200 bg-black/20 px-2 py-1 rounded inline-block font-mono">
              No. Kontak: <b>{copyToast.phone}</b> ({copyToast.customer})
            </p>
          )}
        </div>
        <button
          onClick={() => setCopyToast(null)}
          className="text-emerald-300 hover:text-white text-lg font-bold leading-none p-1"
          title="Tutup"
        >
          &times;
        </button>
      </div>
    )}
    </>
  );
};

export default Receivables;
