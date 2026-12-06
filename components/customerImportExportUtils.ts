import * as XLSX from 'xlsx';
import { type CustomerData } from '../types';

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
