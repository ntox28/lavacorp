
import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { Cog6ToothIcon, PlusCircleIcon, TrashIcon, PencilIcon, PrinterIcon, PlayIcon, ClipboardIcon, ShoppingCartIcon, WrenchScrewdriverIcon, CubeIcon, HomeIcon, MagnifyingGlassIcon, CurrencyDollarIcon, TagIcon, ArrowDownTrayIcon } from './Icons';
import { type SavedOrder, type OrderItemData, type ProductData, type FinishingData, type CategoryData, type KanbanData, type CardData, type CustomerData, type ReceivableItem, type Profile, type ProductCostMeta, type ProductCostGroup, type FinishingCostMeta, type StoreInfo, type PaymentMethod } from '../types';
import MarkupInvoice from './MarkupInvoice';
import {
  calculateCanonicalOrderItemPrice,
  calculateMasterOrderTotal,
  calculateOrderTotalFromItems,
  resolveEffectiveProductCost,
  resolveFinishingUnitCost,
  stampOrderItemsWithSnapshots,
  hasOrderItemSnapshot,
  resolveLockedOrderItemTotals,
} from './reportUtils';
import { escapeHtml } from './storeBrandingUtils';
import {
  buildEscPosSpkText,
  downloadHtmlAsPdf,
  generateQrDataUrl,
  isAndroidDevice,
  printHtmlViaIframe,
  printViaRawBT,
} from '../src/utils/pdfAndThermalPrint';
import SalesPriceAssistantPanel, { type PriceAssistantDecision } from './SalesPriceAssistantPanel';
import { getPlatformPromptGeneratorUrl } from '../shared/platformDomainConfig';
import {
  NALA_SIM_NEW_CUSTOMER_VALUE,
  NALA_SIM_REGISTERED_VALUE,
  PRICE_ASSISTANT_MIN_SAFE_MARGIN_DEFAULT,
  type PriceAssistantAiReport,
  type PriceAssistantAnalyzeDigest,
  type PriceAssistantAnalyzeResponse,
  type PriceAssistantCustomerIntelResponse,
  type PriceAssistantCustomerIntelligence,
  type PriceAssistantCustomerLevel,
  type PriceAssistantCustomerMode,
  type PriceAssistantQuotaSnapshot,
  type PriceAssistantStatusResponse,
} from '../shared/priceAssistantTypes';
import {
  applyAgreedTotalToOrderItems,
  buildNewCustomerIntelligence,
  buildSimulationCustomerLabel,
  calculateDeterministicPriceAnalysis,
  computeLocalCustomerIntelligence,
  formatIdr,
} from '../src/utils/priceAssistantCalc';
import {
  deriveTenantAiLabels,
  normalizeTenantAiSettings,
  type TenantAiSettings,
} from '../shared/tenantAiTypes';
import {
  TENANT_AI_SETTINGS_EVENT,
  buildLockedOnlineOrderAccessFallback,
  fetchTenantAiSettings,
  getCachedTenantAiSettings,
  type EffectiveOnlineOrderAccess,
} from '../src/utils/branchChatAi';
import SalesOnlineOrderPanel from './SalesOnlineOrderPanel';
import SalesOnlineStoreInboxPanel from './SalesOnlineStoreInboxPanel';
import type { OnlineStoreOrderRecord } from '../shared/onlineStoreTypes';
import {
  ONLINE_ORDER_SIM_VALUE,
  convertOnlineOrderDraftToOrderItems,
  createEmptyOnlineOrderDraft,
  matchOnlineOrderCustomer,
  normalizeIndonesianPhone,
  parseOnlineOrderText,
  sanitizeSafeExternalUrl,
  type ParsedOnlineOrderDraft,
} from '../src/utils/onlineOrderParser';

const getInitialState = () => ({
  orderItems: [{ 
    id: Date.now(), 
    productId: null, 
    finishing: 'Tanpa Finishing', 
    description: '', 
    length: '1', 
    width: '1', 
    qty: 1 
  }],
  customer: '',
  orderDate: new Date().toISOString().substring(0, 10),
});

const SIMULATION_CUSTOMERS = [
  'Pelanggan (End Customer)',
  'Pelanggan (Retail)',
  'Pelanggan (Grosir)',
  'Pelanggan (Reseller)',
  'Pelanggan (Corporate)'
];


const SALES_MODE_DESCRIPTIONS: Record<'order' | 'simulation' | 'markup' | 'legacy', string> = {
  order: 'Input pesanan pelanggan baru dengan pilihan bahan, finishing, ukuran, dan jumlah.',
  simulation: 'Hitung perkiraan biaya pesanan cepat sebelum nota dibuat.',
  markup: 'Susun catatan harga markup khusus kebutuhan reseller atau pelanggan tertentu.',
  legacy: 'Catat saldo tagihan lama pelanggan agar terpantau pada sistem.',
};

interface StatCardProps {
  icon: React.ReactElement<{ className?: string }>;
  title: string;
  value: string;
  onClick: () => void;
  gradient: string;
  tooltip?: string;
}

const StatCard: React.FC<StatCardProps> = ({ icon, title, value, onClick, gradient, tooltip }) => (
  <div 
    className={`min-w-0 p-3 md:p-6 rounded-xl shadow-md md:shadow-lg text-white ${gradient} transition-all duration-300 cursor-pointer hover:shadow-xl hover:-translate-y-1`}
    onClick={onClick}
    title={tooltip}
  >
    <div className="flex justify-between items-start gap-2 md:gap-0">
        <div className="min-w-0">
          <p className="text-xs md:text-lg font-medium text-white/90 leading-snug">{title}</p>
          <p className="text-xl md:text-3xl lg:text-4xl font-bold text-white mt-0.5 md:mt-1 tabular-nums">{value}</p>
        </div>
        <div className="p-1.5 md:p-3 rounded-full bg-black/20 flex-shrink-0">
          {React.cloneElement(icon, { className: "h-4 w-4 md:h-7 md:w-7 text-white" })}
        </div>
    </div>
  </div>
);

// --- START: Simulation Modal Component ---
const SimulationModal: React.FC<{
  result: SavedOrder;
  onClose: () => void;
  products: ProductData[];
  categories: CategoryData[];
  customers: CustomerData[];
  finishings: FinishingData[];
}> = ({ result, onClose, products, categories, customers, finishings }) => {

  const productsMap = useMemo(() => new Map(products.map(p => [p.id, p])), [products]);
  const categoriesMap = useMemo(() => new Map(categories.map(c => [c.name, c])), [categories]);
  const customersMap = useMemo(() => new Map(customers.map(c => [c.name, c])), [customers]);
  const finishingsMap = useMemo(() => new Map(finishings.map(f => [f.name, f])), [finishings]);

  const calculateItemPrice = (item: OrderItemData): number =>
    calculateCanonicalOrderItemPrice(item, result.customer, productsMap, categoriesMap, customersMap, finishingsMap);
  
  const buildSimulationPrintContent = () => {
    const displayCustomerName = result.customer.split('(')[0].trim();

    const itemsHtml = result.orderItems.map((item, index) => {
        const product = products.find(p => p.id === item.productId);
        const category = categories.find(c => c.name === product?.category);
        const isAreaBased = category?.unitType === 'Per Luas';
        const sizeDisplay = isAreaBased ? `${item.length}x${item.width}m` : '-';
        const itemSubtotal = calculateItemPrice(item);
        const pricePerUnit = item.qty > 0 ? itemSubtotal / item.qty : 0;
        return `
            <tr>
                <td style="padding: 8px; border-bottom: 1px solid #eee;">${index + 1}</td>
                <td style="padding: 8px; border-bottom: 1px solid #eee;">
                    <b>${escapeHtml(item.description || 'N/A')}</b><br>
                    <span style="font-size: 12px; color: #555;">${escapeHtml(product?.name || 'N/A')}</span>
                </td>
                <td style="padding: 8px; border-bottom: 1px solid #eee; text-align: center;">${escapeHtml(sizeDisplay)}</td>
                <td style="padding: 8px; border-bottom: 1px solid #eee; text-align: center;">${item.qty}</td>
                <td style="padding: 8px; border-bottom: 1px solid #eee; text-align: right;">${new Intl.NumberFormat('id-ID').format(pricePerUnit)}</td>
                <td style="padding: 8px; border-bottom: 1px solid #eee; text-align: right;">${new Intl.NumberFormat('id-ID').format(itemSubtotal)}</td>
            </tr>
        `;
    }).join('');

    const printContent = `
        <html>
            <head><title>Simulasi Harga</title>
            <style>
                body { font-family: sans-serif; font-size: 14px; }
                table { width: 100%; border-collapse: collapse; }
                th { background-color: #f2f2f2; padding: 10px; text-align: left; }
                .total-row { font-weight: bold; font-size: 1.2em; }
            </style>
            </head>
            <body>
                <h1 style="text-align:center;">Estimasi Biaya Cetak</h1>
                <p><strong>Pelanggan:</strong> ${escapeHtml(displayCustomerName)}</p>
                <p><strong>Tanggal:</strong> ${escapeHtml(new Date(result.orderDate).toLocaleDateString('id-ID'))}</p>
                <hr>
                <table>
                    <thead><tr><th>No.</th><th>Deskripsi</th><th style="text-align:center;">Ukuran</th><th style="text-align:center;">Qty</th><th style="text-align:right;">Harga Satuan</th><th style="text-align:right;">Subtotal</th></tr></thead>
                    <tbody>${itemsHtml}</tbody>
                </table>
                <hr>
                <div style="text-align: right; margin-top: 20px;">
                    <h2 class="total-row">Total Estimasi: ${new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR' }).format(result.totalPrice)}</h2>
                </div>
                <p style="margin-top: 30px; font-size: 12px; text-align: center; color: #777;"><i>*Ini adalah estimasi. Harga final dapat berbeda.</i></p>
            </body>
        </html>
    `;
    return printContent;
  };

  const [isSavingSimPdf, setIsSavingSimPdf] = useState(false);

  const handlePrint = () => {
    void printHtmlViaIframe(buildSimulationPrintContent());
  };

  const handleSaveSimulationPdf = async () => {
    if (isSavingSimPdf) return;
    setIsSavingSimPdf(true);
    try {
      const res = await downloadHtmlAsPdf({
        html: buildSimulationPrintContent(),
        filename: `simulasi-harga-${result.orderDate || 'estimasi'}.pdf`,
        orientation: 'portrait',
      });
      if (!res.ok) {
        alert(res.error || 'Gagal menyimpan PDF simulasi.');
      }
    } finally {
      setIsSavingSimPdf(false);
    }
  };
  
  const displayCustomerName = result.customer.split('(')[0].trim();

  return (
    <div className="fixed inset-0 bg-black bg-opacity-60 z-50 flex justify-center items-center p-4" onClick={onClose}>
        <div className="bg-white rounded-xl shadow-2xl p-6 w-full max-w-2xl max-h-[90vh] flex flex-col" onClick={e => e.stopPropagation()}>
            <div className="flex justify-between items-center border-b pb-3 mb-4">
                <h3 className="text-xl font-bold text-gray-800">Rincian Simulasi Harga</h3>
                <button onClick={onClose} className="text-gray-500 hover:text-gray-800 text-2xl leading-none">&times;</button>
            </div>
            <div className="flex-1 overflow-y-auto pr-2">
                <div className="flex justify-between text-sm mb-4">
                    <div><p className="text-gray-500">Pelanggan</p><p className="font-semibold">{displayCustomerName}</p></div>
                    <div className="text-right"><p className="text-gray-500">Tanggal</p><p className="font-semibold">{new Date(result.orderDate).toLocaleDateString('id-ID')}</p></div>
                </div>
                <div className="overflow-x-auto border rounded-lg">
                    <table className="min-w-full text-sm">
                        <thead className="bg-gray-50">
                            <tr>
                                <th className="py-2 px-3 text-left font-medium text-gray-600">Deskripsi</th>
                                <th className="py-2 px-3 text-center font-medium text-gray-600">Ukuran</th>
                                <th className="py-2 px-3 text-center font-medium text-gray-600">Qty</th>
                                <th className="py-2 px-3 text-right font-medium text-gray-600">Subtotal</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y">
                            {result.orderItems.map(item => {
                                const product = products.find(p => p.id === item.productId);
                                const category = categories.find(c => c.name === product?.category);
                                const isAreaBased = category?.unitType === 'Per Luas';
                                const sizeDisplay = isAreaBased ? `${item.length}x${item.width}m` : '-';

                                return (
                                <tr key={item.id}>
                                    <td className="py-2 px-3">{item.description}</td>
                                    <td className="py-2 px-3 text-center">{sizeDisplay}</td>
                                    <td className="py-2 px-3 text-center">{item.qty}</td>
                                    <td className="py-2 px-3 text-right font-mono">{new Intl.NumberFormat('id-ID').format(calculateItemPrice(item))}</td>
                                </tr>
                                )
                            })}
                        </tbody>
                    </table>
                </div>
                <div className="mt-4 text-right bg-pink-50 p-4 rounded-lg">
                    <p className="text-gray-600">Total Estimasi</p>
                    <p className="font-bold text-2xl text-pink-600">{new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR' }).format(result.totalPrice)}</p>
                </div>
            </div>
            <div className="border-t pt-4 mt-4 flex flex-wrap justify-end gap-2.5">
                <button onClick={onClose} className="bg-gray-200 text-gray-700 px-5 py-2 rounded-lg font-semibold hover:bg-gray-300">Tutup</button>
                <button
                    type="button"
                    disabled={isSavingSimPdf}
                    onClick={() => void handleSaveSimulationPdf()}
                    className="flex items-center bg-indigo-600 text-white px-5 py-2 rounded-lg font-bold hover:bg-indigo-700 disabled:bg-indigo-300"
                >
                    <ArrowDownTrayIcon className="h-4 w-4 mr-2" />
                    {isSavingSimPdf ? 'Membuat PDF...' : 'Simpan PDF'}
                </button>
                <button onClick={handlePrint} className="flex items-center bg-gray-800 text-white px-5 py-2 rounded-lg font-bold hover:bg-gray-900">
                    <PrinterIcon className="h-4 w-4 mr-2" />
                    Cetak
                </button>
            </div>
        </div>
    </div>
  );
};
// --- END: Simulation Modal Component ---

const OrderListModal: React.FC<{
  title: string;
  orders: CardData[];
  allOrders: SavedOrder[];
  onClose: () => void;
  onEdit: (order: SavedOrder) => void;
  onCopy: (order: SavedOrder) => void;
  onPrintSPK: (order: SavedOrder) => void;
  onDelete: (orderId: string) => void;
}> = ({ title, orders, allOrders, onClose, onEdit, onCopy, onPrintSPK, onDelete }) => {
  const ordersMap = useMemo(() => {
    const map = new Map<string, SavedOrder>();
    for (let i = 0; i < allOrders.length; i += 1) {
      map.set(allOrders[i].id, allOrders[i]);
    }
    return map;
  }, [allOrders]);

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 z-50 flex justify-center items-center p-4" onClick={onClose}>
      <div className="bg-white rounded-lg shadow-xl p-6 w-full max-w-2xl max-h-[80vh] flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="flex justify-between items-center border-b pb-3 mb-4">
          <h3 className="text-lg font-semibold text-gray-800">{title}</h3>
          <button onClick={onClose} className="text-gray-500 hover:text-gray-800 text-2xl leading-none">&times;</button>
        </div>
        <div className="overflow-y-auto space-y-3 pr-2">
          {orders.length > 0 ? (
            orders.map(orderCard => {
              const fullOrder = ordersMap.get(orderCard.id);
              if (!fullOrder) return null;

              return (
                <div key={orderCard.id} className="bg-gray-50 p-3 rounded-md border">
                  <div className="flex justify-between items-center mb-1">
                    <p className="font-bold text-purple-700">{orderCard.customer}</p>
                    <p className="text-xs font-semibold text-gray-500">{orderCard.id}</p>
                  </div>
                  <div className="text-sm text-gray-600">
                    {orderCard.details.split('\n').map((detail, idx) => (
                      <p key={idx} className="truncate">{detail}</p>
                    ))}
                  </div>
                  <div className="flex items-center justify-end space-x-2 mt-2 border-t pt-2">
                      <button onClick={() => { onEdit(fullOrder); onClose(); }} className="p-2 text-gray-500 hover:text-blue-600" title="Edit"><PencilIcon className="h-4 w-4" /></button>
                      <button onClick={() => onCopy(fullOrder)} className="p-2 text-gray-500 hover:text-green-600" title="Salin Info"><ClipboardIcon className="h-4 w-4" /></button>
                      <button onClick={() => onPrintSPK(fullOrder)} className="p-2 text-gray-500 hover:text-gray-800" title="Cetak SPK"><PrinterIcon className="h-4 w-4" /></button>
                      <button onClick={() => onDelete(fullOrder.id)} className="p-2 text-gray-500 hover:text-red-600" title="Hapus"><TrashIcon className="h-4 w-4" /></button>
                  </div>
                </div>
              );
            })
          ) : (
            <p className="text-center text-gray-500 py-8">Tidak ada order dalam kategori ini.</p>
          )}
        </div>
      </div>
    </div>
  );
};

// New modal component for Nota settings
const NotaSettingsModal: React.FC<{
  show: boolean;
  onClose: () => void;
  onSave: (prefix: string, startNumber: string) => void;
  currentPrefix: string;
  currentStartNumber: string;
}> = ({ show, onClose, onSave, currentPrefix, currentStartNumber }) => {
  const [prefix, setPrefix] = useState(currentPrefix);
  const [startNumber, setStartNumber] = useState(currentStartNumber);

  useEffect(() => {
    setPrefix(currentPrefix);
    setStartNumber(currentStartNumber);
  }, [currentPrefix, currentStartNumber]);

  const handleSave = () => {
    onSave(prefix, startNumber);
  };

  if (!show) return null;

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 z-50 flex justify-center items-center p-4" onClick={onClose}>
      <div className="bg-white rounded-lg shadow-xl p-6 w-full max-w-md" onClick={e => e.stopPropagation()}>
        <div className="flex justify-between items-center border-b pb-3 mb-4">
          <h3 className="text-lg font-semibold text-gray-800">Pengaturan Nomor Nota</h3>
          <button onClick={onClose} className="text-gray-500 hover:text-gray-800 text-2xl leading-none">&times;</button>
        </div>
        <div className="space-y-4">
          <div>
            <label htmlFor="nota-prefix" className="block text-sm font-medium text-gray-700">Kode Nota (Prefix)</label>
            <input
              type="text"
              id="nota-prefix"
              value={prefix}
              onChange={(e) => setPrefix(e.target.value)}
              className="mt-1 w-full p-2 border border-gray-300 rounded-md"
            />
          </div>
          <div>
            <label htmlFor="nota-start" className="block text-sm font-medium text-gray-700">Mulai Nomor</label>
            <input
              type="number"
              id="nota-start"
              value={startNumber}
              onChange={(e) => setStartNumber(e.target.value)}
              className="mt-1 w-full p-2 border border-gray-300 rounded-md"
              placeholder="e.g., 124"
            />
            <p className="text-xs text-gray-500 mt-1">Masukkan nomor nota berikutnya yang akan digunakan.</p>
          </div>
          <div className="bg-gray-50 p-3 rounded-md">
            <p className="text-sm font-medium text-gray-600">Contoh nomor nota berikutnya:</p>
            <p className="text-lg font-bold text-pink-600 mt-1">{prefix}{startNumber.padStart(5, '0')}</p>
          </div>
        </div>
        <div className="mt-6 flex justify-end space-x-3 border-t pt-4">
          <button onClick={onClose} className="bg-gray-200 text-gray-700 px-4 py-2 rounded-lg font-semibold text-sm hover:bg-gray-300">
            Batal
          </button>
          <button onClick={handleSave} className="bg-pink-600 text-white px-4 py-2 rounded-lg font-bold text-sm hover:bg-pink-700">
            Simpan
          </button>
        </div>
      </div>
    </div>
  );
};


interface SalesProps {
  unprocessedOrders: SavedOrder[];
  onSaveOrder: (newOrder: SavedOrder) => Promise<{ ok: boolean; savedId?: string; error?: string }> | void;
  onUpdateOrder: (updatedOrder: SavedOrder) => Promise<void> | void;
  onProcessOrder: (orderId: string) => Promise<void> | void;
  onDeleteOrder: (orderId: string) => Promise<void> | void;
  products: ProductData[];
  categories: CategoryData[];
  finishings: FinishingData[];
  customers: CustomerData[];
  onAddCustomer?: (customer: Omit<CustomerData, 'id' | 'joinDate'>) => Promise<void> | void;
  allOrders: SavedOrder[];
  boardData: KanbanData;
  noteCounter: number;
  notePrefix: string;
  onUpdateNoteSettings: (prefix: string, startNumber: number) => void;
  receivables: ReceivableItem[];
  profile: Profile | null;
  onSaveLegacyOrder: (legacyOrder: SavedOrder) => Promise<{ ok: boolean; savedId?: string; error?: string }> | void;
  productCostMetadata?: Record<number, ProductCostMeta>;
  productCostGroups?: ProductCostGroup[];
  finishingCostMetadata?: Record<number, FinishingCostMeta>;
  storeInfo?: StoreInfo;
  paymentMethods?: PaymentMethod[];
  isTenantOwner?: boolean;
  isDemoMode?: boolean;
  tenantPlan?: string;
  activeBranchId?: string | null;
  getAccessToken?: () => Promise<string | null>;
  isFullHistoryLoaded?: boolean;
  tenantAiSettings?: TenantAiSettings;
  pendingOnlineStoreOrderForPos?: OnlineStoreOrderRecord | null;
  onClearPendingOnlineStoreOrderForPos?: () => void;
  onOpenOnlineStoreOrder?: (preset?: {
    query?: string;
    subFilter?: 'action_required' | 'paid_unconfirmed';
  }) => void;
}

const NALA_CUSTOMER_LEVELS: PriceAssistantCustomerLevel[] = [
  'End Customer',
  'Retail',
  'Grosir',
  'Reseller',
  'Corporate',
];

const Sales: React.FC<SalesProps> = ({ 
  unprocessedOrders, onSaveOrder, onUpdateOrder, onProcessOrder, onDeleteOrder, 
  products, categories, finishings, customers, onAddCustomer,
  allOrders, boardData, noteCounter, notePrefix, onUpdateNoteSettings,
  receivables, profile, onSaveLegacyOrder, productCostMetadata, productCostGroups, finishingCostMetadata, storeInfo, paymentMethods,
  isTenantOwner = false, isDemoMode = false, tenantPlan, activeBranchId = null, getAccessToken, isFullHistoryLoaded = false, tenantAiSettings,
  pendingOnlineStoreOrderForPos = null, onClearPendingOnlineStoreOrderForPos, onOpenOnlineStoreOrder
}) => {
  const [orderItems, setOrderItems] = useState<OrderItemData[]>(getInitialState().orderItems);
  const [customer, setCustomer] = useState<string>(getInitialState().customer);
  const [orderDate, setOrderDate] = useState(getInitialState().orderDate);
  const [totalPrice, setTotalPrice] = useState(0);
  const [editingOrderId, setEditingOrderId] = useState<string | null>(null);
  const [editingOriginalOrder, setEditingOriginalOrder] = useState<SavedOrder | null>(null);
  const [hasPricingChanges, setHasPricingChanges] = useState(false);
  const [touchedCostItemIds, setTouchedCostItemIds] = useState<number[]>([]);
  const [expandedSubconItemIds, setExpandedSubconItemIds] = useState<number[]>([]);
  const [modalData, setModalData] = useState<{ title: string; orders: CardData[] } | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [queueDateFilter, setQueueDateFilter] = useState<'all' | 'today' | 'older'>('all');
  const [unconfirmedOnlineNotaIds, setUnconfirmedOnlineNotaIds] = useState<string[]>([]);
  const [isNotaSettingsOpen, setIsNotaSettingsOpen] = useState(false);
  const [mode, setMode] = useState<'order' | 'simulation' | 'markup' | 'legacy'>('order');
  const [simulationResult, setSimulationResult] = useState<SavedOrder | null>(null);

  const onlineStoreMetaByOrderId = useMemo(() => {
    const map = new Map<string, { isOnlineStore: boolean; isPaidMidtrans: boolean; orderCode?: string }>();
    const recById = new Map<string, ReceivableItem>();
    for (const rec of receivables) {
      recById.set(rec.id, rec);
    }
    const onlCodeRegex = /\(#(ONL-[A-Z0-9-]+)\)/i;
    for (const order of unprocessedOrders) {
      const rec = recById.get(order.id);
      const onlinePayment = Array.isArray(rec?.payments)
        ? rec.payments.find(
            (p) =>
              (p as { source?: string })?.source === 'online_store' ||
              Boolean((p as { onlineStoreOrderCode?: string })?.onlineStoreOrderCode)
          )
        : undefined;
      let orderCode: string | undefined = (onlinePayment as { onlineStoreOrderCode?: string } | undefined)
        ?.onlineStoreOrderCode;
      if (!orderCode) {
        const matchedText =
          (order.orderItems || [])
            .map((it) => it.description || '')
            .join(' ')
            .match(onlCodeRegex)?.[1] ||
          (order.details || '').match(onlCodeRegex)?.[1];
        if (matchedText) orderCode = matchedText.toUpperCase();
      }
      if (onlinePayment || orderCode) {
        map.set(order.id, {
          isOnlineStore: true,
          isPaidMidtrans: Boolean(onlinePayment) || rec?.paymentStatus === 'Lunas',
          orderCode,
        });
      }
    }
    return map;
  }, [receivables, unprocessedOrders]);

  const unconfirmedOnlineNotaIdSet = useMemo(
    () => new Set(unconfirmedOnlineNotaIds),
    [unconfirmedOnlineNotaIds]
  );

  // --- NALA AI CENTER (On-Demand di Simulasi Harga, khusus Owner & Admin) ---
  const canUseAiPriceAssistantRole = Boolean(isTenantOwner || profile?.level === 'Admin');
  const [nalaSimSelection, setNalaSimSelection] = useState<PriceAssistantCustomerMode | null>(null);
  const [nalaRegisteredCustomerName, setNalaRegisteredCustomerName] = useState<string>('');
  const [nalaRegisteredSearch, setNalaRegisteredSearch] = useState<string>('');
  const [isNalaRegDropdownOpen, setIsNalaRegDropdownOpen] = useState<boolean>(false);
  const [nalaNewCustomerLevel, setNalaNewCustomerLevel] =
    useState<PriceAssistantCustomerLevel>('End Customer');
  const [nalaProspectName, setNalaProspectName] = useState<string>('');
  const [nalaProposedPriceInput, setNalaProposedPriceInput] = useState<string>('');
  const [nalaCompetitorPriceInput, setNalaCompetitorPriceInput] = useState<string>('');
  const [nalaTargetMarginPct, setNalaTargetMarginPct] = useState<number>(
    PRICE_ASSISTANT_MIN_SAFE_MARGIN_DEFAULT
  );
  const [nalaStatus, setNalaStatus] = useState<PriceAssistantStatusResponse | null>(null);
  const [isLoadingNalaStatus, setIsLoadingNalaStatus] = useState<boolean>(false);
  const [nalaStatusError, setNalaStatusError] = useState<string | null>(null);
  const [nalaServerCustomerIntel, setNalaServerCustomerIntel] =
    useState<PriceAssistantCustomerIntelligence | null>(null);
  const [isLoadingNalaCustomerIntel, setIsLoadingNalaCustomerIntel] = useState<boolean>(false);
  const [nalaCustomerIntelError, setNalaCustomerIntelError] = useState<string | null>(null);
  const [nalaAiReport, setNalaAiReport] = useState<PriceAssistantAiReport | null>(null);
  const [nalaAiMeta, setNalaAiMeta] = useState<{
    cached: boolean;
    generatedAt: string;
    quota?: PriceAssistantQuotaSnapshot;
  } | null>(null);
  const [isAnalyzingNalaAi, setIsAnalyzingNalaAi] = useState<boolean>(false);
  const [nalaAiError, setNalaAiError] = useState<string | null>(null);
  const [nalaDecision, setNalaDecision] = useState<PriceAssistantDecision | null>(null);
  const [transferredQuoteBanner, setTransferredQuoteBanner] = useState<{
    finalPrice: number;
    minDpAmount: number;
    decisionType: 'approved' | 'counter';
    customerLabel: string;
  } | null>(null);

  const [activeTenantAi, setActiveTenantAi] = useState<TenantAiSettings>(() =>
    tenantAiSettings ? normalizeTenantAiSettings(tenantAiSettings) : getCachedTenantAiSettings(isDemoMode)
  );
  const [devAiForceDisabled, setDevAiForceDisabled] = useState<boolean>(false);

  // --- ONLINE ORDER (Simulasi Harga -> Tipe Pelanggan -> Online Order, khusus Enterprise aktif & non-Force-Off) ---
  const [onlineOrderAccess, setOnlineOrderAccess] = useState<EffectiveOnlineOrderAccess>(() =>
    buildLockedOnlineOrderAccessFallback(
      isDemoMode ? 'DEMO_MODE' : 'NOT_ENABLED',
      isDemoMode
        ? 'Fitur Online Order dinonaktifkan pada Mode Demo.'
        : 'Fitur Online Order belum aktif untuk toko ini.'
    )
  );
  const [onlineOrderSimSelected, setOnlineOrderSimSelected] = useState<boolean>(false);
  const [onlineOrderRawText, setOnlineOrderRawText] = useState<string>('');
  const [onlineOrderDraft, setOnlineOrderDraft] = useState<ParsedOnlineOrderDraft>(() =>
    createEmptyOnlineOrderDraft()
  );
  const [onlineOrderHasParsed, setOnlineOrderHasParsed] = useState<boolean>(false);
  const [onlineOrderSelectedCustomerName, setOnlineOrderSelectedCustomerName] = useState<string>('');
  const [onlineOrderNewCustomerLevel, setOnlineOrderNewCustomerLevel] =
    useState<CustomerData['level']>('End Customer');
  const [transferredOnlineOrderBanner, setTransferredOnlineOrderBanner] = useState<{
    refCode: string;
    customerName: string;
    whatsapp: string;
    pickupMethod: string;
    designLink: string;
    itemCount: number;
    isRegisteredCustomer: boolean;
  } | null>(null);

  const resetOnlineOrderWorkspace = useCallback(() => {
    setOnlineOrderRawText('');
    setOnlineOrderDraft(createEmptyOnlineOrderDraft());
    setOnlineOrderHasParsed(false);
    setOnlineOrderSelectedCustomerName('');
    setOnlineOrderNewCustomerLevel('End Customer');
  }, []);

  useEffect(() => {
    if (tenantAiSettings) {
      setActiveTenantAi(normalizeTenantAiSettings(tenantAiSettings));
    }
  }, [tenantAiSettings]);

  useEffect(() => {
    const handleTenantAiEvent = (event: Event) => {
      const detail = (event as CustomEvent)?.detail;
      if (detail?.settings) {
        setActiveTenantAi(normalizeTenantAiSettings(detail.settings));
        setNalaStatus(null);
      }
      if (detail?.access) {
        setDevAiForceDisabled(Boolean(detail.access.isForceDisabled));
      }
      if (detail?.onlineOrderAccess) {
        setOnlineOrderAccess(
          isDemoMode
            ? buildLockedOnlineOrderAccessFallback('DEMO_MODE', 'Fitur Online Order dinonaktifkan pada Mode Demo.')
            : (detail.onlineOrderAccess as EffectiveOnlineOrderAccess)
        );
      }
    };
    window.addEventListener(TENANT_AI_SETTINGS_EVENT, handleTenantAiEvent);
    return () => window.removeEventListener(TENANT_AI_SETTINGS_EVENT, handleTenantAiEvent);
  }, [isDemoMode]);

  useEffect(() => {
    if (isDemoMode) {
      setDevAiForceDisabled(false);
      setOnlineOrderAccess(
        buildLockedOnlineOrderAccessFallback('DEMO_MODE', 'Fitur Online Order dinonaktifkan pada Mode Demo.')
      );
      return;
    }
    if (mode !== 'simulation' || !getAccessToken) {
      return;
    }
    let cancelled = false;

    const syncSettingsAndAccess = () => {
      void fetchTenantAiSettings({ isDemoMode: false, getAccessToken }).then((res) => {
        if (cancelled) return;
        setActiveTenantAi(res.settings);
        setDevAiForceDisabled(Boolean(res.access?.isForceDisabled));
        setOnlineOrderAccess(
          res.onlineOrderAccess || buildLockedOnlineOrderAccessFallback()
        );
      });
    };

    syncSettingsAndAccess();
    const handleFocus = () => {
      syncSettingsAndAccess();
    };
    window.addEventListener('focus', handleFocus);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', handleFocus);
    };
  }, [mode, isDemoMode, getAccessToken, tenantPlan]);

  const priceAssistantLabels = useMemo(
    () => deriveTenantAiLabels(activeTenantAi.baseName),
    [activeTenantAi.baseName]
  );

  const canShowPriceAssistant = Boolean(
    canUseAiPriceAssistantRole && activeTenantAi.modules.priceAssistant && !devAiForceDisabled
  );

  const canShowOnlineOrder = Boolean(
    !isDemoMode && onlineOrderAccess.canUseOnlineOrder
  );

  const isNalaSimActive = Boolean(
    mode === 'simulation' && canShowPriceAssistant && nalaSimSelection !== null && !onlineOrderSimSelected
  );

  const isOnlineOrderSimActive = Boolean(
    mode === 'simulation' && canShowOnlineOrder && onlineOrderSimSelected
  );

  useEffect(() => {
    if (!canShowPriceAssistant && nalaSimSelection !== null) {
      setNalaSimSelection(null);
      setNalaDecision(null);
      setNalaAiReport(null);
      setNalaAiMeta(null);
      setNalaAiError(null);
      if (mode === 'simulation' && !onlineOrderSimSelected && !SIMULATION_CUSTOMERS.includes(customer)) {
        setCustomer(SIMULATION_CUSTOMERS[0]);
      }
    }
  }, [canShowPriceAssistant, nalaSimSelection, onlineOrderSimSelected, mode, customer]);

  useEffect(() => {
    if (!canShowOnlineOrder && onlineOrderSimSelected) {
      setOnlineOrderSimSelected(false);
      resetOnlineOrderWorkspace();
      if (mode === 'simulation' && !SIMULATION_CUSTOMERS.includes(customer)) {
        setCustomer(SIMULATION_CUSTOMERS[0]);
      }
    }
  }, [canShowOnlineOrder, onlineOrderSimSelected, mode, customer, resetOnlineOrderWorkspace]);

  const productsMap = useMemo(() => new Map(products.map(p => [p.id, p])), [products]);
  const categoriesMap = useMemo(() => new Map(categories.map(c => [c.name, c])), [categories]);
  const customersMap = useMemo(() => new Map(customers.map(c => [c.name, c])), [customers]);
  const finishingsMap = useMemo(() => new Map(finishings.map(f => [f.name, f])), [finishings]);
  const ordersMap = useMemo(() => {
    const map = new Map<string, SavedOrder>();
    for (let i = 0; i < allOrders.length; i += 1) {
      map.set(allOrders[i].id, allOrders[i]);
    }
    return map;
  }, [allOrders]);

  // State for customer combobox
  const [customerInputValue, setCustomerInputValue] = useState('');
  const [isCustomerDropdownOpen, setIsCustomerDropdownOpen] = useState(false);

  const today = new Date().toISOString().substring(0, 10);
  
  const getItemsCount = (cards: CardData[]): number => {
      return cards.reduce((sum, card) => {
          const order = ordersMap.get(card.id);
          return sum + (order?.orderItems.length || 0);
      }, 0);
  };

  const totalOrdersToday = useMemo(() => allOrders
    .filter(o => o.orderDate === today)
    .reduce((sum, order) => sum + order.orderItems.length, 0), [allOrders, today]);
    
  const needsProcessingCount = useMemo(() => {
    return unprocessedOrders.reduce((sum, order) => sum + order.orderItems.length, 0);
  }, [unprocessedOrders]);

  const warehouseCardsToday = useMemo(() => {
    const todayOrderIds = new Set(allOrders.filter(o => o.orderDate === today).map(o => o.id));
    return boardData.warehouse.filter(card => todayOrderIds.has(card.id));
  }, [boardData.warehouse, allOrders, today]);

  const finishedInWarehouseTodayCount = useMemo(() => getItemsCount(warehouseCardsToday), [warehouseCardsToday, ordersMap]);
  
  const deliveredTodayCount = useMemo(() => {
    const deliveredTodayIds = new Set(
        receivables
            .filter(r => r.productionStatus === 'Telah Dikirim' && r.deliveryDate === today)
            .map(r => r.id)
    );
    return allOrders
        .filter(o => deliveredTodayIds.has(o.id))
        .reduce((sum, order) => sum + order.orderItems.length, 0);
  }, [receivables, allOrders, today]);

  const handleSaveNotaSettings = (newPrefix: string, newStartNumberStr: string) => {
    const newStartNumber = parseInt(newStartNumberStr, 10);
    if (isNaN(newStartNumber) || newStartNumber < 1) {
        alert("Nomor awal harus berupa angka positif.");
        return;
    }

    const confirmMessage = `Anda akan mengubah pengaturan nota menjadi:\nPrefix: ${newPrefix}\nNomor Selanjutnya: ${newStartNumber}\n\nPerubahan ini akan mempengaruhi penomoran nota selanjutnya dan tidak dapat diurungkan. Lanjutkan?`;
    
    if (window.confirm(confirmMessage)) {
        onUpdateNoteSettings(newPrefix, newStartNumber);
        setIsNotaSettingsOpen(false);
    }
  };

  const getNextNotaNumber = () => {
    return `${notePrefix}${noteCounter.toString().padStart(5, '0')}`;
  };

  const getOrderDiffDaysFromToday = useCallback((ymd?: string): number | null => {
    if (!ymd) return null;
    const p1 = ymd.slice(0, 10).split('-').map(Number);
    const p2 = today.slice(0, 10).split('-').map(Number);
    if (p1.length !== 3 || p2.length !== 3 || p1.some(Number.isNaN) || p2.some(Number.isNaN)) return null;
    return Math.round((Date.UTC(p1[0], p1[1] - 1, p1[2]) - Date.UTC(p2[0], p2[1] - 1, p2[2])) / 86400000);
  }, [today]);

  const queueDateCounts = useMemo(() => {
    const lowerCaseQuery = searchQuery.trim().toLowerCase();
    let all = 0;
    let todayCount = 0;
    let older = 0;
    for (let i = 0; i < unprocessedOrders.length; i += 1) {
      const order = unprocessedOrders[i];
      if (lowerCaseQuery && !order.id.toLowerCase().includes(lowerCaseQuery) && !order.customer.toLowerCase().includes(lowerCaseQuery)) {
        continue;
      }
      all += 1;
      if (order.orderDate === today) todayCount += 1;
      else if (order.orderDate < today) older += 1;
    }
    return { all, today: todayCount, older };
  }, [unprocessedOrders, searchQuery, today]);

  const filteredOrders = useMemo(() => {
    const sortedOrders = [...unprocessedOrders].sort((a, b) => new Date(b.orderDate).getTime() - new Date(a.orderDate).getTime());
    const lowerCaseQuery = searchQuery.trim().toLowerCase();

    return sortedOrders.filter(order => {
      if (queueDateFilter === 'today' && order.orderDate !== today) return false;
      if (queueDateFilter === 'older' && order.orderDate >= today) return false;
      if (lowerCaseQuery && !order.id.toLowerCase().includes(lowerCaseQuery) && !order.customer.toLowerCase().includes(lowerCaseQuery)) {
        return false;
      }
      return true;
    });
  }, [unprocessedOrders, searchQuery, queueDateFilter, today]);
  
  // --- Customer Combobox Logic ---
  const sortedProducts = useMemo(() => {
    return [...products].sort((a, b) => a.name.localeCompare(b.name, 'id', { sensitivity: 'base' }));
  }, [products]);

  const filteredCustomerList = useMemo(() => {
    if (!customerInputValue) {
        return [];
    }
    const lowerCaseQuery = customerInputValue.toLowerCase();
    return customers.filter(c => c.name.toLowerCase().includes(lowerCaseQuery));
  }, [customerInputValue, customers]);

  const handleCustomerInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setCustomerInputValue(e.target.value);
    setIsCustomerDropdownOpen(true);
  };

  const handleCustomerSelect = (selectedCustomerName: string) => {
    if (editingOriginalOrder && selectedCustomerName !== customer) {
      setHasPricingChanges(true);
    }
    setCustomer(selectedCustomerName);
    setCustomerInputValue(selectedCustomerName);
    setIsCustomerDropdownOpen(false);
  };

  const handleCustomerInputFocus = () => {
    if (customerInputValue) {
        setIsCustomerDropdownOpen(true);
    }
  };

  const handleCustomerBlur = () => {
    // Timeout to allow onMouseDown to fire before closing dropdown
    setTimeout(() => {
      setIsCustomerDropdownOpen(false);
      // Snap back to the officially selected customer if the input is invalid
      setCustomerInputValue(customer);
    }, 150);
  };
  // --- End Customer Combobox Logic ---

  const masterCalculatedTotal = useMemo(() => {
    if (!customer) return 0;
    return calculateMasterOrderTotal(orderItems, customer, productsMap, categoriesMap, customersMap, finishingsMap);
  }, [orderItems, customer, productsMap, categoriesMap, customersMap, finishingsMap]);

  const hasEditPriceDrift = Boolean(
    editingOriginalOrder &&
    !hasPricingChanges &&
    Math.abs(editingOriginalOrder.totalPrice - masterCalculatedTotal) >= 500
  );

  useEffect(() => {
    if (!customer) {
      setTotalPrice(0);
      return;
    }
    if (editingOriginalOrder && !hasPricingChanges) {
      setTotalPrice(editingOriginalOrder.totalPrice);
      return;
    }
    const nextTotal = calculateOrderTotalFromItems(
      orderItems,
      customer,
      productsMap,
      categoriesMap,
      customersMap,
      finishingsMap
    );
    setTotalPrice(nextTotal);
  }, [orderItems, customer, productsMap, categoriesMap, customersMap, finishingsMap, editingOriginalOrder, hasPricingChanges]);

  const handleRecalculateEditToMaster = () => {
    if (!editingOriginalOrder) return;
    if (!window.confirm(`Hitung ulang harga order ${editingOriginalOrder.id} mengikuti tarif Data Master terbaru (${new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(masterCalculatedTotal)})?`)) {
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
    if (!editingOriginalOrder || hasPricingChanges) return items;
    const locked = resolveLockedOrderItemTotals(
      items,
      editingOriginalOrder.totalPrice,
      editingOriginalOrder.customer,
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
      if ((field === 'length' || field === 'width' || field === 'qty') && updated.customPrice !== undefined) {
        delete updated.customPrice;
        delete updated.priceLockedAt;
      }
      if (field === 'productId') {
        delete updated.costUnitSnapshot;
        delete updated.costGroupIdSnapshot;
        delete updated.costSnapshotSource;
        delete updated.costSnapshotAt;
      }
      if (field === 'finishing') {
        delete updated.finishingCostUnitSnapshot;
      }
      return updated;
    });

    if (field === 'productId' || field === 'finishing') {
      setTouchedCostItemIds(prev => (prev.includes(id) ? prev : [...prev, id]));
    }

    if (editingOriginalOrder && isPricingField) {
      setHasPricingChanges(true);
    }

    if (field === 'productId') {
        const changedItem = newItems.find(item => item.id === id);
        if (!changedItem) return;

        const selectedProduct = products.find(p => p.id === value);
        const categoryInfo = categories.find(c => c.name === selectedProduct?.category);
        const isAreaBased = categoryInfo?.unitType === 'Per Luas';
        
        // Reset length/width for non-area products
        if (!isAreaBased) {
            changedItem.length = '1';
            changedItem.width = '1';
        }

        // Filter and Validate Finishing
        const productCategoryName = selectedProduct?.category;
        const productCategory = categories.find(c => c.name === productCategoryName);
        const categoryId = productCategory?.id;

        const availableFinishings = finishings.filter(f => 
            !f.categoryIds || f.categoryIds.length === 0 || (categoryId && f.categoryIds.includes(categoryId))
        );
        
        const isCurrentFinishingValid = availableFinishings.some(f => f.name === changedItem.finishing);

        if (!isCurrentFinishingValid) {
            // Reset to the default "Tanpa Finishing" if it's available, otherwise to the first option
            const defaultFinishing = availableFinishings.find(f => f.name === 'Tanpa Finishing') || availableFinishings[0];
            if (defaultFinishing) {
                changedItem.finishing = defaultFinishing.name;
            }
        }
    }
    setOrderItems(newItems);
  };

  const addItem = () => {
    const newId = Date.now();
    const baseItems = freezeLegacySiblingItems(orderItems);
    if (editingOriginalOrder) setHasPricingChanges(true);
    setTouchedCostItemIds(prev => [...prev, newId]);
    setOrderItems([...baseItems, { 
      id: newId, 
      productId: null, 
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
      if (editingOriginalOrder) setHasPricingChanges(true);
      setOrderItems(baseItems.filter(item => item.id !== id));
    }
  };
  
  const resetForm = useCallback(() => {
    setOrderItems(getInitialState().orderItems);
    setCustomer(getInitialState().customer);
    setCustomerInputValue(getInitialState().customer);
    setOrderDate(getInitialState().orderDate);
    setEditingOrderId(null);
    setEditingOriginalOrder(null);
    setHasPricingChanges(false);
    setTouchedCostItemIds([]);
    setTransferredQuoteBanner(null);
    setTransferredOnlineOrderBanner(null);
  }, []);

  const handleModeChange = (newMode: 'order' | 'simulation' | 'markup' | 'legacy') => {
    if (mode === newMode) return;

    if (editingOrderId) {
        resetForm();
    }
    
    setMode(newMode);
    setNalaSimSelection(null);
    setNalaDecision(null);
    setNalaAiReport(null);
    setNalaAiMeta(null);
    setNalaAiError(null);
    setOnlineOrderSimSelected(false);
    resetOnlineOrderWorkspace();
    
    if (newMode === 'simulation') {
        if (!SIMULATION_CUSTOMERS.includes(customer)) {
            setCustomer(SIMULATION_CUSTOMERS[0]);
            setCustomerInputValue(SIMULATION_CUSTOMERS[0]);
        }
    } else { // 'order' or 'legacy' or 'markup'
        if (SIMULATION_CUSTOMERS.includes(customer)) {
            setCustomer('');
            setCustomerInputValue('');
        }
    }
  };

  // --- NALA AI CENTER: Helpers, Effects, & Handlers ---
  const filteredNalaRegisteredCustomers = useMemo(() => {
    const q = nalaRegisteredSearch.trim().toLowerCase();
    const list = q
      ? customers.filter(c => c.name.toLowerCase().includes(q))
      : customers;
    return list.slice(0, 30);
  }, [customers, nalaRegisteredSearch]);

  const selectedNalaRegisteredRecord = useMemo(() => {
    if (!nalaRegisteredCustomerName) return undefined;
    return customersMap.get(nalaRegisteredCustomerName);
  }, [customersMap, nalaRegisteredCustomerName]);

  const effectiveNalaCustomerLevel: PriceAssistantCustomerLevel = useMemo(() => {
    if (nalaSimSelection === 'registered') {
      return selectedNalaRegisteredRecord?.level || 'End Customer';
    }
    return nalaNewCustomerLevel;
  }, [nalaSimSelection, selectedNalaRegisteredRecord, nalaNewCustomerLevel]);

  const effectiveNalaCustomerDisplayName = useMemo(() => {
    if (nalaSimSelection === 'registered') {
      return nalaRegisteredCustomerName || 'Pilih Pelanggan Terdaftar';
    }
    return buildSimulationCustomerLabel(
      'new',
      nalaNewCustomerLevel,
      undefined,
      nalaProspectName
    );
  }, [nalaSimSelection, nalaRegisteredCustomerName, nalaNewCustomerLevel, nalaProspectName]);

  const effectiveNalaCustomerLabelForPricing = useMemo(() => {
    if (nalaSimSelection === 'registered' && nalaRegisteredCustomerName) {
      return nalaRegisteredCustomerName;
    }
    return `Pelanggan (${effectiveNalaCustomerLevel})`;
  }, [nalaSimSelection, nalaRegisteredCustomerName, effectiveNalaCustomerLevel]);

  const localNalaCustomerIntel = useMemo<PriceAssistantCustomerIntelligence>(() => {
    if (nalaSimSelection !== 'registered' || !nalaRegisteredCustomerName) {
      return buildNewCustomerIntelligence(effectiveNalaCustomerLevel, nalaProspectName);
    }
    return computeLocalCustomerIntelligence({
      customerName: nalaRegisteredCustomerName,
      customerRecord: selectedNalaRegisteredRecord,
      allOrders,
      receivables,
      productsMap,
      todayYmd: today,
    });
  }, [
    nalaSimSelection,
    nalaRegisteredCustomerName,
    effectiveNalaCustomerLevel,
    nalaProspectName,
    selectedNalaRegisteredRecord,
    allOrders,
    receivables,
    productsMap,
    today,
  ]);

  const activeNalaCustomerIntel = useMemo<PriceAssistantCustomerIntelligence>(() => {
    if (
      nalaSimSelection === 'registered' &&
      nalaServerCustomerIntel &&
      nalaServerCustomerIntel.customerName.trim().toLowerCase() ===
        nalaRegisteredCustomerName.trim().toLowerCase()
    ) {
      return nalaServerCustomerIntel;
    }
    return localNalaCustomerIntel;
  }, [
    nalaSimSelection,
    nalaServerCustomerIntel,
    nalaRegisteredCustomerName,
    localNalaCustomerIntel,
  ]);

  const parsedNalaProposedPrice = useMemo(() => {
    const clean = Number(String(nalaProposedPriceInput).replace(/[^\d]/g, ''));
    return Number.isFinite(clean) && clean > 0 ? Math.round(clean) : null;
  }, [nalaProposedPriceInput]);

  const parsedNalaCompetitorPrice = useMemo(() => {
    const clean = Number(String(nalaCompetitorPriceInput).replace(/[^\d]/g, ''));
    return Number.isFinite(clean) && clean > 0 ? Math.round(clean) : null;
  }, [nalaCompetitorPriceInput]);

  const nalaValidItemsCount = useMemo(
    () => orderItems.filter(it => Boolean(it.productId)).length,
    [orderItems]
  );

  const nalaDeterministicSummary = useMemo(() => {
    return calculateDeterministicPriceAnalysis({
      orderItems: orderItems.filter(it => Boolean(it.productId)),
      customerMode: nalaSimSelection || 'new',
      customerLevel: effectiveNalaCustomerLevel,
      customerLabelForPricing: effectiveNalaCustomerLabelForPricing,
      customerIntel: activeNalaCustomerIntel,
      productsMap,
      categoriesMap,
      customersMap,
      finishingsMap,
      productCostMetadata,
      productCostGroups,
      finishingCostMetadata,
      proposedTotal: parsedNalaProposedPrice,
      competitorPriceRef: parsedNalaCompetitorPrice,
      targetSafeMarginPct: nalaTargetMarginPct,
    });
  }, [
    orderItems,
    nalaSimSelection,
    effectiveNalaCustomerLevel,
    effectiveNalaCustomerLabelForPricing,
    activeNalaCustomerIntel,
    productsMap,
    categoriesMap,
    customersMap,
    finishingsMap,
    productCostMetadata,
    productCostGroups,
    finishingCostMetadata,
    parsedNalaProposedPrice,
    parsedNalaCompetitorPrice,
    nalaTargetMarginPct,
  ]);

  // Reset laporan AI & keputusan ketika angka/item simulasi berubah
  const nalaInputSignature = useMemo(
    () =>
      JSON.stringify({
        sel: nalaSimSelection,
        cust: effectiveNalaCustomerDisplayName,
        lvl: effectiveNalaCustomerLevel,
        prop: parsedNalaProposedPrice,
        comp: parsedNalaCompetitorPrice,
        margin: nalaTargetMarginPct,
        master: nalaDeterministicSummary.masterTotal,
        hpp: nalaDeterministicSummary.totalHpp,
        items: orderItems.map(i => ({
          p: i.productId,
          f: i.finishing,
          l: i.length,
          w: i.width,
          q: i.qty,
          s: i.subconCost || 0,
        })),
      }),
    [
      nalaSimSelection,
      effectiveNalaCustomerDisplayName,
      effectiveNalaCustomerLevel,
      parsedNalaProposedPrice,
      parsedNalaCompetitorPrice,
      nalaTargetMarginPct,
      nalaDeterministicSummary.masterTotal,
      nalaDeterministicSummary.totalHpp,
      orderItems,
    ]
  );

  useEffect(() => {
    setNalaAiReport(null);
    setNalaAiMeta(null);
    setNalaAiError(null);
    setNalaDecision(null);
  }, [nalaInputSignature]);

  // Ambil status entitlement NALA AI secara on-demand hanya saat masuk mode NALA AI (dan bukan Mode Demo)
  useEffect(() => {
    if (!isNalaSimActive || isDemoMode || !getAccessToken) return;
    if (nalaStatus && (!activeBranchId || nalaStatus.branch.id === activeBranchId)) return;

    let cancelled = false;
    const controller = new AbortController();

    const loadStatus = async () => {
      setIsLoadingNalaStatus(true);
      setNalaStatusError(null);
      try {
        const token = await getAccessToken();
        if (!token || cancelled) return;
        const query = activeBranchId ? `?branchId=${encodeURIComponent(activeBranchId)}` : '';
        const resp = await fetch(`/api/sales/price-assistant/status${query}`, {
          method: 'GET',
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
        const data = await resp.json().catch(() => ({}));
        if (cancelled) return;
        if (!resp.ok) {
          setNalaStatusError(
            data?.error || `Gagal memeriksa status akses ${priceAssistantLabels.priceAssistantTitle}.`
          );
          return;
        }
        setNalaStatus(data as PriceAssistantStatusResponse);
      } catch (err: unknown) {
        if (cancelled || (err instanceof Error && err.name === 'AbortError')) return;
        setNalaStatusError(
          `Tidak dapat terhubung ke layanan status ${priceAssistantLabels.priceAssistantTitle}.`
        );
      } finally {
        if (!cancelled) setIsLoadingNalaStatus(false);
      }
    };

    void loadStatus();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [isNalaSimActive, isDemoMode, getAccessToken, activeBranchId, nalaStatus]);

  // Ambil riwayat penuh pelanggan terdaftar dari server ketika startup 30 hari belum memuat seluruh riwayat
  const fetchNalaServerCustomerIntel = useCallback(
    async (targetCustomerName: string) => {
      if (!targetCustomerName.trim() || isDemoMode || !canUseAiPriceAssistantRole || !getAccessToken) {
        return;
      }
      setIsLoadingNalaCustomerIntel(true);
      setNalaCustomerIntelError(null);
      try {
        const token = await getAccessToken();
        if (!token) return;
        const resp = await fetch('/api/sales/price-assistant/customer-intel', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            branchId: activeBranchId || undefined,
            customerName: targetCustomerName.trim(),
          }),
        });
        const data = (await resp.json().catch(() => ({}))) as Partial<PriceAssistantCustomerIntelResponse> & {
          error?: string;
        };
        if (!resp.ok || !data?.intelligence) {
          setNalaCustomerIntelError(data?.error || 'Gagal memuat riwayat penuh pelanggan.');
          return;
        }
        setNalaServerCustomerIntel(data.intelligence);
      } catch {
        setNalaCustomerIntelError('Koneksi ke server riwayat pelanggan terganggu.');
      } finally {
        setIsLoadingNalaCustomerIntel(false);
      }
    },
    [isDemoMode, canUseAiPriceAssistantRole, getAccessToken, activeBranchId]
  );

  useEffect(() => {
    if (!isNalaSimActive || nalaSimSelection !== 'registered' || !nalaRegisteredCustomerName) {
      setNalaServerCustomerIntel(null);
      setNalaCustomerIntelError(null);
      return;
    }
    if (isDemoMode || isFullHistoryLoaded) {
      setNalaServerCustomerIntel(null);
      setNalaCustomerIntelError(null);
      return;
    }
    void fetchNalaServerCustomerIntel(nalaRegisteredCustomerName);
  }, [
    isNalaSimActive,
    nalaSimSelection,
    nalaRegisteredCustomerName,
    isDemoMode,
    isFullHistoryLoaded,
    fetchNalaServerCustomerIntel,
  ]);

  const onlineOrderCustomerMatch = useMemo(
    () =>
      matchOnlineOrderCustomer(
        onlineOrderDraft.customerName,
        onlineOrderDraft.whatsapp,
        customers
      ),
    [onlineOrderDraft.customerName, onlineOrderDraft.whatsapp, customers]
  );

  useEffect(() => {
    if (!isOnlineOrderSimActive) return;
    const matched = onlineOrderCustomerMatch.matchedCustomer;
    if (matched) {
      if (onlineOrderSelectedCustomerName !== matched.name) {
        setOnlineOrderSelectedCustomerName(matched.name);
      }
      if (customer !== matched.name) {
        setCustomer(matched.name);
      }
    } else {
      if (onlineOrderSelectedCustomerName !== '') {
        setOnlineOrderSelectedCustomerName('');
      }
      const fallbackCust = `Pelanggan (${onlineOrderNewCustomerLevel})`;
      if (customer !== fallbackCust) {
        setCustomer(fallbackCust);
      }
    }
  }, [
    isOnlineOrderSimActive,
    onlineOrderCustomerMatch.matchedCustomer,
    onlineOrderSelectedCustomerName,
    onlineOrderNewCustomerLevel,
    customer,
  ]);

  const handleParseAndApplyOnlineOrder = (textOverride?: string) => {
    const sourceText = textOverride !== undefined ? textOverride : onlineOrderRawText;
    const parsed = parseOnlineOrderText(sourceText);
    const canonicalWa = normalizeIndonesianPhone(parsed.whatsapp);
    const normalizedParsed: ParsedOnlineOrderDraft = {
      ...parsed,
      whatsapp: canonicalWa.length >= 8 ? canonicalWa : parsed.whatsapp,
    };
    setOnlineOrderDraft(normalizedParsed);
    setOnlineOrderHasParsed(true);

    const match = matchOnlineOrderCustomer(
      normalizedParsed.customerName,
      normalizedParsed.whatsapp,
      customers
    );
    if (match.matchedCustomer) {
      setOnlineOrderSelectedCustomerName(match.matchedCustomer.name);
      setCustomer(match.matchedCustomer.name);
    } else {
      setOnlineOrderSelectedCustomerName('');
      setCustomer(`Pelanggan (${onlineOrderNewCustomerLevel})`);
    }

    const converted = convertOnlineOrderDraftToOrderItems(
      normalizedParsed,
      products,
      categories,
      finishings
    );
    if (converted.length > 0) {
      setOrderItems(converted.map((entry) => entry.orderItem));
    }
  };

  const handleOnlineOrderDraftFieldChange = <K extends keyof ParsedOnlineOrderDraft>(
    field: K,
    value: ParsedOnlineOrderDraft[K]
  ) => {
    setOnlineOrderDraft((prev) => ({ ...prev, [field]: value }));
  };

  const handleSelectOnlineOrderCustomerName = (nextName: string) => {
    if (!nextName) {
      setOnlineOrderDraft((prev) => ({
        ...prev,
        customerName: '',
        whatsapp: '',
      }));
      setOnlineOrderSelectedCustomerName('');
      if (isOnlineOrderSimActive) {
        setCustomer(`Pelanggan (${onlineOrderNewCustomerLevel})`);
      }
      return;
    }

    const selectedMaster = customers.find((c) => c.name === nextName);
    if (selectedMaster) {
      const canonicalMasterWa = normalizeIndonesianPhone(selectedMaster.contact);
      setOnlineOrderDraft((prev) => ({
        ...prev,
        customerName: selectedMaster.name,
        whatsapp: canonicalMasterWa.length >= 8 ? canonicalMasterWa : prev.whatsapp,
      }));
      if (canonicalMasterWa.length >= 8) {
        setOnlineOrderSelectedCustomerName(selectedMaster.name);
        if (isOnlineOrderSimActive) {
          setCustomer(selectedMaster.name);
        }
      } else {
        setOnlineOrderSelectedCustomerName('');
        if (isOnlineOrderSimActive) {
          setCustomer(`Pelanggan (${onlineOrderNewCustomerLevel})`);
        }
      }
      return;
    }

    setOnlineOrderSelectedCustomerName(nextName);
  };

  const handleChangeOnlineOrderNewLevel = (lvl: CustomerData['level']) => {
    setOnlineOrderNewCustomerLevel(lvl);
    if (isOnlineOrderSimActive && !onlineOrderCustomerMatch.matchedCustomer) {
      setCustomer(`Pelanggan (${lvl})`);
    }
  };

  const handleResetOnlineOrderAndItems = () => {
    resetOnlineOrderWorkspace();
    setOrderItems(getInitialState().orderItems);
    setTouchedCostItemIds([]);
    setExpandedSubconItemIds([]);
    if (isOnlineOrderSimActive) {
      setCustomer('Pelanggan (End Customer)');
    }
  };

  const handleProceedFromOnlineOrderToOrder = () => {
    const validItems = orderItems.filter((it) => Boolean(it.productId));
    if (validItems.length === 0) return;

    const resolvedMaster = matchOnlineOrderCustomer(
      onlineOrderDraft.customerName,
      onlineOrderDraft.whatsapp,
      customers
    ).matchedCustomer;
    if (!resolvedMaster) return;

    const transferredItems = validItems.map((it) => {
      const clean = { ...it };
      delete clean.customPrice;
      delete clean.priceLockedAt;
      return clean;
    });

    const targetCustomerName = resolvedMaster.name;
    const canonicalWa =
      normalizeIndonesianPhone(onlineOrderDraft.whatsapp) ||
      normalizeIndonesianPhone(resolvedMaster.contact) ||
      onlineOrderDraft.whatsapp.trim();

    setOrderItems(transferredItems);
    setCustomer(targetCustomerName);
    setCustomerInputValue(targetCustomerName);
    setEditingOrderId(null);
    setEditingOriginalOrder(null);
    setHasPricingChanges(false);
    setTransferredQuoteBanner(null);
    setTransferredOnlineOrderBanner({
      refCode: onlineOrderDraft.refCode.trim(),
      customerName: resolvedMaster.name,
      whatsapp: canonicalWa,
      pickupMethod: onlineOrderDraft.pickupMethod.trim(),
      designLink: sanitizeSafeExternalUrl(onlineOrderDraft.designLink),
      itemCount: transferredItems.length,
      isRegisteredCustomer: true,
    });
    setNalaSimSelection(null);
    setOnlineOrderSimSelected(false);
    resetOnlineOrderWorkspace();
    setMode('order');
  };

  const handleSimCustomerDropdownChange = (nextVal: string) => {
    if (canShowOnlineOrder && nextVal === ONLINE_ORDER_SIM_VALUE) {
      setNalaSimSelection(null);
      setOnlineOrderSimSelected(true);
      setCustomer(
        onlineOrderSelectedCustomerName || `Pelanggan (${onlineOrderNewCustomerLevel})`
      );
      return;
    }
    if (canShowPriceAssistant && nextVal === NALA_SIM_REGISTERED_VALUE) {
      setOnlineOrderSimSelected(false);
      setNalaSimSelection('registered');
      setCustomer(nalaRegisteredCustomerName || SIMULATION_CUSTOMERS[0]);
      return;
    }
    if (canShowPriceAssistant && nextVal === NALA_SIM_NEW_CUSTOMER_VALUE) {
      setOnlineOrderSimSelected(false);
      setNalaSimSelection('new');
      setCustomer(`Pelanggan (${nalaNewCustomerLevel})`);
      return;
    }
    setOnlineOrderSimSelected(false);
    setNalaSimSelection(null);
    setCustomer(nextVal);
  };

  const handleSelectNalaRegisteredCustomer = (custName: string) => {
    setNalaRegisteredCustomerName(custName);
    setNalaRegisteredSearch(custName);
    setIsNalaRegDropdownOpen(false);
    setCustomer(custName);
  };

  const handleChangeNalaNewLevel = (lvl: PriceAssistantCustomerLevel) => {
    setNalaNewCustomerLevel(lvl);
    setCustomer(`Pelanggan (${lvl})`);
  };

  const handleRunNalaAiAnalysis = async (forceRefresh = false) => {
    if (isDemoMode || !canUseAiPriceAssistantRole || !getAccessToken || nalaValidItemsCount === 0) {
      return;
    }
    setIsAnalyzingNalaAi(true);
    setNalaAiError(null);
    try {
      const token = await getAccessToken();
      if (!token) {
        setNalaAiError('Sesi login tidak ditemukan. Silakan muat ulang halaman.');
        return;
      }

      const digest: PriceAssistantAnalyzeDigest = {
        storeName: storeInfo?.name || 'Toko Percetakan',
        branchName: nalaStatus?.branch?.name || 'Cabang Aktif',
        customerMode: nalaSimSelection || 'new',
        customerDisplayName: effectiveNalaCustomerDisplayName,
        customerLevel: effectiveNalaCustomerLevel,
        customerIntel: activeNalaCustomerIntel,
        itemsCompact: nalaDeterministicSummary.items.map(it => ({
          productName: it.productName,
          categoryName: it.categoryName,
          description: it.description,
          sizeLabel: it.isAreaBased ? `${it.length}x${it.width}m` : '-',
          qty: it.qty,
          finishing: it.finishing,
          masterLineTotal: it.masterLineTotal,
          totalHpp: it.totalHpp,
          hasMissingHpp: it.hasMissingHpp,
        })),
        pricing: {
          masterTotal: nalaDeterministicSummary.masterTotal,
          proposedTotal: nalaDeterministicSummary.proposedTotal,
          activePriceTotal: nalaDeterministicSummary.activePriceTotal,
          competitorPriceRef: nalaDeterministicSummary.competitorPriceRef,
          competitorPosition: nalaDeterministicSummary.competitorPosition,
          totalHpp: nalaDeterministicSummary.totalHpp,
          hasMissingHpp: nalaDeterministicSummary.hasMissingHpp,
          grossProfit: nalaDeterministicSummary.grossProfit,
          grossMarginPct: nalaDeterministicSummary.grossMarginPct,
          breakEvenTotal: nalaDeterministicSummary.breakEvenTotal,
          targetSafeMarginPct: nalaDeterministicSummary.targetSafeMarginPct,
          safeMinPrice: nalaDeterministicSummary.safeMinPrice,
          recommendedCounterPrice: nalaDeterministicSummary.recommendedCounterPrice,
          feasibility: nalaDeterministicSummary.feasibility,
          minDpAmount: nalaDeterministicSummary.minDpAmount,
          minDpPct: nalaDeterministicSummary.minDpPct,
          minDpReason: nalaDeterministicSummary.minDpReason,
        },
      };

      const resp = await fetch('/api/sales/price-assistant/analyze', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          branchId: activeBranchId || undefined,
          forceRefresh,
          digest,
        }),
      });

      const data = (await resp.json().catch(() => ({}))) as Partial<PriceAssistantAnalyzeResponse> & {
        error?: string;
        quota?: PriceAssistantQuotaSnapshot;
      };

      if (!resp.ok || !data?.report) {
        if (data?.quota && nalaStatus) {
          setNalaStatus({ ...nalaStatus, quota: data.quota });
        }
        setNalaAiError(
          data?.error ||
            `${priceAssistantLabels.priceAssistantTitle} gagal menyusun rekomendasi penawaran.`
        );
        return;
      }

      setNalaAiReport(data.report);
      setNalaAiMeta({
        cached: Boolean(data.cached),
        generatedAt: data.generatedAt || new Date().toISOString(),
        quota: data.quota,
      });
      if (data.quota && nalaStatus) {
        setNalaStatus({ ...nalaStatus, quota: data.quota });
      }
    } catch {
      setNalaAiError(
        `Gagal menghubungi layanan ${priceAssistantLabels.priceAssistantTitle}. Periksa koneksi lalu coba lagi.`
      );
    } finally {
      setIsAnalyzingNalaAi(false);
    }
  };

  const handleProceedFromNalaToOrder = (decision: PriceAssistantDecision) => {
    const validItems = orderItems.filter(it => Boolean(it.productId));
    if (validItems.length === 0) return;

    const needsCustomPrice =
      decision.finalPrice > 0 &&
      Math.abs(decision.finalPrice - nalaDeterministicSummary.masterTotal) >= 1;

    const transferredItems = needsCustomPrice
      ? applyAgreedTotalToOrderItems(
          validItems,
          nalaDeterministicSummary.items,
          decision.finalPrice
        )
      : validItems.map(it => {
          const clean = { ...it };
          delete clean.customPrice;
          delete clean.priceLockedAt;
          return clean;
        });

    let targetCustomerName = '';
    if (nalaSimSelection === 'registered' && nalaRegisteredCustomerName) {
      targetCustomerName = nalaRegisteredCustomerName;
    } else {
      const prospectTrim = nalaProspectName.trim();
      const matchedExisting = prospectTrim
        ? customers.find(c => c.name.trim().toLowerCase() === prospectTrim.toLowerCase())
        : undefined;
      targetCustomerName =
        matchedExisting?.name ||
        buildSimulationCustomerLabel('new', nalaNewCustomerLevel, undefined, prospectTrim);
    }

    setOrderItems(transferredItems);
    setCustomer(targetCustomerName);
    setCustomerInputValue(targetCustomerName);
    setEditingOrderId(null);
    setEditingOriginalOrder(null);
    setHasPricingChanges(false);
    setTransferredQuoteBanner({
      finalPrice: decision.finalPrice,
      minDpAmount: decision.minDpAmount,
      decisionType: decision.type,
      customerLabel: targetCustomerName,
    });
    setNalaSimSelection(null);
    setMode('order');
  };

  const handleResetTransferredCustomPrices = () => {
    setOrderItems(prev =>
      prev.map(it => {
        const next = { ...it };
        delete next.customPrice;
        delete next.priceLockedAt;
        return next;
      })
    );
    setTransferredQuoteBanner(null);
  };

  const handleApplyOnlineStoreInboxOrder = (incoming: OnlineStoreOrderRecord) => {
    const baseId = Date.now();
    const mappedItems: OrderItemData[] = (incoming.items || []).map((it, idx) => {
      const matchedProduct =
        products.find((p) => p.id === it.productId) ||
        products.find(
          (p) => p.name.trim().toLowerCase() === (it.productName || '').trim().toLowerCase()
        );
      const matchedFinishing =
        it.finishingName &&
        finishings.some(
          (f) => f.name.trim().toLowerCase() === it.finishingName.trim().toLowerCase()
        )
          ? finishings.find(
              (f) => f.name.trim().toLowerCase() === it.finishingName.trim().toLowerCase()
            )!.name
          : 'Tanpa Finishing';
      const lenMeters =
        it.isAreaBased && it.lengthCm && it.lengthCm > 0
          ? String(Number((it.lengthCm / 100).toFixed(2)))
          : '1';
      const widMeters =
        it.isAreaBased && it.widthCm && it.widthCm > 0
          ? String(Number((it.widthCm / 100).toFixed(2)))
          : '1';
      const primaryDesc =
        (it.itemDescription || '').trim() ||
        it.publicTitle ||
        it.productName ||
        'Pesanan Online';
      const descParts = [
        primaryDesc,
        `(#${incoming.orderCode})`,
        it.itemNote ? `[${it.itemNote}]` : '',
      ].filter(Boolean);

      return {
        id: baseId + idx + 1,
        productId: matchedProduct ? matchedProduct.id : null,
        finishing: matchedFinishing,
        description: descParts.join(' '),
        length: lenMeters,
        width: widMeters,
        qty: Math.max(1, Math.floor(Number(it.qty) || 1)),
      };
    });

    if (mappedItems.length === 0) return;

    const normalizedWa = normalizeIndonesianPhone(incoming.customerPhone);
    const matchedCustomer = customers.find((c) => {
      const nameMatch =
        c.name.trim().toLowerCase() === incoming.customerName.trim().toLowerCase();
      const phoneMatch =
        normalizedWa &&
        normalizeIndonesianPhone(c.contact || '') === normalizedWa;
      return nameMatch || phoneMatch;
    });

    const targetCustomerLabel = matchedCustomer
      ? matchedCustomer.name
      : `${incoming.customerName} (${incoming.customerPhone})`;

    setOrderItems(mappedItems);
    setCustomer(targetCustomerLabel);
    setCustomerInputValue(targetCustomerLabel);
    setEditingOrderId(null);
    setEditingOriginalOrder(null);
    setHasPricingChanges(false);
    setTransferredQuoteBanner(null);
    setMode('order');
  };

  useEffect(() => {
    if (!pendingOnlineStoreOrderForPos) return;
    handleApplyOnlineStoreInboxOrder(pendingOnlineStoreOrderForPos);
    onClearPendingOnlineStoreOrderForPos?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingOnlineStoreOrderForPos]);

  const handleNewOrder = () => { resetForm(); alert("Formulir dibersihkan."); };

  const [isSavingOrder, setIsSavingOrder] = useState(false);
  const [processingOrderId, setProcessingOrderId] = useState<string | null>(null);
  const [deletingOrderId, setDeletingOrderId] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingOrder) return;
    
    // --- Validation ---
    if (!customer) {
        alert("Silakan pilih pelanggan terlebih dahulu.");
        return;
    }
    const hasIncompleteItem = orderItems.some(item => !item.productId || !item.description.trim());
    if (hasIncompleteItem) {
        alert("Setiap item pesanan harus memiliki Bahan dan Deskripsi yang valid (tidak boleh kosong).");
        return;
    }

    const orderDetails = orderItems
      .map(item => {
          const product = products.find(p => p.id === item.productId);
          if (!product) return '';

          const categoryInfo = categories.find(c => c.name === product.category);
          const isArea = categoryInfo?.unitType === 'Per Luas';

          const description = item.description || 'Tanpa deskripsi';
          const material = product.name;
          const size = isArea ? `${item.length}X${item.width}` : '-';
          const quantity = `${item.qty} Pcs`;

          return `${description} - ${material} - ${size} - ${quantity}`;
      })
      .filter(Boolean)
      .join('\n');

    const shouldLockOriginalTotal = Boolean(editingOrderId && editingOriginalOrder && !hasPricingChanges);
    const shouldStampSnapshots = (mode === 'order' || mode === 'legacy') && !shouldLockOriginalTotal;
    const stampedPriceItems = shouldStampSnapshots
      ? stampOrderItemsWithSnapshots(orderItems, customer, productsMap, categoriesMap, customersMap, finishingsMap)
      : orderItems;
    const costSnapshotTime = new Date().toISOString();
    const touchedSet = new Set(touchedCostItemIds);
    const finalOrderItems = ((mode === 'order' || mode === 'legacy') && (productCostMetadata || finishingCostMetadata))
      ? stampedPriceItems.map(item => {
          const isNewOrder = !editingOrderId;
          const isTouchedItem = touchedSet.has(item.id);
          const alreadyHasCost = item.costUnitSnapshot !== undefined && item.costUnitSnapshot !== null;
          const alreadyHasFinCost = item.finishingCostUnitSnapshot !== undefined && item.finishingCostUnitSnapshot !== null;
          const cleanSubconCost = Number(item.subconCost || 0) > 0 ? Math.round(Number(item.subconCost)) : undefined;
          const cleanSubconVendor = cleanSubconCost && item.subconVendor?.trim() ? item.subconVendor.trim() : undefined;
          let nextItem: OrderItemData = {
            ...item,
            ...(cleanSubconCost !== undefined ? { subconCost: cleanSubconCost } : { subconCost: undefined }),
            ...(cleanSubconVendor !== undefined ? { subconVendor: cleanSubconVendor } : { subconVendor: undefined }),
          };
          if (cleanSubconCost === undefined) {
            delete nextItem.subconCost;
            delete nextItem.subconVendor;
          }
          if (!isNewOrder && !isTouchedItem) {
            return nextItem; // Order lama: jangan backfill HPP ke item yang tidak diubah
          }
          if (productCostMetadata && (!alreadyHasCost || isTouchedItem)) {
            const eff = resolveEffectiveProductCost(item.productId, productCostMetadata, productCostGroups);
            const meta = item.productId ? productCostMetadata[item.productId] : undefined;
            nextItem = {
              ...nextItem,
              costUnitSnapshot: eff.costPrice,
              costGroupIdSnapshot: eff.source === 'group' ? meta?.costGroupId : undefined,
              costSnapshotSource: eff.source,
              costSnapshotAt: costSnapshotTime,
            };
          }
          if (finishingCostMetadata && (!alreadyHasFinCost || isTouchedItem)) {
            const finUnitCost = resolveFinishingUnitCost(item.finishing, finishingsMap, finishingCostMetadata);
            if (finUnitCost > 0 || alreadyHasFinCost) {
              nextItem = {
                ...nextItem,
                finishingCostUnitSnapshot: finUnitCost,
              };
            }
          }
          return nextItem;
        })
      : stampedPriceItems;
    const finalTotalPrice = shouldLockOriginalTotal && editingOriginalOrder
      ? editingOriginalOrder.totalPrice
      : (mode === 'order' || mode === 'legacy'
          ? calculateOrderTotalFromItems(finalOrderItems, customer, productsMap, categoriesMap, customersMap, finishingsMap)
          : totalPrice);

    const orderData: SavedOrder = {
        id: editingOrderId || getNextNotaNumber(),
        customer,
        orderDate,
        orderItems: finalOrderItems,
        details: orderDetails || 'Tidak ada detail',
        totalPrice: finalTotalPrice,
    };

    if (mode === 'simulation') {
      setSimulationResult(orderData);
      return;
    }

    setIsSavingOrder(true);
    try {
      if (mode === 'legacy') {
          const res = await onSaveLegacyOrder({ ...orderData, id: getNextNotaNumber() });
          if (!res || res.ok) {
            resetForm();
          }
      } else { // mode === 'order'
          if (editingOrderId) {
              await onUpdateOrder({ ...orderData, id: editingOrderId });
              alert(`Order ${editingOrderId} berhasil diperbarui!`);
              resetForm();
          } else {
              const fallbackNota = getNextNotaNumber();
              const res = await onSaveOrder({ ...orderData, id: fallbackNota });
              if (!res || res.ok) {
                const confirmedId = (res && res.savedId) ? res.savedId : fallbackNota;
                alert(`Order ${confirmedId} berhasil disimpan di 'Order Hari Ini'.`);
                resetForm();
              }
          }
      }
    } finally {
      setIsSavingOrder(false);
    }
  };
  
  const handleEdit = (order: SavedOrder) => {
      handleModeChange('order'); // Switch to order mode when editing
      setEditingOrderId(order.id);
      setEditingOriginalOrder(order);
      setHasPricingChanges(false);
      setTouchedCostItemIds([]);
      setCustomer(order.customer);
      setCustomerInputValue(order.customer);
      setOrderDate(order.orderDate);
      setOrderItems(order.orderItems);
  };

  const handleDelete = async (orderId: string) => {
      if (deletingOrderId || processingOrderId) return;
      if (window.confirm(`Apakah Anda yakin ingin menghapus order ${orderId}?`)) {
          setDeletingOrderId(orderId);
          try {
              await onDeleteOrder(orderId);
          } finally {
              setDeletingOrderId(null);
          }
      }
  };

  const handleProcessOrderClick = async (orderId: string) => {
      if (processingOrderId || deletingOrderId) return;
      setProcessingOrderId(orderId);
      try {
          await onProcessOrder(orderId);
      } finally {
          setProcessingOrderId(null);
      }
  };

  const handleCopy = (order: SavedOrder) => {
    const textToCopy = order.orderItems.map(item => {
      const product = products.find(p => p.id === item.productId);
      const category = categories.find(c => c.name === product?.category);
      const isAreaBased = category?.unitType === 'Per Luas';

      const customerName = order.customer.toUpperCase();
      const orderId = order.id.toUpperCase();
      const material = (product?.name || 'PRODUK TIDAK DIKENALI').toUpperCase();
      const description = (item.description || '-').toUpperCase();
      
      const size = isAreaBased && parseFloat(item.length) > 0 && parseFloat(item.width) > 0 
        ? `${item.length}X${item.width}`.toUpperCase() 
        : '-';
      
      const quantity = `${item.qty}PCS`.toUpperCase();
      const finishing = (item.finishing || 'TANPA FINISHING').toUpperCase();

      // Format: Nama pelanggan//No. Nota//Bahan//Deskripsi//Ukuran//Qty//finishing
      return `${customerName}//${orderId}//${material}//${description}//${size}//${quantity}//${finishing}`;
    }).join('\n');

    navigator.clipboard.writeText(textToCopy)
      .then(() => {
        alert('Informasi order berhasil disalin!');
      })
      .catch(err => {
        console.error('Gagal menyalin teks: ', err);
        alert('Gagal menyalin informasi order.');
      });
  };
  
  const handlePrintSPK = async (order: SavedOrder) => {
      const totalItems = order.orderItems.reduce((sum, item) => sum + item.qty, 0);
      const qrDataUrl = await generateQrDataUrl(order.id, 96);
      const printContent = `
        <html>
  <head>
    <title>SPK ${escapeHtml(order.id)}</title>
    <style>
      @page {
        size: 58mm auto;
        margin: 0;
      }
      body {
        font-family: sans-serif;
        font-size: 10px;
        color: #000;
        margin: 0;
        padding: 0; /* biar full-bleed */
        line-height: 1.2;
      }
      .spk-container {
        width: 58mm;   /* isi penuh selebar kertas */
        margin: 0;     
        padding: 0;    
      }
      p, div {
        margin: 0;
        padding: 0;
        word-wrap: break-word;
      }
      .center { text-align: center; }
      .bold { font-weight: bold; }
      .uppercase { text-transform: uppercase; }
      .divider {
        border: 0;
        border-top: 1px dashed black;
        margin: 4px 0;
      }
      .customer-name {
        font-size: 14px;      /* lebih besar dari default */
        font-weight: bold;
        text-transform: uppercase;
      }
      .item-details {
        padding-left: 14px;
        text-indent: -14px;
      }
      .attention-box {
        border: 1px solid transparent;
        padding: 4px;
        margin-top: 5px;
        text-align: center;
      }
      .attention-small {
        font-size: 10px;
        line-height: 1.1;
      }
      .qr-box {
        text-align: center;
        margin-top: 6px;
        padding-top: 4px;
        border-top: 1px dashed black;
      }
      .qr-box img {
        width: 24mm;
        height: 24mm;
        display: block;
        margin: 2px auto;
      }
      .qr-caption {
        font-size: 9px;
        font-weight: bold;
      }
    </style>
  </head>
  <body>
    <div class="spk-container">
      <div class="center bold">** SPK PRODUKSI **</div>
      <div class="divider"></div>
      <div class="center customer-name">${escapeHtml(order.customer)}</div> <!-- Nama customer besar & kapital -->
      <div class="divider"></div>
      <div>No. Nota : ${escapeHtml(order.id)}</div>
      <div>Tanggal : ${escapeHtml(new Date(order.orderDate).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' }))}</div>
      <div class="divider"></div>
      <div>No.&nbsp;&nbsp;Detail Pesanan</div>
      <div class="divider"></div>
      
      ${order.orderItems.map((item, index) => {
          const product = products.find(p => p.id === item.productId);
          const category = categories.find(c => c.name === product?.category);
          const isAreaBased = category?.unitType === 'Per Luas';

          const detailsParts = [];
          if (isAreaBased && parseFloat(item.length) > 0 && parseFloat(item.width) > 0) {
              detailsParts.push(`${item.length}m X ${item.width}m`);
          }
          detailsParts.push(`${item.qty} Pcs`);
          if (item.finishing && item.finishing !== 'Tanpa Finishing') {
              detailsParts.push(item.finishing);
          }
          
          const detailsLine = detailsParts.join(' | ');

          return `
              <div style="margin-bottom: 4px;">
                  <div class="item-details"><span class="bold uppercase">${index + 1}. ${escapeHtml(item.description || 'Tanpa deskripsi')}</span></div>
                  <div class="item-details">&nbsp;&nbsp;&nbsp;&nbsp;${escapeHtml(product?.name || 'N/A')}</div>
                  <div class="item-details">&nbsp;&nbsp;&nbsp;&nbsp;${escapeHtml(detailsLine)}</div>
              </div>
          `;
      }).join('')}

      <div class="divider"></div>
      <div class="center customer-name">JUMLAH ITEM : ${totalItems}</div>
      <div class="attention-box">
        <div class="center bold">PERHATIAN</div>
        <div class="attention-small center">- - - - - - - - - - - - - - - - - - - - - - - - -</div>
        <div class="attention-small center">Cek data pekerjaan sebelum cetak.</div>
        <div class="attention-small center">Pastikan semua data benar.</div>
        <div class="attention-small center">Tempel struk ini Ke Barang.</div>
        <div class="attention-small center">- - - - - - - - - - - - - - - - - - - - - - - - -</div>
        <div class="attention-small center bold">PASTIKAN ISI DATA</div>
        <div class="attention-small center bold">SERAH TERIMA DI APLIKASI!!!</div>
        <div class="attention-small center">- - - - - - - - - - - - - - - - - - - - - - - - -</div>
      </div>
      ${qrDataUrl ? `
      <div class="qr-box">
        <img src="${qrDataUrl}" alt="QR ${escapeHtml(order.id)}" />
        <div class="qr-caption">Scan QR: ${escapeHtml(order.id)}</div>
      </div>` : ''}
    </div>
  </body>
</html>
      `;
      await printHtmlViaIframe(printContent);
  };

  const handlePrintSPKRawBT = (order: SavedOrder) => {
      const payload = buildEscPosSpkText({
          storeName: storeInfo?.name || 'Workshop',
          orderId: order.id,
          customerName: order.customer,
          orderDate: new Date(order.orderDate).toLocaleDateString('id-ID', {
              day: 'numeric',
              month: 'short',
              year: 'numeric',
          }),
          items: order.orderItems.map((item) => {
              const product = products.find((p) => p.id === item.productId);
              const category = categories.find((c) => c.name === product?.category);
              const isAreaBased = category?.unitType === 'Per Luas';
              const sizeLabel =
                  isAreaBased && parseFloat(item.length) > 0 && parseFloat(item.width) > 0
                      ? `${item.length}x${item.width}m`
                      : undefined;
              return {
                  description: item.description || undefined,
                  productName: product?.name || 'Bahan',
                  sizeLabel,
                  quantity: item.qty,
                  unitLabel: 'pcs',
                  finishing:
                      item.finishing && item.finishing !== 'Tanpa Finishing'
                          ? item.finishing
                          : undefined,
              };
          }),
      });
      printViaRawBT(payload);
  };
  
  const canAccessLegacyInput = profile?.level === 'Admin' || profile?.level === 'Kasir';
  const formTitle = 
    mode === 'simulation' ? 'Simulasi Harga Cetak' :
    mode === 'markup' ? 'Nota Markup Khusus Reseller' :
    mode === 'legacy' ? 'Masukan Piutang Lama' :
    editingOrderId ? `Edit Order ${editingOrderId}` : 'Tambah Order Baru';

  return (
    <>
      <NotaSettingsModal
        show={isNotaSettingsOpen}
        onClose={() => setIsNotaSettingsOpen(false)}
        onSave={handleSaveNotaSettings}
        currentPrefix={notePrefix}
        currentStartNumber={noteCounter.toString()}
      />
      {modalData && (
          <OrderListModal 
              title={modalData.title} 
              orders={modalData.orders} 
              onClose={() => setModalData(null)}
              allOrders={allOrders}
              onEdit={handleEdit}
              onCopy={handleCopy}
              onPrintSPK={handlePrintSPK}
              onDelete={handleDelete}
          />
      )}
      {simulationResult && (
          <SimulationModal
              result={simulationResult}
              onClose={() => setSimulationResult(null)}
              products={products}
              categories={categories}
              customers={customers}
              finishings={finishings}
          />
      )}
       <div className="hidden md:block bg-white rounded-xl shadow-sm border border-gray-200 px-4 py-3.5 sm:px-6 sm:py-4 mb-6">
          <h2 className="text-xl font-bold text-gray-900">Order</h2>
          <p className="text-xs sm:text-sm text-gray-600 mt-0.5">
            Buat pesanan baru, hitung estimasi harga, dan pantau antrian order masuk hari ini.
          </p>
       </div>
       <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 md:gap-6 mb-4 md:mb-8">
          <StatCard 
            icon={<ShoppingCartIcon />} 
            title="Total Item Order Hari Ini" 
            value={`${totalOrdersToday}`}
            onClick={() => {
                const ordersToday = allOrders
                    .filter(o => o.orderDate === today)
                    .sort((a, b) => b.id.localeCompare(a.id)) // Sort descending by ID (nota number)
                    .map(o => ({ id: o.id, customer: o.customer, details: o.details }));
                setModalData({ title: "Daftar Order Hari Ini", orders: ordersToday });
            }}
            gradient="bg-gradient-to-br from-blue-500 to-sky-500"
            tooltip="Total item pesanan yang tercatat masuk pada hari ini"
          />
          <StatCard 
            icon={<WrenchScrewdriverIcon />} 
            title="Item Perlu Proses" 
            value={`${needsProcessingCount}`}
            onClick={() => {
                const unprocessedOrdersAsCards = unprocessedOrders
                    .sort((a, b) => b.id.localeCompare(a.id))
                    .map(o => ({ id: o.id, customer: o.customer, details: o.details }));
                setModalData({ title: "Daftar Order Perlu Diproses", orders: unprocessedOrdersAsCards });
            }}
            gradient="bg-gradient-to-br from-amber-500 to-yellow-500"
            tooltip="Item pesanan yang masih menunggu antrian atau belum selesai diproses"
          />
          <StatCard 
            icon={<CubeIcon />} 
            title="Item Selesai Hari Ini" 
            value={`${finishedInWarehouseTodayCount}`}
            onClick={() => setModalData({ title: "Daftar Order Selesai Hari Ini (di Gudang)", orders: warehouseCardsToday })}
            gradient="bg-gradient-to-br from-teal-500 to-cyan-500"
            tooltip="Item pesanan yang sudah selesai diproses pada hari ini"
          />
          <StatCard 
            icon={<HomeIcon />} 
            title="Item Terkirim Hari Ini" 
            value={`${deliveredTodayCount}`}
            onClick={() => {
                const deliveredTodayIds = new Set(
                    receivables
                        .filter(r => r.productionStatus === 'Telah Dikirim' && r.deliveryDate === today)
                        .map(r => r.id)
                );
                const deliveredTodayOrders = allOrders
                    .filter(o => deliveredTodayIds.has(o.id))
                    .map(o => ({ id: o.id, customer: o.customer, details: o.details }));
                setModalData({ title: "Daftar Order Terkirim Hari Ini", orders: deliveredTodayOrders });
            }}
            gradient="bg-gradient-to-br from-pink-500 to-rose-500"
            tooltip="Item pesanan yang sudah diserahkan atau dikirim ke pelanggan hari ini"
          />
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-8">
        <div className="lg:col-span-3 bg-white p-6 rounded-xl shadow-md">
          <div className="flex flex-wrap justify-between items-center gap-3 mb-4 border-b pb-4">
            <div className="min-w-0">
              <h2 className="text-xl font-bold">{formTitle}</h2>
              <p className="text-xs text-gray-500 mt-0.5">{SALES_MODE_DESCRIPTIONS[mode]}</p>
            </div>
            {mode === 'order' && (
              <button
                onClick={handleNewOrder}
                title="Bersihkan form untuk mulai membuat order baru"
                className="bg-gray-200 text-gray-700 px-4 py-2 rounded-lg font-semibold text-sm hover:bg-gray-300 shrink-0"
              >
                Buat Baru
              </button>
            )}
          </div>
          
           {/* Mobile Mode Tabs (< md): grid 2 kolom rapi seperti Produksi, bebas potong/scroll horizontal */}
           <div className="md:hidden grid grid-cols-2 gap-1.5 mb-4">
              <button
                type="button"
                onClick={() => handleModeChange('order')}
                title={SALES_MODE_DESCRIPTIONS.order}
                className={`min-h-[36px] px-2.5 py-1.5 rounded-lg border text-xs font-semibold text-center leading-tight transition-colors ${
                  mode === 'order'
                    ? 'bg-pink-600 text-white border-pink-600 shadow-sm'
                    : 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100'
                }`}
              >
                Buat Order
              </button>
              <button
                type="button"
                onClick={() => handleModeChange('simulation')}
                title={SALES_MODE_DESCRIPTIONS.simulation}
                className={`min-h-[36px] px-2.5 py-1.5 rounded-lg border text-xs font-semibold text-center leading-tight transition-colors ${
                  mode === 'simulation'
                    ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                    : 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100'
                }`}
              >
                Simulasi Harga
              </button>
              <button
                type="button"
                onClick={() => handleModeChange('markup')}
                title={SALES_MODE_DESCRIPTIONS.markup}
                className={`min-h-[36px] px-2.5 py-1.5 rounded-lg border text-xs font-semibold text-center leading-tight transition-colors ${
                  mode === 'markup'
                    ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                    : 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100'
                }`}
              >
                Nota Markup
              </button>
              {canAccessLegacyInput && (
                <button
                  type="button"
                  onClick={() => handleModeChange('legacy')}
                  title={SALES_MODE_DESCRIPTIONS.legacy}
                  className={`min-h-[36px] px-2.5 py-1.5 rounded-lg border text-xs font-semibold text-center leading-tight transition-colors ${
                    mode === 'legacy'
                      ? 'bg-amber-600 text-white border-amber-600 shadow-sm'
                      : 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100'
                  }`}
                >
                  Piutang Lama
                </button>
              )}
              <button
                type="button"
                onClick={() => window.open(getPlatformPromptGeneratorUrl(), '_blank', 'noopener,noreferrer')}
                title="Bantu menyusun prompt teks untuk kebutuhan desain atau cetak."
                className={`${canAccessLegacyInput ? 'col-span-2' : ''} min-h-[36px] px-2.5 py-1.5 rounded-lg border border-gray-200 bg-gray-50 text-gray-700 hover:bg-purple-50 hover:text-purple-700 hover:border-purple-200 text-xs font-semibold text-center leading-tight transition-colors`}
              >
                Prompt Generator
              </button>
           </div>

           {/* Desktop Mode Tabs (md: ke atas — 100% utuh seperti semula) */}
           <div className="hidden md:flex mb-6 border border-gray-200 rounded-lg p-1 bg-gray-100 max-w-3xl overflow-x-auto">
              <button type="button" onClick={() => handleModeChange('order')} title={SALES_MODE_DESCRIPTIONS.order} className={`flex-1 min-w-[90px] py-2 text-sm font-semibold rounded-md transition-all duration-300 ${mode === 'order' ? 'bg-white text-pink-600 shadow' : 'text-gray-600'}`}>
                  Buat Order
              </button>
              <button type="button" onClick={() => handleModeChange('simulation')} title={SALES_MODE_DESCRIPTIONS.simulation} className={`flex-1 min-w-[110px] py-2 text-sm font-semibold rounded-md transition-all duration-300 ${mode === 'simulation' ? 'bg-white text-blue-600 shadow' : 'text-gray-600'}`}>
                  Simulasi Harga
              </button>
              <button type="button" onClick={() => handleModeChange('markup')} title={SALES_MODE_DESCRIPTIONS.markup} className={`flex-1 min-w-[110px] py-2 text-sm font-semibold rounded-md transition-all duration-300 ${mode === 'markup' ? 'bg-white text-emerald-600 shadow' : 'text-gray-600'}`}>
                  Nota Markup
              </button>
              {canAccessLegacyInput && (
                 <button type="button" onClick={() => handleModeChange('legacy')} title={SALES_MODE_DESCRIPTIONS.legacy} className={`flex-1 min-w-[100px] py-2 text-sm font-semibold rounded-md transition-all duration-300 ${mode === 'legacy' ? 'bg-white text-amber-600 shadow' : 'text-gray-600'}`}>
                    Piutang Lama
                </button>
              )}
              <button
                type="button"
                onClick={() => window.open(getPlatformPromptGeneratorUrl(), '_blank', 'noopener,noreferrer')}
                title="Bantu menyusun prompt teks untuk kebutuhan desain atau cetak."
                className="flex-1 min-w-[130px] py-2 text-sm font-semibold rounded-md transition-all duration-300 text-gray-600 hover:bg-white hover:text-purple-600 hover:shadow"
              >
                  Prompt Generator
              </button>
          </div>

          {mode === 'markup' ? (
            <MarkupInvoice
              allOrders={allOrders}
              unprocessedOrders={unprocessedOrders}
              products={products}
              categories={categories}
              finishings={finishings}
              customers={customers}
              storeInfo={storeInfo}
              paymentMethods={paymentMethods}
              currentUserName={profile?.name}
            />
          ) : (
          <form onSubmit={handleSubmit} className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-sm font-medium">No. Nota (Otomatis)</label>
                <div className="flex items-center mt-1">
                  <input type="text" readOnly value={mode === 'simulation' ? 'SIMULASI' : (editingOrderId || getNextNotaNumber())} className="w-full p-2 border rounded-md bg-gray-100" />
                  {mode !== 'simulation' && <button type="button" onClick={() => setIsNotaSettingsOpen(true)} className="ml-2 p-2 text-gray-500 hover:text-pink-600 transition-colors"><Cog6ToothIcon /></button>}
                </div>
              </div>
              <div>
                <label htmlFor="order-date" className="block text-sm font-medium">Tanggal</label>
                <input type="date" id="order-date" value={orderDate} onChange={(e) => setOrderDate(e.target.value)} className="mt-1 w-full p-2 border rounded-md" />
              </div>
              
              {mode === 'simulation' ? (
                 <div>
                    <label htmlFor="sim-customer" className="block text-sm font-medium">Tipe Pelanggan</label>
                    <select
                        id="sim-customer"
                        value={
                          isOnlineOrderSimActive
                            ? ONLINE_ORDER_SIM_VALUE
                            : nalaSimSelection === 'registered'
                            ? NALA_SIM_REGISTERED_VALUE
                            : nalaSimSelection === 'new'
                            ? NALA_SIM_NEW_CUSTOMER_VALUE
                            : customer
                        }
                        onChange={(e) => handleSimCustomerDropdownChange(e.target.value)}
                        className="mt-1 w-full p-2 border bg-white rounded-md"
                        required
                    >
                        {canShowPriceAssistant || canShowOnlineOrder ? (
                          <>
                            <optgroup label="Simulasi Reguler (Tanpa AI)">
                              {SIMULATION_CUSTOMERS.map(c => <option key={c} value={c}>{c}</option>)}
                            </optgroup>
                            {canShowOnlineOrder && (
                              <optgroup label="Penerimaan Pesanan Online">
                                <option value={ONLINE_ORDER_SIM_VALUE}>Online Order</option>
                              </optgroup>
                            )}
                            {canShowPriceAssistant && (
                              <optgroup label={`${priceAssistantLabels.priceAssistantTitle} (On-Demand)`}>
                                <option value={NALA_SIM_REGISTERED_VALUE}>
                                  {priceAssistantLabels.priceAssistantTitle} — Pelanggan Terdaftar
                                </option>
                                <option value={NALA_SIM_NEW_CUSTOMER_VALUE}>
                                  {priceAssistantLabels.priceAssistantTitle} — Pelanggan Baru
                                </option>
                              </optgroup>
                            )}
                          </>
                        ) : (
                          SIMULATION_CUSTOMERS.map(c => <option key={c} value={c}>{c}</option>)
                        )}
                    </select>
                </div>
              ) : (
                <div>
                  <label htmlFor="customer-input" className="block text-sm font-medium">Pelanggan</label>
                  <div className="relative mt-1">
                      <input
                          id="customer-input"
                          type="text"
                          value={customerInputValue}
                          onChange={handleCustomerInputChange}
                          onFocus={handleCustomerInputFocus}
                          onBlur={handleCustomerBlur}
                          className="w-full p-2 border rounded-md"
                          required
                          autoComplete="off"
                          placeholder="Ketik untuk mencari pelanggan..."
                      />
                      {isCustomerDropdownOpen && filteredCustomerList.length > 0 && (
                          <ul className="absolute z-20 w-full bg-white border border-gray-300 rounded-md shadow-lg max-h-60 overflow-y-auto mt-1">
                              {filteredCustomerList.map(c => (
                                  <li
                                      key={c.id}
                                      className="px-3 py-2 cursor-pointer hover:bg-pink-100"
                                      onMouseDown={() => handleCustomerSelect(c.name)}
                                  >
                                      {c.name}
                                  </li>
                              ))}
                          </ul>
                      )}
                  </div>
                </div>
              )}
            </div>

            {mode === 'order' && transferredOnlineOrderBanner && (
              <div className="p-3 rounded-lg bg-teal-50 border border-teal-200 text-xs text-teal-950 flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5 min-w-0">
                  <p>
                    <span className="font-bold">
                      Draf Online Order{transferredOnlineOrderBanner.refCode ? ` (${transferredOnlineOrderBanner.refCode})` : ''}:
                    </span>{' '}
                    {transferredOnlineOrderBanner.customerName}
                    {transferredOnlineOrderBanner.whatsapp ? ` · WA ${transferredOnlineOrderBanner.whatsapp}` : ''}
                    {transferredOnlineOrderBanner.pickupMethod ? ` · ${transferredOnlineOrderBanner.pickupMethod}` : ''}
                    {' '}({transferredOnlineOrderBanner.itemCount} item). Tinjau rincian lalu klik <strong>Simpan Order</strong>.
                  </p>
                  {!transferredOnlineOrderBanner.isRegisteredCustomer && (
                    <p className="text-[11px] text-amber-800 font-medium">
                      Catatan: Pelanggan belum terikat ke Master Data — Anda tetap dapat memilih pelanggan terdaftar di kolom Pelanggan di atas.
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {transferredOnlineOrderBanner.designLink && (
                    <a
                      href={transferredOnlineOrderBanner.designLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-2.5 py-1 rounded-md border border-teal-300 bg-white text-teal-800 font-semibold hover:bg-teal-100 whitespace-nowrap"
                    >
                      Buka Link Desain ↗
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => setTransferredOnlineOrderBanner(null)}
                    className="text-teal-600 hover:text-teal-900 font-bold px-1"
                    title="Tutup info"
                  >
                    ×
                  </button>
                </div>
              </div>
            )}

            {mode === 'order' && transferredQuoteBanner && (
              <div className="p-3 rounded-lg bg-indigo-50 border border-indigo-200 text-xs text-indigo-950 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-bold">
                    Draf dari {priceAssistantLabels.priceAssistantTitle} ({transferredQuoteBanner.decisionType === 'counter' ? 'Harga Banding' : 'Penawaran Disetujui'}):
                  </span>{' '}
                  Total terkunci <strong>{formatIdr(transferredQuoteBanner.finalPrice)}</strong> • Saran DP minimal{' '}
                  <strong>{formatIdr(transferredQuoteBanner.minDpAmount)}</strong>. Tinjau pelanggan &amp; rincian lalu klik <strong>Simpan Order</strong>.
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleResetTransferredCustomPrices}
                    className="px-2.5 py-1 rounded-md border border-indigo-300 bg-white text-indigo-700 font-semibold hover:bg-indigo-100 whitespace-nowrap"
                  >
                    Reset ke Tarif Master
                  </button>
                  <button
                    type="button"
                    onClick={() => setTransferredQuoteBanner(null)}
                    className="text-indigo-500 hover:text-indigo-800 font-bold px-1"
                    title="Tutup info"
                  >
                    ×
                  </button>
                </div>
              </div>
            )}

            {isNalaSimActive && (
              <div className="p-4 rounded-xl bg-indigo-50/60 border border-indigo-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-bold text-indigo-900">
                    Parameter {priceAssistantLabels.priceAssistantTitle} ({nalaSimSelection === 'registered' ? 'Pelanggan Terdaftar' : 'Pelanggan Baru'})
                  </p>
                  <span className="text-[11px] text-indigo-700">
                    Kalkulasi HPP &amp; DP berjalan instan; AI hanya dipanggil saat klik Analisa.
                  </span>
                </div>

                {nalaSimSelection === 'registered' ? (
                  <div className="relative">
                    <label htmlFor="nala-registered-customer" className="block text-xs font-medium text-indigo-950">
                      Pilih Nama Pelanggan Terdaftar
                    </label>
                    <input
                      id="nala-registered-customer"
                      type="text"
                      value={nalaRegisteredSearch}
                      onChange={(e) => {
                        setNalaRegisteredSearch(e.target.value);
                        setIsNalaRegDropdownOpen(true);
                      }}
                      onFocus={() => setIsNalaRegDropdownOpen(true)}
                      onBlur={() => {
                        setTimeout(() => {
                          setIsNalaRegDropdownOpen(false);
                          setNalaRegisteredSearch(nalaRegisteredCustomerName);
                        }, 150);
                      }}
                      placeholder="Ketik nama pelanggan untuk membaca riwayat order & piutang..."
                      autoComplete="off"
                      className="mt-1 w-full p-2 border border-indigo-200 rounded-md text-sm bg-white"
                    />
                    {isNalaRegDropdownOpen && filteredNalaRegisteredCustomers.length > 0 && (
                      <ul className="absolute z-20 w-full bg-white border border-indigo-200 rounded-md shadow-lg max-h-52 overflow-y-auto mt-1 text-sm">
                        {filteredNalaRegisteredCustomers.map(c => (
                          <li
                            key={c.id}
                            className="px-3 py-2 cursor-pointer hover:bg-indigo-50 flex items-center justify-between gap-2"
                            onMouseDown={() => handleSelectNalaRegisteredCustomer(c.name)}
                          >
                            <span className="font-medium text-gray-800">{c.name}</span>
                            <span className="text-xs text-gray-500">{c.level}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="nala-new-level" className="block text-xs font-medium text-indigo-950">
                        Kategori / Level Harga Pelanggan Baru
                      </label>
                      <select
                        id="nala-new-level"
                        value={nalaNewCustomerLevel}
                        onChange={(e) =>
                          handleChangeNalaNewLevel(e.target.value as PriceAssistantCustomerLevel)
                        }
                        className="mt-1 w-full p-2 border border-indigo-200 rounded-md text-sm bg-white"
                      >
                        {NALA_CUSTOMER_LEVELS.map(lvl => (
                          <option key={lvl} value={lvl}>
                            {lvl}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="nala-prospect-name" className="block text-xs font-medium text-indigo-950">
                        Nama Prospek / Instansi (Opsional)
                      </label>
                      <input
                        id="nala-prospect-name"
                        type="text"
                        value={nalaProspectName}
                        onChange={(e) => setNalaProspectName(e.target.value)}
                        placeholder="Misal: Toko Berkah / Kak Andi"
                        maxLength={80}
                        className="mt-1 w-full p-2 border border-indigo-200 rounded-md text-sm bg-white"
                      />
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label htmlFor="nala-proposed-price" className="block text-xs font-medium text-indigo-950">
                      Harga Ajuan / Nego Pelanggan (Rp)
                    </label>
                    <input
                      id="nala-proposed-price"
                      type="number"
                      min="0"
                      step="500"
                      value={nalaProposedPriceInput}
                      onChange={(e) => setNalaProposedPriceInput(e.target.value)}
                      placeholder="Kosong = tarif master"
                      className="mt-1 w-full p-2 border border-indigo-200 rounded-md text-xs bg-white"
                    />
                  </div>
                  <div>
                    <label htmlFor="nala-competitor-price" className="block text-xs font-medium text-indigo-950">
                      Ref. Harga Pasar / Kompetitor (Opsional)
                    </label>
                    <input
                      id="nala-competitor-price"
                      type="number"
                      min="0"
                      step="500"
                      value={nalaCompetitorPriceInput}
                      onChange={(e) => setNalaCompetitorPriceInput(e.target.value)}
                      placeholder="Opsional (Rp)"
                      className="mt-1 w-full p-2 border border-indigo-200 rounded-md text-xs bg-white"
                    />
                  </div>
                  <div>
                    <label htmlFor="nala-target-margin" className="block text-xs font-medium text-indigo-950">
                      Target Margin Aman (%)
                    </label>
                    <input
                      id="nala-target-margin"
                      type="number"
                      min="5"
                      max="70"
                      step="1"
                      value={nalaTargetMarginPct}
                      onChange={(e) =>
                        setNalaTargetMarginPct(
                          Math.max(5, Math.min(70, Number(e.target.value) || PRICE_ASSISTANT_MIN_SAFE_MARGIN_DEFAULT))
                        )
                      }
                      className="mt-1 w-full p-2 border border-indigo-200 rounded-md text-xs bg-white"
                    />
                  </div>
                </div>
              </div>
            )}
            {orderItems.map((item, index) => {
              const selectedProduct = products.find(p => p.id === item.productId);
              const productCategory = categories.find(c => c.name === selectedProduct?.category);
              const isAreaBased = productCategory?.unitType === 'Per Luas';
              
              const categoryId = productCategory?.id;
              
              const filteredFinishings = finishings.filter(f => 
                  !f.categoryIds || f.categoryIds.length === 0 || (categoryId && f.categoryIds.includes(categoryId))
              );

              const sortedFinishings = [...filteredFinishings].sort((a, b) => {
                const isATanpa = a.name.trim().toLowerCase() === 'tanpa finishing';
                const isBTanpa = b.name.trim().toLowerCase() === 'tanpa finishing';
                if (isATanpa && !isBTanpa) return -1;
                if (!isATanpa && isBTanpa) return 1;
                return a.name.localeCompare(b.name, 'id', { sensitivity: 'base' });
              });

              return (
                <div key={item.id} className="border-t pt-6 space-y-4 relative">
                  <h3 className="font-semibold">Detail Pesanan #{index + 1}</h3>
                  {orderItems.length > 1 && (<button type="button" onClick={() => removeItem(item.id)} className="absolute top-4 right-0 text-red-500"><TrashIcon /></button>)}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-medium">Bahan</label>
                      <select value={item.productId ?? ''} onChange={(e) => handleItemChange(item.id, 'productId', parseInt(e.target.value))} className="mt-1 w-full p-2 border bg-white rounded-md" required>
                        <option value="" disabled>Pilih Bahan</option>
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
                  <div><label className="block text-sm font-medium">Deskripsi Pesanan</label><textarea value={item.description} onChange={(e) => handleItemChange(item.id, 'description', e.target.value)} rows={2} className="mt-1 w-full p-2 border rounded-md" placeholder="e.g., Cetak full color..." required></textarea></div>
                  <div className="grid grid-cols-3 gap-4">
                    <div><label className="block text-sm font-medium">Panjang (m)</label><input type="number" value={item.length} onChange={(e) => handleItemChange(item.id, 'length', e.target.value)} placeholder="-" className={`mt-1 w-full p-2 border rounded-md ${!isAreaBased && 'bg-gray-100'}`} step="0.01" min="0" disabled={!isAreaBased}/></div>
                    <div><label className="block text-sm font-medium">Lebar (m)</label><input type="number" value={item.width} onChange={(e) => handleItemChange(item.id, 'width', e.target.value)} placeholder="-" className={`mt-1 w-full p-2 border rounded-md ${!isAreaBased && 'bg-gray-100'}`} step="0.01" min="0" disabled={!isAreaBased}/></div>
                    <div><label className="block text-sm font-medium">Qty</label><input type="number" value={item.qty} onChange={(e) => handleItemChange(item.id, 'qty', parseInt(e.target.value, 10) || 1)} className="mt-1 w-full p-2 border rounded-md" min="1" /></div>
                  </div>
                  {(mode !== 'simulation' || isNalaSimActive) && (() => {
                    const isSubconOpen = expandedSubconItemIds.includes(item.id) || Number(item.subconCost || 0) > 0;
                    return (
                      <div className="pt-1">
                        {!isSubconOpen ? (
                          <button
                            type="button"
                            onClick={() => setExpandedSubconItemIds(prev => (prev.includes(item.id) ? prev : [...prev, item.id]))}
                            className="text-xs font-medium text-indigo-600 hover:text-indigo-800 hover:underline"
                          >
                            + Tambah HPP Maklon / Subkon (opsional, untuk hitung margin)
                          </button>
                        ) : (
                          <div className="p-2.5 rounded-lg bg-indigo-50/50 border border-indigo-200 grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <label className="block text-xs font-semibold text-indigo-900">Biaya Maklon / Subkon (Rp, Total Baris)</label>
                              <input
                                type="number"
                                min="0"
                                step="100"
                                value={item.subconCost ?? ''}
                                onChange={(e) => handleItemChange(item.id, 'subconCost', e.target.value === '' ? 0 : Math.max(0, Number(e.target.value) || 0))}
                                placeholder="0 (tidak mengubah harga jual nota)"
                                className="mt-1 w-full p-1.5 border rounded-md text-xs bg-white"
                              />
                            </div>
                            <div>
                              <div className="flex items-center justify-between">
                                <label className="block text-xs font-semibold text-indigo-900">Vendor Maklon / Catatan</label>
                                {Number(item.subconCost || 0) <= 0 && (
                                  <button
                                    type="button"
                                    onClick={() => setExpandedSubconItemIds(prev => prev.filter(x => x !== item.id))}
                                    className="text-[11px] text-gray-500 hover:text-gray-700"
                                  >
                                    Sembunyikan
                                  </button>
                                )}
                              </div>
                              <input
                                type="text"
                                value={item.subconVendor || ''}
                                onChange={(e) => handleItemChange(item.id, 'subconVendor', e.target.value)}
                                placeholder="Misal: Vendor UV / Cutting luar"
                                className="mt-1 w-full p-1.5 border rounded-md text-xs bg-white"
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>
              )
            })}
            <div><button type="button" onClick={addItem} className="w-full flex items-center justify-center py-2 px-4 border-2 border-dashed rounded-lg text-sm font-medium text-gray-600 hover:bg-gray-50"><PlusCircleIcon className="mr-2"/>Tambah Item</button></div>
            {hasEditPriceDrift && editingOriginalOrder && (
              <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-semibold">Harga Lama Dikunci:</span> Tarif produk/finishing saat ini berbeda (tarif baru:{' '}
                  <strong>{new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(masterCalculatedTotal)}</strong>).
                  Total nota lama tetap dipertahankan kecuali Anda hitung ulang.
                </div>
                <button
                  type="button"
                  onClick={handleRecalculateEditToMaster}
                  className="px-3 py-1.5 rounded-md bg-amber-600 text-white font-semibold hover:bg-amber-700 whitespace-nowrap"
                >
                  Gunakan Tarif Master Terbaru
                </button>
              </div>
            )}
            <div className="border-t pt-6 flex justify-between items-center">
              <div><p className="text-sm">Estimasi Total</p><p className="text-2xl font-bold text-pink-600">{new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(totalPrice)}</p></div>
              <button type="submit" disabled={isSavingOrder} className={`text-white py-3 px-8 rounded-lg font-bold disabled:opacity-60 ${
                    mode === 'simulation' ? 'bg-blue-600 hover:bg-blue-700' :
                    mode === 'legacy' ? 'bg-amber-500 hover:bg-amber-600' :
                    'bg-pink-600 hover:bg-pink-700'
              }`}>
                {
                    isSavingOrder ? 'Menyimpan...' :
                    mode === 'simulation' ? 'Lihat Rincian Simulasi' :
                    mode === 'legacy' ? 'Simpan Piutang Lama' :
                    editingOrderId ? 'Update Order' : 'Simpan Order'
                }
              </button>
            </div>
          </form>
          )}
        </div>
        <div className="lg:col-span-2 bg-white p-6 rounded-xl shadow-md">
          {mode === 'order' ? (
            <>
              <SalesOnlineStoreInboxPanel
                activeBranchId={activeBranchId}
                storeName={storeInfo?.name || 'Toko'}
                isDemoMode={Boolean(isDemoMode)}
                getAccessToken={getAccessToken}
                onApplyToPosOrder={handleApplyOnlineStoreInboxOrder}
                onOpenOnlineStoreOrder={onOpenOnlineStoreOrder}
                onUnconfirmedNotaIdsChange={setUnconfirmedOnlineNotaIds}
              />
              <h2 className="text-xl font-bold mb-4 border-b pb-4">Order Hari Ini</h2>
              <div className="relative mb-3">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                    <MagnifyingGlassIcon className="h-5 w-5 text-gray-400" />
                </div>
                <input
                    type="text"
                    placeholder="Cari nota atau pelanggan..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full pl-10 pr-4 py-2 border rounded-lg focus:ring-pink-500 focus:border-pink-500"
                />
              </div>
              <div className="flex items-center gap-1.5 overflow-x-auto whitespace-nowrap pb-1 mb-3">
                {([
                  {
                    key: 'all' as const,
                    label: 'Semua',
                    count: queueDateCounts.all,
                    activeClass: 'bg-gray-800 text-white border-gray-800',
                    idleClass: 'bg-gray-100 text-gray-700 border-gray-200 hover:bg-gray-200',
                    badgeActive: 'bg-white/20 text-white',
                    badgeIdle: 'bg-gray-200 text-gray-700',
                  },
                  {
                    key: 'today' as const,
                    label: 'Hari Ini',
                    count: queueDateCounts.today,
                    activeClass: 'bg-blue-600 text-white border-blue-600',
                    idleClass: queueDateCounts.today > 0 ? 'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100' : 'bg-gray-50 text-gray-500 border-gray-200 hover:bg-gray-100',
                    badgeActive: 'bg-white/20 text-white',
                    badgeIdle: queueDateCounts.today > 0 ? 'bg-blue-100 text-blue-800' : 'bg-gray-200 text-gray-600',
                  },
                  {
                    key: 'older' as const,
                    label: 'Antre > 1 Hari',
                    count: queueDateCounts.older,
                    activeClass: 'bg-amber-600 text-white border-amber-600',
                    idleClass: queueDateCounts.older > 0 ? 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100' : 'bg-gray-50 text-gray-500 border-gray-200 hover:bg-gray-100',
                    badgeActive: 'bg-white/20 text-white',
                    badgeIdle: queueDateCounts.older > 0 ? 'bg-amber-100 text-amber-900' : 'bg-gray-200 text-gray-600',
                  },
                ]).map(chip => {
                  const isActive = queueDateFilter === chip.key;
                  return (
                    <button
                      key={chip.key}
                      type="button"
                      onClick={() => setQueueDateFilter(prev => (prev === chip.key ? 'all' : chip.key))}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-semibold transition-colors shrink-0 ${
                        isActive ? chip.activeClass : chip.idleClass
                      }`}
                    >
                      <span>{chip.label}</span>
                      <span className={`px-1.5 py-0.5 rounded-md text-[11px] font-bold tabular-nums ${isActive ? chip.badgeActive : chip.badgeIdle}`}>
                        {chip.count}
                      </span>
                    </button>
                  );
                })}
              </div>
              <div className="space-y-4 max-h-[75vh] overflow-y-auto pr-2">
                {filteredOrders.length > 0 ? (
                  filteredOrders.map(order => {
                    const orderDiff = getOrderDiffDaysFromToday(order.orderDate);
                    const dateParts = order.orderDate?.slice(0, 10).split('-') || [];
                    const shortOrderDate = dateParts.length === 3 ? `${dateParts[2]}/${dateParts[1]}` : order.orderDate;
                    const onlineMeta = onlineStoreMetaByOrderId.get(order.id);
                    const isUnconfirmedOnline = unconfirmedOnlineNotaIdSet.has(order.id);
                    return (
                    <div
                      key={order.id}
                      className={`p-4 rounded-lg border ${
                        isUnconfirmedOnline
                          ? 'bg-emerald-50/40 border-emerald-300 border-l-4 border-l-emerald-500'
                          : onlineMeta?.isOnlineStore
                            ? 'bg-gray-50 border-indigo-200 border-l-4 border-l-indigo-500'
                            : 'bg-gray-50'
                      }`}
                    >
                      <div className="flex justify-between items-start gap-2">
                        <div>
                          <h3 className="font-bold text-purple-700">{order.customer}</h3>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                            <span className="px-2 inline-flex text-xs leading-5 font-semibold rounded-full bg-fuchsia-100 text-fuchsia-800">
                              Dalam Antrian
                            </span>
                            {orderDiff !== null && orderDiff < 0 && (
                              <span className="px-1.5 py-0.5 rounded text-[11px] font-semibold bg-amber-100 text-amber-800">
                                Antre {Math.abs(orderDiff)}h ({shortOrderDate})
                              </span>
                            )}
                            {orderDiff === 0 && (
                              <span className="px-1.5 py-0.5 rounded text-[11px] font-semibold bg-blue-100 text-blue-700">
                                Hari ini
                              </span>
                            )}
                            {onlineMeta?.isOnlineStore && (
                              <span className="px-1.5 py-0.5 rounded text-[11px] font-semibold bg-indigo-100 text-indigo-800">
                                Online Store
                              </span>
                            )}
                            {onlineMeta?.isPaidMidtrans && (
                              <span className="px-1.5 py-0.5 rounded text-[11px] font-semibold bg-emerald-100 text-emerald-800">
                                Lunas Midtrans
                              </span>
                            )}
                            {isUnconfirmedOnline && (
                              <button
                                type="button"
                                onClick={() =>
                                  onOpenOnlineStoreOrder?.({
                                    query: onlineMeta?.orderCode || order.id,
                                    subFilter: 'paid_unconfirmed',
                                  })
                                }
                                className="px-1.5 py-0.5 rounded text-[11px] font-bold bg-rose-100 text-rose-800 hover:bg-rose-200 transition-colors"
                                title="Buka halaman Online Store untuk cek detail dan konfirmasi"
                              >
                                Perlu Konfirmasi
                              </button>
                            )}
                          </div>
                        </div>
                        <p className="text-sm font-semibold text-gray-500 shrink-0">{order.id}</p>
                      </div>
                      
                      <div className="mt-2 space-y-2">
                        {order.orderItems.map(item => {
                            const product = products.find(p => p.id === item.productId);
                            const category = categories.find(c => c.name === product?.category);
                            const isAreaBased = category?.unitType === 'Per Luas';
                            
                            const description = item.description || 'Tanpa deskripsi';
                            const material = product?.name || 'N/A';
                            const size = isAreaBased ? `${item.length}X${item.width}` : '-';
                            const quantity = `${item.qty} Pcs`;

                            const detailsString = `${description} - ${material} - ${size} - ${quantity}`;

                            return (
                              <p key={item.id} className="text-sm text-gray-700">{detailsString}</p>
                            );
                        })}
                      </div>

                      <div className="flex items-center justify-end space-x-2 mt-3 border-t pt-3">
                          <button onClick={() => handleEdit(order)} disabled={processingOrderId === order.id || deletingOrderId === order.id} className="p-2 text-gray-500 hover:text-blue-600 disabled:opacity-40" title="Edit"><PencilIcon className="h-4 w-4" /></button>
                          <button onClick={() => handleCopy(order)} disabled={processingOrderId === order.id || deletingOrderId === order.id} className="p-2 text-gray-500 hover:text-green-600 disabled:opacity-40" title="Salin Info"><ClipboardIcon className="h-4 w-4" /></button>
                          <button onClick={() => void handlePrintSPK(order)} disabled={processingOrderId === order.id || deletingOrderId === order.id} className="p-2 text-gray-500 hover:text-gray-800 disabled:opacity-40" title="Cetak SPK"><PrinterIcon className="h-4 w-4" /></button>
                          {isAndroidDevice() && (
                            <button
                              type="button"
                              onClick={() => handlePrintSPKRawBT(order)}
                              disabled={processingOrderId === order.id || deletingOrderId === order.id}
                              className="md:hidden px-2 py-1 rounded border border-slate-300 bg-slate-50 text-slate-700 text-[11px] font-semibold hover:bg-slate-100 disabled:opacity-40"
                              title="Cetak SPK Thermal langsung via RawBT Android"
                            >
                              RawBT
                            </button>
                          )}
                          <button onClick={() => void handleDelete(order.id)} disabled={processingOrderId === order.id || deletingOrderId === order.id} className="p-2 text-gray-500 hover:text-red-600 disabled:opacity-40" title="Hapus"><TrashIcon className="h-4 w-4" /></button>
                          <button
                            onClick={() => void handleProcessOrderClick(order.id)}
                            disabled={processingOrderId !== null || deletingOrderId === order.id}
                            className="flex items-center bg-cyan-500 text-white px-3 py-1.5 rounded-md text-xs font-semibold hover:bg-cyan-600 disabled:bg-cyan-300"
                          >
                            <PlayIcon className="h-4 w-4 mr-1" />
                            {processingOrderId === order.id ? 'Memproses...' : 'Proses Pesanan'}
                          </button>
                      </div>
                    </div>
                    );
                  })
                ) : (
                  <div className="flex items-center justify-center h-full text-center text-gray-500 min-h-[20rem]"><p>Belum ada order baru.</p></div>
                )}
              </div>
            </>
          ) : mode === 'markup' ? (
              <div className="flex flex-col h-full space-y-4">
                <div className="border-b pb-3 flex items-center justify-between">
                  <h2 className="text-xl font-bold text-gray-800 flex items-center">
                    <span className="p-1.5 bg-emerald-100 text-emerald-700 rounded-lg mr-2">
                      <TagIcon className="h-5 w-5" />
                    </span>
                    Nota Markup Reseller
                  </h2>
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800">
                    Client-Side
                  </span>
                </div>
                
                <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-5 space-y-3.5 text-sm text-emerald-950">
                  <div className="flex items-start">
                    <span className="flex-shrink-0 w-6 h-6 rounded-full bg-emerald-200 text-emerald-800 flex items-center justify-center font-bold text-xs mr-2.5 mt-0.5">1</span>
                    <p><b>Pencarian Instan:</b> Masukkan nomor nota asli reseller (contoh: <span className="font-mono bg-white px-1.5 py-0.5 rounded border border-emerald-300 font-bold">INV-12345</span>). Data diambil langsung dari memori tanpa memuat ulang data server.</p>
                  </div>
                  <div className="flex items-start">
                    <span className="flex-shrink-0 w-6 h-6 rounded-full bg-emerald-200 text-emerald-800 flex items-center justify-center font-bold text-xs mr-2.5 mt-0.5">2</span>
                    <p><b>100% Aman &amp; Bersih:</b> Transaksi dan pembukuan toko tetap mencatat harga asli reseller (omzet, kas, dan piutang tidak terpengaruh).</p>
                  </div>
                  <div className="flex items-start">
                    <span className="flex-shrink-0 w-6 h-6 rounded-full bg-emerald-200 text-emerald-800 flex items-center justify-center font-bold text-xs mr-2.5 mt-0.5">3</span>
                    <p><b>Ganti Nama Klien:</b> Nama pembeli di nota cetak dapat langsung diganti dengan nama klien akhir yang diminta reseller.</p>
                  </div>
                  <div className="flex items-start">
                    <span className="flex-shrink-0 w-6 h-6 rounded-full bg-emerald-200 text-emerald-800 flex items-center justify-center font-bold text-xs mr-2.5 mt-0.5">4</span>
                    <p><b>Cetak & Simpan:</b> Sesuaikan harga satuan/subtotal baru atau gunakan tombol persentase (<b>+20%</b>, <b>+30%</b>, <b>+50%</b>), lalu cetak Struk Thermal (80mm), Faktur Nota (A4), atau Simpan PDF.</p>
                  </div>
                </div>

                <div className="bg-white border rounded-xl p-4 text-xs text-gray-600 shadow-sm space-y-1">
                  <p className="font-bold text-gray-800">💡 Alur Kerja Cepat Kasir:</p>
                  <p>Cari No. Nota ➔ Klik Edit ➔ Naikkan Harga Satuan / Subtotal ➔ Klik Cetak Struk atau Simpan PDF.</p>
                </div>
              </div>
          ) : mode === 'simulation' ? (
              isOnlineOrderSimActive ? (
                <SalesOnlineOrderPanel
                  rawText={onlineOrderRawText}
                  onRawTextChange={setOnlineOrderRawText}
                  onParseAndApply={handleParseAndApplyOnlineOrder}
                  onResetOnlineOrder={handleResetOnlineOrderAndItems}
                  draft={onlineOrderDraft}
                  onDraftFieldChange={handleOnlineOrderDraftFieldChange}
                  customerMatch={onlineOrderCustomerMatch}
                  customers={customers}
                  selectedCustomerName={onlineOrderSelectedCustomerName}
                  onSelectCustomerName={handleSelectOnlineOrderCustomerName}
                  selectedNewCustomerLevel={onlineOrderNewCustomerLevel}
                  onChangeNewCustomerLevel={handleChangeOnlineOrderNewLevel}
                  onQuickSaveCustomer={onAddCustomer}
                  orderItems={orderItems}
                  products={products}
                  totalPrice={totalPrice}
                  hasParsedOnce={onlineOrderHasParsed}
                  onProceedToOrder={handleProceedFromOnlineOrderToOrder}
                />
              ) : isNalaSimActive ? (
                <SalesPriceAssistantPanel
                  isDemoMode={isDemoMode}
                  customerMode={nalaSimSelection || 'new'}
                  customerDisplayName={effectiveNalaCustomerDisplayName}
                  customerLevel={effectiveNalaCustomerLevel}
                  customerIntel={activeNalaCustomerIntel}
                  isLoadingCustomerIntel={isLoadingNalaCustomerIntel}
                  customerIntelError={nalaCustomerIntelError}
                  onRefreshCustomerIntel={
                    nalaSimSelection === 'registered' && nalaRegisteredCustomerName && !isDemoMode
                      ? () => void fetchNalaServerCustomerIntel(nalaRegisteredCustomerName)
                      : undefined
                  }
                  summary={nalaDeterministicSummary}
                  storeName={storeInfo?.name || 'Toko Percetakan'}
                  hasValidItems={nalaValidItemsCount > 0}
                  statusInfo={nalaStatus}
                  isLoadingStatus={isLoadingNalaStatus}
                  statusError={nalaStatusError}
                  aiReport={nalaAiReport}
                  aiMeta={nalaAiMeta}
                  isAnalyzingAi={isAnalyzingNalaAi}
                  aiError={nalaAiError}
                  onRunAiAnalysis={(forceRefresh) => void handleRunNalaAiAnalysis(forceRefresh)}
                  decision={nalaDecision}
                  onSetDecision={setNalaDecision}
                  onProceedToOrder={handleProceedFromNalaToOrder}
                  priceAssistantTitle={priceAssistantLabels.priceAssistantTitle}
                  assistantDisplayName={priceAssistantLabels.assistantDisplayName}
                />
              ) : (
                <div className="flex flex-col items-center justify-center h-full text-center text-gray-500 bg-blue-50 rounded-lg">
                  <CurrencyDollarIcon className="h-16 w-16 text-blue-400 mb-4" />
                  <h3 className="text-lg font-semibold text-blue-800">Mode Simulasi Harga</h3>
                  <p className="mt-2 text-sm max-w-sm">
                    Isi formulir di sebelah kiri untuk menghitung estimasi harga bagi pelanggan.
                    Hasil simulasi tidak akan disimpan dan tidak akan masuk ke antrian produksi.
                  </p>
                </div>
              )
          ) : ( // mode === 'legacy'
            <div className="flex flex-col items-center justify-center h-full text-center text-gray-500 bg-amber-50 rounded-lg">
                <CurrencyDollarIcon className="h-16 w-16 text-amber-500 mb-4" />
                <h3 className="text-lg font-semibold text-amber-800">Mode Input Piutang Lama</h3>
                <p className="mt-2 text-sm max-w-sm">
                  Gunakan formulir ini untuk memasukkan data piutang dari order lama. Data yang disimpan akan langsung muncul di halaman Pembayaran dengan status "Data Lama".
                </p>
            </div>
          )}
        </div>
      </div>
    </>
  );
};

export default Sales;
