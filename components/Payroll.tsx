import React, { useState, useEffect, useMemo } from 'react';
import {
    type SalaryData,
    type EmployeeData,
    type AttendanceData,
    type PayrollRecord,
    type Bonus,
    type Deduction,
    type StoreInfo,
    type ExpenseItem,
    type ExpenseMetadata,
    type ExpenseFundingSource,
    type PaymentMethod,
    type PayrollExpenseLink,
    type CashDrawerState,
    type CashDrawerLog,
    type AccountBalanceMeta,
    type OwnerMonthlyClosing,
    type UserLevel,
} from '../types';
import { TrashIcon, PencilIcon, PrinterIcon, FilterIcon, CalendarDaysIcon, ArrowUturnLeftIcon, ExclamationTriangleIcon } from './Icons';
import Pagination from './Pagination';
import { escapeHtml, resolveStoreBranding } from './storeBrandingUtils';
import {
    getUtcDateStr,
    OWNER_HOLD_ACCOUNT_ID,
    OWNER_HOLD_ACCOUNT_NAME,
    validateCashOutAvailability,
    formatInsufficientCashMessage,
    checkBackdateAgainstOpening,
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
    type PeriodLoadSummary,
} from '../src/utils/supabaseRangeQuery';

const ITEMS_PER_PAGE = 20;

type PayrollTab = 'attendance' | 'summary';

const TABS = [
    { key: 'attendance', label: 'Absensi Kerja' },
    { key: 'summary', label: 'Ringkasan Gaji' },
];

// --- Helper Functions ---
const timeToMinutes = (time: string): number => {
    if (!time || !time.includes(':')) return 0;
    const [hours, minutes] = time.split(':').map(Number);
    return hours * 60 + minutes;
};

const formatCurrency = (amount: number) => new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(amount);
const formatDuration = (totalMinutes: number) => {
    const hours = Math.floor(totalMinutes / 60);
    const minutes = Math.round(totalMinutes % 60);
    return `${hours} Jam ${minutes} Menit`;
};

// --- Modal Components ---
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

const AttendanceFormModal: React.FC<{
    employee: { name: string; salaryId: number, division: string },
    recordToEdit?: AttendanceData,
    onSave: (data: Omit<AttendanceData, 'id'> | AttendanceData) => void,
    onClose: () => void,
    allAttendanceForEmployee: AttendanceData[],
}> = ({ employee, recordToEdit, onSave, onClose, allAttendanceForEmployee }) => {
    const [attendanceDate, setAttendanceDate] = useState(recordToEdit?.date || new Date().toISOString().substring(0, 10));
    const [shift, setShift] = useState<'Pagi' | 'Sore'>(recordToEdit?.shift || 'Pagi');
    const [clockIn, setClockIn] = useState(recordToEdit?.clockIn || '');
    const [clockOut, setClockOut] = useState(recordToEdit?.clockOut || '');
    const [isOvertime, setIsOvertime] = useState(recordToEdit?.isOvertime || false);
    const [overtimeHours, setOvertimeHours] = useState<string>(recordToEdit?.overtimeHours?.toString() || '0');
    const [overtimeMinutes, setOvertimeMinutes] = useState<string>(recordToEdit?.overtimeMinutes?.toString() || '0');
    const [overtimeNotes, setOvertimeNotes] = useState(recordToEdit?.overtimeNotes || '');
    
    useEffect(() => {
        if (!recordToEdit) {
            if (shift === 'Pagi') { setClockIn('09:00'); setClockOut('17:00'); }
            else { setClockIn('17:00'); setClockOut('01:00'); }
        }
    }, [shift, recordToEdit]);
    
    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        const isDuplicateDate = allAttendanceForEmployee.some(
            att => att.date === attendanceDate && att.id !== recordToEdit?.id
        );
        if (isDuplicateDate) {
            alert(`Karyawan ini sudah memiliki data absen pada tanggal ${new Date(attendanceDate).toLocaleDateString('id-ID')}.`);
            return;
        }

        const data = {
            salaryId: employee.salaryId,
            date: attendanceDate,
            shift, clockIn, clockOut, isOvertime,
            overtimeHours: isOvertime ? Number(overtimeHours) : 0,
            overtimeMinutes: isOvertime ? Number(overtimeMinutes) : 0,
            overtimeNotes: isOvertime ? overtimeNotes : '',
        };

        if (recordToEdit) {
            onSave({ ...data, id: recordToEdit.id });
        } else {
            onSave(data);
        }
    };

    return (
        <ReusableModal title={recordToEdit ? `Edit Absen ${employee.name}` : `Tambah Absen ${employee.name}`} onClose={onClose}>
            <form onSubmit={handleSubmit} className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                    <div><label className="block text-sm font-medium text-gray-700">Tanggal Absen</label><input type="date" value={attendanceDate} onChange={e => setAttendanceDate(e.target.value)} className="mt-1 w-full p-2 border rounded-md" /></div>
                    <div><label className="block text-sm font-medium text-gray-700">Shift</label><select value={shift} onChange={e => setShift(e.target.value as 'Pagi' | 'Sore')} className="mt-1 w-full p-2 border bg-white rounded-md"><option value="Pagi">Pagi</option><option value="Sore">Sore</option></select></div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                    <div><label className="block text-sm font-medium text-gray-700">Jam Masuk</label><input type="time" value={clockIn} onChange={e => setClockIn(e.target.value)} className="mt-1 w-full p-2 border rounded-md" /></div>
                    <div><label className="block text-sm font-medium text-gray-700">Jam Keluar</label><input type="time" value={clockOut} onChange={e => setClockOut(e.target.value)} className="mt-1 w-full p-2 border rounded-md" /></div>
                </div>
                <div><label className="flex items-center space-x-2"><input type="checkbox" checked={isOvertime} onChange={e => setIsOvertime(e.target.checked)} className="h-4 w-4 rounded text-pink-600 focus:ring-pink-500" /><span className="text-sm font-medium text-gray-700">Lembur</span></label></div>
                {isOvertime && (<div className="p-4 border rounded-md bg-gray-50 space-y-4"><div className="grid grid-cols-2 gap-4"><div><label className="block text-sm font-medium text-gray-700">Jam Lembur</label><input type="number" value={overtimeHours} onChange={e => setOvertimeHours(e.target.value)} className="mt-1 w-full p-2 border rounded-md" min="0" /></div><div><label className="block text-sm font-medium text-gray-700">Menit Lembur</label><input type="number" value={overtimeMinutes} onChange={e => setOvertimeMinutes(e.target.value)} className="mt-1 w-full p-2 border rounded-md" min="0" max="59" /></div></div><div><label className="block text-sm font-medium text-gray-700">Catatan Lembur</label><textarea value={overtimeNotes} onChange={e => setOvertimeNotes(e.target.value)} rows={2} className="mt-1 w-full p-2 border rounded-md" placeholder="e.g., Menyelesaikan pekerjaan..."></textarea></div></div>)}
                <div className="border-t pt-4 flex justify-end"><button type="submit" className="w-full bg-pink-600 text-white py-2.5 rounded-lg font-bold hover:bg-pink-700">Simpan Absensi</button></div>
            </form>
        </ReusableModal>
    );
};

const AttendanceDetailModal: React.FC<{
    employee: { name: string; salaryId: number, division: string, employeeId: number },
    attendanceRecords: AttendanceData[],
    onClose: () => void,
    onAdd: () => void,
    onEdit: (record: AttendanceData) => void,
    onDelete: (id: number) => void,
}> = ({ employee, attendanceRecords, onClose, onAdd, onEdit, onDelete }) => {
    return (
        <ReusableModal title={`Detail Absensi: ${employee.name}`} onClose={onClose} maxWidth="max-w-3xl">
            <div className="space-y-4">
                <table className="min-w-full text-sm">
                    <thead className="bg-gray-50">
                        <tr>
                            <th className="py-2 px-3 text-left">Tanggal</th>
                            <th className="py-2 px-3 text-left">Shift</th>
                            <th className="py-2 px-3 text-left">Jam Kerja</th>
                            <th className="py-2 px-3 text-left">Lembur</th>
                            <th className="py-2 px-3 text-left">Aksi</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y">
                        {attendanceRecords.map(att => (
                            <tr key={att.id}>
                                <td className="py-2 px-3">{new Date(att.date).toLocaleDateString('id-ID')}</td>
                                <td className="py-2 px-3">{att.shift}</td>
                                <td className="py-2 px-3">{att.clockIn} - {att.clockOut}</td>
                                <td className="py-2 px-3">{att.isOvertime ? `${att.overtimeHours || 0}j ${att.overtimeMinutes || 0}m` : '-'}</td>
                                <td className="py-2 px-3 space-x-2">
                                    <button onClick={() => onEdit(att)} className="p-1 text-blue-600 hover:text-blue-800"><PencilIcon className="h-4 w-4" /></button>
                                    <button onClick={() => onDelete(att.id)} className="p-1 text-red-600 hover:text-red-800"><TrashIcon className="h-4 w-4" /></button>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
                {attendanceRecords.length === 0 && <p className="text-center text-gray-500 py-4">Belum ada data absensi.</p>}
            </div>
            <div className="border-t pt-4 mt-4 flex justify-between">
                <button onClick={onClose} className="bg-gray-200 text-gray-700 px-4 py-2 rounded-lg font-semibold hover:bg-gray-300">Selesai</button>
                <button onClick={onAdd} className="bg-cyan-600 text-white px-4 py-2 rounded-lg font-semibold hover:bg-cyan-700">Tambah Absen</button>
            </div>
        </ReusableModal>
    );
};


const BonusDeductionModal: React.FC<{ type: 'Bonus' | 'Potongan'; onClose: () => void; onSave: (item: Bonus | Deduction) => void; initialData?: Bonus | Deduction; }> = ({ type, onClose, onSave, initialData }) => {
    const [amount, setAmount] = useState(initialData?.amount.toString() || '');
    const [notes, setNotes] = useState(initialData?.notes || '');

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        onSave({ amount: Number(amount), notes });
    };

    return (
        <ReusableModal title={`${initialData ? 'Edit' : 'Tambah'} ${type}`} onClose={onClose} maxWidth="max-w-md">
            <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                    <label className="block text-sm font-medium">Nilai {type} (Rp)</label>
                    <input type="number" value={amount} onChange={e => setAmount(e.target.value)} className="mt-1 w-full p-2 border rounded-md" required min="0" />
                </div>
                <div>
                    <label className="block text-sm font-medium">Catatan</label>
                    <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={3} className="mt-1 w-full p-2 border rounded-md" required></textarea>
                </div>
                <div className="border-t pt-4 flex justify-end">
                    <button type="submit" className="bg-pink-600 text-white py-2 px-6 rounded-lg font-bold hover:bg-pink-700">Simpan</button>
                </div>
            </form>
        </ReusableModal>
    );
};

const SummaryEditModal: React.FC<{
    employee?: EmployeeData | null;
    period: { start: string; end: string };
    initialData: Omit<PayrollRecord, 'id' | 'employeeId' | 'startDate' | 'endDate' | 'totalSalary'>;
    onSave: (bonuses: Bonus[], deductions: Deduction[]) => void;
    onClose: () => void;
}> = ({ employee, period, initialData, onSave, onClose }) => {
    const [bonuses, setBonuses] = useState<Bonus[]>(initialData.bonuses);
    const [deductions, setDeductions] = useState<Deduction[]>(initialData.deductions);
    const [modal, setModal] = useState<{type: 'bonus' | 'deduction', data?: Bonus | Deduction, index?: number} | null>(null);

    const totalBonus = bonuses.reduce((sum, b) => sum + b.amount, 0);
    const totalDeduction = deductions.reduce((sum, d) => sum + d.amount, 0);
    const totalSalary = initialData.baseSalary + initialData.overtimePay + totalBonus - totalDeduction;

    const handleSaveBonusDeduction = (item: Bonus | Deduction) => {
        if (!modal) return;
        if (modal.type === 'bonus') {
            if (modal.index !== undefined) {
                setBonuses(prev => prev.map((b, i) => i === modal.index ? (item as Bonus) : b));
            } else {
                setBonuses(prev => [...prev, item as Bonus]);
            }
        } else {
             if (modal.index !== undefined) {
                setDeductions(prev => prev.map((d, i) => i === modal.index ? (item as Deduction) : d));
            } else {
                setDeductions(prev => [...prev, item as Deduction]);
            }
        }
        setModal(null);
    };
    
    const handleDelete = (type: 'bonus' | 'deduction', index: number) => {
        if (type === 'bonus') {
            if (window.confirm('Anda yakin ingin menghapus bonus ini?')) {
                setBonuses(prev => prev.filter((_, i) => i !== index));
            }
        } else {
            if (window.confirm('Anda yakin ingin menghapus potongan ini?')) {
                setDeductions(prev => prev.filter((_, i) => i !== index));
            }
        }
    };

    return (
        <ReusableModal title="Ringkasan Gaji" onClose={onClose} maxWidth="max-w-2xl">
            {modal && <BonusDeductionModal type={modal.type === 'bonus' ? 'Bonus' : 'Potongan'} onClose={() => setModal(null)} onSave={handleSaveBonusDeduction} initialData={modal.data} />}
            <div className="space-y-4">
                <div className="text-center">
                    <h4 className="font-bold text-lg">{employee?.name || 'Karyawan Dihapus (N/A)'}</h4>
                    <p className="text-sm text-gray-500">Periode: {period.start} s/d {period.end}</p>
                </div>
                <div className="space-y-2">
                    <div className="flex justify-between p-2 rounded bg-gray-50"><span className="text-gray-600">Gaji Pokok</span><span className="font-semibold">{formatCurrency(initialData.baseSalary)}</span></div>
                    <div className="flex justify-between p-2 rounded bg-gray-50"><span className="text-gray-600">Lembur</span><span className="font-semibold">{formatCurrency(initialData.overtimePay)}</span></div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                    <div>
                        <div className="flex justify-between items-center mb-2">
                            <h5 className="font-semibold">Bonus</h5>
                            <button onClick={() => setModal({type: 'bonus'})} className="text-xs bg-cyan-500 text-white px-2 py-1 rounded hover:bg-cyan-600">+ Tambah</button>
                        </div>
                        <div className="space-y-1 text-sm border p-2 rounded min-h-[80px]">
                            {bonuses.map((b, i) => (
                                <div key={i} className="flex justify-between items-center group hover:bg-gray-50 p-1 rounded-md">
                                    <div>
                                        <p className="font-medium">{b.notes}</p>
                                        <p>{formatCurrency(b.amount)}</p>
                                    </div>
                                    <div className="opacity-0 group-hover:opacity-100 transition-opacity">
                                        <button onClick={() => setModal({ type: 'bonus', index: i, data: b })} className="p-1 text-blue-600 hover:text-blue-800"><PencilIcon className="h-4 w-4" /></button>
                                        <button onClick={() => handleDelete('bonus', i)} className="p-1 text-red-600 hover:text-red-800"><TrashIcon className="h-4 w-4" /></button>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                    <div>
                         <div className="flex justify-between items-center mb-2">
                            <h5 className="font-semibold">Potongan</h5>
                            <button onClick={() => setModal({type: 'deduction'})} className="text-xs bg-red-500 text-white px-2 py-1 rounded hover:bg-red-600">+ Tambah</button>
                        </div>
                        <div className="space-y-1 text-sm border p-2 rounded min-h-[80px]">
                            {deductions.map((d, i) => (
                                 <div key={i} className="flex justify-between items-center group hover:bg-gray-50 p-1 rounded-md">
                                    <div>
                                        <p className="font-medium">{d.notes}</p>
                                        <p>({formatCurrency(d.amount)})</p>
                                    </div>
                                    <div className="opacity-0 group-hover:opacity-100 transition-opacity">
                                        <button onClick={() => setModal({ type: 'deduction', index: i, data: d })} className="p-1 text-blue-600 hover:text-blue-800"><PencilIcon className="h-4 w-4" /></button>
                                        <button onClick={() => handleDelete('deduction', i)} className="p-1 text-red-600 hover:text-red-800"><TrashIcon className="h-4 w-4" /></button>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
                <div className="border-t pt-3 mt-3">
                    <div className="flex justify-between items-center text-xl font-bold p-3 bg-pink-50 rounded-lg">
                        <span>Total Gaji</span>
                        <span className="text-pink-600">{formatCurrency(totalSalary)}</span>
                    </div>
                </div>
            </div>
            <div className="border-t pt-4 mt-4 flex justify-end">
                <button onClick={() => onSave(bonuses, deductions)} className="bg-pink-600 text-white py-2 px-8 rounded-lg font-bold hover:bg-pink-700">Simpan</button>
            </div>
        </ReusableModal>
    );
};

// --- Main Payroll Component ---

interface PayrollProps {
    salaries: SalaryData[];
    employees: EmployeeData[];
    attendance: AttendanceData[];
    payrollRecords: PayrollRecord[];
    payrollExpenseLinks?: Record<string, PayrollExpenseLink>;
    expenses?: ExpenseItem[];
    expenseMetadata?: Record<number, ExpenseMetadata>;
    paymentMethods?: PaymentMethod[];
    storeCashSnapshot?: StoreCashSnapshot;
    cashDrawerState?: CashDrawerState;
    cashDrawerLogs?: CashDrawerLog[];
    accountBalancesMeta?: Record<string, AccountBalanceMeta>;
    ownerMonthlyClosings?: OwnerMonthlyClosing[];
    menuPermissions: string[];
    userLevel?: UserLevel;
    isTenantOwner?: boolean;
    storeInfo?: StoreInfo;
    onAddAttendance: (newAttendance: Omit<AttendanceData, 'id'>) => void;
    onUpdateAttendance: (updatedAttendance: AttendanceData) => void;
    onDeleteAttendance: (id: number) => void;
    onBulkDeleteAttendance: (ids: number[]) => void;
    onProcessPayroll: (employeeId: number, startDate: string, endDate: string, baseSalary: number, overtimePay: number, bonuses: Bonus[], deductions: Deduction[], processedAttendance: AttendanceData[]) => void;
    onUpdatePayroll: (updatedRecord: PayrollRecord) => void;
    onRevertPayroll: (payrollRecordId: number) => void;
    onDeletePayrollPermanently: (record: PayrollRecord) => void;
    onBulkDeletePayrollPermanently?: (records: PayrollRecord[]) => Promise<{ ok: boolean; error?: string }>;
    onPayPayrollToExpense?: (payload: {
        records: PayrollRecord[];
        employeeNamesById: Record<number, string>;
        date: string;
        fundingSource: ExpenseFundingSource;
        fundingAccountId?: string;
        fundingAccountName?: string;
        mode: 'combined' | 'per_employee';
        notes?: string;
    }) => Promise<{ ok: boolean; count?: number; error?: string }>;
    onUpdatePayrollPayment?: (
        payrollRecordId: number,
        payload: {
            date: string;
            fundingSource: ExpenseFundingSource;
            fundingAccountId?: string;
            fundingAccountName?: string;
            notes?: string;
        },
        auditMeta?: FinancialAuditMeta
    ) => Promise<boolean>;
    isDemoMode?: boolean;
    isFullPayrollLoaded?: boolean;
    loadedCutoffYmd?: string;
    loadedPayrollRanges?: DateRangeWindow[];
    onLoadPayrollPeriod?: (params: { startDate?: string; endDate?: string; loadAll?: boolean }) => Promise<PeriodLoadSummary>;
}

const Payroll: React.FC<PayrollProps> = ({
    salaries,
    employees,
    attendance,
    payrollRecords,
    payrollExpenseLinks = {},
    expenses = [],
    expenseMetadata = {},
    paymentMethods = [],
    storeCashSnapshot,
    cashDrawerState,
    cashDrawerLogs = [],
    accountBalancesMeta,
    ownerMonthlyClosings = [],
    menuPermissions,
    userLevel,
    isTenantOwner = false,
    storeInfo,
    onAddAttendance,
    onUpdateAttendance,
    onDeleteAttendance,
    onBulkDeleteAttendance,
    onProcessPayroll,
    onUpdatePayroll,
    onRevertPayroll,
    onDeletePayrollPermanently,
    onBulkDeletePayrollPermanently,
    onPayPayrollToExpense,
    onUpdatePayrollPayment,
    isDemoMode = false,
    isFullPayrollLoaded = true,
    loadedCutoffYmd = '',
    loadedPayrollRanges = [],
    onLoadPayrollPeriod,
}) => {
    const accessibleTabs = useMemo(() => TABS.filter(tab => menuPermissions.includes(`payroll/${tab.key}`)), [menuPermissions]);
    const canEditPayrollPayment = Boolean(
        onUpdatePayrollPayment &&
            (isDemoMode || isTenantOwner || userLevel === 'Admin' || userLevel === 'Office' || userLevel === 'Kasir')
    );
    const [activeTab, setActiveTab] = useState<string>(accessibleTabs.length > 0 ? accessibleTabs[0].key : '');

    // Modals state for Attendance tab
    const [detailModalEmployee, setDetailModalEmployee] = useState<any | null>(null);
    const [formModalState, setFormModalState] = useState<{ isOpen: boolean; employee: any, recordToEdit?: AttendanceData }>({ isOpen: false, employee: null });
    
    // Summary tab state
    const [isFilterVisible, setIsFilterVisible] = useState(true);
    const [filterEmployeeId, setFilterEmployeeId] = useState('');
    const [filterStartDate, setFilterStartDate] = useState('');
    const [filterEndDate, setFilterEndDate] = useState('');
    const [summaryModal, setSummaryModal] = useState<{ isOpen: boolean; data: any | null; isEditing: boolean }>({ isOpen: false, data: null, isEditing: false });
    const [currentPage, setCurrentPage] = useState(1);
    const [selectedPayrollIds, setSelectedPayrollIds] = useState<number[]>([]);
    const [deleteConfirmRecords, setDeleteConfirmRecords] = useState<PayrollRecord[] | null>(null);
    const [isDeletingPayroll, setIsDeletingPayroll] = useState(false);
    const [payrollNotice, setPayrollNotice] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
    const [isLoadingPeriod, setIsLoadingPeriod] = useState(false);
    const [periodNotice, setPeriodNotice] = useState<string | null>(null);

    // P1.5: Catat Gaji ke Pengeluaran modal state
    const bankAccounts = useMemo(
        () => (paymentMethods || []).filter(pm => pm.type !== 'Tunai'),
        [paymentMethods]
    );
    const [payExpenseRecords, setPayExpenseRecords] = useState<PayrollRecord[] | null>(null);
    const [payDate, setPayDate] = useState<string>(getUtcDateStr());
    const [payFundingSource, setPayFundingSource] = useState<ExpenseFundingSource>('Transfer Bank');
    const [payFundingAccountId, setPayFundingAccountId] = useState<string>('');
    const [payMode, setPayMode] = useState<'combined' | 'per_employee'>('combined');
    const [payNotes, setPayNotes] = useState<string>('');
    const [isSubmittingPayExpense, setIsSubmittingPayExpense] = useState<boolean>(false);
    const [payExpenseError, setPayExpenseError] = useState<string | null>(null);

    // Prioritas 2: Edit sumber dana / tanggal bayar gaji yang sudah masuk Pengeluaran
    const [editingPayRecord, setEditingPayRecord] = useState<PayrollRecord | null>(null);
    const [editPayDate, setEditPayDate] = useState<string>(getUtcDateStr());
    const [editPayFundingSource, setEditPayFundingSource] = useState<ExpenseFundingSource>('Transfer Bank');
    const [editPayFundingAccountId, setEditPayFundingAccountId] = useState<string>('');
    const [editPayNotes, setEditPayNotes] = useState<string>('');
    const [editPayReason, setEditPayReason] = useState<string>('');
    const [showEditPayWarningConfirm, setShowEditPayWarningConfirm] = useState<boolean>(false);
    const [editPayError, setEditPayError] = useState<string | null>(null);
    const [isUpdatingPayExpense, setIsUpdatingPayExpense] = useState<boolean>(false);

    const isFilterPeriodCovered = useMemo(() => {
        if (isDemoMode || isFullPayrollLoaded) return true;
        if (!filterStartDate) return true;
        return isDateRangeCovered(filterStartDate, filterEndDate || undefined, loadedCutoffYmd, loadedPayrollRanges, isFullPayrollLoaded);
    }, [isDemoMode, isFullPayrollLoaded, filterStartDate, filterEndDate, loadedCutoffYmd, loadedPayrollRanges]);

    useEffect(() => {
        if (isDemoMode || isFullPayrollLoaded || !onLoadPayrollPeriod) return;
        if (!filterStartDate || isFilterPeriodCovered) return;
        const effectiveEnd = filterEndDate || new Date().toISOString().substring(0, 10);
        if (effectiveEnd < filterStartDate) return;

        let cancelled = false;
        const timer = window.setTimeout(async () => {
            if (cancelled) return;
            setIsLoadingPeriod(true);
            setPeriodNotice(null);
            try {
                const res = await onLoadPayrollPeriod({ startDate: filterStartDate, endDate: effectiveEnd });
                if (!cancelled && res.message) setPeriodNotice(res.message);
            } finally {
                if (!cancelled) setIsLoadingPeriod(false);
            }
        }, 300);

        return () => {
            cancelled = true;
            window.clearTimeout(timer);
        };
    }, [isDemoMode, isFullPayrollLoaded, filterStartDate, filterEndDate, isFilterPeriodCovered, onLoadPayrollPeriod]);

    const handleLoadPayrollPeriodClick = async (loadAll = false) => {
        if (isDemoMode || !onLoadPayrollPeriod) return;
        setIsLoadingPeriod(true);
        setPeriodNotice(null);
        try {
            const res = loadAll
                ? await onLoadPayrollPeriod({ loadAll: true })
                : await onLoadPayrollPeriod({ startDate: filterStartDate, endDate: filterEndDate || undefined });
            if (res.message) setPeriodNotice(res.message);
        } finally {
            setIsLoadingPeriod(false);
        }
    };

    useEffect(() => {
        if (accessibleTabs.length > 0 && !accessibleTabs.some(t => t.key === activeTab)) {
            setActiveTab(accessibleTabs[0].key);
        }
    }, [accessibleTabs, activeTab]);
    
    useEffect(() => {
        setCurrentPage(1);
    }, [activeTab, filterEmployeeId, filterStartDate, filterEndDate]);

    const employeesWithSalary = useMemo(() => {
        return salaries.map(salary => {
            const employee = employees.find(emp => emp.id === salary.employeeId);
            return {
                salaryId: salary.id,
                employeeId: salary.employeeId,
                name: employee?.name || 'Karyawan Tidak Ditemukan',
                division: employee?.division || 'N/A',
            };
        }).sort((a,b) => a.name.localeCompare(b.name));
    }, [salaries, employees]);

    const availableAttendance = useMemo(() => {
        const processedAttendanceIds = new Set(
            payrollRecords.flatMap(record =>
                Array.isArray(record.processedAttendance) ? record.processedAttendance.map(att => att.id) : []
            )
        );
        return attendance.filter(att => !processedAttendanceIds.has(att.id));
    }, [attendance, payrollRecords]);

    const handleSaveAttendance = (data: Omit<AttendanceData, 'id'> | AttendanceData) => {
        if ('id' in data) {
            onUpdateAttendance(data);
        } else {
            onAddAttendance(data);
        }
        setFormModalState({ isOpen: false, employee: null });
        // After saving, reopen the detail modal to see the changes
        const updatedEmployee = employeesWithSalary.find(e => e.salaryId === data.salaryId);
        if(updatedEmployee) setDetailModalEmployee(updatedEmployee);
    };

    const handleDeleteSingleAttendance = (id: number) => {
        if (window.confirm('Yakin ingin menghapus data absen ini?')) {
            onDeleteAttendance(id);
        }
    };
    
    const handleResetAttendance = (employeeId: number) => {
        if(window.confirm('Anda Yakin ingin mereset semua Absen Ini?')) {
            const attendanceIdsToDelete = availableAttendance
                .filter(att => {
                    const salary = salaries.find(s => s.id === att.salaryId);
                    return salary?.employeeId === employeeId;
                })
                .map(att => att.id);
            if (attendanceIdsToDelete.length > 0) {
                onBulkDeleteAttendance(attendanceIdsToDelete);
            } else {
                alert('Tidak ada data absensi untuk direset.');
            }
        }
    };

    const handleAmbilAbsen = () => {
        if (!filterEmployeeId || !filterStartDate || !filterEndDate) {
            alert('Silakan pilih karyawan dan tentukan periode tanggal.');
            return;
        }

        const employeeSalaryInfo = salaries.find(s => s.employeeId === Number(filterEmployeeId));
        if (!employeeSalaryInfo) {
            alert('Data gaji untuk karyawan ini tidak ditemukan.');
            return;
        }

        const filteredAttendance = availableAttendance.filter(a => {
            const salaryData = salaries.find(s => s.id === a.salaryId);
            return salaryData && salaryData.employeeId === Number(filterEmployeeId) && a.date >= filterStartDate && a.date <= filterEndDate;
        });

        if (filteredAttendance.length === 0) {
            alert('Tidak ada data absensi pada periode yang dipilih.');
            return;
        }
        
        let baseSalary = 0;
        let overtimePay = 0;

        filteredAttendance.forEach(att => {
            const clockInMinutes = timeToMinutes(att.clockIn);
            let clockOutMinutes = timeToMinutes(att.clockOut);
            
            // Handle overnight shifts
            if (clockOutMinutes < clockInMinutes) {
                clockOutMinutes += 24 * 60; // Add 24 hours
            }

            const durationMinutes = clockOutMinutes - clockInMinutes;
            baseSalary += (durationMinutes / 60) * employeeSalaryInfo.regularRate;

            if (att.isOvertime) {
                const overtimeTotalMinutes = (att.overtimeHours || 0) * 60 + (att.overtimeMinutes || 0);
                overtimePay += (overtimeTotalMinutes / 60) * employeeSalaryInfo.overtimeRate;
            }
        });
        
        setSummaryModal({
            isOpen: true, isEditing: false,
            data: {
                employeeId: Number(filterEmployeeId),
                startDate: filterStartDate,
                endDate: filterEndDate,
                baseSalary,
                overtimePay,
                bonuses: [],
                deductions: [],
                processedAttendance: filteredAttendance,
            }
        });
    };

    const handleSavePayroll = (bonuses: Bonus[], deductions: Deduction[]) => {
        if (!summaryModal.data) return;
        
        if (summaryModal.isEditing) {
            const updatedRecord = { ...summaryModal.data, bonuses, deductions, totalSalary: summaryModal.data.baseSalary + summaryModal.data.overtimePay + bonuses.reduce((s,b) => s+b.amount, 0) - deductions.reduce((s,d) => s+d.amount, 0) };
            onUpdatePayroll(updatedRecord);
        } else {
            onProcessPayroll(
                summaryModal.data.employeeId,
                summaryModal.data.startDate,
                summaryModal.data.endDate,
                summaryModal.data.baseSalary,
                summaryModal.data.overtimePay,
                bonuses,
                deductions,
                summaryModal.data.processedAttendance,
            );
        }
        setSummaryModal({ isOpen: false, data: null, isEditing: false });
    };
    
    const handleEditPayroll = (record: PayrollRecord) => {
        setSummaryModal({ isOpen: true, isEditing: true, data: record });
    };

    const handlePrintPayslip = (record: PayrollRecord) => {
        const employee = employees.find(e => e.id === record.employeeId);
        const employeeName = employee?.name || 'Karyawan Dihapus (N/A)';
        const attendanceList = Array.isArray(record.processedAttendance) ? record.processedAttendance : [];
        let totalWorkMinutes = 0;
        attendanceList.forEach(att => {
            const clockInMinutes = timeToMinutes(att.clockIn);
            let clockOutMinutes = timeToMinutes(att.clockOut);
            if (clockOutMinutes < clockInMinutes) { clockOutMinutes += 24 * 60; }
            totalWorkMinutes += clockOutMinutes - clockInMinutes;
        });
        const workDurationText = `(${formatDuration(totalWorkMinutes)})`;
        let totalOvertimeMinutes = 0;
        attendanceList.forEach(att => {
            if (att.isOvertime) { totalOvertimeMinutes += (att.overtimeHours || 0) * 60 + (att.overtimeMinutes || 0); }
        });
        const overtimeDurationText = `(${formatDuration(totalOvertimeMinutes)})`;
        const totalBonus = (record.bonuses || []).reduce((sum, b) => sum + b.amount, 0);
        const totalDeduction = (record.deductions || []).reduce((sum, d) => sum + d.amount, 0);
        const totalPendapatan = record.baseSalary + record.overtimePay + totalBonus;
        const renderBonusRows = () => (record.bonuses || []).map(b => `<tr><td>${escapeHtml(b.notes)}</td><td class="currency">${formatCurrency(b.amount)}</td></tr>`).join('');
        const renderDeductionRows = () => (record.deductions || []).map(d => `<tr><td>${escapeHtml(d.notes)}</td><td class="currency">(${formatCurrency(d.amount)})</td></tr>`).join('');
        const brand = resolveStoreBranding(storeInfo);
        const storeName = escapeHtml(brand.displayName);
        const storeSubLines = [
            brand.address ? escapeHtml(brand.address) : '',
            brand.phone ? `Telp/WA: ${escapeHtml(brand.phone)}` : '',
        ].filter(Boolean).join('<br/>');
        const content = `<html><head><title>Slip Gaji - ${escapeHtml(employeeName)}</title><style>body{font-family:sans-serif;font-size:10pt;color:#333}.container{width:100%;max-width:800px;margin:auto}.header{display:flex;justify-content:space-between;align-items:flex-start;padding-bottom:10px;border-bottom:2px solid #000}.header-left h1{font-size:18pt;font-weight:bold;margin:0;line-height:1}.header-left p{font-size:9pt;margin:4px 0 0 0;line-height:1.3}.header-right{text-align:right}.header-right h2{font-size:16pt;font-weight:bold;margin:0}.header-right p{font-size:10pt;margin:2px 0 0 0}.content{margin-top:10px}table{width:100%;border-collapse:collapse;margin-bottom:20px}th,td{padding:6px;text-align:left}th{background-color:#f2f2f2;border-bottom:1px solid #ccc}.details-table td{border-bottom:1px solid #eee}.currency{text-align:right}.summary-section{margin-top:10px;padding-top:10px;border-top:1px solid #ccc}.summary-item{display:flex;justify-content:space-between;padding:4px 0}.total{font-weight:bold;font-size:12pt}.duration-text{font-size:8pt;color:#555;display:block}</style></head><body><div class="container"><div class="header"><div class="header-left"><h1>${storeName}</h1>${storeSubLines ? `<p>${storeSubLines}</p>` : ''}</div><div class="header-right"><h2>SLIP GAJI</h2><p><strong>${escapeHtml(employeeName)}</strong></p><p>Periode: ${new Date(record.startDate).toLocaleDateString('id-ID')} - ${new Date(record.endDate).toLocaleDateString('id-ID')}</p></div></div><div class="content"><div style="display:flex;justify-content:space-between;gap:30px"><div style="flex:1"><h3>Pendapatan</h3><table class="details-table"><tbody><tr><td>Gaji Pokok <span class="duration-text">${workDurationText}</span></td><td class="currency">${formatCurrency(record.baseSalary)}</td></tr><tr><td>Lembur <span class="duration-text">${overtimeDurationText}</span></td><td class="currency">${formatCurrency(record.overtimePay)}</td></tr>${renderBonusRows()}<tr style="font-weight:bold;background-color:#f9f9f9"><td>Total Pendapatan</td><td class="currency">${formatCurrency(totalPendapatan)}</td></tr></tbody></table></div><div style="flex:1"><h3>Potongan</h3><table class="details-table"><tbody>${renderDeductionRows()}<tr style="font-weight:bold;background-color:#f9f9f9"><td>Total Potongan</td><td class="currency">(${formatCurrency(totalDeduction)})</td></tr></tbody></table></div></div><div class="summary-section"><div class="summary-item total" style="background-color:#f0f0f0;padding:10px;border-radius:5px"><span>GAJI BERSIH (Take Home Pay)</span><span>${formatCurrency(record.totalSalary)}</span></div></div></div></div></body></html>`;
        const printWindow = window.open('', '_blank');
        if (printWindow) { printWindow.document.write(content); printWindow.document.close(); printWindow.focus(); setTimeout(() => { printWindow.print(); printWindow.close(); }, 250); }
    };
    
    const filteredPayrollRecords = useMemo(() => {
        return payrollRecords
            .filter(record => {
                if (filterEmployeeId && record.employeeId !== Number(filterEmployeeId)) return false;
                if (filterStartDate && record.endDate < filterStartDate) return false;
                if (filterEndDate && record.startDate > filterEndDate) return false;
                return true;
            })
            .sort((a, b) => new Date(b.endDate).getTime() - new Date(a.endDate).getTime());
    }, [payrollRecords, filterEmployeeId, filterStartDate, filterEndDate]);

    const paginatedPayrollRecords = useMemo(() => {
        const startIndex = (currentPage - 1) * ITEMS_PER_PAGE;
        return filteredPayrollRecords.slice(startIndex, startIndex + ITEMS_PER_PAGE);
    }, [filteredPayrollRecords, currentPage]);

    const handleResetFilters = () => {
        setFilterEmployeeId('');
        setFilterStartDate('');
        setFilterEndDate('');
    };

    const handleRevertClick = (recordId: number) => {
        const linked = payrollExpenseLinks[String(recordId)];
        const confirmMsg = linked
            ? `PERHATIAN: Slip gaji ini sudah tercatat ke Pengeluaran pada ${linked.paidDate} (${linked.fundingAccountName || linked.fundingSource}). Mengembalikan ke absen TIDAK akan menghapus transaksi Pengeluaran secara otomatis agar saldo kas tetap sinkron — hapus manual di menu Pengeluaran jika pembayaran dibatalkan.\n\nLanjutkan mengembalikan riwayat gaji ini ke daftar absen?`
            : 'Anda yakin ingin mengembalikan riwayat gaji ini? Tindakan ini akan menghapus catatan gaji dan mengembalikan data absensi ke daftar absensi kerja.';
        if (window.confirm(confirmMsg)) {
            onRevertPayroll(recordId);
        }
    };

    const openPayExpenseModal = (records: PayrollRecord[]) => {
        const eligible = records.filter(
            (r) => !payrollExpenseLinks[String(r.id)] && Number(r.totalSalary || 0) > 0
        );
        if (eligible.length === 0) {
            setPayrollNotice({
                type: 'error',
                message: 'Slip gaji yang dipilih sudah tercatat ke Pengeluaran atau bernilai Rp 0.',
            });
            return;
        }
        setPayExpenseRecords(eligible);
        setPayDate(getUtcDateStr());
        setPayMode('combined');
        setPayNotes('');
        setPayExpenseError(null);
        if (bankAccounts.length > 0) {
            setPayFundingSource('Transfer Bank');
            setPayFundingAccountId(bankAccounts[0].id);
        } else {
            setPayFundingSource('Kas Laci');
            setPayFundingAccountId('');
        }
    };

    const payModalTotalAmount = useMemo(
        () => (payExpenseRecords || []).reduce((sum, r) => sum + Number(r.totalSalary || 0), 0),
        [payExpenseRecords]
    );

    const selectedPayBankAccount = useMemo(
        () => bankAccounts.find(b => b.id === payFundingAccountId),
        [bankAccounts, payFundingAccountId]
    );

    const payCashValidation = useMemo(() => {
        if (!storeCashSnapshot || !payExpenseRecords || payExpenseRecords.length === 0) return null;
        return validateCashOutAvailability(storeCashSnapshot, {
            fundingSource: payFundingSource,
            fundingAccountId:
                payFundingSource === 'Transfer Bank'
                    ? selectedPayBankAccount?.id
                    : payFundingSource === 'Kas Dipegang Owner'
                    ? OWNER_HOLD_ACCOUNT_ID
                    : undefined,
            fundingAccountName:
                payFundingSource === 'Transfer Bank'
                    ? selectedPayBankAccount?.name
                    : payFundingSource === 'Kas Dipegang Owner'
                    ? OWNER_HOLD_ACCOUNT_NAME
                    : 'Kas Laci',
            amount: payModalTotalAmount,
        });
    }, [storeCashSnapshot, payExpenseRecords, payFundingSource, selectedPayBankAccount, payModalTotalAmount]);

    const handleSubmitPayExpense = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!onPayPayrollToExpense || !payExpenseRecords || payExpenseRecords.length === 0) return;
        if (payFundingSource === 'Transfer Bank' && !selectedPayBankAccount) {
            setPayExpenseError('Pilih rekening bank tujuan pembayaran terlebih dahulu.');
            return;
        }
        if (payCashValidation && !payCashValidation.ok) {
            setPayExpenseError(
                formatInsufficientCashMessage(
                    payCashValidation.accountLabel,
                    payCashValidation.availableBalance,
                    payCashValidation.requiredAmount
                )
            );
            return;
        }
        const resolvedPayDate = payDate || getUtcDateStr();
        const backdateCheck = checkBackdateAgainstOpening({
            txDate: resolvedPayDate,
            fundingSource: payFundingSource,
            fundingAccountId:
                payFundingSource === 'Transfer Bank'
                    ? selectedPayBankAccount?.id
                    : payFundingSource === 'Kas Dipegang Owner'
                    ? OWNER_HOLD_ACCOUNT_ID
                    : undefined,
            fundingAccountName:
                payFundingSource === 'Transfer Bank'
                    ? selectedPayBankAccount?.name
                    : payFundingSource === 'Kas Dipegang Owner'
                    ? OWNER_HOLD_ACCOUNT_NAME
                    : 'Kas Laci',
            cashDrawerState,
            accountBalancesMeta,
            paymentMethods,
        });
        if (backdateCheck.isBackdated && !window.confirm(backdateCheck.warningMessage)) {
            return;
        }
        setIsSubmittingPayExpense(true);
        setPayExpenseError(null);
        try {
            const employeeNamesById: Record<number, string> = {};
            employees.forEach((emp) => {
                employeeNamesById[emp.id] = emp.name;
            });
            const res = await onPayPayrollToExpense({
                records: payExpenseRecords,
                employeeNamesById,
                date: payDate || getUtcDateStr(),
                fundingSource: payFundingSource,
                fundingAccountId:
                    payFundingSource === 'Transfer Bank'
                        ? selectedPayBankAccount?.id
                        : payFundingSource === 'Kas Dipegang Owner'
                        ? OWNER_HOLD_ACCOUNT_ID
                        : undefined,
                fundingAccountName:
                    payFundingSource === 'Transfer Bank'
                        ? selectedPayBankAccount?.name
                        : payFundingSource === 'Kas Dipegang Owner'
                        ? OWNER_HOLD_ACCOUNT_NAME
                        : 'Kas Laci',
                mode: payExpenseRecords.length > 1 ? payMode : 'per_employee',
                notes: payNotes,
            });
            if (!res.ok) {
                setPayExpenseError(res.error || 'Gagal mencatat pembayaran gaji ke Pengeluaran.');
                return;
            }
            const paidIds = new Set(payExpenseRecords.map(r => r.id));
            setSelectedPayrollIds(prev => prev.filter(id => !paidIds.has(id)));
            setPayrollNotice({
                type: 'success',
                message: `${res.count || payExpenseRecords.length} slip gaji berhasil dicatat ke Pengeluaran (kategori Gaji Karyawan${payExpenseRecords.length > 1 ? `, mode ${payMode === 'combined' ? '1 transaksi gabungan' : 'terpisah per karyawan'}` : ''}) & otomatis sinkron ke Arus Kas.`,
            });
            setPayExpenseRecords(null);
        } finally {
            setIsSubmittingPayExpense(false);
        }
    };

    const editingPayContext = useMemo(() => {
        if (!editingPayRecord) return null;
        const link = payrollExpenseLinks[String(editingPayRecord.id)];
        if (!link) return null;
        const linkedExp = expenses.find(e => e.id === link.expenseId);
        const linkedMeta = expenseMetadata[link.expenseId];
        const batchKeys = Object.keys(payrollExpenseLinks).filter(
            k => payrollExpenseLinks[k]?.expenseId === link.expenseId
        );
        const batchTotal =
            linkedExp?.amount ||
            batchKeys.reduce((sum, k) => sum + Number(payrollExpenseLinks[k]?.amount || 0), 0) ||
            Number(link.amount || editingPayRecord.totalSalary || 0);
        const currentFunding: ExpenseFundingSource = linkedMeta?.fundingSource || link.fundingSource || 'Kas Laci';
        const currentAccId =
            currentFunding === 'Transfer Bank'
                ? (linkedMeta?.fundingAccountId ?? link.fundingAccountId ?? '')
                : currentFunding === 'Kas Dipegang Owner'
                ? OWNER_HOLD_ACCOUNT_ID
                : '';
        const currentAccName = linkedMeta?.fundingAccountName ?? link.fundingAccountName;
        const currentDate = linkedExp?.date || link.paidDate;
        return {
            link,
            linkedExp,
            linkedMeta,
            batchCount: Math.max(1, batchKeys.length),
            batchTotal,
            currentFunding,
            currentAccId,
            currentAccName,
            currentDate,
        };
    }, [editingPayRecord, payrollExpenseLinks, expenses, expenseMetadata]);

    const openEditPayExpenseModal = (record: PayrollRecord) => {
        const link = payrollExpenseLinks[String(record.id)];
        if (!link) return;
        const linkedExp = expenses.find(e => e.id === link.expenseId);
        const linkedMeta = expenseMetadata[link.expenseId];
        const currentFunding: ExpenseFundingSource = linkedMeta?.fundingSource || link.fundingSource || 'Kas Laci';
        const currentAccId = linkedMeta?.fundingAccountId ?? link.fundingAccountId ?? '';
        setEditingPayRecord(record);
        setEditPayDate(linkedExp?.date || link.paidDate || getUtcDateStr());
        setEditPayFundingSource(currentFunding);
        setEditPayFundingAccountId(
            currentFunding === 'Transfer Bank' ? (currentAccId || bankAccounts[0]?.id || '') : ''
        );
        setEditPayNotes(linkedMeta?.notes || '');
        setEditPayReason('');
        setEditPayError(null);
        setShowEditPayWarningConfirm(false);
    };

    const selectedEditPayBankAccount = useMemo(
        () => bankAccounts.find(b => b.id === editPayFundingAccountId),
        [bankAccounts, editPayFundingAccountId]
    );

    const editPayCashValidation = useMemo(() => {
        if (!storeCashSnapshot || !editingPayContext) return null;
        const nextAccId =
            editPayFundingSource === 'Transfer Bank'
                ? selectedEditPayBankAccount?.id
                : editPayFundingSource === 'Kas Dipegang Owner'
                ? OWNER_HOLD_ACCOUNT_ID
                : undefined;
        const effectivePrevOutflow = resolveEffectivePreviousOutflow({
            previousOutflow: {
                fundingSource: editingPayContext.currentFunding,
                fundingAccountId: editingPayContext.currentAccId || undefined,
                amount: editingPayContext.batchTotal,
                date: editingPayContext.currentDate,
            },
            nextDate: editPayDate,
            nextFundingSource: editPayFundingSource,
            nextFundingAccountId: nextAccId,
            cashDrawerState,
            accountBalancesMeta,
            paymentMethods,
        });
        return validateCashOutAvailability(storeCashSnapshot, {
            fundingSource: editPayFundingSource,
            fundingAccountId: nextAccId,
            fundingAccountName:
                editPayFundingSource === 'Transfer Bank'
                    ? selectedEditPayBankAccount?.name
                    : editPayFundingSource === 'Kas Dipegang Owner'
                    ? OWNER_HOLD_ACCOUNT_NAME
                    : 'Kas Laci',
            amount: editingPayContext.batchTotal,
            previousOutflow: effectivePrevOutflow,
        });
    }, [storeCashSnapshot, editingPayContext, editPayDate, editPayFundingSource, selectedEditPayBankAccount, cashDrawerState, accountBalancesMeta, paymentMethods]);

    const editPayPeriodWarnings = useMemo(() => {
        if (!editingPayContext) return [];
        const nextAccId =
            editPayFundingSource === 'Transfer Bank'
                ? editPayFundingAccountId || ''
                : editPayFundingSource === 'Kas Dipegang Owner'
                ? OWNER_HOLD_ACCOUNT_ID
                : '';
        const changed =
            editPayDate !== editingPayContext.currentDate ||
            editPayFundingSource !== editingPayContext.currentFunding ||
            nextAccId !== (editingPayContext.currentAccId || '');
        if (!changed) return [];
        return detectFinancialPeriodWarnings({
            dates: [editingPayContext.currentDate, editPayDate],
            fundingSource: editPayFundingSource,
            fundingAccountId: nextAccId || undefined,
            fundingAccountName:
                editPayFundingSource === 'Transfer Bank'
                    ? selectedEditPayBankAccount?.name
                    : editPayFundingSource === 'Kas Dipegang Owner'
                    ? OWNER_HOLD_ACCOUNT_NAME
                    : 'Kas Laci',
            previousFundingSource: editingPayContext.currentFunding,
            previousFundingAccountId: editingPayContext.currentAccId || undefined,
            previousFundingAccountName: editingPayContext.currentAccName,
            cashDrawerState,
            cashDrawerLogs,
            accountBalancesMeta,
            ownerMonthlyClosings,
            paymentMethods,
        });
    }, [
        editingPayContext,
        editPayDate,
        editPayFundingSource,
        editPayFundingAccountId,
        selectedEditPayBankAccount,
        cashDrawerState,
        cashDrawerLogs,
        accountBalancesMeta,
        ownerMonthlyClosings,
        paymentMethods,
    ]);

    const submitEditPayExpense = async (confirmedWarnings = false) => {
        if (!editingPayRecord || !editingPayContext || !onUpdatePayrollPayment || isUpdatingPayExpense) return;
        if (!editPayDate) {
            setEditPayError('Tanggal bayar wajib diisi.');
            return;
        }
        if (editPayFundingSource === 'Transfer Bank' && !selectedEditPayBankAccount) {
            setEditPayError('Pilih rekening bank tujuan pembayaran terlebih dahulu.');
            return;
        }
        if (editPayCashValidation && !editPayCashValidation.ok) {
            setEditPayError(
                formatInsufficientCashMessage(
                    editPayCashValidation.accountLabel,
                    editPayCashValidation.availableBalance,
                    editPayCashValidation.requiredAmount
                )
            );
            return;
        }
        if (editPayPeriodWarnings.length > 0 && !confirmedWarnings) {
            setShowEditPayWarningConfirm(true);
            return;
        }
        setIsUpdatingPayExpense(true);
        setEditPayError(null);
        try {
            const ok = await onUpdatePayrollPayment(
                editingPayRecord.id,
                {
                    date: editPayDate,
                    fundingSource: editPayFundingSource,
                    fundingAccountId:
                        editPayFundingSource === 'Transfer Bank'
                            ? selectedEditPayBankAccount?.id
                            : editPayFundingSource === 'Kas Dipegang Owner'
                            ? OWNER_HOLD_ACCOUNT_ID
                            : undefined,
                    fundingAccountName:
                        editPayFundingSource === 'Transfer Bank'
                            ? selectedEditPayBankAccount?.name
                            : editPayFundingSource === 'Kas Dipegang Owner'
                            ? OWNER_HOLD_ACCOUNT_NAME
                            : 'Kas Laci',
                    notes: editPayNotes.trim() || undefined,
                },
                {
                    reason: editPayReason.trim() || undefined,
                    warningAcknowledged: editPayPeriodWarnings,
                }
            );
            if (ok) {
                setPayrollNotice({
                    type: 'success',
                    message:
                        editingPayContext.batchCount > 1
                            ? `Sumber dana & tanggal bayar ${editingPayContext.batchCount} slip gaji gabungan berhasil diperbarui dan disinkronkan.`
                            : 'Sumber dana & tanggal bayar slip gaji berhasil diperbarui dan disinkronkan ke Pengeluaran.',
                });
                setEditingPayRecord(null);
                setShowEditPayWarningConfirm(false);
            }
        } finally {
            setIsUpdatingPayExpense(false);
        }
    };
    
    const PAYROLL_TAB_DESCRIPTIONS: Record<string, string> = {
        attendance: 'Pantau dan perbarui jam kerja reguler serta lembur tiap karyawan per divisi.',
        summary: 'Hitung & cetak slip gaji, lalu klik "Catat ke Kas" agar otomatis masuk Pengeluaran (kategori "Gaji Karyawan") & Arus Kas tanpa pencatatan ganda.',
    };

    // UI RENDER METHODS
    const TabButton: React.FC<{ label: string; tabKey: string; }> = ({ label, tabKey }) => (
        <button
            onClick={() => setActiveTab(tabKey)}
            title={PAYROLL_TAB_DESCRIPTIONS[tabKey]}
            className={`${ activeTab === tabKey ? 'border-pink-500 text-pink-600' : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300' } whitespace-nowrap py-3.5 px-1 border-b-2 font-medium text-sm transition-colors`}
        >
            {label}
        </button>
    );

    const renderAttendanceTab = () => {
        const attendanceSummary = employeesWithSalary.map(emp => {
            const empAttendance = availableAttendance.filter(att => {
                const salary = salaries.find(s => s.id === att.salaryId);
                return salary?.employeeId === emp.employeeId;
            });
            let regularMinutes = 0;
            let overtimeMinutes = 0;
            empAttendance.forEach(att => {
                const clockInMins = timeToMinutes(att.clockIn);
                let clockOutMins = timeToMinutes(att.clockOut);
                if (clockOutMins < clockInMins) clockOutMins += 24 * 60;
                regularMinutes += clockOutMins - clockInMins;
                if (att.isOvertime) {
                    overtimeMinutes += (att.overtimeHours || 0) * 60 + (att.overtimeMinutes || 0);
                }
            });
            return { ...emp, regularMinutes, overtimeMinutes };
        });

        return (
            <div className="overflow-x-auto">
                <table className="min-w-full bg-white">
                    <thead className="bg-gray-50">
                        <tr>
                            <th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase">Nama</th>
                            <th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase">Devisi</th>
                            <th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase">Jumlah Jam Regular</th>
                            <th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase">Jumlah Jam Lembur</th>
                            <th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase">Aksi</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200">
                        {attendanceSummary.map(summary => (
                            <tr key={summary.employeeId}>
                                <td className="py-4 px-4 font-medium">{summary.name}</td>
                                <td className="py-4 px-4">{summary.division}</td>
                                <td className="py-4 px-4">{formatDuration(summary.regularMinutes)}</td>
                                <td className="py-4 px-4">{formatDuration(summary.overtimeMinutes)}</td>
                                <td className="py-4 px-4 space-x-2">
                                    <button
                                        onClick={() => setDetailModalEmployee(summary)}
                                        title="Perbarui catatan jam kerja reguler atau jam lembur karyawan ini"
                                        className="bg-cyan-100 text-cyan-800 px-3 py-1 rounded-md text-xs font-semibold hover:bg-cyan-200"
                                    >
                                        Perbarui
                                    </button>
                                    <button
                                        onClick={() => handleResetAttendance(summary.employeeId)}
                                        title="Kembalikan atau atur ulang catatan jam kerja karyawan ini sesuai aturan yang berlaku"
                                        className="bg-red-100 text-red-800 px-3 py-1 rounded-md text-xs font-semibold hover:bg-red-200"
                                    >
                                        Reset
                                    </button>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        );
    };

    const togglePayrollSelection = (id: number) => {
        setSelectedPayrollIds(prev => (prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]));
    };

    const pagePayrollIds = paginatedPayrollRecords.map(r => r.id);
    const allPagePayrollSelected = pagePayrollIds.length > 0 && pagePayrollIds.every(id => selectedPayrollIds.includes(id));

    const toggleAllPagePayrolls = () => {
        if (allPagePayrollSelected) {
            setSelectedPayrollIds(prev => prev.filter(id => !pagePayrollIds.includes(id)));
        } else {
            setSelectedPayrollIds(prev => Array.from(new Set([...prev, ...pagePayrollIds])));
        }
    };

    const handleConfirmDeletePayroll = async () => {
        if (!deleteConfirmRecords || deleteConfirmRecords.length === 0) return;
        setIsDeletingPayroll(true);
        setPayrollNotice(null);
        try {
            if (onBulkDeletePayrollPermanently) {
                const res = await onBulkDeletePayrollPermanently(deleteConfirmRecords);
                if (!res.ok) {
                    setPayrollNotice({ type: 'error', message: res.error || 'Gagal menghapus ringkasan gaji.' });
                } else {
                    const deletedIds = new Set(deleteConfirmRecords.map(r => r.id));
                    setSelectedPayrollIds(prev => prev.filter(id => !deletedIds.has(id)));
                    setPayrollNotice({
                        type: 'success',
                        message: `${deleteConfirmRecords.length} riwayat gaji dan absensi terkait berhasil dihapus permanen.`,
                    });
                }
            } else {
                for (const rec of deleteConfirmRecords) {
                    onDeletePayrollPermanently(rec);
                }
                const deletedIds = new Set(deleteConfirmRecords.map(r => r.id));
                setSelectedPayrollIds(prev => prev.filter(id => !deletedIds.has(id)));
            }
        } finally {
            setIsDeletingPayroll(false);
            setDeleteConfirmRecords(null);
        }
    };

    const renderSummaryTab = () => {
        const selectedRecords = payrollRecords.filter(r => selectedPayrollIds.includes(r.id));
        const selectedUnlinkedRecords = selectedRecords.filter(
            r => !payrollExpenseLinks[String(r.id)] && Number(r.totalSalary || 0) > 0
        );
        const confirmAttendanceCount = (deleteConfirmRecords || []).reduce(
            (sum, r) => sum + (Array.isArray(r.processedAttendance) ? r.processedAttendance.length : 0),
            0
        );
        const confirmLinkedCount = (deleteConfirmRecords || []).filter(
            r => Boolean(payrollExpenseLinks[String(r.id)])
        ).length;
        return (
        <div>
            <div className="flex flex-wrap justify-between items-center gap-2 mb-4">
                <h3 className="text-lg font-semibold text-gray-700">Ringkasan Gaji Karyawan</h3>
                <div className="flex flex-wrap items-center gap-2">
                    {onPayPayrollToExpense && selectedUnlinkedRecords.length > 0 && (
                        <button
                            type="button"
                            onClick={() => openPayExpenseModal(selectedUnlinkedRecords)}
                            className="flex items-center space-x-1.5 bg-emerald-600 text-white hover:bg-emerald-700 px-3.5 py-2 rounded-lg text-sm font-semibold"
                        >
                            <span>Catat ke Pengeluaran ({selectedUnlinkedRecords.length})</span>
                        </button>
                    )}
                    {selectedRecords.length > 0 && (
                        <button
                            type="button"
                            onClick={() => setDeleteConfirmRecords(selectedRecords)}
                            className="flex items-center space-x-1.5 bg-red-600 text-white hover:bg-red-700 px-3.5 py-2 rounded-lg text-sm font-semibold"
                        >
                            <TrashIcon className="h-4 w-4" />
                            <span>Hapus Permanen ({selectedRecords.length})</span>
                        </button>
                    )}
                    <button onClick={() => setIsFilterVisible(!isFilterVisible)} className="flex items-center space-x-2 text-gray-600 bg-gray-100 hover:bg-gray-200 px-4 py-2 rounded-lg text-sm font-semibold">
                        <FilterIcon className="h-4 w-4" />
                        <span>{isFilterVisible ? 'Sembunyikan' : 'Tampilkan'} Filter</span>
                    </button>
                </div>
            </div>

            {payrollNotice && (
                <div className={`mb-4 px-4 py-3 rounded-lg border text-sm flex items-center justify-between gap-3 ${payrollNotice.type === 'success' ? 'bg-green-50 border-green-200 text-green-800' : 'bg-red-50 border-red-200 text-red-800'}`}>
                    <span>{payrollNotice.message}</span>
                    <button type="button" onClick={() => setPayrollNotice(null)} className="text-xs font-semibold underline">Tutup</button>
                </div>
            )}

            {isFilterVisible && (<div className="bg-gray-50 p-4 rounded-lg mb-6 border"><div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end"><select value={filterEmployeeId} onChange={e => setFilterEmployeeId(e.target.value)} className="p-2 border rounded-md bg-white text-sm"><option value="">Pilih Karyawan</option>{employees.map(e => <option key={e.id} value={e.id}>{e.name}</option>)}</select><input type="date" value={filterStartDate} onChange={e => setFilterStartDate(e.target.value)} className="p-2 border rounded-md text-sm text-gray-500" /><input type="date" value={filterEndDate} onChange={e => setFilterEndDate(e.target.value)} className="p-2 border rounded-md text-sm text-gray-500" /><div className="flex space-x-2 md:col-span-1"><button onClick={handleAmbilAbsen} className="bg-cyan-600 text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-cyan-700 w-full">Ambil Absen</button><button onClick={handleResetFilters} className="bg-gray-200 text-gray-700 px-4 py-2 rounded-lg text-sm font-semibold hover:bg-gray-300 w-full">Reset</button></div></div></div>)}
            <div className="overflow-x-auto"><table className="min-w-full bg-white"><thead className="bg-gray-50"><tr><th className="py-3 px-4 w-10"><input type="checkbox" checked={allPagePayrollSelected} onChange={toggleAllPagePayrolls} aria-label="Pilih semua ringkasan gaji di halaman ini" className="h-4 w-4 rounded border-gray-300 text-pink-600 focus:ring-pink-500" /></th><th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase">Karyawan</th><th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase">Devisi</th><th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase">Periode</th><th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase">Total Gaji</th><th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase">Status Kas</th><th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase">Aksi</th></tr></thead><tbody className="divide-y divide-gray-200">{paginatedPayrollRecords.map(record => { const emp = employees.find(e => e.id === record.employeeId); const isChecked = selectedPayrollIds.includes(record.id); const expenseLink = payrollExpenseLinks[String(record.id)]; return (<tr key={record.id} className={isChecked ? 'bg-pink-50/40' : ''}><td className="py-4 px-4"><input type="checkbox" checked={isChecked} onChange={() => togglePayrollSelection(record.id)} aria-label={`Pilih riwayat gaji ${emp?.name || 'N/A'}`} className="h-4 w-4 rounded border-gray-300 text-pink-600 focus:ring-pink-500" /></td><td className="py-4 px-4 font-medium">{emp?.name || 'Karyawan Dihapus (N/A)'}</td><td className="py-4 px-4">{emp?.division || 'N/A'}</td><td className="py-4 px-4 text-sm">{`${new Date(record.startDate).toLocaleDateString('id-ID')} - ${new Date(record.endDate).toLocaleDateString('id-ID')}`}</td><td className="py-4 px-4 font-semibold">{formatCurrency(record.totalSalary)}</td><td className="py-4 px-4">{expenseLink ? (<div><span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 text-emerald-800">Masuk Pengeluaran</span><p className="text-[11px] text-gray-500 mt-0.5">{expenseLink.paidDate} · {expenseLink.fundingAccountName || expenseLink.fundingSource}</p></div>) : (<span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-800">Belum Masuk Kas</span>)}</td><td className="py-4 px-4"><div className="flex items-center gap-1.5">{onPayPayrollToExpense && !expenseLink && Number(record.totalSalary || 0) > 0 && (<button type="button" onClick={() => openPayExpenseModal([record])} className="px-2.5 py-1 rounded-md text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 whitespace-nowrap" title="Catat pembayaran slip gaji ini ke Pengeluaran Operasional">Catat ke Kas</button>)}{canEditPayrollPayment && expenseLink && (<button type="button" onClick={() => openEditPayExpenseModal(record)} className="px-2.5 py-1 rounded-md text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200 hover:bg-amber-100 whitespace-nowrap" title="Koreksi sumber dana atau tanggal bayar gaji ini">Edit Kas</button>)}<button onClick={() => handleEditPayroll(record)} className="p-1.5 text-gray-500 hover:text-blue-600" title="Edit Bonus/Potongan"><PencilIcon className="h-4 w-4"/></button><button onClick={() => handlePrintPayslip(record)} className="p-1.5 text-gray-500 hover:text-gray-800" title="Cetak Slip Gaji"><PrinterIcon className="h-4 w-4"/></button><button onClick={() => handleRevertClick(record.id)} className="p-1.5 text-gray-500 hover:text-green-600" title="Kembalikan ke Absen"><ArrowUturnLeftIcon className="h-4 w-4" /></button><button onClick={() => setDeleteConfirmRecords([record])} className="p-1.5 text-gray-500 hover:text-red-600" title="Hapus Permanen"><TrashIcon className="h-4 w-4"/></button></div></td></tr>);})}</tbody></table>{filteredPayrollRecords.length === 0 && (<div className="text-center py-16 text-gray-500"><p>Belum ada data gaji yang diproses.</p></div>)}</div>
             <Pagination
                totalItems={filteredPayrollRecords.length}
                itemsPerPage={ITEMS_PER_PAGE}
                currentPage={currentPage}
                onPageChange={setCurrentPage}
            />
            {summaryModal.isOpen && summaryModal.data && (
                <SummaryEditModal
                    employee={employees.find(e => e.id === summaryModal.data.employeeId)}
                    period={{ start: summaryModal.data.startDate, end: summaryModal.data.endDate }}
                    initialData={summaryModal.data}
                    onSave={handleSavePayroll}
                    onClose={() => setSummaryModal({ isOpen: false, data: null, isEditing: false })}
                />
            )}
            {payExpenseRecords && payExpenseRecords.length > 0 && (
                <ReusableModal
                    title={payExpenseRecords.length > 1 ? `Catat Gaji ke Pengeluaran (${payExpenseRecords.length} Karyawan)` : 'Catat Gaji ke Pengeluaran'}
                    onClose={() => { if (!isSubmittingPayExpense) setPayExpenseRecords(null); }}
                    maxWidth="max-w-lg"
                >
                    <form onSubmit={handleSubmitPayExpense} className="space-y-4">
                        <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-sm">
                            <div className="flex justify-between items-center">
                                <span className="text-emerald-900 font-medium">Jumlah Slip Dipilih</span>
                                <span className="font-bold text-emerald-900">{payExpenseRecords.length} karyawan</span>
                            </div>
                            <div className="flex justify-between items-center mt-1">
                                <span className="text-emerald-900 font-medium">Total Gaji Dibayarkan</span>
                                <span className="text-base font-bold text-emerald-700">{formatCurrency(payModalTotalAmount)}</span>
                            </div>
                            <p className="text-[11px] text-emerald-800 mt-1.5">
                                Otomatis masuk kategori <strong>Gaji Karyawan</strong> di Pengeluaran Operasional & memotong saldo sumber dana di Arus Kas.
                            </p>
                        </div>

                        {payExpenseRecords.length > 1 && (
                            <div className="p-3 rounded-lg bg-gray-50 border border-gray-200 space-y-2">
                                <p className="text-xs font-semibold text-gray-700">Format Pencatatan di Daftar Pengeluaran</p>
                                <label className="flex items-start gap-2 text-xs text-gray-800 cursor-pointer">
                                    <input
                                        type="radio"
                                        name="payrollBatchMode"
                                        checked={payMode === 'combined'}
                                        onChange={() => setPayMode('combined')}
                                        className="mt-0.5 text-emerald-600 focus:ring-emerald-500"
                                    />
                                    <span>
                                        <strong>1 Transaksi Gabungan (Rekomendasi)</strong> — Daftar pengeluaran tetap rapi ({payExpenseRecords.length} karyawan diringkas dalam 1 baris total).
                                    </span>
                                </label>
                                <label className="flex items-start gap-2 text-xs text-gray-800 cursor-pointer">
                                    <input
                                        type="radio"
                                        name="payrollBatchMode"
                                        checked={payMode === 'per_employee'}
                                        onChange={() => setPayMode('per_employee')}
                                        className="mt-0.5 text-emerald-600 focus:ring-emerald-500"
                                    />
                                    <span>
                                        <strong>Terpisah per Karyawan</strong> — Membuat {payExpenseRecords.length} baris pengeluaran terpisah (1 baris per orang).
                                    </span>
                                </label>
                            </div>
                        )}

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                                <label className="block text-xs font-semibold text-gray-700 mb-1">Tanggal Bayar</label>
                                <input
                                    type="date"
                                    required
                                    value={payDate}
                                    onChange={(e) => setPayDate(e.target.value)}
                                    className="w-full p-2 border rounded-md text-sm"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-semibold text-gray-700 mb-1">Sumber Dana</label>
                                <select
                                    value={payFundingSource}
                                    onChange={(e) => {
                                        const next = e.target.value as ExpenseFundingSource;
                                        setPayFundingSource(next);
                                        if (next === 'Transfer Bank' && !payFundingAccountId && bankAccounts.length > 0) {
                                            setPayFundingAccountId(bankAccounts[0].id);
                                        }
                                    }}
                                    className="w-full p-2 border rounded-md bg-white text-sm"
                                >
                                    {bankAccounts.length > 0 && <option value="Transfer Bank">Transfer Bank / Rekening Usaha</option>}
                                    <option value="Kas Laci">Kas Laci (Tunai)</option>
                                    <option value="Kas Dipegang Owner">Kas Dipegang Owner (Titipan Toko)</option>
                                </select>
                            </div>
                        </div>

                        {payFundingSource === 'Transfer Bank' && (
                            <div>
                                <label className="block text-xs font-semibold text-gray-700 mb-1">Rekening Pengirim</label>
                                <select
                                    required
                                    value={payFundingAccountId}
                                    onChange={(e) => setPayFundingAccountId(e.target.value)}
                                    className="w-full p-2 border rounded-md bg-white text-sm"
                                >
                                    {bankAccounts.map((acc) => (
                                        <option key={acc.id} value={acc.id}>{acc.name} ({acc.type})</option>
                                    ))}
                                </select>
                            </div>
                        )}

                        {payCashValidation && (
                            <div className={`px-3 py-2 rounded-lg border text-xs ${payCashValidation.ok ? 'bg-gray-50 border-gray-200 text-gray-700' : 'bg-red-50 border-red-200 text-red-700 font-medium'}`}>
                                {payCashValidation.ok ? (
                                    <span>
                                        Saldo tersedia di <strong>{payCashValidation.accountLabel}</strong>: <strong>{formatCurrency(payCashValidation.availableBalance)}</strong>
                                    </span>
                                ) : (
                                    <span>
                                        {formatInsufficientCashMessage(
                                            payCashValidation.accountLabel,
                                            payCashValidation.availableBalance,
                                            payCashValidation.requiredAmount
                                        )}
                                    </span>
                                )}
                            </div>
                        )}

                        <div>
                            <label className="block text-xs font-semibold text-gray-700 mb-1">Catatan (Opsional)</label>
                            <input
                                type="text"
                                value={payNotes}
                                onChange={(e) => setPayNotes(e.target.value)}
                                placeholder="Misal: Transfer gajian periode akhir bulan..."
                                className="w-full p-2 border rounded-md text-sm"
                            />
                        </div>

                        {payExpenseError && (
                            <div className="px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                                {payExpenseError}
                            </div>
                        )}

                        <div className="flex justify-end gap-2 pt-3 border-t">
                            <button
                                type="button"
                                disabled={isSubmittingPayExpense}
                                onClick={() => setPayExpenseRecords(null)}
                                className="px-4 py-2 rounded-lg border text-sm font-medium text-gray-600 hover:bg-gray-50 disabled:opacity-50"
                            >
                                Batal
                            </button>
                            <button
                                type="submit"
                                disabled={isSubmittingPayExpense || (payCashValidation !== null && !payCashValidation.ok)}
                                className="px-5 py-2 rounded-lg bg-emerald-600 text-white text-sm font-bold hover:bg-emerald-700 disabled:opacity-50"
                            >
                                {isSubmittingPayExpense ? 'Mencatat...' : 'Simpan ke Pengeluaran'}
                            </button>
                        </div>
                    </form>
                </ReusableModal>
            )}
            {editingPayRecord && editingPayContext && (
                <ReusableModal
                    title="Koreksi Sumber Dana Gaji"
                    onClose={() => { if (!isUpdatingPayExpense) setEditingPayRecord(null); }}
                    maxWidth="max-w-md"
                >
                    <form
                        onSubmit={(e) => {
                            e.preventDefault();
                            void submitEditPayExpense(false);
                        }}
                        className="space-y-3.5"
                    >
                        <p
                            className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 truncate"
                            title={
                                editingPayContext.batchCount > 1
                                    ? `Batch gabungan (${editingPayContext.batchCount} slip, total ${formatCurrency(editingPayContext.batchTotal)}): semua slip dalam batch ini akan ikut tersinkronisasi.`
                                    : `Nominal ${formatCurrency(editingPayContext.batchTotal)} dikunci; perubahan otomatis sinkron ke Pengeluaran & Arus Kas.`
                            }
                        >
                            {editingPayContext.batchCount > 1
                                ? `Batch gabungan: ${editingPayContext.batchCount} slip (${formatCurrency(editingPayContext.batchTotal)}) ikut tersinkronisasi.`
                                : `Nominal ${formatCurrency(editingPayContext.batchTotal)} dikunci · sinkron ke Pengeluaran.`}
                        </p>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                                <label className="block text-xs font-semibold text-gray-700 mb-1">Tanggal Bayar</label>
                                <input
                                    type="date"
                                    required
                                    value={editPayDate}
                                    onChange={(e) => {
                                        setEditPayDate(e.target.value);
                                        setShowEditPayWarningConfirm(false);
                                    }}
                                    className="w-full p-2 border rounded-md text-sm"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-semibold text-gray-700 mb-1">Sumber Dana</label>
                                <select
                                    value={editPayFundingSource}
                                    onChange={(e) => {
                                        const next = e.target.value as ExpenseFundingSource;
                                        setEditPayFundingSource(next);
                                        setShowEditPayWarningConfirm(false);
                                        if (next === 'Transfer Bank' && !editPayFundingAccountId && bankAccounts.length > 0) {
                                            setEditPayFundingAccountId(bankAccounts[0].id);
                                        }
                                    }}
                                    className="w-full p-2 border rounded-md bg-white text-sm"
                                >
                                    {bankAccounts.length > 0 && <option value="Transfer Bank">Transfer Bank / Rekening</option>}
                                    <option value="Kas Laci">Kas Laci (Tunai)</option>
                                    <option value="Kas Dipegang Owner">Kas Dipegang Owner</option>
                                </select>
                            </div>
                        </div>

                        {editPayFundingSource === 'Transfer Bank' && (
                            <div>
                                <label className="block text-xs font-semibold text-gray-700 mb-1">Rekening Pengirim</label>
                                <select
                                    required
                                    value={editPayFundingAccountId}
                                    onChange={(e) => {
                                        setEditPayFundingAccountId(e.target.value);
                                        setShowEditPayWarningConfirm(false);
                                    }}
                                    className="w-full p-2 border rounded-md bg-white text-sm"
                                >
                                    {bankAccounts.map((acc) => (
                                        <option key={acc.id} value={acc.id}>{acc.name} ({acc.type})</option>
                                    ))}
                                </select>
                            </div>
                        )}

                        {editPayCashValidation && (
                            <div className={`px-3 py-2 rounded-lg border text-xs ${editPayCashValidation.ok ? 'bg-gray-50 border-gray-200 text-gray-700' : 'bg-red-50 border-red-200 text-red-700 font-medium'}`}>
                                {editPayCashValidation.ok ? (
                                    <span>
                                        Saldo tersedia di <strong>{editPayCashValidation.accountLabel}</strong>: <strong>{formatCurrency(editPayCashValidation.availableBalance)}</strong>
                                    </span>
                                ) : (
                                    <span>
                                        {formatInsufficientCashMessage(
                                            editPayCashValidation.accountLabel,
                                            editPayCashValidation.availableBalance,
                                            editPayCashValidation.requiredAmount
                                        )}
                                    </span>
                                )}
                            </div>
                        )}

                        <div>
                            <label className="block text-xs font-semibold text-gray-700 mb-1">Catatan (Opsional)</label>
                            <input
                                type="text"
                                value={editPayNotes}
                                onChange={(e) => setEditPayNotes(e.target.value)}
                                placeholder="Catatan pembayaran gaji..."
                                className="w-full p-2 border rounded-md text-sm"
                            />
                        </div>

                        <div>
                            <label className="block text-xs font-semibold text-gray-700 mb-1">Alasan Koreksi (Opsional)</label>
                            <input
                                type="text"
                                value={editPayReason}
                                onChange={(e) => setEditPayReason(e.target.value)}
                                placeholder="Misal: Salah pilih rekening transfer"
                                className="w-full p-2 border rounded-md text-sm"
                            />
                        </div>

                        {editPayPeriodWarnings.length > 0 && (
                            <div className="p-3 rounded-lg bg-amber-50 border border-amber-300 text-xs text-amber-900 space-y-1.5">
                                <div className="flex items-center gap-1.5 font-semibold">
                                    <ExclamationTriangleIcon className="h-4 w-4 text-amber-600 shrink-0" />
                                    <span>Peringatan Periode Tertutup / Cut-off</span>
                                </div>
                                <ul className="list-disc pl-4 space-y-0.5">
                                    {editPayPeriodWarnings.map((w, idx) => (
                                        <li key={idx}>{w}</li>
                                    ))}
                                </ul>
                                {showEditPayWarningConfirm && (
                                    <p className="font-semibold text-amber-950 pt-1">
                                        Klik &ldquo;Tetap Simpan Koreksi&rdquo; untuk melanjutkan dan mencatat ke log aktivitas.
                                    </p>
                                )}
                            </div>
                        )}

                        {editPayError && (
                            <div className="px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                                {editPayError}
                            </div>
                        )}

                        <div className="flex justify-end gap-2 pt-3 border-t">
                            <button
                                type="button"
                                disabled={isUpdatingPayExpense}
                                onClick={() => setEditingPayRecord(null)}
                                className="px-4 py-2 rounded-lg border text-sm font-medium text-gray-600 hover:bg-gray-50 disabled:opacity-50"
                            >
                                Batal
                            </button>
                            {showEditPayWarningConfirm ? (
                                <button
                                    type="button"
                                    disabled={isUpdatingPayExpense || (editPayCashValidation !== null && !editPayCashValidation.ok)}
                                    onClick={() => void submitEditPayExpense(true)}
                                    className="px-4 py-2 rounded-lg bg-amber-600 text-white text-sm font-bold hover:bg-amber-700 disabled:opacity-50"
                                >
                                    {isUpdatingPayExpense ? 'Menyimpan...' : 'Tetap Simpan Koreksi'}
                                </button>
                            ) : (
                                <button
                                    type="submit"
                                    disabled={isUpdatingPayExpense || (editPayCashValidation !== null && !editPayCashValidation.ok)}
                                    className="px-4 py-2 rounded-lg bg-pink-600 text-white text-sm font-bold hover:bg-pink-700 disabled:opacity-50"
                                >
                                    {isUpdatingPayExpense ? 'Menyimpan...' : 'Simpan Koreksi'}
                                </button>
                            )}
                        </div>
                    </form>
                </ReusableModal>
            )}
            {deleteConfirmRecords && deleteConfirmRecords.length > 0 && (
                <ReusableModal
                    title={deleteConfirmRecords.length > 1 ? `Hapus Permanen ${deleteConfirmRecords.length} Ringkasan Gaji` : 'Hapus Permanen Ringkasan Gaji'}
                    onClose={() => { if (!isDeletingPayroll) setDeleteConfirmRecords(null); }}
                    maxWidth="max-w-lg"
                >
                    <div className="space-y-4">
                        <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-sm text-amber-900 space-y-1.5">
                            <p className="font-semibold">Perhatian sebelum menghapus permanen:</p>
                            <p>
                                Tindakan ini akan menghapus <strong>{deleteConfirmRecords.length} catatan ringkasan gaji</strong> beserta{' '}
                                <strong>{confirmAttendanceCount} baris absensi terkait</strong> secara permanen dan tidak dapat dikembalikan ke daftar absen.
                            </p>
                            {confirmLinkedCount > 0 ? (
                                <p className="text-xs text-red-800 font-semibold bg-red-50 border border-red-200 rounded p-2">
                                    Catatan: {confirmLinkedCount} slip di antaranya sudah masuk ke menu Pengeluaran. Transaksi di menu Pengeluaran TIDAK ikut terhapus otomatis agar saldo kas tetap sinkron (hapus manual di menu Pengeluaran jika pembayaran dibatalkan).
                                </p>
                            ) : (
                                <p className="text-xs text-amber-800">
                                    Catatan Pengeluaran Operasional, Arus Kas, dan Laba Rugi tidak terpengaruh.
                                </p>
                            )}
                        </div>
                        <div className="flex justify-end gap-2 pt-2 border-t">
                            <button
                                type="button"
                                disabled={isDeletingPayroll}
                                onClick={() => setDeleteConfirmRecords(null)}
                                className="px-4 py-2 rounded-lg border text-sm font-medium text-gray-600 hover:bg-gray-50 disabled:opacity-50"
                            >
                                Batal
                            </button>
                            <button
                                type="button"
                                disabled={isDeletingPayroll}
                                onClick={handleConfirmDeletePayroll}
                                className="px-5 py-2 rounded-lg bg-red-600 text-white text-sm font-bold hover:bg-red-700 disabled:opacity-50"
                            >
                                {isDeletingPayroll ? 'Menghapus...' : 'Ya, Hapus Permanen'}
                            </button>
                        </div>
                    </div>
                </ReusableModal>
            )}
        </div>
        );
    };
    
    return (
        <div className="bg-white p-6 rounded-xl shadow-md">
            {detailModalEmployee && (
                <AttendanceDetailModal
                    employee={detailModalEmployee}
                    attendanceRecords={availableAttendance.filter(att => {
                        const salary = salaries.find(s => s.id === att.salaryId);
                        return salary?.employeeId === detailModalEmployee.employeeId;
                    })}
                    onClose={() => setDetailModalEmployee(null)}
                    onAdd={() => {
                        setDetailModalEmployee(null); // Close detail modal first
                        setFormModalState({ isOpen: true, employee: detailModalEmployee });
                    }}
                    onEdit={(record) => {
                        setDetailModalEmployee(null); // Close detail modal first
                        setFormModalState({ isOpen: true, employee: detailModalEmployee, recordToEdit: record });
                    }}
                    onDelete={handleDeleteSingleAttendance}
                />
            )}
            {formModalState.isOpen && (
                 <AttendanceFormModal
                    employee={formModalState.employee}
                    recordToEdit={formModalState.recordToEdit}
                    onClose={() => setFormModalState({ isOpen: false, employee: null })}
                    onSave={handleSaveAttendance}
                    allAttendanceForEmployee={availableAttendance.filter(att => {
                         const salary = salaries.find(s => s.id === att.salaryId);
                         return salary?.employeeId === formModalState.employee.employeeId;
                    })}
                />
            )}
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                    <h2 className="text-xl font-bold text-gray-900">Absensi dan Gaji</h2>
                    <p className="text-xs sm:text-sm text-gray-500 mt-0.5">
                        Kelola jam kerja karyawan serta ringkasan perhitungan gaji per periode.
                    </p>
                </div>
                {!isDemoMode && !isFullPayrollLoaded && onLoadPayrollPeriod && (
                    <div className="flex flex-wrap items-center gap-2 text-xs shrink-0">
                        {!isFilterPeriodCovered && filterStartDate && (
                            <button
                                type="button"
                                disabled={isLoadingPeriod}
                                onClick={() => void handleLoadPayrollPeriodClick(false)}
                                className="px-3 py-1.5 rounded-lg bg-pink-600 text-white font-semibold hover:bg-pink-700 disabled:bg-pink-300"
                            >
                                {isLoadingPeriod ? 'Memuat...' : 'Muat Periode Filter'}
                            </button>
                        )}
                        <button
                            type="button"
                            disabled={isLoadingPeriod}
                            onClick={() => void handleLoadPayrollPeriodClick(true)}
                            title="Muat seluruh riwayat absensi dan perhitungan gaji tanpa batasan tanggal awal"
                            className="px-3 py-1.5 rounded-lg border border-gray-300 bg-white text-gray-700 font-semibold hover:bg-gray-50 disabled:opacity-50"
                        >
                            {isLoadingPeriod ? 'Memuat Riwayat...' : 'Muat Semua Riwayat SDM'}
                        </button>
                    </div>
                )}
            </div>
            {!isDemoMode && (!isFullPayrollLoaded || isLoadingPeriod || periodNotice) && (
                <div className="mt-3 px-3.5 py-2 rounded-lg bg-gray-50 border border-gray-200 text-xs text-gray-600 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                        {isLoadingPeriod && (
                            <span className="h-3.5 w-3.5 rounded-full border-2 border-pink-300 border-t-pink-600 animate-spin inline-block" aria-hidden="true" />
                        )}
                        <span>
                            {isLoadingPeriod
                                ? 'Memuat data absensi & ringkasan gaji dari database...'
                                : periodNotice || `Mode cepat aktif: memuat absensi dan ringkasan gaji sejak ${loadedCutoffYmd || '90 hari terakhir'}. Pilih tanggal periode lama atau klik 'Muat Semua Riwayat SDM' bila perlu.`}
                        </span>
                    </div>
                    {periodNotice && !isLoadingPeriod && (
                        <button type="button" onClick={() => setPeriodNotice(null)} className="text-pink-600 font-semibold hover:underline">
                            Tutup
                        </button>
                    )}
                </div>
            )}
            {accessibleTabs.length > 1 && (
                <>
                    {/* Mobile Tabs (< md): grid 2 kolom rapi seperti Produksi */}
                    <div className="md:hidden grid grid-cols-2 gap-1.5 mt-3 pb-2.5 border-b border-gray-200" role="tablist" aria-label="Tabs SDM">
                        {accessibleTabs.map((tab, idx) => {
                            const isLastOdd = accessibleTabs.length % 2 === 1 && idx === accessibleTabs.length - 1;
                            return (
                                <button
                                    key={tab.key}
                                    type="button"
                                    role="tab"
                                    aria-selected={activeTab === tab.key}
                                    onClick={() => setActiveTab(tab.key)}
                                    title={PAYROLL_TAB_DESCRIPTIONS[tab.key]}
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
                    <div className="hidden md:block border-b border-gray-200 mt-4">
                        <nav className="-mb-px flex space-x-6 overflow-x-auto" aria-label="Tabs">
                            {accessibleTabs.map(tab => <TabButton key={tab.key} label={tab.label} tabKey={tab.key} />)}
                        </nav>
                    </div>
                </>
            )}
            {PAYROLL_TAB_DESCRIPTIONS[activeTab] && (
                <p className="text-xs text-gray-500 mt-2.5">{PAYROLL_TAB_DESCRIPTIONS[activeTab]}</p>
            )}
            <div className="mt-4">
                {activeTab === 'attendance' && renderAttendanceTab()}
                {activeTab === 'summary' && renderSummaryTab()}
            </div>
        </div>
    );
};

export default Payroll;