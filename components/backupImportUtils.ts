import * as XLSX from 'xlsx';
import {
  ACTIVE_APP_SETTINGS_KEYS,
  BACKUP_TABLE_SPECS,
  LEGACY_SKIPPED_APP_SETTINGS_KEYS,
  coerceColumnValue,
  isUnsafeKey,
  type BackupTableSpec,
} from '../shared/backupImportSchema';

export interface ParsedRowRecord {
  rowNumber: number; // Nomor baris asli di Excel (baris 2 = data pertama)
  oldId: number | string | null;
  data: Record<string, unknown>;
}

export interface RowIssue {
  table: string;
  sheetName: string;
  rowNumber: number;
  severity: 'error' | 'warning';
  message: string;
}

export interface TableDryRunSummary {
  table: string;
  displayName: string;
  layer: number;
  layerLabel: string;
  pkMode: BackupTableSpec['pkMode'];
  sheetName: string | null;
  status: 'ready' | 'empty' | 'skipped' | 'missing' | 'has_errors';
  rawRowCount: number;
  validRowCount: number;
  skippedRowCount: number;
  errorRowCount: number;
  mergedPartCells: number;
  estimatedBatches: number;
  warnings: string[];
  notes?: string;
}

export interface LegacyProfilePreview {
  rowNumber: number;
  oldId: number | string | null;
  name: string;
  level: string;
  uuid: string | null;
}

export interface ParsedBackupWorkbook {
  fileName: string;
  fileSizeBytes: number;
  totalSheetsInFile: number;
  totalRawRows: number;
  totalValidRows: number;
  totalSkippedRows: number;
  totalErrorRows: number;
  totalMergedPartCells: number;
  maxDetectedInvoiceNumber: number;
  unrecognizedSheets: string[];
  activeSettingsKeysFound: string[];
  skippedLegacySettingsKeys: string[];
  legacyProfiles: LegacyProfilePreview[];
  tableSummaries: TableDryRunSummary[];
  tableRows: Record<string, ParsedRowRecord[]>;
  issues: RowIssue[];
}

export interface TenantImportStatusResponse {
  ok: boolean;
  tenantId: string;
  tenantName: string;
  defaultBranchId: string | null;
  defaultBranchName: string;
  targetBranchId?: string | null;
  targetBranchName?: string;
  targetBranchCode?: string;
  isDefaultBranch?: boolean;
  existingCounts: Record<string, number>;
  totalExistingKeyRows: number;
  existingStoreInfo: Record<string, unknown> | null;
}

export interface TableImportProgress {
  table: string;
  displayName: string;
  layer: number;
  status: 'pending' | 'running' | 'done' | 'skipped' | 'error';
  totalRows: number;
  processedRows: number;
  insertedRows: number;
  failedRows: number;
  currentBatch: number;
  totalBatches: number;
}

export interface ImportExecutionProgress {
  phase: 'resetting' | 'importing' | 'completed' | 'cancelled' | 'error';
  currentLayerLabel: string;
  currentTableLabel: string;
  overallTotalRows: number;
  overallProcessedRows: number;
  overallInsertedRows: number;
  overallFailedRows: number;
  tables: Record<string, TableImportProgress>;
  logs: RowIssue[];
  startedAtMs: number;
}

type IdMaps = {
  categories: Map<number, number>;
  products: Map<number, number>;
  finishings: Map<number, number>;
  suppliers: Map<number, number>;
  inventory: Map<number, number>;
  employees: Map<number, number>;
  salaries: Map<number, number>;
  attendance: Map<number, number>;
  payroll_records: Map<number, number>;
  expenses: Map<number, number>;
  debts: Map<number, number>;
};

export function computeBranchNotaPrefix(
  branch?: { isDefault?: boolean | null; code?: string | null } | null
): string {
  if (!branch || branch.isDefault !== false) return 'INV-';
  const cleanCode = String(branch.code || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '')
    .slice(0, 12);
  return `INV-${cleanCode || 'CBG'}-`;
}

const MAX_ROWS_PER_BATCH = 500;
const MAX_BATCH_BYTES = 1_200_000; // ~1.2 MB aman di bawah limit Vercel 4.5 MB
const MAX_STOCK_OPNAME_LOGS = 500;

function normalizeSheetKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/&/g, 'dan')
    .replace(/[^a-z0-9]/g, '');
}

function yieldToUi(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function extractSummarySheetMapping(workbook: XLSX.WorkBook): Map<string, string> {
  // Peta normalizedSheetName -> tableName dari sheet "Ringkasan Backup" jika tersedia
  const map = new Map<string, string>();
  const summaryName = workbook.SheetNames.find(
    (s) => normalizeSheetKey(s) === normalizeSheetKey('Ringkasan Backup')
  );
  if (!summaryName) return map;

  const ws = workbook.Sheets[summaryName];
  if (!ws) return map;

  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: null, raw: true });
  const knownTables = new Set(BACKUP_TABLE_SPECS.map((s) => s.table));

  for (const row of rows) {
    const vals = Object.values(row)
      .map((v) => (v === null || v === undefined ? '' : String(v).trim()))
      .filter(Boolean);
    const matchedTable = vals.find((v) => knownTables.has(v));
    if (!matchedTable) continue;
    for (const candidate of vals) {
      if (candidate !== matchedTable && workbook.SheetNames.includes(candidate)) {
        map.set(normalizeSheetKey(candidate), matchedTable);
      }
    }
  }
  return map;
}

function resolveSheetForSpec(
  spec: BackupTableSpec,
  sheetNames: string[],
  summaryMap: Map<string, string>
): string | null {
  // 1. Cek exact case-insensitive terhadap aliases
  for (const alias of spec.sheetAliases) {
    const found = sheetNames.find((s) => s.trim().toLowerCase() === alias.trim().toLowerCase());
    if (found) return found;
  }
  // 2. Cek normalized key terhadap aliases
  const aliasNorms = new Set(spec.sheetAliases.map(normalizeSheetKey));
  for (const s of sheetNames) {
    if (aliasNorms.has(normalizeSheetKey(s))) return s;
  }
  // 3. Cek dari mapping Ringkasan Backup
  for (const s of sheetNames) {
    if (summaryMap.get(normalizeSheetKey(s)) === spec.table) return s;
  }
  return null;
}

function stitchPartColumns(
  rawRow: Record<string, unknown>,
  partGroups: Map<string, string[]>
): { merged: Record<string, unknown>; stitchedCells: number } {
  const merged: Record<string, unknown> = {};
  let stitchedCells = 0;

  for (const [key, val] of Object.entries(rawRow)) {
    if (isUnsafeKey(key)) continue;
    if (/^.+__part\d+$/i.test(key)) continue;
    merged[key] = val;
  }

  for (const [baseCol, partCols] of partGroups.entries()) {
    if (isUnsafeKey(baseCol)) continue;
    let hasPartData = false;
    let combined = merged[baseCol] === null || merged[baseCol] === undefined ? '' : String(merged[baseCol]);

    for (const partCol of partCols) {
      const partVal = rawRow[partCol];
      if (partVal !== null && partVal !== undefined && String(partVal) !== '') {
        combined += String(partVal);
        hasPartData = true;
      }
    }

    if (hasPartData) {
      merged[baseCol] = combined;
      stitchedCells += 1;
    }
  }

  return { merged, stitchedCells };
}

function parseOldId(val: unknown): number | string | null {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number' && Number.isFinite(val)) return Math.trunc(val);
  const s = String(val).trim();
  if (!s) return null;
  const n = Number(s);
  if (Number.isFinite(n) && /^\d+$/.test(s)) return Math.trunc(n);
  return s;
}

function extractInvoiceNumber(orderId: string): number {
  const m = orderId.trim().match(/(\d+)$/);
  if (!m) return 0;
  const parsed = Number(m[1]);
  return Number.isFinite(parsed) ? parsed : 0;
}

export async function parseAndValidateBackupFile(
  file: File,
  onProgress?: (label: string, percent: number) => void,
  options?: { fallbackNotaPrefix?: string }
): Promise<ParsedBackupWorkbook> {
  onProgress?.('Membaca file cadangan Excel...', 5);
  const buffer = await file.arrayBuffer();
  await yieldToUi();

  onProgress?.('Memeriksa struktur data cadangan...', 15);
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: false, raw: true });
  const sheetNames = workbook.SheetNames || [];
  const summaryMap = extractSummarySheetMapping(workbook);

  const matchedSheetSet = new Set<string>();
  const summarySheetName = sheetNames.find(
    (s) => normalizeSheetKey(s) === normalizeSheetKey('Ringkasan Backup')
  );
  if (summarySheetName) matchedSheetSet.add(summarySheetName);

  const tableSummaries: TableDryRunSummary[] = [];
  const tableRows: Record<string, ParsedRowRecord[]> = {};
  const issues: RowIssue[] = [];
  const legacyProfiles: LegacyProfilePreview[] = [];
  const activeSettingsKeysFound: string[] = [];
  const skippedLegacySettingsKeys: string[] = [];

  let totalRawRows = 0;
  let totalValidRows = 0;
  let totalSkippedRows = 0;
  let totalErrorRows = 0;
  let totalMergedPartCells = 0;
  let maxDetectedInvoiceNumber = 0;

  // Set ID untuk validasi silang (orphan check) selama Dry Run
  const knownOldIds: Record<string, Set<number>> = {
    categories: new Set<number>(),
    products: new Set<number>(),
    finishings: new Set<number>(),
    suppliers: new Set<number>(),
    inventory: new Set<number>(),
    employees: new Set<number>(),
    salaries: new Set<number>(),
    payroll_records: new Set<number>(),
    expenses: new Set<number>(),
    debts: new Set<number>(),
  };

  for (let specIdx = 0; specIdx < BACKUP_TABLE_SPECS.length; specIdx++) {
    const spec = BACKUP_TABLE_SPECS[specIdx];
    const pct = Math.round(20 + ((specIdx + 1) / BACKUP_TABLE_SPECS.length) * 75);
    onProgress?.(`Memeriksa data ${spec.displayName}...`, pct);
    await yieldToUi();

    const matchedSheet = resolveSheetForSpec(spec, sheetNames, summaryMap);
    if (!matchedSheet) {
      tableRows[spec.table] = [];
      tableSummaries.push({
        table: spec.table,
        displayName: spec.displayName,
        layer: spec.layer,
        layerLabel: spec.layerLabel,
        pkMode: spec.pkMode,
        sheetName: null,
        status: 'missing',
        rawRowCount: 0,
        validRowCount: 0,
        skippedRowCount: 0,
        errorRowCount: 0,
        mergedPartCells: 0,
        estimatedBatches: 0,
        warnings: ['Bagian data ini tidak tersedia pada file cadangan.'],
        notes: spec.notes,
      });
      continue;
    }

    matchedSheetSet.add(matchedSheet);
    const ws = workbook.Sheets[matchedSheet];
    const rawObjects = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, {
      defval: null,
      raw: true,
    });

    // Cek sheet kosong berkolom tunggal "Info"
    const headerKeys = rawObjects.length > 0 ? Object.keys(rawObjects[0]) : [];
    const isEmptyInfoSheet =
      rawObjects.length === 0 ||
      (headerKeys.length === 1 && headerKeys[0].trim().toLowerCase() === 'info');

    if (isEmptyInfoSheet) {
      tableRows[spec.table] = [];
      tableSummaries.push({
        table: spec.table,
        displayName: spec.displayName,
        layer: spec.layer,
        layerLabel: spec.layerLabel,
        pkMode: spec.pkMode,
        sheetName: matchedSheet,
        status: 'empty',
        rawRowCount: 0,
        validRowCount: 0,
        skippedRowCount: 0,
        errorRowCount: 0,
        mergedPartCells: 0,
        estimatedBatches: 0,
        warnings: [],
        notes: spec.notes,
      });
      continue;
    }

    // Deteksi kolom __part2, __part3, dst.
    const partGroupsRaw = new Map<string, Array<{ col: string; partNum: number }>>();
    for (const h of headerKeys) {
      const m = h.match(/^(.+)__part(\d+)$/i);
      if (m) {
        const base = m[1];
        const partNum = Number(m[2]);
        if (!partGroupsRaw.has(base)) partGroupsRaw.set(base, []);
        partGroupsRaw.get(base)!.push({ col: h, partNum });
      }
    }
    const partGroups = new Map<string, string[]>();
    for (const [base, list] of partGroupsRaw.entries()) {
      list.sort((a, b) => a.partNum - b.partNum);
      partGroups.set(
        base,
        list.map((x) => x.col)
      );
    }

    // Kasus khusus: profiles (User & Profil) — tidak diimpor otomatis, tampilkan preview
    if (spec.pkMode === 'skip_profiles') {
      for (let i = 0; i < rawObjects.length; i++) {
        const raw = rawObjects[i];
        legacyProfiles.push({
          rowNumber: i + 2,
          oldId: parseOldId(raw.id),
          name: String(raw.name || '(Tanpa Nama)').trim(),
          level: String(raw.level || 'Kasir').trim(),
          uuid: raw.uuid ? String(raw.uuid).trim() : null,
        });
      }
      totalRawRows += rawObjects.length;
      totalSkippedRows += rawObjects.length;
      tableRows[spec.table] = [];
      tableSummaries.push({
        table: spec.table,
        displayName: spec.displayName,
        layer: spec.layer,
        layerLabel: spec.layerLabel,
        pkMode: spec.pkMode,
        sheetName: matchedSheet,
        status: 'skipped',
        rawRowCount: rawObjects.length,
        validRowCount: 0,
        skippedRowCount: rawObjects.length,
        errorRowCount: 0,
        mergedPartCells: 0,
        estimatedBatches: 0,
        warnings: [
          `${rawObjects.length} profil pengguna lama tidak ditimpa otomatis. Anda dapat menambahkan ulang akun tim aktif di menu Manajemen Tim & Akses.`,
        ],
        notes: spec.notes,
      });
      continue;
    }

    const validRows: ParsedRowRecord[] = [];
    const tableWarnings: string[] = [];
    let tableMergedCells = 0;
    let tableSkipped = 0;
    let tableErrors = 0;
    let orphanRefWarnings = 0;

    for (let i = 0; i < rawObjects.length; i++) {
      const rowNumber = i + 2;
      const { merged, stitchedCells } = stitchPartColumns(rawObjects[i], partGroups);
      tableMergedCells += stitchedCells;

      // Filter khusus app_settings: skip key cadangan lama Tahap 1-4
      if (spec.table === 'app_settings') {
        const settingKey = typeof merged.key === 'string' ? merged.key.trim() : '';
        if (LEGACY_SKIPPED_APP_SETTINGS_KEYS.has(settingKey)) {
          skippedLegacySettingsKeys.push(settingKey);
          tableSkipped += 1;
          continue;
        }
        if (!ACTIVE_APP_SETTINGS_KEYS.has(settingKey)) {
          tableSkipped += 1;
          tableWarnings.push(`Pengaturan lama yang sudah tidak digunakan dilewati secara otomatis.`);
          continue;
        }
        activeSettingsKeysFound.push(settingKey);
      }

      const parsedData: Record<string, unknown> = {};
      let rowHasError = false;

      for (const col of spec.columns) {
        const coerced = coerceColumnValue(merged[col.name], col);
        if (!coerced.ok) {
          rowHasError = true;
          tableErrors += 1;
          issues.push({
            table: spec.table,
            sheetName: matchedSheet,
            rowNumber,
            severity: 'error',
            message: coerced.error,
          });
          break;
        }
        parsedData[col.name] = coerced.value;
      }

      if (rowHasError) continue;

      const oldId = parseOldId(merged.id);
      if (typeof oldId === 'number' && knownOldIds[spec.table]) {
        knownOldIds[spec.table].add(oldId);
      }

      // Cek referensi lintas tabel untuk laporan Dry Run
      if (spec.table === 'product_cost_metadata') {
        const pid = Number(parsedData.productId);
        if (knownOldIds.products.size > 0 && !knownOldIds.products.has(pid)) {
          orphanRefWarnings += 1;
        }
      } else if (spec.table === 'inventory_metadata') {
        const iid = Number(parsedData.inventoryId);
        if (knownOldIds.inventory.size > 0 && !knownOldIds.inventory.has(iid)) {
          orphanRefWarnings += 1;
        }
      } else if (spec.table === 'salaries') {
        const eid = Number(parsedData.employeeId);
        if (knownOldIds.employees.size > 0 && !knownOldIds.employees.has(eid)) {
          orphanRefWarnings += 1;
        }
      } else if (spec.table === 'attendance') {
        const sid = Number(parsedData.salaryId);
        if (knownOldIds.salaries.size > 0 && !knownOldIds.salaries.has(sid)) {
          orphanRefWarnings += 1;
        }
      } else if (spec.table === 'orders') {
        const invNum = extractInvoiceNumber(String(parsedData.id || ''));
        if (invNum > maxDetectedInvoiceNumber) {
          maxDetectedInvoiceNumber = invNum;
        }
      }

      validRows.push({ rowNumber, oldId, data: parsedData });
    }

    if (orphanRefWarnings > 0) {
      tableWarnings.push(
        `${orphanRefWarnings} data memiliki referensi lama yang sudah dihapus dan akan disesuaikan secara aman.`
      );
    }

    if (spec.table === 'app_settings' && skippedLegacySettingsKeys.length > 0) {
      tableWarnings.push(
        `${skippedLegacySettingsKeys.length} pengaturan arsip lama dilewati otomatis agar tidak terjadi data ganda.`
      );
    }

    if (spec.table === 'app_sequences' && maxDetectedInvoiceNumber > 0) {
      tableWarnings.push(
        `Nomor nota berikutnya otomatis dilanjutkan mulai dari ${maxDetectedInvoiceNumber + 1} agar tidak bentrok dengan riwayat transaksi.`
      );
    }

    if (tableMergedCells > 0) {
      tableWarnings.push(`${tableMergedCells} data rincian berukuran panjang telah dirapikan otomatis.`);
    }

    totalRawRows += rawObjects.length;
    totalValidRows += validRows.length;
    totalSkippedRows += tableSkipped;
    totalErrorRows += tableErrors;
    totalMergedPartCells += tableMergedCells;

    tableRows[spec.table] = validRows;
    tableSummaries.push({
      table: spec.table,
      displayName: spec.displayName,
      layer: spec.layer,
      layerLabel: spec.layerLabel,
      pkMode: spec.pkMode,
      sheetName: matchedSheet,
      status: tableErrors > 0 ? 'has_errors' : validRows.length === 0 ? 'empty' : 'ready',
      rawRowCount: rawObjects.length,
      validRowCount: validRows.length,
      skippedRowCount: tableSkipped,
      errorRowCount: tableErrors,
      mergedPartCells: tableMergedCells,
      estimatedBatches: Math.ceil(validRows.length / MAX_ROWS_PER_BATCH),
      warnings: tableWarnings,
      notes: spec.notes,
    });
  }

  const unrecognizedSheets = sheetNames.filter((s) => !matchedSheetSet.has(s));

  // Jika sheet Nomor Urut Nota kosong/tidak ada tetapi ada orders, siapkan otomatis agar tidak bentrok
  if ((tableRows.app_sequences || []).length === 0 && maxDetectedInvoiceNumber > 0) {
    const fallbackPrefix = String(options?.fallbackNotaPrefix || '').trim() || 'INV-';
    tableRows.app_sequences = [
      {
        rowNumber: 1,
        oldId: 'order_nota',
        data: {
          name: 'order_nota',
          current_value: maxDetectedInvoiceNumber + 1,
          prefix: fallbackPrefix,
        },
      },
    ];
    const seqSummary = tableSummaries.find((s) => s.table === 'app_sequences');
    if (seqSummary) {
      seqSummary.status = 'ready';
      seqSummary.validRowCount = 1;
      seqSummary.estimatedBatches = 1;
      seqSummary.warnings.push(
        `Penomoran nota otomatis disiapkan (${fallbackPrefix}) mulai dari ${maxDetectedInvoiceNumber + 1}.`
      );
    }
    totalValidRows += 1;
  }

  onProgress?.('Pemeriksaan file cadangan selesai.', 100);

  return {
    fileName: file.name,
    fileSizeBytes: file.size,
    totalSheetsInFile: sheetNames.length,
    totalRawRows,
    totalValidRows,
    totalSkippedRows,
    totalErrorRows,
    totalMergedPartCells,
    maxDetectedInvoiceNumber,
    unrecognizedSheets,
    activeSettingsKeysFound,
    skippedLegacySettingsKeys,
    legacyProfiles,
    tableSummaries,
    tableRows,
    issues,
  };
}

function remapRowBeforeSend(
  table: string,
  row: ParsedRowRecord,
  idMaps: IdMaps,
  context: {
    maxInvoiceNumber: number;
    existingStoreInfo: Record<string, unknown> | null;
    fallbackNotaPrefix?: string;
  }
): { skip?: boolean; warning?: string; data: Record<string, unknown> } {
  const data = { ...row.data };

  switch (table) {
    case 'finishings': {
      if (Array.isArray(data.categoryIds)) {
        data.categoryIds = data.categoryIds
          .map((cid) => {
            const num = Number(cid);
            if (!Number.isFinite(num)) return null;
            return idMaps.categories.get(num) ?? num;
          })
          .filter((x): x is number => x !== null);
      }
      return { data };
    }

    case 'product_cost_metadata': {
      const oldPid = Number(data.productId);
      const mapped = idMaps.products.get(oldPid);
      if (mapped !== undefined) {
        data.productId = mapped;
      } else if (idMaps.products.size > 0) {
        return {
          skip: true,
          warning: `Baris ${row.rowNumber}: productId=${oldPid} tidak ditemukan di tabel Produk, dilewati.`,
          data,
        };
      }
      return { data };
    }

    case 'inventory_metadata': {
      const oldIid = Number(data.inventoryId);
      const mapped = idMaps.inventory.get(oldIid);
      if (mapped !== undefined) {
        data.inventoryId = mapped;
      } else if (idMaps.inventory.size > 0) {
        return {
          skip: true,
          warning: `Baris ${row.rowNumber}: inventoryId=${oldIid} tidak ditemukan di tabel Stok & Inventaris, dilewati.`,
          data,
        };
      }
      return { data };
    }

    case 'salaries': {
      const oldEid = Number(data.employeeId);
      const mapped = idMaps.employees.get(oldEid);
      if (mapped !== undefined) {
        data.employeeId = mapped;
      }
      return { data };
    }

    case 'attendance': {
      const oldSid = Number(data.salaryId);
      const mapped = idMaps.salaries.get(oldSid);
      if (mapped !== undefined) {
        data.salaryId = mapped;
      }
      return { data };
    }

    case 'payroll_records': {
      const oldEid = Number(data.employeeId);
      const mappedEmp = idMaps.employees.get(oldEid);
      if (mappedEmp !== undefined) {
        data.employeeId = mappedEmp;
      }
      if (Array.isArray(data.processedAttendance)) {
        data.processedAttendance = data.processedAttendance.map((att) => {
          if (!att || typeof att !== 'object') return att;
          const obj = { ...(att as Record<string, unknown>) };
          const oldAttId = Number(obj.id);
          if (Number.isFinite(oldAttId) && idMaps.attendance.has(oldAttId)) {
            obj.id = idMaps.attendance.get(oldAttId);
          }
          const oldSalId = Number(obj.salaryId);
          if (Number.isFinite(oldSalId) && idMaps.salaries.has(oldSalId)) {
            obj.salaryId = idMaps.salaries.get(oldSalId);
          }
          return obj;
        });
      }
      return { data };
    }

    case 'orders': {
      // Remap productId di dalam orderItems sambil MENJAGA ketat field snapshot undefined agar tidak jadi 0
      if (Array.isArray(data.orderItems)) {
        data.orderItems = data.orderItems.map((item) => {
          if (!item || typeof item !== 'object') return item;
          const obj = { ...(item as Record<string, unknown>) };
          if (obj.productId !== null && obj.productId !== undefined) {
            const oldPid = Number(obj.productId);
            if (Number.isFinite(oldPid) && idMaps.products.has(oldPid)) {
              obj.productId = idMaps.products.get(oldPid);
            }
          }
          return obj;
        });
      }
      return { data };
    }

    case 'expense_metadata': {
      const oldExpId = Number(data.expenseId);
      const mapped = idMaps.expenses.get(oldExpId);
      if (mapped !== undefined) {
        data.expenseId = mapped;
      } else if (idMaps.expenses.size > 0) {
        return {
          skip: true,
          warning: `Baris ${row.rowNumber}: expenseId=${oldExpId} tidak ditemukan di tabel Pengeluaran, dilewati.`,
          data,
        };
      }
      return { data };
    }

    case 'purchases': {
      const oldSup = Number(data.supplierId);
      if (Number.isFinite(oldSup) && idMaps.suppliers.has(oldSup)) {
        data.supplierId = idMaps.suppliers.get(oldSup);
      }
      if (data.expenseId !== null && data.expenseId !== undefined) {
        const oldExp = Number(data.expenseId);
        if (Number.isFinite(oldExp) && idMaps.expenses.has(oldExp)) {
          data.expenseId = idMaps.expenses.get(oldExp);
        }
      }
      if (Array.isArray(data.items)) {
        data.items = data.items.map((item) => {
          if (!item || typeof item !== 'object') return item;
          const obj = { ...(item as Record<string, unknown>) };
          const oldInv = Number(obj.inventoryId);
          if (Number.isFinite(oldInv) && idMaps.inventory.has(oldInv)) {
            obj.inventoryId = idMaps.inventory.get(oldInv);
          }
          return obj;
        });
      }
      return { data };
    }

    case 'supplier_bills': {
      const oldSup = Number(data.supplierId);
      if (Number.isFinite(oldSup) && idMaps.suppliers.has(oldSup)) {
        data.supplierId = idMaps.suppliers.get(oldSup);
      }
      return { data };
    }

    case 'owner_transactions': {
      if (data.linkedExpenseId !== null && data.linkedExpenseId !== undefined) {
        const oldExp = Number(data.linkedExpenseId);
        if (Number.isFinite(oldExp) && idMaps.expenses.has(oldExp)) {
          data.linkedExpenseId = idMaps.expenses.get(oldExp);
        }
      }
      return { data };
    }

    case 'app_settings': {
      const key = String(data.key || '').trim();
      if (key === 'bankInstallments' && Array.isArray(data.value)) {
        data.value = data.value.map((inst) => {
          if (!inst || typeof inst !== 'object') return inst;
          const obj = { ...(inst as Record<string, unknown>) };
          if (obj.debtId !== null && obj.debtId !== undefined) {
            const oldDebt = Number(obj.debtId);
            if (Number.isFinite(oldDebt) && idMaps.debts.has(oldDebt)) {
              obj.debtId = idMaps.debts.get(oldDebt);
            }
          }
          return obj;
        });
      } else if (key === 'stockOpnameLogs') {
        if (!Array.isArray(data.value)) {
          const hadInvalidValue = data.value !== null && data.value !== undefined;
          data.value = [];
          if (hadInvalidValue) {
            return {
              data,
              warning: `Baris ${row.rowNumber}: format stockOpnameLogs tidak valid dan disetel kosong secara aman.`,
            };
          }
          return { data };
        }
        const cleanedLogs = data.value
          .filter(
            (item): item is Record<string, unknown> =>
              Boolean(item) && typeof item === 'object' && !Array.isArray(item)
          )
          .map((item) => {
            const obj = { ...item };
            if (obj.inventoryId !== null && obj.inventoryId !== undefined && obj.inventoryId !== '') {
              const oldInvId = Number(obj.inventoryId);
              if (Number.isFinite(oldInvId) && idMaps.inventory.has(oldInvId)) {
                obj.inventoryId = idMaps.inventory.get(oldInvId);
              }
            }
            return obj;
          });
        const totalBeforeTrim = cleanedLogs.length;
        data.value = cleanedLogs.slice(0, MAX_STOCK_OPNAME_LOGS);
        if (totalBeforeTrim > MAX_STOCK_OPNAME_LOGS) {
          return {
            data,
            warning: `Riwayat Stock Opname dipangkas otomatis menjadi ${MAX_STOCK_OPNAME_LOGS} entri terbaru (dari ${totalBeforeTrim} entri).`,
          };
        }
      } else if (key === 'payrollExpenseLinks' && data.value && typeof data.value === 'object' && !Array.isArray(data.value)) {
        const nextLinks: Record<string, unknown> = {};
        let skippedDangling = 0;
        for (const [rawKey, rawEntry] of Object.entries(data.value as Record<string, unknown>)) {
          if (isUnsafeKey(rawKey)) continue;
          if (!rawEntry || typeof rawEntry !== 'object' || Array.isArray(rawEntry)) continue;
          const oldPayrollId = Number(rawKey);
          let targetKey = rawKey;
          if (Number.isFinite(oldPayrollId) && idMaps.payroll_records.size > 0) {
            const mappedPayrollId = idMaps.payroll_records.get(oldPayrollId);
            if (mappedPayrollId === undefined) {
              skippedDangling += 1;
              continue;
            }
            targetKey = String(mappedPayrollId);
          }
          const entryObj = { ...(rawEntry as Record<string, unknown>) };
          if (entryObj.expenseId !== null && entryObj.expenseId !== undefined && entryObj.expenseId !== '') {
            const oldExpId = Number(entryObj.expenseId);
            if (Number.isFinite(oldExpId) && idMaps.expenses.size > 0) {
              const mappedExpId = idMaps.expenses.get(oldExpId);
              if (mappedExpId === undefined) {
                skippedDangling += 1;
                continue;
              }
              entryObj.expenseId = mappedExpId;
            }
          }
          nextLinks[targetKey] = entryObj;
        }
        data.value = nextLinks;
        if (skippedDangling > 0) {
          return {
            data,
            warning: `${skippedDangling} tautan slip gaji-pengeluaran tanpa data induk yang cocok dilewati secara aman.`,
          };
        }
      } else if (key === 'finishingCostMetadata' && data.value && typeof data.value === 'object' && !Array.isArray(data.value)) {
        const nextMeta: Record<string, unknown> = {};
        let skippedDangling = 0;
        for (const [rawKey, rawMeta] of Object.entries(data.value as Record<string, unknown>)) {
          if (isUnsafeKey(rawKey)) continue;
          const oldFinId = Number(rawKey);
          if (Number.isFinite(oldFinId) && idMaps.finishings.size > 0) {
            const mappedFinId = idMaps.finishings.get(oldFinId);
            if (mappedFinId === undefined) {
              skippedDangling += 1;
              continue;
            }
            nextMeta[String(mappedFinId)] = rawMeta;
          } else {
            nextMeta[rawKey] = rawMeta;
          }
        }
        data.value = nextMeta;
        if (skippedDangling > 0) {
          return {
            data,
            warning: `${skippedDangling} data HPP finishing tanpa master finishing yang cocok dilewati secara aman.`,
          };
        }
      } else if (key === 'wasteRecords' && Array.isArray(data.value)) {
        data.value = data.value.map((item) => {
          if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
          const obj = { ...(item as Record<string, unknown>) };
          if (obj.inventoryId !== null && obj.inventoryId !== undefined && obj.inventoryId !== '') {
            const oldInvId = Number(obj.inventoryId);
            if (Number.isFinite(oldInvId) && idMaps.inventory.has(oldInvId)) {
              obj.inventoryId = idMaps.inventory.get(oldInvId);
            }
          }
          return obj;
        });
      } else if (key === 'wasteItemProfiles' && data.value && typeof data.value === 'object' && !Array.isArray(data.value)) {
        const nextProfiles: Record<string, unknown> = {};
        let skippedDangling = 0;
        for (const [rawKey, rawProfile] of Object.entries(data.value as Record<string, unknown>)) {
          if (isUnsafeKey(rawKey)) continue;
          const oldInvId = Number(rawKey);
          if (Number.isFinite(oldInvId) && idMaps.inventory.size > 0) {
            const mappedInvId = idMaps.inventory.get(oldInvId);
            if (mappedInvId === undefined) {
              skippedDangling += 1;
              continue;
            }
            nextProfiles[String(mappedInvId)] = rawProfile;
          } else {
            nextProfiles[rawKey] = rawProfile;
          }
        }
        data.value = nextProfiles;
        if (skippedDangling > 0) {
          return {
            data,
            warning: `${skippedDangling} profil harga bahan waste tanpa master stok yang cocok dilewati secara aman.`,
          };
        }
      } else if (key === 'ownerFinanceConfig' && data.value && typeof data.value === 'object' && !Array.isArray(data.value)) {
        const cfgObj = { ...(data.value as Record<string, unknown>) };
        const rawUnitCosts = cfgObj.inventoryManualUnitCosts;
        if (rawUnitCosts && typeof rawUnitCosts === 'object' && !Array.isArray(rawUnitCosts)) {
          const nextUnitCosts: Record<string, unknown> = {};
          for (const [rawKey, rawCost] of Object.entries(rawUnitCosts as Record<string, unknown>)) {
            if (isUnsafeKey(rawKey)) continue;
            const oldInvId = Number(rawKey);
            if (Number.isFinite(oldInvId) && idMaps.inventory.size > 0) {
              const mappedInvId = idMaps.inventory.get(oldInvId);
              if (mappedInvId !== undefined) {
                nextUnitCosts[String(mappedInvId)] = rawCost;
              }
            } else {
              nextUnitCosts[rawKey] = rawCost;
            }
          }
          cfgObj.inventoryManualUnitCosts = nextUnitCosts;
        }
        data.value = cfgObj;
      } else if (key === 'storeInfo' && data.value && typeof data.value === 'object') {
        const legacyInfo = data.value as Record<string, unknown>;
        const existing = context.existingStoreInfo || {};
        const name = String(legacyInfo.name || existing.name || 'Percetakan Anda').trim();
        data.value = {
          shortTitle: String(existing.shortTitle || name.slice(0, 15) || 'Toko Cetak'),
          slogan: String(existing.slogan || 'Slogan Percetakan Anda'),
          logoUrl: String(existing.logoUrl || ''),
          openHours: String(existing.openHours || ''),
          ...legacyInfo,
          name,
        };
      }
      return { data };
    }

    case 'app_sequences': {
      const seqName = String(data.name || '').trim();
      if (seqName === 'order_nota') {
        const backupVal = Number(data.current_value) || 1;
        data.current_value = Math.max(backupVal, context.maxInvoiceNumber + 1);
        if (!String(data.prefix || '').trim()) {
          data.prefix = String(context.fallbackNotaPrefix || '').trim() || 'INV-';
        }
      }
      return { data };
    }

    default:
      return { data };
  }
}

function buildAdaptiveBatches(
  items: Array<{ __rowNumber: number; __oldId: number | string | null; data: Record<string, unknown> }>
): Array<Array<{ __rowNumber: number; __oldId: number | string | null; data: Record<string, unknown> }>> {
  const batches: Array<typeof items> = [];
  let current: typeof items = [];
  let currentBytes = 0;

  for (const item of items) {
    const serializedLen = JSON.stringify(item).length + 2;
    if (
      current.length > 0 &&
      (current.length >= MAX_ROWS_PER_BATCH || currentBytes + serializedLen > MAX_BATCH_BYTES)
    ) {
      batches.push(current);
      current = [];
      currentBytes = 0;
    }
    current.push(item);
    currentBytes += serializedLen;
  }

  if (current.length > 0) {
    batches.push(current);
  }
  return batches;
}

export async function executeBatchedBackupImport(options: {
  parsed: ParsedBackupWorkbook;
  cleanReplace: boolean;
  existingStoreInfo: Record<string, unknown> | null;
  branchId?: string | null;
  fallbackNotaPrefix?: string;
  getAccessToken: () => Promise<string | null>;
  signal: AbortSignal;
  onProgress: (progress: ImportExecutionProgress) => void;
}): Promise<ImportExecutionProgress> {
  const { parsed, cleanReplace, existingStoreInfo, branchId, fallbackNotaPrefix, getAccessToken, signal, onProgress } = options;

  const idMaps: IdMaps = {
    categories: new Map<number, number>(),
    products: new Map<number, number>(),
    finishings: new Map<number, number>(),
    suppliers: new Map<number, number>(),
    inventory: new Map<number, number>(),
    employees: new Map<number, number>(),
    salaries: new Map<number, number>(),
    attendance: new Map<number, number>(),
    payroll_records: new Map<number, number>(),
    expenses: new Map<number, number>(),
    debts: new Map<number, number>(),
  };

  const tablesProgress: Record<string, TableImportProgress> = {};
  let overallTotalRows = 0;

  for (const spec of BACKUP_TABLE_SPECS) {
    const rows = parsed.tableRows[spec.table] || [];
    const isSkipped = spec.pkMode === 'skip_profiles' || rows.length === 0;
    if (!isSkipped) overallTotalRows += rows.length;

    tablesProgress[spec.table] = {
      table: spec.table,
      displayName: spec.displayName,
      layer: spec.layer,
      status: isSkipped ? 'skipped' : 'pending',
      totalRows: rows.length,
      processedRows: 0,
      insertedRows: 0,
      failedRows: 0,
      currentBatch: 0,
      totalBatches: Math.ceil(rows.length / MAX_ROWS_PER_BATCH),
    };
  }

  const state: ImportExecutionProgress = {
    phase: cleanReplace ? 'resetting' : 'importing',
    currentLayerLabel: cleanReplace ? 'Membersihkan data lama tenant aktif...' : 'Memulai impor...',
    currentTableLabel: '',
    overallTotalRows,
    overallProcessedRows: 0,
    overallInsertedRows: 0,
    overallFailedRows: 0,
    tables: tablesProgress,
    logs: [],
    startedAtMs: Date.now(),
  };

  const emit = () => {
    onProgress({
      ...state,
      tables: { ...state.tables },
      logs: [...state.logs],
    });
  };

  emit();

  // Langkah 0 (Opsional): Bersihkan data operasional tenant ini sebelum impor
  if (cleanReplace) {
    const token = await getAccessToken();
    if (!token) {
      state.phase = 'error';
      state.logs.push({
        table: 'system',
        sheetName: '-',
        rowNumber: 0,
        severity: 'error',
        message: 'Sesi login berakhir. Silakan muat ulang halaman dan masuk kembali.',
      });
      emit();
      return state;
    }

    const resetRes = await fetch('/api/tenant/import-backup/reset', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        confirmReset: true,
        ...(branchId ? { branchId } : {}),
      }),
      signal,
    });
    const resetJson = await resetRes.json().catch(() => ({}));
    if (!resetRes.ok) {
      state.phase = 'error';
      state.logs.push({
        table: 'system',
        sheetName: '-',
        rowNumber: 0,
        severity: 'error',
        message: resetJson?.error || `Gagal membersihkan data operasional toko (HTTP ${resetRes.status}).`,
      });
      emit();
      return state;
    }
    if (Array.isArray(resetJson.errors) && resetJson.errors.length > 0) {
      for (const err of resetJson.errors) {
        state.logs.push({
          table: String(err.table || 'system'),
          sheetName: '-',
          rowNumber: 0,
          severity: 'warning',
          message: `Peringatan saat pembersihan tabel: ${err.error}`,
        });
      }
    }
  }

  state.phase = 'importing';
  emit();

  // Jalankan impor berurutan Layer 1 -> Layer 5
  for (const spec of BACKUP_TABLE_SPECS) {
    if (signal.aborted) {
      state.phase = 'cancelled';
      emit();
      return state;
    }

    if (spec.pkMode === 'skip_profiles') continue;
    const sourceRows = parsed.tableRows[spec.table] || [];
    if (sourceRows.length === 0) continue;

    const summary = parsed.tableSummaries.find((s) => s.table === spec.table);
    const sheetName = summary?.sheetName || spec.displayName;

    state.currentLayerLabel = spec.layerLabel;
    state.currentTableLabel = spec.displayName;
    state.tables[spec.table] = {
      ...state.tables[spec.table],
      status: 'running',
    };
    emit();

    // Remap semua ID relasi pada tabel ini memakai idMaps dari tabel induk yang sudah diimpor
    const readyPayloadRows: Array<{
      __rowNumber: number;
      __oldId: number | string | null;
      data: Record<string, unknown>;
    }> = [];

    for (const row of sourceRows) {
      const remapped = remapRowBeforeSend(spec.table, row, idMaps, {
        maxInvoiceNumber: parsed.maxDetectedInvoiceNumber,
        existingStoreInfo,
        fallbackNotaPrefix,
      });
      if (remapped.warning) {
        state.logs.push({
          table: spec.table,
          sheetName,
          rowNumber: row.rowNumber,
          severity: 'warning',
          message: remapped.warning,
        });
      }
      if (remapped.skip) {
        state.overallProcessedRows += 1;
        state.tables[spec.table].processedRows += 1;
        continue;
      }
      readyPayloadRows.push({
        __rowNumber: row.rowNumber,
        __oldId: row.oldId,
        data: remapped.data,
      });
    }

    const batches = buildAdaptiveBatches(readyPayloadRows);
    state.tables[spec.table].totalBatches = batches.length;
    emit();

    for (let bIdx = 0; bIdx < batches.length; bIdx++) {
      if (signal.aborted) {
        state.phase = 'cancelled';
        emit();
        return state;
      }

      const batch = batches[bIdx];
      state.tables[spec.table].currentBatch = bIdx + 1;
      emit();

      const token = await getAccessToken();
      if (!token) {
        state.phase = 'error';
        state.logs.push({
          table: spec.table,
          sheetName,
          rowNumber: batch[0]?.__rowNumber || 0,
          severity: 'error',
          message: 'Sesi login berakhir di tengah proses impor. Silakan masuk ulang.',
        });
        state.tables[spec.table].status = 'error';
        emit();
        return state;
      }

      try {
        const res = await fetch('/api/tenant/import-backup/batch', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            table: spec.table,
            rows: batch,
            ...(branchId ? { branchId } : {}),
          }),
          signal,
        });

        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          const errMsg = json?.error || `Permintaan batch ${bIdx + 1} gagal (HTTP ${res.status}).`;
          state.tables[spec.table].failedRows += batch.length;
          state.tables[spec.table].processedRows += batch.length;
          state.overallFailedRows += batch.length;
          state.overallProcessedRows += batch.length;
          state.logs.push({
            table: spec.table,
            sheetName,
            rowNumber: batch[0]?.__rowNumber || 0,
            severity: 'error',
            message: `Batch ${bIdx + 1}/${batches.length} (${batch.length} baris): ${errMsg}`,
          });
          emit();
          continue;
        }

        const insertedCount = Number(json.insertedCount || 0);
        const failedCount = Number(json.failedCount || 0);

        state.tables[spec.table].insertedRows += insertedCount;
        state.tables[spec.table].failedRows += failedCount;
        state.tables[spec.table].processedRows += batch.length;
        state.overallInsertedRows += insertedCount;
        state.overallFailedRows += failedCount;
        state.overallProcessedRows += batch.length;

        // Simpan pemetaan oldId -> newId untuk tabel anak berikutnya
        if (Array.isArray(json.idMappings) && spec.needsIdMap) {
          const targetMap = (idMaps as Record<string, Map<number, number>>)[spec.table];
          if (targetMap) {
            for (const pair of json.idMappings) {
              const oldNum = Number(pair.oldId);
              const newNum = Number(pair.newId);
              if (Number.isFinite(oldNum) && Number.isFinite(newNum)) {
                targetMap.set(oldNum, newNum);
              }
            }
          }
        }

        if (Array.isArray(json.rowErrors) && json.rowErrors.length > 0) {
          for (const re of json.rowErrors) {
            state.logs.push({
              table: spec.table,
              sheetName,
              rowNumber: Number(re.rowNumber || 0),
              severity: 'error',
              message: String(re.error || 'Baris gagal disimpan.'),
            });
          }
        }
      } catch (fetchErr: unknown) {
        if (signal.aborted) {
          state.phase = 'cancelled';
          emit();
          return state;
        }
        const msg = fetchErr instanceof Error ? fetchErr.message : 'Koneksi jaringan terputus saat mengirim batch.';
        state.tables[spec.table].failedRows += batch.length;
        state.tables[spec.table].processedRows += batch.length;
        state.overallFailedRows += batch.length;
        state.overallProcessedRows += batch.length;
        state.logs.push({
          table: spec.table,
          sheetName,
          rowNumber: batch[0]?.__rowNumber || 0,
          severity: 'error',
          message: `Batch ${bIdx + 1}/${batches.length}: ${msg}`,
        });
      }

      emit();
    }

    state.tables[spec.table].status =
      state.tables[spec.table].failedRows > 0 ? 'error' : 'done';
    emit();
  }

  state.phase = 'completed';
  state.currentLayerLabel = 'Pemulihan Data Selesai';
  state.currentTableLabel = '';
  emit();
  return state;
}

// ============================================================================
// EKSPOR BACKUP LENGKAP TOKO KE EXCEL (.xlsx) — 31 LEMBAR (SIAP RESTORE)
// ============================================================================
const EXCEL_SAFE_CELL_LEN = 32000;

export interface ExportBackupProgress {
  phase: 'exporting' | 'building' | 'completed' | 'cancelled' | 'error';
  currentSectionLabel: string;
  completedSections: number;
  totalSections: number;
  totalRowsExported: number;
  percent: number;
  fileName?: string;
  errorMessage?: string;
}

function splitLongCellsForExcel(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(row)) {
    if (isUnsafeKey(key)) continue;
    if (val === null || val === undefined) {
      out[key] = '';
      continue;
    }
    let serialized: unknown = val;
    if (typeof val === 'object') {
      serialized = JSON.stringify(val);
    }
    if (typeof serialized === 'string' && serialized.length > EXCEL_SAFE_CELL_LEN) {
      out[key] = serialized.slice(0, EXCEL_SAFE_CELL_LEN);
      let partIdx = 2;
      for (let pos = EXCEL_SAFE_CELL_LEN; pos < serialized.length; pos += EXCEL_SAFE_CELL_LEN) {
        out[`${key}__part${partIdx}`] = serialized.slice(pos, pos + EXCEL_SAFE_CELL_LEN);
        partIdx += 1;
      }
    } else {
      out[key] = serialized;
    }
  }
  return out;
}

function makeSafeSheetName(raw: string, usedNames: Set<string>): string {
  const cleaned = raw.replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31) || 'Data';
  if (!usedNames.has(cleaned)) {
    usedNames.add(cleaned);
    return cleaned;
  }
  let suffix = 2;
  while (suffix < 100) {
    const candidate = `${cleaned.slice(0, 28)}_${suffix}`;
    if (!usedNames.has(candidate)) {
      usedNames.add(candidate);
      return candidate;
    }
    suffix += 1;
  }
  return `${cleaned.slice(0, 27)}_${Date.now() % 1000}`;
}

function formatWibFileTimestamp(date: Date): { fileStamp: string; readable: string } {
  const wib = new Date(date.getTime() + 7 * 60 * 60 * 1000);
  const yyyy = wib.getUTCFullYear();
  const mm = String(wib.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(wib.getUTCDate()).padStart(2, '0');
  const hh = String(wib.getUTCHours()).padStart(2, '0');
  const mi = String(wib.getUTCMinutes()).padStart(2, '0');
  const ss = String(wib.getUTCSeconds()).padStart(2, '0');
  return {
    fileStamp: `${yyyy}-${mm}-${dd}_${hh}-${mi}-${ss}`,
    readable: `${yyyy}-${mm}-${dd} ${hh}:${mi}:${ss} WIB`,
  };
}

export async function exportTenantBackupToExcel(options: {
  storeName: string;
  branchId?: string | null;
  branchName?: string | null;
  getAccessToken: () => Promise<string | null>;
  signal: AbortSignal;
  onProgress: (progress: ExportBackupProgress) => void;
}): Promise<ExportBackupProgress> {
  const { storeName, branchId, branchName, getAccessToken, signal, onProgress } = options;
  const totalSections = BACKUP_TABLE_SPECS.length;
  let completedSections = 0;
  let totalRowsExported = 0;

  const summaryRows: Array<Record<string, unknown>> = [];
  const collectedSheets: Array<{ sheetName: string; rows: Record<string, unknown>[] }> = [];
  const usedSheetNames = new Set<string>(['Ringkasan Backup']);

  const emit = (patch: Partial<ExportBackupProgress>) => {
    onProgress({
      phase: 'exporting',
      currentSectionLabel: '',
      completedSections,
      totalSections,
      totalRowsExported,
      percent: Math.min(95, Math.round((completedSections / totalSections) * 90)),
      ...patch,
    });
  };

  emit({ currentSectionLabel: 'Menyiapkan proses cadangan data...', percent: 2 });

  try {
    for (const spec of BACKUP_TABLE_SPECS) {
      if (signal.aborted) {
        const cancelled: ExportBackupProgress = {
          phase: 'cancelled',
          currentSectionLabel: 'Pengunduhan cadangan dibatalkan.',
          completedSections,
          totalSections,
          totalRowsExported,
          percent: Math.round((completedSections / totalSections) * 90),
        };
        onProgress(cancelled);
        return cancelled;
      }

      const sheetTitle = makeSafeSheetName(spec.displayName, usedSheetNames);
      const tableRows: Record<string, unknown>[] = [];
      let offset = 0;
      const limit = 1000;
      let hasMore = true;

      while (hasMore) {
        if (signal.aborted) {
          const cancelled: ExportBackupProgress = {
            phase: 'cancelled',
            currentSectionLabel: 'Pengunduhan cadangan dibatalkan.',
            completedSections,
            totalSections,
            totalRowsExported,
            percent: Math.round((completedSections / totalSections) * 90),
          };
          onProgress(cancelled);
          return cancelled;
        }

        const token = await getAccessToken();
        if (!token) {
          throw new Error('Sesi login berakhir. Silakan muat ulang halaman dan coba lagi.');
        }

        emit({
          currentSectionLabel:
            offset > 0
              ? `Mengambil data ${spec.displayName} (${offset.toLocaleString('id-ID')} baris)...`
              : `Mengambil data ${spec.displayName}...`,
        });

        const branchParam = branchId ? `&branchId=${encodeURIComponent(branchId)}` : '';
        const res = await fetch(
          `/api/tenant/export-backup/table?table=${encodeURIComponent(spec.table)}&offset=${offset}&limit=${limit}${branchParam}`,
          {
            headers: { Authorization: `Bearer ${token}` },
            signal,
          }
        );
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(json?.error || `Gagal mengambil data ${spec.displayName}.`);
        }

        const pageRows = Array.isArray(json.rows) ? (json.rows as Record<string, unknown>[]) : [];
        for (const r of pageRows) {
          tableRows.push(splitLongCellsForExcel(r));
        }

        hasMore = Boolean(json.hasMore) && pageRows.length > 0;
        offset += pageRows.length;
        await yieldToUi();
      }

      totalRowsExported += tableRows.length;
      completedSections += 1;

      summaryRows.push({
        Kelompok: spec.layerLabel,
        'Nama Lembar': sheetTitle,
        'Kode Data': spec.table,
        'Jumlah Baris': tableRows.length,
      });

      collectedSheets.push({
        sheetName: sheetTitle,
        rows: tableRows,
      });

      emit({
        currentSectionLabel: `Selesai menyiapkan ${spec.displayName} (${tableRows.length.toLocaleString('id-ID')} baris)`,
      });
    }

    emit({
      phase: 'building',
      currentSectionLabel: 'Menyusun file Excel cadangan...',
      percent: 94,
    });
    await yieldToUi();

    const now = new Date();
    const { fileStamp, readable } = formatWibFileTimestamp(now);
    const wb = XLSX.utils.book_new();

    const summaryLabel = branchName ? `${storeName || 'Toko Anda'} — ${branchName}` : (storeName || 'Toko Anda');
    const summarySheetData = [
      {
        Kelompok: 'INFO CADANGAN',
        'Nama Lembar': summaryLabel,
        'Kode Data': `Dibuat pada ${readable}`,
        'Jumlah Baris': totalRowsExported,
      },
      ...summaryRows,
    ];
    const wsSummary = XLSX.utils.json_to_sheet(summarySheetData);
    XLSX.utils.book_append_sheet(wb, wsSummary, 'Ringkasan Backup');

    for (const item of collectedSheets) {
      const ws =
        item.rows.length > 0
          ? XLSX.utils.json_to_sheet(item.rows)
          : XLSX.utils.json_to_sheet([{ Info: 'Belum ada data pada bagian ini.' }]);
      XLSX.utils.book_append_sheet(wb, ws, item.sheetName);
    }

    const safeStoreSlug = (storeName || 'Toko')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 24) || 'Toko';
    const safeBranchSlug = branchName
      ? '_' +
        branchName
          .replace(/[^a-zA-Z0-9_-]+/g, '_')
          .replace(/^_+|_+$/g, '')
          .slice(0, 18)
      : '';
    const fileName = `Backup_Data_${safeStoreSlug}${safeBranchSlug}_${fileStamp}.xlsx`;

    XLSX.writeFile(wb, fileName);

    const doneState: ExportBackupProgress = {
      phase: 'completed',
      currentSectionLabel: `File cadangan berhasil diunduh (${totalRowsExported.toLocaleString('id-ID')} baris).`,
      completedSections: totalSections,
      totalSections,
      totalRowsExported,
      percent: 100,
      fileName,
    };
    onProgress(doneState);
    return doneState;
  } catch (err: unknown) {
    if (signal.aborted) {
      const cancelled: ExportBackupProgress = {
        phase: 'cancelled',
        currentSectionLabel: 'Pengunduhan cadangan dibatalkan.',
        completedSections,
        totalSections,
        totalRowsExported,
        percent: Math.round((completedSections / totalSections) * 90),
      };
      onProgress(cancelled);
      return cancelled;
    }
    const errState: ExportBackupProgress = {
      phase: 'error',
      currentSectionLabel: 'Gagal membuat file cadangan.',
      completedSections,
      totalSections,
      totalRowsExported,
      percent: Math.round((completedSections / totalSections) * 90),
      errorMessage: err instanceof Error ? err.message : 'Terjadi kendala saat menyiapkan file cadangan.',
    };
    onProgress(errState);
    return errState;
  }
}

