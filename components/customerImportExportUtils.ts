import * as XLSX from 'xlsx';
import {
  type CategoryData,
  type CustomerData,
  type EmployeeData,
  type FinishingData,
  type ProductData,
  type SupplierData,
} from '../types';

export const VALID_CUSTOMER_LEVELS: readonly CustomerData['level'][] = [
  'End Customer',
  'Retail',
  'Grosir',
  'Reseller',
  'Corporate',
] as const;

const LEVEL_LOOKUP = new Map<string, CustomerData['level']>(
  VALID_CUSTOMER_LEVELS.map((lvl) => [lvl.toLowerCase(), lvl])
);

export type CustomerImportMode = 'add_only' | 'upsert';

export type CustomerImportRowStatus = 'update' | 'insert' | 'unchanged' | 'skipped' | 'error';

export interface CustomerImportPlanItem {
  rowNumber: number;
  rawId: string;
  matchedId?: number;
  matchedBy?: 'id' | 'name';
  name: string;
  contact: string;
  level: CustomerData['level'];
  rawLevel: string;
  previous?: {
    name: string;
    contact: string;
    level: CustomerData['level'];
  };
  status: CustomerImportRowStatus;
  nameChanged: boolean;
  contactChanged: boolean;
  levelChanged: boolean;
  warnings: string[];
  error?: string;
}

export interface CustomerImportPreviewResult {
  hasSheet: boolean;
  hasIdColumn: boolean;
  totalRows: number;
  items: CustomerImportPlanItem[];
  counts: {
    update: number;
    insert: number;
    unchanged: number;
    skipped: number;
    error: number;
    nameChanged: number;
    warnings: number;
  };
}

export interface CustomerBulkInsertInput {
  name: string;
  contact: string;
  level: CustomerData['level'];
}

export interface CustomerBulkUpdateInput {
  id: number;
  name: string;
  contact: string;
  level: CustomerData['level'];
}

export interface CustomerBulkImportProgress {
  processed: number;
  total: number;
  phase: 'update' | 'insert' | 'done';
  batchIndex: number;
  totalBatches: number;
}

export interface CustomerBulkImportResult {
  insertedCount: number;
  updatedCount: number;
  failedUpdates: Array<{ id: number; name: string; reason: string }>;
  failedInserts: Array<{ name: string; reason: string }>;
}

const SCIENTIFIC_NOTATION_REGEX = /(?:^|[^\w])[+-]?\d+(?:[.,]\d+)?[eE][+-]?\d+(?:$|[^\w])/;
const EXCEL_FORMULA_ERROR_REGEX = /^#(?:REF|VALUE|NAME|DIV\/0|N\/A|NUM|NULL)!?\??$/i;

const cleanHeaderKey = (raw: unknown): string =>
  String(raw ?? '')
    .replace(/[\u200B-\u200D\uFEFF\u00A0]/g, ' ')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_');

export const normalizeCustomerName = (raw: unknown): string =>
  String(raw ?? '')
    .replace(/[\u200B-\u200D\uFEFF\u00A0\r\n\t]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export const normalizeCustomerLevel = (raw: unknown): CustomerData['level'] | null => {
  const cleaned = String(raw ?? '')
    .replace(/[\u200B-\u200D\uFEFF\u00A0\r\n\t]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  if (!cleaned) return null;
  return LEVEL_LOOKUP.get(cleaned) ?? null;
};

export interface NormalizedContactResult {
  value: string;
  error?: string;
  warning?: string;
}

export const normalizeCustomerContact = (
  rawValue: unknown,
  formattedText?: string,
  cellType?: string
): NormalizedContactResult => {
  const formatted = String(formattedText ?? '').trim();
  const rawStr = rawValue === null || rawValue === undefined ? '' : String(rawValue).trim();

  // Deteksi error formula Excel (#REF!, #VALUE!, dsb.)
  if (EXCEL_FORMULA_ERROR_REGEX.test(formatted) || EXCEL_FORMULA_ERROR_REGEX.test(rawStr)) {
    return {
      value: formatted || rawStr,
      error: 'Kontak berisi error formula Excel (#REF!/#VALUE!). Perbaiki nilai sel terlebih dahulu.',
    };
  }

  // Deteksi notasi ilmiah (mis. 8.12E+10 / 6,2812E+12) baik dari nilai asli maupun teks terformat Excel
  if (
    SCIENTIFIC_NOTATION_REGEX.test(formatted) ||
    SCIENTIFIC_NOTATION_REGEX.test(rawStr) ||
    (typeof rawValue === 'number' && (!Number.isFinite(rawValue) || !Number.isSafeInteger(rawValue)))
  ) {
    return {
      value: formatted || rawStr,
      error: 'Kontak terdeteksi notasi ilmiah (E+) atau angka pecahan rusak dari Excel. Ubah format sel ke Teks dan ketik ulang nomornya.',
    };
  }

  const baseInput = rawValue !== undefined && rawValue !== null ? String(rawValue) : formatted;

  // Bersihkan karakter tak terlihat, tanda petik tunggal di depan (escape teks Excel), serta spasi berlebih
  let cleaned = baseInput
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/[\u00A0\r\n\t]/g, ' ')
    .trim()
    .replace(/^'+/, '')
    .trim();

  // Hapus karakter aneh non-printable / simbol tak lazim, pertahankan karakter kontak yang sah
  cleaned = cleaned
    .replace(/[^\p{L}\p{N}+\-/.()@\s,_]/gu, '')
    .replace(/\s*-\s*/g, '-')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) {
    return {
      value: '',
      error: 'Kontak pelanggan wajib diisi.',
    };
  }

  // Cek ulang setelah pembersihan jika masih berbentuk notasi ilmiah
  if (SCIENTIFIC_NOTATION_REGEX.test(cleaned)) {
    return {
      value: cleaned,
      error: 'Kontak terdeteksi notasi ilmiah (E+). Perbaiki menjadi format nomor Teks di Excel.',
    };
  }

  let warning: string | undefined;

  // Peringatan halus jika sel terbaca sebagai angka murni Excel yang kemungkinan kehilangan angka 0 di depan
  if (cellType === 'n' && /^8\d{7,13}$/.test(cleaned)) {
    warning =
      'Kontak tersimpan sebagai angka Excel dan diawali "8" (angka "0" di depan kemungkinan hilang). Pastikan format sel Excel adalah Teks.';
  } else if (/^8\d{8,13}$/.test(cleaned)) {
    warning =
      'Kontak diawali "8" tanpa angka "0" di depan. Pastikan nomor telepon memang benar.';
  }

  return { value: cleaned, warning };
};

/**
 * Membangun worksheet SheetJS untuk sheet "Pelanggan" saat ekspor Master Data.
 * - Kolom pertama adalah `id` (kunci pencocokan untuk update massal).
 * - Kolom `kontak` dipaksa bertipe sel Teks (`t: 's'`, `z: '@'`).
 */
export const buildCustomerExportWorksheet = (customers: CustomerData[]): XLSX.WorkSheet => {
  const headers = ['id', 'nama', 'kontak', 'level'];
  const rows = customers.map((c) => ({
    id: c.id,
    nama: c.name ?? '',
    kontak: String(c.contact ?? ''),
    level: c.level ?? 'End Customer',
  }));

  const ws = XLSX.utils.json_to_sheet(rows, { header: headers });

  // Paksa seluruh sel kolom kontak (indeks kolom 2 = kolom C) menjadi Teks (@)
  const totalDataRows = rows.length;
  for (let rowIdx = 1; rowIdx <= totalDataRows; rowIdx += 1) {
    const cellRef = XLSX.utils.encode_cell({ r: rowIdx, c: 2 });
    const contactVal = String(rows[rowIdx - 1]?.kontak ?? '');
    ws[cellRef] = {
      t: 's',
      v: contactVal,
      z: '@',
    };
  }

  ws['!cols'] = [
    { wch: 10 },
    { wch: 30 },
    { wch: 22 },
    { wch: 16 },
  ];

  return ws;
};

/**
 * Membangun worksheet template impor untuk sheet "Pelanggan".
 * Kolom `id` disediakan (kosongkan untuk pelanggan baru) dan kolom `kontak` dipaksa berformat Teks (@).
 */
export const buildCustomerTemplateWorksheet = (): XLSX.WorkSheet => {
  const headers = ['id', 'nama', 'kontak', 'level'];
  const rows = [
    {
      id: '',
      nama: 'Pelanggan Baru',
      kontak: '08123456789',
      level: 'End Customer',
    },
  ];
  const ws = XLSX.utils.json_to_sheet(rows, { header: headers });
  const contactRef = XLSX.utils.encode_cell({ r: 1, c: 2 });
  ws[contactRef] = { t: 's', v: '08123456789', z: '@' };
  ws['!cols'] = [
    { wch: 10 },
    { wch: 30 },
    { wch: 22 },
    { wch: 16 },
  ];
  return ws;
};

interface RawParsedCustomerRow {
  rowNumber: number;
  rawId: string;
  rawName: unknown;
  rawContact: unknown;
  rawContactFormatted?: string;
  rawContactType?: string;
  rawLevel: unknown;
}

const parseCustomerSheetRows = (
  ws: XLSX.WorkSheet
): { hasIdColumn: boolean; rows: RawParsedCustomerRow[] } => {
  const ref = ws['!ref'];
  if (!ref) return { hasIdColumn: false, rows: [] };

  const range = XLSX.utils.decode_range(ref);
  if (range.e.r < range.s.r) return { hasIdColumn: false, rows: [] };

  const headerRowIdx = range.s.r;
  let idCol = -1;
  let nameCol = -1;
  let contactCol = -1;
  let levelCol = -1;

  for (let c = range.s.c; c <= range.e.c; c += 1) {
    const cell = ws[XLSX.utils.encode_cell({ r: headerRowIdx, c })];
    const key = cleanHeaderKey(cell?.v);
    if (key === 'id' || key === 'id_pelanggan') {
      if (idCol === -1) idCol = c;
    } else if (key === 'nama' || key === 'name' || key === 'nama_pelanggan') {
      if (nameCol === -1) nameCol = c;
    } else if (key === 'kontak' || key === 'contact' || key === 'no_hp' || key === 'hp' || key === 'telepon') {
      if (contactCol === -1) contactCol = c;
    } else if (key === 'level' || key === 'level_harga') {
      if (levelCol === -1) levelCol = c;
    }
  }

  const rows: RawParsedCustomerRow[] = [];
  for (let r = headerRowIdx + 1; r <= range.e.r; r += 1) {
    const idCell = idCol >= 0 ? ws[XLSX.utils.encode_cell({ r, c: idCol })] : undefined;
    const nameCell = nameCol >= 0 ? ws[XLSX.utils.encode_cell({ r, c: nameCol })] : undefined;
    const contactCell = contactCol >= 0 ? ws[XLSX.utils.encode_cell({ r, c: contactCol })] : undefined;
    const levelCell = levelCol >= 0 ? ws[XLSX.utils.encode_cell({ r, c: levelCol })] : undefined;

    const rawIdStr = idCell?.v !== undefined && idCell?.v !== null ? String(idCell.v).trim() : '';
    const nameVal = nameCell?.v;
    const contactVal = contactCell?.v;
    const levelVal = levelCell?.v;

    // Lewati baris yang sepenuhnya kosong
    const isCompletelyEmpty =
      !rawIdStr &&
      (nameVal === undefined || nameVal === null || String(nameVal).trim() === '') &&
      (contactVal === undefined || contactVal === null || String(contactVal).trim() === '') &&
      (levelVal === undefined || levelVal === null || String(levelVal).trim() === '');

    if (isCompletelyEmpty) continue;

    rows.push({
      rowNumber: r + 1,
      rawId: rawIdStr,
      rawName: nameVal,
      rawContact: contactVal,
      rawContactFormatted: contactCell?.w,
      rawContactType: contactCell?.t,
      rawLevel: levelVal,
    });
  }

  return {
    hasIdColumn: idCol >= 0,
    rows,
  };
};

const parsePositiveIntegerId = (rawId: string): number | null => {
  if (!rawId) return null;
  const cleaned = rawId.replace(/[\u200B-\u200D\uFEFF\s]/g, '');
  if (!/^\d+$/.test(cleaned)) return null;
  const parsed = Number(cleaned);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) return null;
  return parsed;
};

/**
 * Menganalisis sheet "Pelanggan" dari workbook Excel terhadap daftar `customers` cabang aktif
 * (atau data demo lokal) dan menghasilkan preview diff yang aman sebelum eksekusi.
 */
export const buildCustomerImportPreview = (
  workbook: XLSX.WorkBook,
  existingCustomers: CustomerData[],
  mode: CustomerImportMode
): CustomerImportPreviewResult => {
  const ws = workbook.Sheets['Pelanggan'];
  if (!ws) {
    return {
      hasSheet: false,
      hasIdColumn: false,
      totalRows: 0,
      items: [],
      counts: {
        update: 0,
        insert: 0,
        unchanged: 0,
        skipped: 0,
        error: 0,
        nameChanged: 0,
        warnings: 0,
      },
    };
  }

  const { hasIdColumn, rows } = parseCustomerSheetRows(ws);

  const existingById = new Map<number, CustomerData>();
  const existingByLowerName = new Map<string, CustomerData[]>();
  for (const customer of existingCustomers) {
    existingById.set(customer.id, customer);
    const key = normalizeCustomerName(customer.name).toLowerCase();
    if (key) {
      const bucket = existingByLowerName.get(key) || [];
      bucket.push(customer);
      existingByLowerName.set(key, bucket);
    }
  }

  const seenTargetIds = new Set<number>();
  const seenNewNames = new Set<string>();
  const items: CustomerImportPlanItem[] = [];

  for (const row of rows) {
    const name = normalizeCustomerName(row.rawName);
    const contactResult = normalizeCustomerContact(
      row.rawContact,
      row.rawContactFormatted,
      row.rawContactType
    );
    const rawLevelStr = String(row.rawLevel ?? '').trim();
    const normalizedLevel = normalizeCustomerLevel(row.rawLevel);
    const warnings: string[] = [];
    if (contactResult.warning) warnings.push(contactResult.warning);

    const buildErrorItem = (errorMsg: string): CustomerImportPlanItem => ({
      rowNumber: row.rowNumber,
      rawId: row.rawId,
      name,
      contact: contactResult.value,
      level: normalizedLevel || 'End Customer',
      rawLevel: rawLevelStr,
      status: 'error',
      nameChanged: false,
      contactChanged: false,
      levelChanged: false,
      warnings,
      error: errorMsg,
    });

    // Validasi dasar
    if (!name) {
      items.push(buildErrorItem('Nama pelanggan wajib diisi.'));
      continue;
    }

    if (contactResult.error) {
      items.push(buildErrorItem(contactResult.error));
      continue;
    }

    if (!normalizedLevel) {
      const errMsg = rawLevelStr
        ? `Level "${rawLevelStr}" tidak valid. Gunakan: ${VALID_CUSTOMER_LEVELS.join(', ')}.`
        : `Level wajib diisi (${VALID_CUSTOMER_LEVELS.join(', ')}).`;
      items.push(buildErrorItem(errMsg));
      continue;
    }

    const lowerName = name.toLowerCase();
    const hasRawId = row.rawId.length > 0;
    const parsedId = hasRawId ? parsePositiveIntegerId(row.rawId) : null;

    if (hasRawId && parsedId === null) {
      items.push(
        buildErrorItem(`Kolom id "${row.rawId}" tidak valid (harus angka bulat positif, atau kosongkan untuk pelanggan baru).`)
      );
      continue;
    }

    // --- Mode 1: Tambah Baru Saja ---
    if (mode === 'add_only') {
      if (parsedId !== null) {
        if (!existingById.has(parsedId)) {
          items.push(
            buildErrorItem(
              `ID ${parsedId} tidak ditemukan pada cabang aktif. Kosongkan kolom id jika ingin menambah pelanggan baru.`
            )
          );
          continue;
        }
        items.push({
          rowNumber: row.rowNumber,
          rawId: row.rawId,
          matchedId: parsedId,
          matchedBy: 'id',
          name,
          contact: contactResult.value,
          level: normalizedLevel,
          rawLevel: rawLevelStr,
          status: 'skipped',
          nameChanged: false,
          contactChanged: false,
          levelChanged: false,
          warnings: [],
        });
        continue;
      }

      if (existingByLowerName.has(lowerName)) {
        items.push({
          rowNumber: row.rowNumber,
          rawId: row.rawId,
          name,
          contact: contactResult.value,
          level: normalizedLevel,
          rawLevel: rawLevelStr,
          status: 'skipped',
          nameChanged: false,
          contactChanged: false,
          levelChanged: false,
          warnings: [],
        });
        continue;
      }

      if (seenNewNames.has(lowerName)) {
        items.push(buildErrorItem(`Nama pelanggan baru "${name}" duplikat di dalam file Excel.`));
        continue;
      }

      seenNewNames.add(lowerName);
      const newContactDigitsAddOnly = contactResult.value.replace(/\D/g, '').length;
      if (newContactDigitsAddOnly < 10) {
        warnings.push(
          `Kontak pelanggan baru hanya ${newContactDigitsAddOnly} digit (< 10 digit); tetap dapat diimpor, namun disarankan 10–16 digit untuk Lacak Pesanan.`
        );
      }
      items.push({
        rowNumber: row.rowNumber,
        rawId: row.rawId,
        name,
        contact: contactResult.value,
        level: normalizedLevel,
        rawLevel: rawLevelStr,
        status: 'insert',
        nameChanged: false,
        contactChanged: false,
        levelChanged: false,
        warnings,
      });
      continue;
    }

    // --- Mode 2: Update & Tambah Massal ---
    if (parsedId !== null) {
      const matched = existingById.get(parsedId);
      if (!matched) {
        items.push(
          buildErrorItem(
            `ID ${parsedId} tidak ditemukan di cabang aktif (ditolak demi isolasi tenant/cabang). Kosongkan id jika ingin menambah baru.`
          )
        );
        continue;
      }
      if (seenTargetIds.has(matched.id)) {
        items.push(buildErrorItem(`ID ${matched.id} muncul lebih dari satu kali di dalam file Excel.`));
        continue;
      }
      seenTargetIds.add(matched.id);

      const nameChanged = name !== matched.name;
      const contactChanged = contactResult.value !== matched.contact;
      const levelChanged = normalizedLevel !== matched.level;

      if (!nameChanged && !contactChanged && !levelChanged) {
        items.push({
          rowNumber: row.rowNumber,
          rawId: row.rawId,
          matchedId: matched.id,
          matchedBy: 'id',
          name,
          contact: contactResult.value,
          level: normalizedLevel,
          rawLevel: rawLevelStr,
          previous: { name: matched.name, contact: matched.contact, level: matched.level },
          status: 'unchanged',
          nameChanged: false,
          contactChanged: false,
          levelChanged: false,
          warnings,
        });
        continue;
      }

      if (nameChanged) {
        warnings.push(
          `Nama berubah (${matched.name} → ${name}). Hanya tabel pelanggan yang diperbarui; nota/riwayat lama & verifikasi Lacak Pesanan publik tetap menyimpan nama lama.`
        );
      }

      items.push({
        rowNumber: row.rowNumber,
        rawId: row.rawId,
        matchedId: matched.id,
        matchedBy: 'id',
        name,
        contact: contactResult.value,
        level: normalizedLevel,
        rawLevel: rawLevelStr,
        previous: { name: matched.name, contact: matched.contact, level: matched.level },
        status: 'update',
        nameChanged,
        contactChanged,
        levelChanged,
        warnings,
      });
      continue;
    }

    // Fallback tanpa `id`: cocokkan berdasarkan nama persis (case-insensitive), hanya jika unik
    const matchedByNameList = existingByLowerName.get(lowerName);
    if (matchedByNameList && matchedByNameList.length > 1) {
      items.push(
        buildErrorItem(
          `Ditemukan ${matchedByNameList.length} pelanggan dengan nama "${name}" di cabang aktif. Sertakan kolom id agar tidak salah memperbarui.`
        )
      );
      continue;
    }

    if (matchedByNameList && matchedByNameList.length === 1) {
      const matched = matchedByNameList[0];
      if (seenTargetIds.has(matched.id)) {
        items.push(
          buildErrorItem(
            `Pelanggan "${matched.name}" (ID ${matched.id}) sudah ditargetkan oleh baris lain di file Excel.`
          )
        );
        continue;
      }
      seenTargetIds.add(matched.id);

      const nameChanged = name !== matched.name;
      const contactChanged = contactResult.value !== matched.contact;
      const levelChanged = normalizedLevel !== matched.level;

      if (!nameChanged && !contactChanged && !levelChanged) {
        items.push({
          rowNumber: row.rowNumber,
          rawId: row.rawId,
          matchedId: matched.id,
          matchedBy: 'name',
          name,
          contact: contactResult.value,
          level: normalizedLevel,
          rawLevel: rawLevelStr,
          previous: { name: matched.name, contact: matched.contact, level: matched.level },
          status: 'unchanged',
          nameChanged: false,
          contactChanged: false,
          levelChanged: false,
          warnings,
        });
        continue;
      }

      if (nameChanged) {
        warnings.push(
          `Penulisan nama berubah (${matched.name} → ${name}). Hanya tabel pelanggan yang diperbarui.`
        );
      }

      items.push({
        rowNumber: row.rowNumber,
        rawId: row.rawId,
        matchedId: matched.id,
        matchedBy: 'name',
        name,
        contact: contactResult.value,
        level: normalizedLevel,
        rawLevel: rawLevelStr,
        previous: { name: matched.name, contact: matched.contact, level: matched.level },
        status: 'update',
        nameChanged,
        contactChanged,
        levelChanged,
        warnings,
      });
      continue;
    }

    // Tidak ada ID dan nama belum terdaftar -> tambah baru
    if (seenNewNames.has(lowerName)) {
      items.push(buildErrorItem(`Nama pelanggan baru "${name}" duplikat di dalam file Excel.`));
      continue;
    }
    seenNewNames.add(lowerName);
    const newContactDigitsUpsert = contactResult.value.replace(/\D/g, '').length;
    if (newContactDigitsUpsert < 10) {
      warnings.push(
        `Kontak pelanggan baru hanya ${newContactDigitsUpsert} digit (< 10 digit); tetap dapat diimpor, namun disarankan 10–16 digit untuk Lacak Pesanan.`
      );
    }

    items.push({
      rowNumber: row.rowNumber,
      rawId: row.rawId,
      name,
      contact: contactResult.value,
      level: normalizedLevel,
      rawLevel: rawLevelStr,
      status: 'insert',
      nameChanged: false,
      contactChanged: false,
      levelChanged: false,
      warnings,
    });
  }

  const counts = {
    update: 0,
    insert: 0,
    unchanged: 0,
    skipped: 0,
    error: 0,
    nameChanged: 0,
    warnings: 0,
  };

  for (const item of items) {
    counts[item.status] += 1;
    if (item.nameChanged) counts.nameChanged += 1;
    if (item.warnings.length > 0) counts.warnings += 1;
  }

  return {
    hasSheet: true,
    hasIdColumn,
    totalRows: items.length,
    items,
    counts,
  };
};

// ============================================================================
// RINGKASAN PEMERIKSAAN 6 SHEET DATA MASTER (KATEGORI, PRODUK, FINISHING, PELANGGAN, SUPPLIER, KARYAWAN)
// ============================================================================

export type MasterSheetKey =
  | 'categories'
  | 'products'
  | 'finishings'
  | 'customers'
  | 'suppliers'
  | 'employees';

export interface MasterSheetIssueItem {
  sheetName: string;
  rowNumber: number;
  label: string;
  reason: string;
}

export interface MasterSheetSummaryRow {
  key: MasterSheetKey;
  sheetName: string;
  displayName: string;
  modeLabel: string;
  hasSheet: boolean;
  rawRows: number;
  readyCount: number;
  insertCount: number;
  updateCount: number;
  skippedCount: number;
  issueCount: number;
  warningCount: number;
  status: 'ready' | 'partial' | 'up_to_date' | 'has_issues' | 'empty' | 'missing';
  note: string;
}

export interface MasterDataImportSummary {
  totalSheetsDetected: number;
  totalRawRows: number;
  totalReadyRows: number;
  totalInsertRows: number;
  totalUpdateRows: number;
  totalSkippedRows: number;
  totalIssueRows: number;
  totalWarningRows: number;
  sheets: MasterSheetSummaryRow[];
  newItems: {
    categories: Omit<CategoryData, 'id'>[];
    finishings: Omit<FinishingData, 'id'>[];
    suppliers: Omit<SupplierData, 'id'>[];
    employees: Omit<EmployeeData, 'id' | 'joinDate'>[];
    products: Array<{ data: Omit<ProductData, 'id'>; costPrice?: number }>;
    failedProducts: string[];
    totalNewCount: number;
  };
  otherIssues: MasterSheetIssueItem[];
}

const isSheetRowCompletelyEmpty = (row: Record<string, unknown>): boolean =>
  Object.values(row).every((val) => val === null || val === undefined || String(val).trim() === '');

const resolveSheetStatus = (params: {
  hasSheet: boolean;
  rawRows: number;
  readyCount: number;
  issueCount: number;
}): MasterSheetSummaryRow['status'] => {
  if (!params.hasSheet) return 'missing';
  if (params.rawRows === 0) return 'empty';
  if (params.issueCount > 0 && params.readyCount > 0) return 'partial';
  if (params.issueCount > 0) return 'has_issues';
  if (params.readyCount > 0) return 'ready';
  return 'up_to_date';
};

const formatAddOnlyNote = (params: {
  hasSheet: boolean;
  sheetName: string;
  rawRows: number;
  insertCount: number;
  skippedCount: number;
  issueCount: number;
}): string => {
  if (!params.hasSheet) return `Sheet "${params.sheetName}" tidak tersedia di file.`;
  if (params.rawRows === 0) return 'Mode Tambah Baru Saja · Tidak ada baris data.';
  const parts: string[] = [];
  if (params.insertCount > 0) parts.push(`${params.insertCount} baru`);
  if (params.skippedCount > 0) parts.push(`${params.skippedCount} sudah ada/duplikat dilewati`);
  if (params.issueCount > 0) parts.push(`${params.issueCount} perlu diperiksa`);
  return `Mode Tambah Baru Saja · ${parts.join(', ')}.`;
};

export const buildMasterDataImportSummary = (params: {
  workbook: XLSX.WorkBook;
  customerPreview: CustomerImportPreviewResult;
  customerMode: CustomerImportMode;
  existing: {
    categories: CategoryData[];
    products: ProductData[];
    finishings: FinishingData[];
    suppliers: SupplierData[];
    employees: EmployeeData[];
  };
}): MasterDataImportSummary => {
  const { workbook, customerPreview, customerMode, existing } = params;

  const newItems = {
    categories: [] as Omit<CategoryData, 'id'>[],
    finishings: [] as Omit<FinishingData, 'id'>[],
    suppliers: [] as Omit<SupplierData, 'id'>[],
    employees: [] as Omit<EmployeeData, 'id' | 'joinDate'>[],
    products: [] as Array<{ data: Omit<ProductData, 'id'>; costPrice?: number }>,
    failedProducts: [] as string[],
  };
  const otherIssues: MasterSheetIssueItem[] = [];

  const analyzeAddOnlySheet = <T, U>(opts: {
    key: Exclude<MasterSheetKey, 'customers' | 'products'>;
    sheetName: string;
    displayName: string;
    existingData: T[];
    targetArray: U[];
    nameKey: keyof U;
    importNameKey: string;
    transform: (row: Record<string, unknown>) => U | null;
  }): MasterSheetSummaryRow => {
    const ws = workbook.Sheets[opts.sheetName];
    if (!ws) {
      return {
        key: opts.key,
        sheetName: opts.sheetName,
        displayName: opts.displayName,
        modeLabel: 'Tambah Baru Saja',
        hasSheet: false,
        rawRows: 0,
        readyCount: 0,
        insertCount: 0,
        updateCount: 0,
        skippedCount: 0,
        issueCount: 0,
        warningCount: 0,
        status: 'missing',
        note: `Sheet "${opts.sheetName}" tidak tersedia di file.`,
      };
    }

    const rawObjects = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' });
    let rawRows = 0;
    let insertCount = 0;
    let skippedCount = 0;
    let issueCount = 0;

    rawObjects.forEach((row, idx) => {
      if (isSheetRowCompletelyEmpty(row)) return;
      rawRows += 1;
      const rowNumber = idx + 2;
      const rowName = String(row[opts.importNameKey] ?? '').trim();
      if (!rowName) {
        issueCount += 1;
        otherIssues.push({
          sheetName: opts.sheetName,
          rowNumber,
          label: `Baris #${rowNumber}`,
          reason: `Kolom "${opts.importNameKey}" wajib diisi.`,
        });
        return;
      }

      const nameLower = rowName.toLowerCase();
      const existsInOriginal = opts.existingData.some(
        (item) => String((item as Record<string, unknown>)[opts.nameKey as string] ?? '').trim().toLowerCase() === nameLower
      );
      const existsInNew = opts.targetArray.some(
        (item) => String((item as Record<string, unknown>)[opts.nameKey as string] ?? '').trim().toLowerCase() === nameLower
      );

      if (existsInOriginal || existsInNew) {
        skippedCount += 1;
        return;
      }

      const transformed = opts.transform(row);
      if (transformed) {
        opts.targetArray.push(transformed);
        insertCount += 1;
      } else {
        issueCount += 1;
        otherIssues.push({
          sheetName: opts.sheetName,
          rowNumber,
          label: rowName,
          reason: 'Format data tidak valid.',
        });
      }
    });

    const status = resolveSheetStatus({
      hasSheet: true,
      rawRows,
      readyCount: insertCount,
      issueCount,
    });

    return {
      key: opts.key,
      sheetName: opts.sheetName,
      displayName: opts.displayName,
      modeLabel: 'Tambah Baru Saja',
      hasSheet: true,
      rawRows,
      readyCount: insertCount,
      insertCount,
      updateCount: 0,
      skippedCount,
      issueCount,
      warningCount: 0,
      status,
      note: formatAddOnlyNote({
        hasSheet: true,
        sheetName: opts.sheetName,
        rawRows,
        insertCount,
        skippedCount,
        issueCount,
      }),
    };
  };

  const categorySheet = analyzeAddOnlySheet({
    key: 'categories',
    sheetName: 'Kategori',
    displayName: 'Kategori',
    existingData: existing.categories,
    targetArray: newItems.categories,
    nameKey: 'name',
    importNameKey: 'nama',
    transform: (row) => ({
      name: String(row.nama ?? '').trim(),
      unitType: row.tipe_satuan === 'Per Luas' || row.tipe_satuan === 'Per Buah' ? row.tipe_satuan : 'Per Buah',
    }),
  });

  const finishingSheet = analyzeAddOnlySheet({
    key: 'finishings',
    sheetName: 'Finishing',
    displayName: 'Finishing',
    existingData: existing.finishings,
    targetArray: newItems.finishings,
    nameKey: 'name',
    importNameKey: 'nama',
    transform: (row) => ({
      name: String(row.nama ?? '').trim(),
      price: Number(row.harga) || 0,
    }),
  });

  const supplierSheet = analyzeAddOnlySheet({
    key: 'suppliers',
    sheetName: 'Supplier',
    displayName: 'Supplier',
    existingData: existing.suppliers,
    targetArray: newItems.suppliers,
    nameKey: 'name',
    importNameKey: 'nama',
    transform: (row) => ({
      name: String(row.nama ?? '').trim(),
      contactPerson: String(row.kontak_person ?? '').trim(),
      phone: String(row.telepon ?? '').trim(),
      specialty: String(row.spesialisasi ?? '').trim(),
    }),
  });

  const employeeSheet = analyzeAddOnlySheet({
    key: 'employees',
    sheetName: 'Karyawan',
    displayName: 'Karyawan',
    existingData: existing.employees,
    targetArray: newItems.employees,
    nameKey: 'name',
    importNameKey: 'nama',
    transform: (row) => ({
      name: String(row.nama ?? '').trim(),
      contact: String(row.kontak ?? '').trim(),
      division:
        row.divisi === 'Kasir' || row.divisi === 'Office' || row.divisi === 'Produksi'
          ? row.divisi
          : 'Produksi',
    }),
  });

  // Analisis sheet "Produk & Layanan" (memvalidasi relasi kategori terhadap kategori aktif + kategori baru di file)
  const wsProducts = workbook.Sheets['Produk & Layanan'];
  let productSheet: MasterSheetSummaryRow;
  if (!wsProducts) {
    productSheet = {
      key: 'products',
      sheetName: 'Produk & Layanan',
      displayName: 'Produk & Layanan',
      modeLabel: 'Tambah Baru Saja',
      hasSheet: false,
      rawRows: 0,
      readyCount: 0,
      insertCount: 0,
      updateCount: 0,
      skippedCount: 0,
      issueCount: 0,
      warningCount: 0,
      status: 'missing',
      note: 'Sheet "Produk & Layanan" tidak tersedia di file.',
    };
  } else {
    const allAvailableCategories = [...existing.categories, ...newItems.categories];
    const rawProducts = XLSX.utils.sheet_to_json<Record<string, unknown>>(wsProducts, { defval: '' });
    let rawRows = 0;
    let insertCount = 0;
    let skippedCount = 0;
    let issueCount = 0;

    rawProducts.forEach((row, idx) => {
      if (isSheetRowCompletelyEmpty(row)) return;
      rawRows += 1;
      const rowNumber = idx + 2;
      const rowName = String(row.nama ?? '').trim();
      const rowCategory = String(row.kategori ?? '').trim();

      if (!rowName) {
        issueCount += 1;
        otherIssues.push({
          sheetName: 'Produk & Layanan',
          rowNumber,
          label: `Baris #${rowNumber}`,
          reason: 'Nama produk wajib diisi.',
        });
        return;
      }

      if (!rowCategory) {
        issueCount += 1;
        newItems.failedProducts.push(rowName);
        otherIssues.push({
          sheetName: 'Produk & Layanan',
          rowNumber,
          label: rowName,
          reason: 'Kategori produk kosong.',
        });
        return;
      }

      const nameStr = rowName.toLowerCase();
      const productExists =
        existing.products.some((p) => p.name.trim().toLowerCase() === nameStr) ||
        newItems.products.some((p) => p.data.name.trim().toLowerCase() === nameStr);

      if (productExists) {
        skippedCount += 1;
        return;
      }

      const categoryStr = rowCategory.toLowerCase();
      const categoryExists = allAvailableCategories.some(
        (c) => c.name.trim().toLowerCase() === categoryStr
      );

      if (categoryExists) {
        newItems.products.push({
          data: {
            name: rowName,
            category: rowCategory,
            price: {
              endCustomer: Number(row.harga_end_customer) || 0,
              retail: Number(row.harga_retail) || 0,
              grosir: Number(row.harga_grosir) || 0,
              reseller: Number(row.harga_reseller) || 0,
              corporate: Number(row.harga_corporate) || 0,
            },
          },
          costPrice: Math.max(0, Number(row.hpp_modal) || 0),
        });
        insertCount += 1;
      } else {
        issueCount += 1;
        newItems.failedProducts.push(rowName);
        otherIssues.push({
          sheetName: 'Produk & Layanan',
          rowNumber,
          label: rowName,
          reason: `Kategori "${rowCategory}" belum terdaftar di Master Kategori maupun sheet Kategori.`,
        });
      }
    });

    const status = resolveSheetStatus({
      hasSheet: true,
      rawRows,
      readyCount: insertCount,
      issueCount,
    });

    productSheet = {
      key: 'products',
      sheetName: 'Produk & Layanan',
      displayName: 'Produk & Layanan',
      modeLabel: 'Tambah Baru Saja',
      hasSheet: true,
      rawRows,
      readyCount: insertCount,
      insertCount,
      updateCount: 0,
      skippedCount,
      issueCount,
      warningCount: 0,
      status,
      note: formatAddOnlyNote({
        hasSheet: true,
        sheetName: 'Produk & Layanan',
        rawRows,
        insertCount,
        skippedCount,
        issueCount,
      }),
    };
  }

  // Ringkasan sheet "Pelanggan" dari hasil buildCustomerImportPreview
  const customerModeLabel = customerMode === 'upsert' ? 'Update & Tambah Massal' : 'Tambah Baru Saja';
  const customerReadyCount = customerPreview.counts.insert + customerPreview.counts.update;
  const customerSkippedCount = customerPreview.counts.unchanged + customerPreview.counts.skipped;
  const customerStatus = resolveSheetStatus({
    hasSheet: customerPreview.hasSheet,
    rawRows: customerPreview.totalRows,
    readyCount: customerReadyCount,
    issueCount: customerPreview.counts.error,
  });

  let customerNote: string;
  if (!customerPreview.hasSheet) {
    customerNote = 'Sheet "Pelanggan" tidak tersedia di file.';
  } else if (customerPreview.totalRows === 0) {
    customerNote = `Mode ${customerModeLabel} · Tidak ada baris data.`;
  } else {
    const parts: string[] = [];
    if (customerPreview.counts.update > 0) parts.push(`${customerPreview.counts.update} update`);
    if (customerPreview.counts.insert > 0) parts.push(`${customerPreview.counts.insert} baru`);
    if (customerSkippedCount > 0) parts.push(`${customerSkippedCount} sama/dilewati`);
    if (customerPreview.counts.error > 0) parts.push(`${customerPreview.counts.error} ditolak`);
    if (customerPreview.counts.nameChanged > 0) parts.push(`${customerPreview.counts.nameChanged} ubah nama`);
    customerNote = `Mode ${customerModeLabel} · ${parts.join(', ')}.`;
  }

  const customerSheet: MasterSheetSummaryRow = {
    key: 'customers',
    sheetName: 'Pelanggan',
    displayName: 'Pelanggan',
    modeLabel: customerModeLabel,
    hasSheet: customerPreview.hasSheet,
    rawRows: customerPreview.totalRows,
    readyCount: customerReadyCount,
    insertCount: customerPreview.counts.insert,
    updateCount: customerPreview.counts.update,
    skippedCount: customerSkippedCount,
    issueCount: customerPreview.counts.error,
    warningCount: customerPreview.counts.warnings,
    status: customerStatus,
    note: customerNote,
  };

  const sheets: MasterSheetSummaryRow[] = [
    categorySheet,
    productSheet,
    finishingSheet,
    customerSheet,
    supplierSheet,
    employeeSheet,
  ];

  const totalNewCount =
    newItems.categories.length +
    newItems.finishings.length +
    newItems.suppliers.length +
    newItems.employees.length +
    newItems.products.length;

  return {
    totalSheetsDetected: sheets.filter((s) => s.hasSheet).length,
    totalRawRows: sheets.reduce((acc, s) => acc + s.rawRows, 0),
    totalReadyRows: sheets.reduce((acc, s) => acc + s.readyCount, 0),
    totalInsertRows: sheets.reduce((acc, s) => acc + s.insertCount, 0),
    totalUpdateRows: sheets.reduce((acc, s) => acc + s.updateCount, 0),
    totalSkippedRows: sheets.reduce((acc, s) => acc + s.skippedCount, 0),
    totalIssueRows: sheets.reduce((acc, s) => acc + s.issueCount, 0),
    totalWarningRows: sheets.reduce((acc, s) => acc + s.warningCount, 0),
    sheets,
    newItems: {
      ...newItems,
      totalNewCount,
    },
    otherIssues,
  };
};

