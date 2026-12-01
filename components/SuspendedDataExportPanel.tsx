import React, { useState } from 'react';
import * as XLSX from 'xlsx';
import {
  type AssetItem,
  type BankInstallment,
  type CategoryData,
  type CustomerData,
  type DebtItem,
  type EmployeeData,
  type ExpenseItem,
  type FinishingData,
  type InventoryItem,
  type LegacyMonthlyExpense,
  type LegacyMonthlyIncome,
  type LegacyReceivable,
  type PayrollRecord,
  type PrivateExpenseItem,
  type ProductData,
  type PurchaseRecord,
  type ReceivableItem,
  type SavedOrder,
  type StoreInfo,
  type SupplierBill,
  type SupplierData,
} from '../types';
import { ArrowDownTrayIcon, CheckCircleIcon, ShieldCheckIcon } from './Icons';

interface SuspendedDataExportPanelProps {
  storeInfo: StoreInfo;
  allOrders: SavedOrder[];
  receivables: ReceivableItem[];
  expenses: ExpenseItem[];
  purchases: PurchaseRecord[];
  supplierBills: SupplierBill[];
  bankInstallments: BankInstallment[];
  privateExpenses: PrivateExpenseItem[];
  customers: CustomerData[];
  suppliers: SupplierData[];
  products: ProductData[];
  categories: CategoryData[];
  finishings: FinishingData[];
  inventory: InventoryItem[];
  employees: EmployeeData[];
  payrollRecords: PayrollRecord[];
  assets: AssetItem[];
  debts: DebtItem[];
  legacyMonthlyIncomes: LegacyMonthlyIncome[];
  legacyMonthlyExpenses: LegacyMonthlyExpense[];
  legacyReceivables: LegacyReceivable[];
  onOpenBilling?: () => void;
}

const sanitizeSlug = (raw: string): string =>
  (raw || 'Workspace')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'Workspace';

const triggerJsonDownload = (filename: string, data: unknown) => {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
};

const SuspendedDataExportPanel: React.FC<SuspendedDataExportPanelProps> = ({
  storeInfo,
  allOrders,
  receivables,
  expenses,
  purchases,
  supplierBills,
  bankInstallments,
  privateExpenses,
  customers,
  suppliers,
  products,
  categories,
  finishings,
  inventory,
  employees,
  payrollRecords,
  assets,
  debts,
  legacyMonthlyIncomes,
  legacyMonthlyExpenses,
  legacyReceivables,
  onOpenBilling,
}) => {
  const [exportStatus, setExportStatus] = useState<string>('');
  const [isExporting, setIsExporting] = useState(false);

  const dateSlug = new Date().toISOString().slice(0, 10);
  const storeSlug = sanitizeSlug(storeInfo.name);

  const handleExportExcel = () => {
    setIsExporting(true);
    setExportStatus('');
    try {
      const wb = XLSX.utils.book_new();

      const appendSheet = (rows: Record<string, unknown>[], sheetName: string) => {
        const safeRows = rows.length > 0 ? rows : [{ Keterangan: 'Belum ada data tercatat.' }];
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(safeRows), sheetName.slice(0, 31));
      };

      appendSheet(
        allOrders.map((o) => ({
          NoNota: o.id,
          TanggalOrder: o.orderDate,
          Pelanggan: o.customer,
          Detail: o.details,
          TotalHarga: o.totalPrice,
        })),
        'Order_Penjualan'
      );

      appendSheet(
        receivables.map((r) => ({
          NoNota: r.id,
          Pelanggan: r.customer,
          Tagihan: r.amount,
          Diskon: r.discount || 0,
          TotalDibayar: (r.payments || []).reduce((sum, p) => sum + Number(p.amount || 0), 0),
          JatuhTempo: r.due,
          StatusBayar: r.paymentStatus,
          StatusProduksi: r.productionStatus,
        })),
        'Piutang_Pembayaran'
      );

      appendSheet(
        expenses.map((e) => ({
          ID: e.id,
          Tanggal: e.date,
          NamaPengeluaran: e.name,
          Kategori: e.category,
          Nominal: e.amount,
        })),
        'Pengeluaran'
      );

      appendSheet(
        purchases.map((p) => ({
          NoFaktur: p.invoiceNumber,
          Tanggal: p.date,
          Supplier: p.supplierName,
          TipeBayar: p.paymentType,
          Total: p.totalAmount,
          Catatan: p.notes || '',
        })),
        'Pembelian'
      );

      appendSheet(
        supplierBills.map((b) => ({
          NoFaktur: b.invoiceNumber,
          Tanggal: b.date,
          JatuhTempo: b.dueDate,
          Supplier: b.supplierName,
          Deskripsi: b.description,
          Total: b.totalAmount,
          Status: b.status,
        })),
        'Tagihan_Supplier'
      );

      appendSheet(
        customers.map((c) => ({
          ID: c.id,
          Nama: c.name,
          Kontak: c.contact,
          Level: c.level,
          TanggalGabung: c.joinDate,
        })),
        'Pelanggan'
      );

      appendSheet(
        products.map((p) => ({
          ID: p.id,
          NamaProduk: p.name,
          Kategori: p.category,
          HargaEndCustomer: p.price.endCustomer,
          HargaRetail: p.price.retail,
          HargaGrosir: p.price.grosir,
          HargaReseller: p.price.reseller,
          HargaCorporate: p.price.corporate,
        })),
        'Produk'
      );

      appendSheet(
        inventory.map((i) => ({
          ID: i.id,
          SKU: i.sku,
          Nama: i.name,
          Stok: i.stock,
          Satuan: i.unit,
          Tipe: i.type,
        })),
        'Inventori'
      );

      appendSheet(
        [
          ...assets.map((a) => ({ Jenis: 'Aset', Nama: a.name, Nilai: a.value })),
          ...debts.map((d) => ({ Jenis: 'Hutang', Nama: d.name, Nilai: d.value })),
          ...bankInstallments.map((b) => ({
            Jenis: 'Cicilan Bank',
            Nama: b.name,
            Nilai: b.remainingPrincipal,
          })),
        ],
        'Aset_Hutang'
      );

      appendSheet(
        employees.map((e) => ({
          ID: e.id,
          Nama: e.name,
          Kontak: e.contact,
          Divisi: e.division,
          TanggalMasuk: e.joinDate,
        })),
        'Karyawan'
      );

      const fileName = `Backup_Data_${storeSlug}_${dateSlug}.xlsx`;
      XLSX.writeFile(wb, fileName);
      setExportStatus(`File Excel "${fileName}" berhasil diunduh.`);
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportJson = () => {
    setExportStatus('');
    const fileName = `Backup_Lengkap_${storeSlug}_${dateSlug}.json`;
    triggerJsonDownload(fileName, {
      exportedAt: new Date().toISOString(),
      store: storeInfo,
      counts: {
        orders: allOrders.length,
        receivables: receivables.length,
        expenses: expenses.length,
        purchases: purchases.length,
        customers: customers.length,
        products: products.length,
        inventory: inventory.length,
        employees: employees.length,
      },
      data: {
        orders: allOrders,
        receivables,
        expenses,
        purchases,
        supplierBills,
        bankInstallments,
        privateExpenses,
        customers,
        suppliers,
        products,
        categories,
        finishings,
        inventory,
        employees,
        payrollRecords,
        assets,
        debts,
        legacyMonthlyIncomes,
        legacyMonthlyExpenses,
        legacyReceivables,
      },
    });
    setExportStatus(`Cadangan JSON lengkap "${fileName}" berhasil diunduh.`);
  };

  const datasetSummary = [
    { label: 'Order Penjualan', count: allOrders.length },
    { label: 'Data Piutang', count: receivables.length },
    { label: 'Pengeluaran Operasional', count: expenses.length },
    { label: 'Pembelian & Supplier', count: purchases.length + supplierBills.length },
    { label: 'Pelanggan', count: customers.length },
    { label: 'Produk & Layanan', count: products.length },
    { label: 'Item Inventori', count: inventory.length },
    { label: 'Karyawan & Payroll', count: employees.length + payrollRecords.length },
  ];

  return (
    <div className="max-w-4xl mx-auto bg-white border border-gray-200 rounded-xl p-6 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-gray-200 pb-4">
        <div>
          <p className="text-xs font-semibold text-gray-500">Akses Read-Only Pemilik Toko</p>
          <h2 className="text-xl font-bold text-gray-900 mt-1">
            Ekspor &amp; Cadangkan Data Workspace
          </h2>
          <p className="text-sm text-gray-600 mt-1">
            Meskipun workspace <strong>{storeInfo.name}</strong> sedang ditangguhkan, Anda tetap memiliki hak penuh untuk mengunduh seluruh riwayat transaksi, pelanggan, dan data keuangan toko Anda.
          </p>
        </div>
        {onOpenBilling && (
          <button
            type="button"
            onClick={onOpenBilling}
            className="px-4 py-2 rounded-lg bg-pink-600 text-white text-sm font-semibold hover:bg-pink-700 whitespace-nowrap shrink-0"
          >
            Buka Billing &amp; Aktifkan Kembali
          </button>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {datasetSummary.map((item) => (
          <div key={item.label} className="border border-gray-200 rounded-lg p-3.5 bg-gray-50">
            <p className="text-xs text-gray-500">{item.label}</p>
            <p className="text-xl font-bold text-gray-900 mt-1 tabular-nums">{item.count.toLocaleString('id-ID')}</p>
          </div>
        ))}
      </div>

      <div className="border border-gray-200 rounded-lg p-5 bg-gray-50/70 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-sm font-semibold text-gray-900">
            <ShieldCheckIcon className="h-5 w-5 text-emerald-600" />
            <span>Unduh Arsip Lengkap</span>
          </div>
          <p className="text-xs text-gray-600">
            Pilih format Excel (.xlsx) untuk laporan multi-sheet siap buka, atau JSON untuk cadangan arsip mentah lengkap.
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleExportExcel}
            disabled={isExporting}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <ArrowDownTrayIcon className="h-4 w-4" />
            {isExporting ? 'Menyiapkan...' : 'Unduh Excel (.xlsx)'}
          </button>
          <button
            type="button"
            onClick={handleExportJson}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-gray-300 bg-white text-gray-800 text-sm font-semibold hover:bg-gray-100 whitespace-nowrap shrink-0"
          >
            <ArrowDownTrayIcon className="h-4 w-4" />
            Unduh JSON Lengkap
          </button>
        </div>
      </div>

      {exportStatus && (
        <div className="flex items-center gap-2 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm">
          <CheckCircleIcon className="h-5 w-5 text-emerald-600 flex-shrink-0" />
          <span>{exportStatus}</span>
        </div>
      )}
    </div>
  );
};

export default SuspendedDataExportPanel;
