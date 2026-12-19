import React, { useState, useEffect, useMemo } from 'react';
import {
    type Profile,
    type UserLevel,
    type MenuPermissions,
    type NotificationSettings,
    type StoreInfo,
    type PaymentMethod,
    type ThemeSettings,
    type TenantInfo,
    type PlatformBranding,
    type BranchItem,
    type TenantMenuOverrides,
    type ActivityLogQueryParams,
    type ActivityLogQueryResult,
    type RecordActivityLogInput,
} from '../types';
import { PencilIcon, TrashIcon, PlusCircleIcon, EyeIcon, EyeSlashIcon, SwatchIcon, PhotoIcon, KeyIcon, ShieldCheckIcon, SparklesIcon, UsersIcon, LockClosedIcon } from './Icons';
import BranchesManager from './BranchesManager';
import TenantBillingPanel from './TenantBillingPanel';
import BackupImportPanel from './BackupImportPanel';
import ActivityLogPanel from './ActivityLogPanel';
import DeviceNotificationPanel from './DeviceNotificationPanel';
import LinkedDevicesPanel from './LinkedDevicesPanel';
import OwnerMidtransSettingsPanel from './OwnerMidtransSettingsPanel';
import TenantAddonsHubPanel, { type TenantAddonsSnapshotState } from './TenantAddonsHubPanel';
import type { AddonCode } from '../shared/tenantAiTypes';
import { getCurrentDeviceSessionHeader } from '../src/utils/linkedDevicesClient';
import { ALL_MENU_ITEMS } from '../constants';
import { isTabAllowed, isMenuHiddenByDeveloper, getLockedBadgeLabel, getLockedTooltip } from '../src/utils/planAccess';
import {
    THEME_PRESETS,
    DEFAULT_THEME_SETTINGS,
    normalizeHex,
    isColorLight,
    generatePaletteTriplets,
} from './themeUtils';
import {
    resolveStoreBranding,
    DEFAULT_STORE_FULL_NAME,
    DEFAULT_STORE_SHORT_TITLE,
} from './storeBrandingUtils';
import {
    CHAT_DIVISION_TARGETS,
    DEFAULT_BRANCH_CHAT_SETTINGS,
    fetchBranchChatSettings,
    saveBranchChatSettings,
    triggerManualExpiredChatCleanup,
    type BranchChatSettings,
} from '../src/utils/branchTeamChat';
import {
    AI_LANGUAGE_STYLE_OPTIONS,
    AI_LIMIT_REPLY_VARIANT_OPTIONS,
    BRANCH_TIMEZONE_OPTIONS,
    DAY_OF_WEEK_OPTIONS,
    SCHEDULE_PURPOSE_OPTIONS,
    SCHEDULE_STYLE_PRESET_OPTIONS,
    buildDefaultBranchChatAiSettings,
    buildLocalSchedulePreviewText,
    buildLockedAccessFallback,
    buildMentionLimitReplyPreview,
    fetchBranchChatAiConfig,
    fetchTenantAiSettings,
    normalizeClientChatPreferences,
    normalizeClientScheduleSlot,
    previewBranchScheduleSlot,
    saveBranchChatAiConfig,
    saveTenantAiSettingsClient,
    sanitizeClientBotHandle,
    sendTestBranchScheduleSlot,
    type BranchAiLanguageStyle,
    type BranchAiLimitReplyVariant,
    type BranchAiMentionLimits,
    type BranchAiScheduleSlot,
    type BranchChatAiSettings,
    type BranchShiftItem,
    type BranchTimezone,
    type BranchWeatherSnapshot,
    type EffectiveAiAccessStatus,
    type ScheduleMessageMode,
    type SchedulePurpose,
    type ScheduleStylePreset,
} from '../src/utils/branchChatAi';
import {
    DEFAULT_TENANT_AI_SETTINGS,
    TENANT_AI_MAX_BASE_NAME_LENGTH,
    deriveTenantAiLabels,
    isDefaultBranchBotHandle,
    isDefaultBranchBotName,
    normalizeTenantAiBaseName,
    normalizeTenantAiSettings,
    sanitizeTenantAiBaseNameDraft,
    type TenantAiSettings,
} from '../shared/tenantAiTypes';

const ROLE_DESCRIPTIONS: Record<UserLevel, string> = {
    Kasir: 'Fungsi Office + Pembayaran & input order saat tim office sibuk',
    Office: 'Tim Desain, Layouter, Kreatif + Produksi & operasional kantor',
    Produksi: 'Operator mesin cetak, tim finishing, serta tim delivery',
    Admin: 'Owner / Pengelola utama dengan akses penuh seluruh modul',
};

const COLOUR_VIEWER_SWATCHES: string[][] = [
    ['#be185d', '#db2777', '#ec4899', '#f472b6', '#fbcfe8'],
    ['#b91c1c', '#dc2626', '#ef4444', '#f87171', '#fecaca'],
    ['#c2410c', '#ea580c', '#f97316', '#fb923c', '#fed7aa'],
    ['#b45309', '#d97706', '#f59e0b', '#fbbf24', '#fde68a'],
    ['#047857', '#059669', '#10b981', '#34d399', '#a7f3d0'],
    ['#0f766e', '#0d9488', '#14b8a6', '#2dd4bf', '#99f6e4'],
    ['#0369a1', '#0284c7', '#0ea5e9', '#38bdf8', '#bae6fd'],
    ['#1d4ed8', '#2563eb', '#3b82f6', '#60a5fa', '#bfdbfe'],
    ['#4338ca', '#4f46e5', '#6366f1', '#818cf8', '#c7d2fe'],
    ['#6d28d9', '#7c3aed', '#8b5cf6', '#a78bfa', '#ddd6fe'],
    ['#1e293b', '#334155', '#475569', '#64748b', '#cbd5e1'],
];

// --- Modal Components ---
const EditProfileModal: React.FC<{
    profile: Profile;
    onSave: (data: Profile) => void;
    onClose: () => void;
    isLevelEditable: boolean;
}> = ({ profile, onSave, onClose, isLevelEditable }) => {
    const [formData, setFormData] = useState({
        name: profile.name || '',
        level: profile.level || 'Kasir',
        position: profile.position || '',
    });
    const [error, setError] = useState('');

    const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
        const { name, value } = e.target;
        setFormData(prev => ({ ...prev, [name]: value }));
    };

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (!formData.name.trim()) {
            setError('Silakan isi nama pengguna.');
            return;
        }
        onSave({
            ...profile,
            name: formData.name.trim(),
            level: formData.level as UserLevel,
            position: formData.position.trim() || undefined,
        });
    };

    return (
        <div className="fixed inset-0 bg-black bg-opacity-60 z-50 flex justify-center items-center p-4" onClick={onClose}>
            <div className="bg-white rounded-xl shadow-2xl p-6 w-full max-w-md" onClick={e => e.stopPropagation()}>
                <div className="flex justify-between items-center border-b pb-3 mb-5">
                    <h3 className="text-xl font-bold text-gray-800">Edit Profil Anggota</h3>
                    <button onClick={onClose} className="text-gray-500 hover:text-gray-800 text-2xl leading-none">&times;</button>
                </div>
                <form onSubmit={handleSubmit} className="space-y-4">
                    <div>
                        <label className="block text-sm font-medium text-gray-700">Nama Pengguna</label>
                        <input
                            type="text"
                            name="name"
                            value={formData.name}
                            onChange={handleChange}
                            className="mt-1 w-full p-2 border border-gray-300 rounded-md"
                            required
                        />
                    </div>
                    <div>
                        <label className="block text-sm font-medium text-gray-700">Jabatan / Posisi (Opsional)</label>
                        <input
                            type="text"
                            name="position"
                            value={formData.position}
                            onChange={handleChange}
                            placeholder="Contoh: Desainer, Layouter, Operator, Finishing, Delivery"
                            className="mt-1 w-full p-2 border border-gray-300 rounded-md"
                            maxLength={50}
                        />
                    </div>
                    <div>
                        <label className="block text-sm font-medium text-gray-700">Role / Level Akses</label>
                        <select
                            name="level"
                            value={formData.level}
                            onChange={handleChange}
                            className={`mt-1 w-full p-2 border bg-white rounded-md ${!isLevelEditable && 'bg-gray-100 cursor-not-allowed'}`}
                            required
                            disabled={!isLevelEditable}
                        >
                            <option value="Kasir">Kasir</option>
                            <option value="Office">Office</option>
                            <option value="Produksi">Produksi</option>
                            <option value="Admin">Admin</option>
                        </select>
                        <p className="text-xs text-gray-500 mt-1">
                            {isLevelEditable ? ROLE_DESCRIPTIONS[formData.level as UserLevel] : 'Hanya Admin yang dapat mengubah level pengguna.'}
                        </p>
                    </div>
                    {error && <p className="text-xs text-red-600 bg-red-50 p-2 rounded">{error}</p>}
                    <div className="border-t pt-4 flex justify-end gap-2">
                        <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg border text-sm font-medium text-gray-600 hover:bg-gray-50">Batal</button>
                        <button type="submit" className="bg-pink-600 text-white py-2 px-6 rounded-lg font-bold hover:bg-pink-700">Simpan Perubahan</button>
                    </div>
                </form>
            </div>
        </div>
    );
};

const AddTeamMemberModal: React.FC<{
    branches: BranchItem[];
    tenantInfo: TenantInfo | null;
    existingUsers: Profile[];
    isTenantOwner?: boolean;
    activeBranch?: BranchItem | null;
    onSave: (data: {
        name: string;
        email: string;
        password: string;
        level: UserLevel;
        position?: string;
        branchId?: string;
    }) => Promise<{ ok: boolean; error?: string }>;
    onClose: () => void;
}> = ({ branches, tenantInfo, existingUsers, isTenantOwner = true, activeBranch = null, onSave, onClose }) => {
    const activeBranches = branches.filter((b) => b.isActive);
    const defaultBranchId =
        activeBranch?.id ||
        activeBranches.find((b) => b.isDefault)?.id ||
        activeBranches[0]?.id ||
        '';

    const [name, setName] = useState('');
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [level, setLevel] = useState<UserLevel>('Kasir');
    const [position, setPosition] = useState('');
    const [branchId, setBranchId] = useState(defaultBranchId);
    const [isSaving, setIsSaving] = useState(false);
    const [error, setError] = useState('');

    const lockedBranchId = !isTenantOwner ? (activeBranch?.id || defaultBranchId) : branchId;
    const planCode = (tenantInfo?.plan || 'trial').toLowerCase();
    const isStrictOnePerRole = planCode === 'trial' || planCode === 'basic';
    const roleAlreadyUsed =
        isStrictOnePerRole &&
        existingUsers.some(
            (u) => u.level === level && (!lockedBranchId || !u.branchId || u.branchId === lockedBranchId)
        );

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setError('');
        if (!name.trim() || !email.trim() || password.length < 6) {
            setError('Nama, email valid, dan password minimal 6 karakter wajib diisi.');
            return;
        }
        setIsSaving(true);
        const result = await onSave({
            name: name.trim(),
            email: email.trim().toLowerCase(),
            password,
            level,
            position: position.trim() || undefined,
            ...(lockedBranchId ? { branchId: lockedBranchId } : {}),
        });
        setIsSaving(false);
        if (result.ok) {
            onClose();
        } else {
            setError(result.error || 'Gagal membuat akun anggota tim.');
        }
    };

    return (
        <div className="fixed inset-0 bg-black bg-opacity-60 z-50 flex justify-center items-center p-4" onClick={onClose}>
            <div className="bg-white rounded-xl shadow-2xl p-6 w-full max-w-md" onClick={e => e.stopPropagation()}>
                <div className="flex justify-between items-center border-b pb-3 mb-5">
                    <h3 className="text-xl font-bold text-gray-800">Tambah Anggota Tim</h3>
                    <button onClick={onClose} className="text-gray-500 hover:text-gray-800 text-2xl leading-none">&times;</button>
                </div>
                <form onSubmit={handleSubmit} className="space-y-4" autoComplete="off">
                    <div>
                        <label className="block text-sm font-medium text-gray-700">Nama Lengkap</label>
                        <input
                            type="text"
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            placeholder="Contoh: Rina Desainer"
                            className="mt-1 w-full p-2 border border-gray-300 rounded-md"
                            required
                        />
                    </div>
                    <div>
                        <label className="block text-sm font-medium text-gray-700">Email Login</label>
                        <input
                            type="email"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            placeholder="Contoh: rina@percetakananda.com"
                            className="mt-1 w-full p-2 border border-gray-300 rounded-md"
                            required
                        />
                    </div>
                    <div>
                        <label className="block text-sm font-medium text-gray-700">Password Awal</label>
                        <div className="relative mt-1">
                            <input
                                type={showPassword ? 'text' : 'password'}
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                                placeholder="Minimal 6 karakter"
                                className="w-full p-2 pr-10 border border-gray-300 rounded-md"
                                minLength={6}
                                autoComplete="new-password"
                                required
                            />
                            <button
                                type="button"
                                onClick={() => setShowPassword(p => !p)}
                                className="absolute right-2.5 top-2.5 text-gray-400 hover:text-gray-600"
                                title={showPassword ? 'Sembunyikan' : 'Tampilkan'}
                            >
                                {showPassword ? <EyeSlashIcon className="h-5 w-5" /> : <EyeIcon className="h-5 w-5" />}
                            </button>
                        </div>
                    </div>
                    {(activeBranches.length > 0 || activeBranch) && (
                        <div>
                            <label className="block text-sm font-medium text-gray-700">Penempatan Cabang</label>
                            {isTenantOwner ? (
                                <select
                                    value={branchId}
                                    onChange={(e) => setBranchId(e.target.value)}
                                    className="mt-1 w-full p-2 border border-gray-300 bg-white rounded-md"
                                >
                                    {activeBranches.map((b) => (
                                        <option key={b.id} value={b.id}>
                                            {b.name} ({b.code})
                                        </option>
                                    ))}
                                </select>
                            ) : (
                                <div className="mt-1 w-full p-2 border border-gray-200 bg-gray-100 rounded-md text-sm font-semibold text-gray-700">
                                    {activeBranch ? `${activeBranch.name} (${activeBranch.code})` : 'Cabang Anda'}
                                </div>
                            )}
                            <p className="text-xs text-gray-500 mt-1">
                                {!isTenantOwner
                                    ? 'Admin Cabang hanya dapat menambahkan tim untuk cabang sendiri.'
                                    : isStrictOnePerRole
                                    ? `Paket ${planCode.toUpperCase()} membatasi ketat 1 akun per role (Admin, Kasir, Office, Produksi).`
                                    : `Maksimal ${tenantInfo?.maxUsers ?? 15} akun pada cabang ini.`}
                            </p>
                        </div>
                    )}
                    <div>
                        <label className="block text-sm font-medium text-gray-700">Role / Hak Akses</label>
                        <select
                            value={level}
                            onChange={(e) => setLevel(e.target.value as UserLevel)}
                            className="mt-1 w-full p-2 border border-gray-300 bg-white rounded-md"
                            required
                        >
                            <option value="Kasir">Kasir</option>
                            <option value="Office">Office</option>
                            <option value="Produksi">Produksi</option>
                            <option value="Admin">Admin</option>
                        </select>
                        <p className="text-xs text-gray-500 mt-1">{ROLE_DESCRIPTIONS[level]}</p>
                        {roleAlreadyUsed && (
                            <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 p-2 rounded mt-1">
                                Role {level} sudah terisi. Paket {planCode.toUpperCase()} hanya mengizinkan 1 akun untuk setiap role.
                            </p>
                        )}
                    </div>
                    <div>
                        <label className="block text-sm font-medium text-gray-700">Jabatan / Posisi (Opsional)</label>
                        <input
                            type="text"
                            value={position}
                            onChange={(e) => setPosition(e.target.value)}
                            placeholder="Misal: Desainer, Layouter, Finishing, Delivery"
                            className="mt-1 w-full p-2 border border-gray-300 rounded-md"
                            maxLength={50}
                        />
                    </div>
                    {error && (
                        <div className="text-xs text-red-700 bg-red-50 border border-red-200 p-2.5 rounded-md">
                            {error}
                        </div>
                    )}
                    <div className="border-t pt-4 flex justify-end gap-2">
                        <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg border text-sm font-medium text-gray-600 hover:bg-gray-50">
                            Batal
                        </button>
                        <button
                            type="submit"
                            disabled={isSaving || roleAlreadyUsed}
                            className="bg-pink-600 text-white py-2 px-6 rounded-lg font-bold hover:bg-pink-700 disabled:opacity-50"
                        >
                            {isSaving ? 'Membuat Akun...' : 'Buat Akun Tim'}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
};

const ResetPasswordModal: React.FC<{
    user: Profile;
    onSave: (userId: string, newPassword: string) => Promise<{ ok: boolean; error?: string }>;
    onClose: () => void;
}> = ({ user, onSave, onClose }) => {
    const [newPassword, setNewPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const [error, setError] = useState('');

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setError('');
        if (newPassword.length < 6) {
            setError('Password baru minimal 6 karakter.');
            return;
        }
        if (newPassword !== confirmPassword) {
            setError('Konfirmasi password tidak cocok dengan password baru.');
            return;
        }
        setIsSaving(true);
        const res = await onSave(user.id, newPassword);
        setIsSaving(false);
        if (res.ok) {
            onClose();
        } else {
            setError(res.error || 'Gagal mengganti password.');
        }
    };

    return (
        <div className="fixed inset-0 bg-black bg-opacity-60 z-50 flex justify-center items-center p-4" onClick={onClose}>
            <div className="bg-white rounded-xl shadow-2xl p-6 w-full max-w-md" onClick={e => e.stopPropagation()}>
                <div className="flex justify-between items-center border-b pb-3 mb-4">
                    <h3 className="text-lg font-bold text-gray-800">Reset Password Tim</h3>
                    <button onClick={onClose} className="text-gray-500 hover:text-gray-800 text-2xl leading-none">&times;</button>
                </div>
                <p className="text-sm text-gray-600 mb-4">
                    Atur password login baru untuk <strong>{user.name}</strong>{user.email ? ` (${user.email})` : ''}.
                </p>
                <form onSubmit={handleSubmit} className="space-y-4">
                    <div>
                        <label className="block text-sm font-medium text-gray-700">Password Baru</label>
                        <div className="relative mt-1">
                            <input
                                type={showPassword ? 'text' : 'password'}
                                value={newPassword}
                                onChange={(e) => setNewPassword(e.target.value)}
                                placeholder="Minimal 6 karakter"
                                className="w-full p-2 pr-10 border border-gray-300 rounded-md"
                                minLength={6}
                                required
                            />
                            <button
                                type="button"
                                onClick={() => setShowPassword(p => !p)}
                                className="absolute right-2.5 top-2.5 text-gray-400 hover:text-gray-600"
                            >
                                {showPassword ? <EyeSlashIcon className="h-5 w-5" /> : <EyeIcon className="h-5 w-5" />}
                            </button>
                        </div>
                    </div>
                    <div>
                        <label className="block text-sm font-medium text-gray-700">Konfirmasi Password Baru</label>
                        <input
                            type={showPassword ? 'text' : 'password'}
                            value={confirmPassword}
                            onChange={(e) => setConfirmPassword(e.target.value)}
                            placeholder="Ketik ulang password baru"
                            className="mt-1 w-full p-2 border border-gray-300 rounded-md"
                            minLength={6}
                            required
                        />
                    </div>
                    {error && (
                        <div className="text-xs text-red-700 bg-red-50 border border-red-200 p-2.5 rounded-md">
                            {error}
                        </div>
                    )}
                    <div className="border-t pt-4 flex justify-end gap-2">
                        <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg border text-sm font-medium text-gray-600 hover:bg-gray-50">
                            Batal
                        </button>
                        <button
                            type="submit"
                            disabled={isSaving}
                            className="bg-pink-600 text-white py-2 px-5 rounded-lg font-bold hover:bg-pink-700 disabled:opacity-50"
                        >
                            {isSaving ? 'Menyimpan...' : 'Simpan Password'}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
};

// --- Payment Method Manager Component ---
const PaymentMethodModal: React.FC<{
    method?: PaymentMethod;
    onSave: (data: PaymentMethod) => void;
    onClose: () => void;
}> = ({ method, onSave, onClose }) => {
    const [formData, setFormData] = useState<Omit<PaymentMethod, 'id'>>({
        name: method?.name || '',
        type: method?.type || 'Transfer Bank',
        details: method?.details || '',
    });

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        onSave({
            id: method?.id || crypto.randomUUID(),
            ...formData,
        });
    };

    return (
        <div className="fixed inset-0 bg-black bg-opacity-60 z-50 flex justify-center items-center p-4" onClick={onClose}>
            <div className="bg-white rounded-xl shadow-2xl p-6 w-full max-w-md" onClick={e => e.stopPropagation()}>
                <div className="flex justify-between items-center border-b pb-3 mb-5">
                    <h3 className="text-xl font-bold text-gray-800">{method ? 'Edit' : 'Tambah'} Metode Pembayaran</h3>
                    <button onClick={onClose} className="text-gray-500 hover:text-gray-800 text-2xl leading-none">&times;</button>
                </div>
                <form onSubmit={handleSubmit} className="space-y-4">
                    <div>
                        <label className="block text-sm font-medium">Nama Tampilan</label>
                        <input value={formData.name} onChange={e => setFormData(p => ({ ...p, name: e.target.value }))} className="mt-1 w-full p-2 border rounded-md" placeholder="e.g., BCA Toko" required />
                    </div>
                    <div>
                        <label className="block text-sm font-medium">Tipe</label>
                        <select value={formData.type} onChange={e => setFormData(p => ({ ...p, type: e.target.value as PaymentMethod['type'] }))} className="mt-1 w-full p-2 border bg-white rounded-md">
                            <option>Transfer Bank</option>
                            <option>QRIS</option>
                            <option>E-Wallet</option>
                            <option>Tunai</option>
                        </select>
                    </div>
                    <div>
                        <label className="block text-sm font-medium">Detail</label>
                        <textarea value={formData.details} onChange={e => setFormData(p => ({ ...p, details: e.target.value }))} className="mt-1 w-full p-2 border rounded-md" placeholder="e.g., 123456789 a/n Percetakan Anda" rows={3}></textarea>
                    </div>
                    <div className="border-t pt-4 flex justify-end">
                        <button type="submit" className="bg-pink-600 text-white py-2 px-6 rounded-lg font-bold hover:bg-pink-700">Simpan</button>
                    </div>
                </form>
            </div>
        </div>
    );
};

const PaymentMethodsManager: React.FC<{
    methods: PaymentMethod[];
    onSave: (methods: PaymentMethod[]) => void;
}> = ({ methods, onSave }) => {
    const [modal, setModal] = useState<{ isOpen: boolean; data?: PaymentMethod }>({ isOpen: false });

    const handleSaveMethod = (methodData: PaymentMethod) => {
        const existing = methods.find(m => m.id === methodData.id);
        let newMethods;
        if (existing) {
            newMethods = methods.map(m => m.id === methodData.id ? methodData : m);
        } else {
            newMethods = [...methods, methodData];
        }
        onSave(newMethods);
        setModal({ isOpen: false });
    };

    const handleDeleteMethod = (id: string) => {
        if (id === 'cash-default') {
            alert('Metode pembayaran "Tunai" tidak dapat dihapus.');
            return;
        }
        if (window.confirm("Apakah Anda yakin ingin menghapus metode pembayaran ini?")) {
            onSave(methods.filter(m => m.id !== id));
        }
    };

    return (
        <div>
            {modal.isOpen && <PaymentMethodModal method={modal.data} onClose={() => setModal({ isOpen: false })} onSave={handleSaveMethod} />}
            <div className="flex justify-between items-center mb-4">
                <p className="text-gray-600">Atur semua rekening bank, QRIS, dan E-Wallet toko Anda (otomatis tampil di nota & faktur).</p>
                <button onClick={() => setModal({ isOpen: true })} className="flex items-center bg-pink-600 text-white px-4 py-2 rounded-lg font-semibold text-sm hover:bg-pink-700">
                    <PlusCircleIcon className="mr-2 h-4 w-4" />
                    Tambah Metode
                </button>
            </div>
            <div className="space-y-3">
                {methods.map(method => (
                    <div key={method.id} className="bg-gray-50 p-3 rounded-lg border flex justify-between items-center">
                        <div>
                            <p className="font-semibold text-gray-800">{method.name} <span className="text-xs font-normal text-white bg-gray-500 px-2 py-0.5 rounded-full ml-2">{method.type}</span></p>
                            <p className="text-sm text-gray-600">{method.details}</p>
                        </div>
                        <div className="space-x-2">
                            <button onClick={() => setModal({ isOpen: true, data: method })} className="p-1.5 text-gray-500 hover:text-blue-600"><PencilIcon className="h-4 w-4" /></button>
                            <button onClick={() => handleDeleteMethod(method.id)} className="p-1.5 text-gray-500 hover:text-red-600" disabled={method.id === 'cash-default'}><TrashIcon className="h-4 w-4" /></button>
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
};

// --- Menu Access Manager Component ---
const allUserLevels: UserLevel[] = ['Kasir', 'Office', 'Produksi', 'Admin'];

const MenuAccessManager: React.FC<{
    permissions: MenuPermissions;
    onSave: (newPermissions: MenuPermissions) => void;
    menuOverrides?: TenantMenuOverrides;
    isDemoMode?: boolean;
}> = ({ permissions, onSave, menuOverrides, isDemoMode = false }) => {
    const [localPermissions, setLocalPermissions] = useState<MenuPermissions>(permissions);

    useEffect(() => {
        setLocalPermissions(permissions);
    }, [permissions]);

    const visibleMenuItems = useMemo(
        () =>
            isDemoMode
                ? ALL_MENU_ITEMS
                : ALL_MENU_ITEMS.filter((menu) => !isMenuHiddenByDeveloper(menu.key, { isDemoMode, menuOverrides })),
        [isDemoMode, menuOverrides]
    );

    const handlePermissionChange = (level: UserLevel, permissionKey: string, isChecked: boolean) => {
        if (level === 'Admin') return;

        setLocalPermissions(prev => {
            const currentPermissions = new Set(prev[level] || []);
            const [mainKey, subKey] = permissionKey.split('/');
            const menu = ALL_MENU_ITEMS.find(m => m.key === mainKey);

            if (subKey) {
                if (isChecked) {
                    currentPermissions.add(permissionKey);
                    currentPermissions.add(mainKey);
                } else {
                    currentPermissions.delete(permissionKey);
                    const hasOtherTabs = menu?.tabs?.some(t => currentPermissions.has(`${mainKey}/${t.key}`));
                    if (!hasOtherTabs) {
                        currentPermissions.delete(mainKey);
                    }
                }
            } else {
                if (isChecked) {
                    currentPermissions.add(mainKey);
                    menu?.tabs?.forEach(t => currentPermissions.add(`${mainKey}/${t.key}`));
                } else {
                    currentPermissions.delete(mainKey);
                    menu?.tabs?.forEach(t => currentPermissions.delete(`${mainKey}/${t.key}`));
                }
            }
            return { ...prev, [level]: Array.from(currentPermissions) };
        });
    };

    return (
        <div className="mt-8 border-t pt-6">
            <div className="flex flex-wrap justify-between items-start gap-3 mb-4">
                <div>
                    <h3 className="text-lg font-bold text-gray-700">Pengaturan Akses Menu per Role</h3>
                    <p className="text-xs text-gray-500 mt-1">
                        Anda dapat mengatur akses hingga ke level sub-tab (termasuk 6 tab <strong>Owner Dashboard</strong>). Untuk peran <strong>Office</strong>, Anda dapat mencentang hanya tab yang diperlukan tanpa membuka akses gaji/bonus atau analisis Owner.
                    </p>
                </div>
                <button
                    onClick={() => onSave(localPermissions)}
                    className="bg-pink-600 text-white px-5 py-2 rounded-lg text-sm font-semibold hover:bg-pink-700 transition-colors shrink-0"
                >
                    Simpan Akses
                </button>
            </div>
            <div className="overflow-x-auto">
                <table className="min-w-full bg-white border">
                    <thead className="bg-gray-50">
                        <tr>
                            <th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase">Menu / Tab Menu</th>
                            {allUserLevels.map(level => (
                                <th key={level} className="py-3 px-4 text-center text-xs font-medium text-gray-500 uppercase">{level}</th>
                            ))}
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200">
                        {visibleMenuItems.map(menu => (
                            <React.Fragment key={menu.key}>
                                <tr className="bg-gray-50/50">
                                    <td className="py-3 px-4 whitespace-nowrap text-sm font-bold text-gray-800">{menu.label}</td>
                                    {allUserLevels.map(level => {
                                        const isChecked = localPermissions[level]?.includes(menu.key) ?? false;
                                        const isDisabled = level === 'Admin';
                                        return (
                                            <td key={`${level}-${menu.key}`} className="py-3 px-4 text-center">
                                                <input
                                                    type="checkbox"
                                                    className={`h-5 w-5 rounded ${isDisabled ? 'text-gray-400 cursor-not-allowed' : 'text-pink-600 focus:ring-pink-500'}`}
                                                    checked={isChecked}
                                                    disabled={isDisabled}
                                                    onChange={(e) => handlePermissionChange(level, menu.key, e.target.checked)}
                                                />
                                            </td>
                                        );
                                    })}
                                </tr>
                                {menu.tabs && menu.tabs.map(tab => (
                                    <tr key={tab.key}>
                                        <td className="py-2 px-4 whitespace-nowrap text-sm text-gray-600 pl-10">{tab.label}</td>
                                        {allUserLevels.map(level => {
                                            const permissionKey = `${menu.key}/${tab.key}`;
                                            const isChecked = localPermissions[level]?.includes(permissionKey) ?? false;
                                            const isDisabled = level === 'Admin';
                                            return (
                                                <td key={`${level}-${permissionKey}`} className="py-2 px-4 text-center">
                                                    <input
                                                        type="checkbox"
                                                        className={`h-5 w-5 rounded ${isDisabled ? 'text-gray-400 cursor-not-allowed' : 'text-pink-600 focus:ring-pink-500'}`}
                                                        checked={isChecked}
                                                        disabled={isDisabled}
                                                        onChange={(e) => handlePermissionChange(level, permissionKey, e.target.checked)}
                                                    />
                                                </td>
                                            );
                                        })}
                                    </tr>
                                ))}
                            </React.Fragment>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    );
};

// --- Notification Settings Manager Component ---
const NotificationSettingsManager: React.FC<{
    settings: NotificationSettings;
    onSave: (settings: NotificationSettings) => void;
    tenantAiSettings?: TenantAiSettings;
    onTenantAiSettingsUpdated?: (next: TenantAiSettings) => void;
    canEditNotifications: boolean;
    tenantId: string;
    activeBranch: BranchItem | null;
    isDemoMode: boolean;
    isTenantSuspended: boolean;
    getAccessToken: () => Promise<string | null>;
    tenantPlan?: string | null;
    supportContact?: string;
    currentUserId?: string | null;
    currentUserLevel?: UserLevel;
    userMenuPermissions?: string[];
    sectionMode?: 'all' | 'notifications_only' | 'ai_only';
    onOpenAiAddonHub?: () => void;
}> = ({
    settings,
    onSave,
    tenantAiSettings: initialTenantAiSettings,
    onTenantAiSettingsUpdated,
    canEditNotifications,
    tenantId,
    activeBranch,
    isDemoMode,
    isTenantSuspended,
    getAccessToken,
    tenantPlan,
    supportContact,
    currentUserId,
    currentUserLevel,
    userMenuPermissions = [],
    sectionMode = 'all',
    onOpenAiAddonHub,
}) => {
    const [localSettings, setLocalSettings] = useState(settings);
    const [chatSettings, setChatSettings] = useState<BranchChatSettings>(DEFAULT_BRANCH_CHAT_SETTINGS);
    const [isLoadingChatSettings, setIsLoadingChatSettings] = useState(false);
    const [isSavingChatSettings, setIsSavingChatSettings] = useState(false);
    const [chatFeedback, setChatFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
    const [isCleaningChats, setIsCleaningChats] = useState(false);
    const [cleanupFeedback, setCleanupFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

    const effectiveTenantId = isDemoMode ? 'demo-tenant' : tenantId;
    const effectiveBranchId = isDemoMode ? 'demo-branch' : activeBranch?.id || '';
    const branchDisplayName = isDemoMode ? 'Cabang Demo' : activeBranch?.name || 'Cabang Aktif';
    const canEditChatSettings = Boolean(effectiveTenantId && effectiveBranchId) && (!isTenantSuspended || isDemoMode);

    const [savedTenantAi, setSavedTenantAi] = useState<TenantAiSettings>(() =>
        normalizeTenantAiSettings(initialTenantAiSettings || DEFAULT_TENANT_AI_SETTINGS)
    );
    const [tenantAiBaseNameInput, setTenantAiBaseNameInput] = useState<string>(
        () => normalizeTenantAiSettings(initialTenantAiSettings || DEFAULT_TENANT_AI_SETTINGS).baseName
    );
    const [tenantAiModules, setTenantAiModules] = useState<TenantAiSettings['modules']>(
        () => ({ ...normalizeTenantAiSettings(initialTenantAiSettings || DEFAULT_TENANT_AI_SETTINGS).modules })
    );
    const [isLoadingTenantAi, setIsLoadingTenantAi] = useState(false);
    const [isSavingTenantAi, setIsSavingTenantAi] = useState(false);
    const [tenantAiFeedback, setTenantAiFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
    const canEditTenantAi = Boolean(canEditNotifications) && (!isTenantSuspended || isDemoMode);
    const derivedTenantAiLabels = useMemo(
        () => deriveTenantAiLabels(tenantAiBaseNameInput),
        [tenantAiBaseNameInput]
    );
    const isChatAndReminderEnabledByOwner = savedTenantAi.modules.chatAndReminder;

    const [aiSettings, setAiSettings] = useState<BranchChatAiSettings>(() =>
        buildDefaultBranchChatAiSettings(effectiveTenantId, effectiveBranchId)
    );
    const [aiAccess, setAiAccess] = useState<EffectiveAiAccessStatus>(() => buildLockedAccessFallback());
    const [canEditAiFromServer, setCanEditAiFromServer] = useState(true);
    const [aiSchemaNotReady, setAiSchemaNotReady] = useState(false);
    const [isLoadingAiSettings, setIsLoadingAiSettings] = useState(false);
    const [isSavingAiSettings, setIsSavingAiSettings] = useState(false);
    const [aiFeedback, setAiFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
    const [showDataTopicsPanel, setShowDataTopicsPanel] = useState(false);
    const [slotPreviewMap, setSlotPreviewMap] = useState<
        Record<
            string,
            {
                message: string;
                weather: BranchWeatherSnapshot | null;
                usedAi: boolean;
                loading: boolean;
                error?: string;
            }
        >
    >({});
    const [slotTestSendMap, setSlotTestSendMap] = useState<
        Record<
            string,
            {
                sending: boolean;
                status?: 'success' | 'error';
                text?: string;
            }
        >
    >({});

    const canUseRemindersByPlan = isDemoMode || aiAccess.canUseReminders !== false;
    const canEditAiSettings =
        canEditChatSettings &&
        (isDemoMode || canEditAiFromServer) &&
        canUseRemindersByPlan &&
        isChatAndReminderEnabledByOwner;
    const activeChatPrefs = useMemo(
        () => normalizeClientChatPreferences(aiSettings.chatPreferences),
        [aiSettings.chatPreferences]
    );
    const selectedLanguageOption = useMemo(
        () =>
            AI_LANGUAGE_STYLE_OPTIONS.find((opt) => opt.value === activeChatPrefs.languageStyle) ||
            AI_LANGUAGE_STYLE_OPTIONS[0],
        [activeChatPrefs.languageStyle]
    );
    const selectedLimitVariantOption = useMemo(
        () =>
            AI_LIMIT_REPLY_VARIANT_OPTIONS.find((opt) => opt.value === activeChatPrefs.limitReplyVariant) ||
            AI_LIMIT_REPLY_VARIANT_OPTIONS[0],
        [activeChatPrefs.limitReplyVariant]
    );
    const limitReplyPreviewText = useMemo(
        () =>
            buildMentionLimitReplyPreview({
                reason: 'minute',
                variant: activeChatPrefs.limitReplyVariant,
                languageStyle: activeChatPrefs.languageStyle,
                botName: aiSettings.botName,
                customText: activeChatPrefs.limitReplyCustomText,
                callerName: 'Mas Antok',
                maxInputChars: activeChatPrefs.mentionLimits.maxInputChars,
            }),
        [
            activeChatPrefs.limitReplyVariant,
            activeChatPrefs.languageStyle,
            activeChatPrefs.limitReplyCustomText,
            activeChatPrefs.mentionLimits.maxInputChars,
            aiSettings.botName,
        ]
    );
    const enabledDataTopicsCount = useMemo(
        () => Object.values(aiSettings.allowedTopics).filter(Boolean).length,
        [aiSettings.allowedTopics]
    );

    useEffect(() => {
        setLocalSettings(settings);
    }, [settings]);

    useEffect(() => {
        let cancelled = false;
        setChatFeedback(null);
        setCleanupFeedback(null);

        if (!effectiveTenantId || !effectiveBranchId) {
            setChatSettings(DEFAULT_BRANCH_CHAT_SETTINGS);
            return;
        }

        setIsLoadingChatSettings(true);
        void fetchBranchChatSettings({
            tenantId: effectiveTenantId,
            branchId: effectiveBranchId,
            isDemoMode,
        }).then((loaded) => {
            if (!cancelled) {
                setChatSettings(loaded);
                setIsLoadingChatSettings(false);
            }
        });

        return () => {
            cancelled = true;
        };
    }, [effectiveTenantId, effectiveBranchId, isDemoMode]);

    useEffect(() => {
        let cancelled = false;
        setAiFeedback(null);
        setSlotPreviewMap({});
        setSlotTestSendMap({});

        if (!effectiveTenantId || !effectiveBranchId) {
            setAiSettings(buildDefaultBranchChatAiSettings('', ''));
            setAiAccess(buildLockedAccessFallback());
            setAiSchemaNotReady(false);
            setIsLoadingAiSettings(false);
            return;
        }

        setIsLoadingAiSettings(true);
        void fetchBranchChatAiConfig({
            tenantId: effectiveTenantId,
            branchId: effectiveBranchId,
            isDemoMode,
            getAccessToken,
        }).then((res) => {
            if (cancelled) return;
            setAiSettings(res.settings);
            setAiAccess(res.access);
            setCanEditAiFromServer(res.canEdit);
            setAiSchemaNotReady(Boolean(res.schemaNotReady));
            setIsLoadingAiSettings(false);
        });

        return () => {
            cancelled = true;
        };
    }, [effectiveTenantId, effectiveBranchId, isDemoMode, getAccessToken, tenantPlan]);

    useEffect(() => {
        if (!initialTenantAiSettings) return;
        const normalized = normalizeTenantAiSettings(initialTenantAiSettings);
        setSavedTenantAi(normalized);
        setTenantAiBaseNameInput(normalized.baseName);
        setTenantAiModules({ ...normalized.modules });
    }, [initialTenantAiSettings]);

    useEffect(() => {
        let cancelled = false;
        setTenantAiFeedback(null);
        setIsLoadingTenantAi(true);

        void fetchTenantAiSettings({
            isDemoMode,
            getAccessToken,
        }).then((res) => {
            if (cancelled) return;
            setIsLoadingTenantAi(false);
            if (res.ok) {
                setSavedTenantAi(res.settings);
                setTenantAiBaseNameInput(res.settings.baseName);
                setTenantAiModules({ ...res.settings.modules });
                if (res.access) setAiAccess(res.access);
                onTenantAiSettingsUpdated?.(res.settings);
            }
        });

        return () => {
            cancelled = true;
        };
    }, [effectiveTenantId, isDemoMode, getAccessToken, tenantPlan]);

    const handleSaveTenantAiSettings = async () => {
        if (!canEditTenantAi || isSavingTenantAi) return;
        setIsSavingTenantAi(true);
        setTenantAiFeedback(null);

        const prevDerived = deriveTenantAiLabels(savedTenantAi.baseName);
        const normalizedBase = normalizeTenantAiBaseName(tenantAiBaseNameInput);

        const res = await saveTenantAiSettingsClient({
            settings: {
                baseName: normalizedBase,
                modules: {
                    chatAndReminder: Boolean(tenantAiModules.chatAndReminder),
                    ownerAnalyst: Boolean(tenantAiModules.ownerAnalyst),
                    priceAssistant: Boolean(tenantAiModules.priceAssistant),
                },
            },
            isDemoMode,
            getAccessToken,
        });

        setIsSavingTenantAi(false);
        if (res.ok) {
            setSavedTenantAi(res.settings);
            setTenantAiBaseNameInput(res.settings.baseName);
            setTenantAiModules({ ...res.settings.modules });
            if (res.access) setAiAccess(res.access);
            onTenantAiSettingsUpdated?.(res.settings);

            // Terapkan nama & mention awal baru hanya bila cabang masih memakai bawaan (tidak menimpa kustomisasi cabang)
            setAiSettings((prev) => {
                const nextLabels = deriveTenantAiLabels(res.settings.baseName);
                const matchesPrevDefaultName =
                    isDefaultBranchBotName(prev.botName) ||
                    prev.botName.trim().toLowerCase() === prevDerived.assistantDisplayName.toLowerCase();
                const matchesPrevDefaultHandle =
                    isDefaultBranchBotHandle(prev.botHandle) ||
                    sanitizeClientBotHandle(prev.botHandle) === prevDerived.mentionHandle;
                return {
                    ...prev,
                    botName: matchesPrevDefaultName ? nextLabels.assistantDisplayName : prev.botName,
                    botHandle: matchesPrevDefaultHandle ? nextLabels.mentionHandle : prev.botHandle,
                };
            });

            setTenantAiFeedback({
                type: 'success',
                text: `Pengaturan ${res.labels.assistantDisplayName} berhasil disimpan.`,
            });
        } else {
            setTenantAiFeedback({
                type: 'error',
                text: res.error || 'Gagal menyimpan pengaturan Tenant Artificial Intelligence Assistant.',
            });
        }
    };

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        if (!canEditNotifications) return;
        const { name, value, type, checked } = e.target;
        setLocalSettings(prev => ({
            ...prev,
            [name]: type === 'checkbox' ? checked : Number(value),
        }));
    };

    const handleSave = () => {
        if (!canEditNotifications) return;
        onSave(localSettings);
    };

    const handleChatSettingChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        if (!canEditChatSettings) return;
        const { name, checked } = e.target;
        setChatFeedback(null);
        setChatSettings(prev => ({
            ...prev,
            [name]: checked,
        }));
    };

    const handleSaveChatSettings = async () => {
        if (!canEditChatSettings || isSavingChatSettings) return;
        setIsSavingChatSettings(true);
        setChatFeedback(null);

        const res = await saveBranchChatSettings({
            tenantId: effectiveTenantId,
            branchId: effectiveBranchId,
            settings: chatSettings,
            isDemoMode,
        });

        setIsSavingChatSettings(false);
        if (res.ok) {
            if (res.settings) setChatSettings(res.settings);
            setChatFeedback({
                type: 'success',
                text: `Pengaturan Chat Tim untuk ${branchDisplayName} berhasil disimpan.`,
            });
        } else {
            setChatFeedback({
                type: 'error',
                text: res.error || 'Gagal menyimpan pengaturan Chat Tim.',
            });
        }
    };

    const handleManualCleanup = async () => {
        if (!canEditChatSettings || isCleaningChats) return;
        setIsCleaningChats(true);
        setCleanupFeedback(null);

        const res = await triggerManualExpiredChatCleanup({
            tenantId: effectiveTenantId,
            branchId: effectiveBranchId,
            isDemoMode,
        });

        setIsCleaningChats(false);
        setCleanupFeedback({
            type: res.ok ? 'success' : 'error',
            text: res.message,
        });
    };

    const handleAddShift = () => {
        if (!canEditAiSettings || aiSettings.shifts.length >= 6) return;
        setAiFeedback(null);
        const nextIdx = aiSettings.shifts.length + 1;
        const newShift: BranchShiftItem = {
            id: `shift-${Date.now()}-${nextIdx}`,
            name: `Shift ${nextIdx}`,
            start: '08:00',
            end: '17:00',
        };
        setAiSettings((prev) => ({
            ...prev,
            shifts: [...prev.shifts, newShift],
        }));
    };

    const handleUpdateShift = (
        shiftId: string,
        field: 'name' | 'start' | 'end',
        value: string
    ) => {
        if (!canEditAiSettings) return;
        setAiFeedback(null);
        setAiSettings((prev) => ({
            ...prev,
            shifts: prev.shifts.map((s) => (s.id === shiftId ? { ...s, [field]: value } : s)),
        }));
    };

    const handleRemoveShift = (shiftId: string) => {
        if (!canEditAiSettings || aiSettings.shifts.length <= 1) return;
        setAiFeedback(null);
        setAiSettings((prev) => ({
            ...prev,
            shifts: prev.shifts.filter((s) => s.id !== shiftId),
        }));
    };

    const handleAddScheduleSlot = () => {
        if (!canEditAiSettings || aiSettings.schedules.length >= 12) return;
        setAiFeedback(null);
        const nextSlot: BranchAiScheduleSlot = {
            id: `slot-${Date.now()}`,
            enabled: true,
            time: '09:00',
            purpose: 'custom_notice',
            label: 'Pengingat Tim',
            shiftName: aiSettings.workMode === 'shift' ? (aiSettings.shifts[0]?.name || '') : '',
            roomTag: 'Semua',
            mode: 'natural_template',
            customText: '',
            daysOfWeek: [1, 2, 3, 4, 5, 6],
            stylePreset: 'santai_gaul',
            customStylePrompt: '',
            includeWeather: activeChatPrefs.weatherEnabled,
        };
        setAiSettings((prev) => ({
            ...prev,
            schedules: [...prev.schedules, nextSlot],
        }));
    };

    const clearCachedSlotPreview = (slotId: string) => {
        setSlotPreviewMap((prev) => {
            if (!prev[slotId]) return prev;
            const next = { ...prev };
            delete next[slotId];
            return next;
        });
    };

    const handleUpdateScheduleSlot = <K extends keyof BranchAiScheduleSlot>(
        slotId: string,
        field: K,
        value: BranchAiScheduleSlot[K]
    ) => {
        if (!canEditAiSettings) return;
        setAiFeedback(null);
        clearCachedSlotPreview(slotId);
        setAiSettings((prev) => ({
            ...prev,
            schedules: prev.schedules.map((slot) =>
                slot.id === slotId ? { ...slot, [field]: value } : slot
            ),
        }));
    };

    const handleToggleScheduleDay = (slotId: string, dayValue: number) => {
        if (!canEditAiSettings) return;
        setAiFeedback(null);
        setAiSettings((prev) => ({
            ...prev,
            schedules: prev.schedules.map((slot) => {
                if (slot.id !== slotId) return slot;
                const exists = slot.daysOfWeek.includes(dayValue);
                const nextDays = exists
                    ? slot.daysOfWeek.filter((d) => d !== dayValue)
                    : [...slot.daysOfWeek, dayValue];
                return {
                    ...slot,
                    daysOfWeek: nextDays.length > 0 ? nextDays : [dayValue],
                };
            }),
        }));
    };

    const handleRemoveScheduleSlot = (slotId: string) => {
        if (!canEditAiSettings) return;
        setAiFeedback(null);
        clearCachedSlotPreview(slotId);
        setAiSettings((prev) => ({
            ...prev,
            schedules: prev.schedules.filter((slot) => slot.id !== slotId),
        }));
    };

    const handleLoadLiveSchedulePreview = async (slot: BranchAiScheduleSlot) => {
        if (!canEditAiSettings) return;
        setSlotPreviewMap((prev) => ({
            ...prev,
            [slot.id]: {
                message: prev[slot.id]?.message || '',
                weather: prev[slot.id]?.weather || null,
                usedAi: prev[slot.id]?.usedAi || false,
                loading: true,
                error: undefined,
            },
        }));

        const res = await previewBranchScheduleSlot({
            branchId: effectiveBranchId,
            branchName: branchDisplayName,
            slot,
            cityRegion: aiSettings.cityRegion,
            timezone: aiSettings.timezone,
            weatherEnabled: activeChatPrefs.weatherEnabled,
            aiEnabled: canUseAiNaturalMode,
            isDemoMode,
            getAccessToken,
        });

        if (res.ok && res.message) {
            setSlotPreviewMap((prev) => ({
                ...prev,
                [slot.id]: {
                    message: res.message || '',
                    weather: res.weather || null,
                    usedAi: Boolean(res.usedAi),
                    loading: false,
                    error: undefined,
                },
            }));
        } else {
            setSlotPreviewMap((prev) => ({
                ...prev,
                [slot.id]: {
                    message: prev[slot.id]?.message || '',
                    weather: prev[slot.id]?.weather || null,
                    usedAi: false,
                    loading: false,
                    error: res.error || 'Gagal memuat pratinjau aktual.',
                },
            }));
        }
    };

    const handleSendTestScheduleSlot = async (slot: BranchAiScheduleSlot) => {
        if (!canEditAiSettings || slotTestSendMap[slot.id]?.sending) return;
        setSlotTestSendMap((prev) => ({
            ...prev,
            [slot.id]: { sending: true, status: undefined, text: undefined },
        }));

        const res = await sendTestBranchScheduleSlot({
            branchId: effectiveBranchId,
            branchName: branchDisplayName,
            slot,
            cityRegion: aiSettings.cityRegion,
            timezone: aiSettings.timezone,
            weatherEnabled: activeChatPrefs.weatherEnabled,
            aiEnabled: canUseAiNaturalMode,
            botName: aiSettings.botName,
            isDemoMode,
            getAccessToken,
        });

        if (res.ok) {
            setSlotTestSendMap((prev) => ({
                ...prev,
                [slot.id]: {
                    sending: false,
                    status: 'success',
                    text: `Pesan [Tes] terkirim ke Chat Tim ${branchDisplayName} (Target: ${slot.roomTag}).`,
                },
            }));
            if (res.chatMessage?.message) {
                setSlotPreviewMap((prev) => ({
                    ...prev,
                    [slot.id]: {
                        message: res.chatMessage!.message.replace(/^\[Tes\]\s*/i, ''),
                        weather: res.weather || null,
                        usedAi: Boolean(res.usedAi),
                        loading: false,
                        error: undefined,
                    },
                }));
            }
        } else {
            setSlotTestSendMap((prev) => ({
                ...prev,
                [slot.id]: {
                    sending: false,
                    status: 'error',
                    text: res.error || 'Gagal mengirim pesan tes ke Chat Tim.',
                },
            }));
        }
    };

    const handleUpdateMentionLimit = (field: keyof BranchAiMentionLimits, rawValue: string) => {
        if (!canEditAiSettings || !aiSettings.aiEnabled) return;
        const parsed = rawValue.trim() === '' ? 0 : Math.max(0, Math.trunc(Number(rawValue) || 0));
        setAiFeedback(null);
        setAiSettings((prev) => {
            const currentPrefs = normalizeClientChatPreferences(prev.chatPreferences);
            return {
                ...prev,
                chatPreferences: {
                    ...currentPrefs,
                    mentionLimits: {
                        ...currentPrefs.mentionLimits,
                        [field]: parsed,
                    },
                },
            };
        });
    };

    const handleSaveAiSettings = async () => {
        if (!canEditAiSettings || isSavingAiSettings) return;
        setIsSavingAiSettings(true);
        setAiFeedback(null);

        const payload: BranchChatAiSettings = {
            ...aiSettings,
            botName: aiSettings.botName.trim().slice(0, 40) || derivedTenantAiLabels.assistantDisplayName,
            botHandle: sanitizeClientBotHandle(aiSettings.botHandle || derivedTenantAiLabels.mentionHandle),
            cityRegion: aiSettings.cityRegion.trim().slice(0, 80),
            aiEnabled: aiAccess.canUseInteractiveAi && !aiAccess.isForceDisabled ? aiSettings.aiEnabled : false,
            chatPreferences: normalizeClientChatPreferences(aiSettings.chatPreferences),
        };

        const res = await saveBranchChatAiConfig({
            tenantId: effectiveTenantId,
            branchId: effectiveBranchId,
            settings: payload,
            isDemoMode,
            getAccessToken,
        });

        setIsSavingAiSettings(false);
        if (res.ok) {
            if (res.settings) setAiSettings(res.settings);
            if (res.access) setAiAccess(res.access);
            setAiFeedback({
                type: 'success',
                text: `Pengaturan Pengingat Otomatis & AI untuk ${branchDisplayName} berhasil disimpan.`,
            });
        } else {
            setAiFeedback({
                type: 'error',
                text: res.error || 'Gagal menyimpan pengaturan Pengingat & AI.',
            });
        }
    };

    const ToggleSwitch: React.FC<{
        checked: boolean;
        onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
        name: string;
        disabled?: boolean;
        accent?: 'pink' | 'violet' | 'sky';
    }> = ({ checked, onChange, name, disabled = false, accent = 'pink' }) => {
        const accentClass =
            accent === 'violet'
                ? 'peer-focus:ring-violet-300 peer-checked:bg-violet-600'
                : accent === 'sky'
                ? 'peer-focus:ring-sky-300 peer-checked:bg-sky-600'
                : 'peer-focus:ring-pink-300 peer-checked:bg-pink-600';
        return (
            <label className={`relative inline-flex items-center flex-shrink-0 ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}>
                <input
                    type="checkbox"
                    name={name}
                    checked={checked}
                    onChange={onChange}
                    disabled={disabled}
                    className="sr-only peer"
                />
                <div className={`w-11 h-6 bg-gray-200 rounded-full peer peer-focus:ring-2 ${accentClass} peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-0.5 after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all`}></div>
            </label>
        );
    };

    const aiStatusBadge = (() => {
        if (aiAccess.isForceDisabled) {
            return {
                label: 'Dikunci Pengembang',
                className: 'bg-red-50 text-red-700 border-red-200',
            };
        }
        if (aiAccess.canUseInteractiveAi) {
            return aiAccess.accessSource === 'custom_granted'
                ? {
                      label: 'Add-on AI Aktif',
                      className: 'bg-violet-50 text-violet-700 border-violet-200',
                  }
                : {
                      label: isDemoMode ? 'Simulasi Enterprise' : 'Add-on AI Aktif',
                      className: 'bg-violet-50 text-violet-700 border-violet-200',
                  };
        }
        switch (aiAccess.lockReason) {
            case 'TENANT_PAST_DUE':
            case 'TENANT_SUSPENDED':
            case 'TENANT_EXPIRED':
            case 'TENANT_INACTIVE':
                return {
                    label: 'Langganan Tidak Aktif',
                    className: 'bg-red-50 text-red-700 border-red-200',
                };
            case 'ADDON_EXPIRED':
            case 'CUSTOM_EXPIRED':
                return {
                    label: 'Add-on Kedaluwarsa',
                    className: 'bg-amber-50 text-amber-800 border-amber-200',
                };
            case 'ADDON_NOT_STARTED':
                return {
                    label: 'Add-on Terjadwal',
                    className: 'bg-sky-50 text-sky-700 border-sky-200',
                };
            case 'ACCESS_REVOKED':
            case 'REVOKED_BY_DEVELOPER':
                return {
                    label: 'Akses Dicabut',
                    className: 'bg-rose-50 text-rose-700 border-rose-200',
                };
            case 'ADDON_DISABLED':
            case 'DISABLED_BY_OWNER':
                return {
                    label: 'Add-on Nonaktif',
                    className: 'bg-gray-100 text-gray-700 border-gray-200',
                };
            default:
                return {
                    label: 'Add-on Belum Aktif',
                    className: 'bg-amber-50 text-amber-800 border-amber-200',
                };
        }
    })();

    const canUseAiNaturalMode = aiAccess.canUseInteractiveAi && !aiAccess.isForceDisabled && aiSettings.aiEnabled;

    return (
        <div className="space-y-6">
        {sectionMode !== 'ai_only' && (
        <>
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-start">
            {/* Kolom Kiri: Pengaturan Notifikasi & Piutang */}
            <div className="bg-white border border-gray-200 rounded-xl p-5">
                <div className="flex items-start justify-between gap-2 mb-4">
                    <div>
                        <h3 className="text-lg font-bold text-gray-800">Pengaturan Notifikasi & Piutang</h3>
                        <p className="text-xs text-gray-500 mt-0.5">
                            Pengingat stok menipis, antrian order, dan jatuh tempo piutang toko.
                        </p>
                    </div>
                    {!canEditNotifications && (
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-gray-100 text-gray-600 border border-gray-200 whitespace-nowrap">
                            Baca Saja
                        </span>
                    )}
                </div>

                {!canEditNotifications && (
                    <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                        Pengaturan notifikasi & jatuh tempo piutang dikelola oleh <strong>Owner</strong> untuk seluruh cabang. Anda tetap dapat mengatur <strong>Pengaturan Chat Tim</strong> di sebelah kanan.
                    </div>
                )}

                <div className="space-y-4">
                    <div className="flex flex-wrap sm:flex-nowrap justify-between items-center gap-3 p-3.5 border rounded-lg">
                        <div className="min-w-0">
                            <h4 className="font-semibold text-sm text-gray-800">Peringatan Stok Menipis</h4>
                            <p className="text-xs text-gray-500 mt-0.5">Dapatkan notifikasi saat stok barang mencapai batas minimum.</p>
                        </div>
                        <div className="flex items-center space-x-3 flex-shrink-0">
                            <div className="flex items-center space-x-1.5">
                                <input
                                    type="number"
                                    name="lowStockThreshold"
                                    value={localSettings.lowStockThreshold}
                                    onChange={handleChange}
                                    className="w-16 p-1 border rounded-md text-sm text-center disabled:bg-gray-100 disabled:text-gray-500"
                                    disabled={!canEditNotifications || !localSettings.lowStockAlert}
                                />
                                <span className="text-xs text-gray-600">item</span>
                            </div>
                            <ToggleSwitch
                                name="lowStockAlert"
                                checked={localSettings.lowStockAlert}
                                onChange={handleChange}
                                disabled={!canEditNotifications}
                            />
                        </div>
                    </div>

                    <div className="flex flex-wrap sm:flex-nowrap justify-between items-center gap-3 p-3.5 border rounded-lg">
                        <div className="min-w-0">
                            <h4 className="font-semibold text-sm text-gray-800">Peringatan Piutang Akan Jatuh Tempo</h4>
                            <p className="text-xs text-gray-500 mt-0.5">Dapatkan pengingat beberapa hari sebelum piutang jatuh tempo.</p>
                        </div>
                        <div className="flex items-center space-x-3 flex-shrink-0">
                            <div className="flex items-center space-x-1.5">
                                <input
                                    type="number"
                                    name="receivableDueSoonDays"
                                    value={localSettings.receivableDueSoonDays}
                                    onChange={handleChange}
                                    className="w-16 p-1 border rounded-md text-sm text-center disabled:bg-gray-100 disabled:text-gray-500"
                                    disabled={!canEditNotifications || !localSettings.receivableDueSoonAlert}
                                />
                                <span className="text-xs text-gray-600 whitespace-nowrap">hari sebelumnya</span>
                            </div>
                            <ToggleSwitch
                                name="receivableDueSoonAlert"
                                checked={localSettings.receivableDueSoonAlert}
                                onChange={handleChange}
                                disabled={!canEditNotifications}
                            />
                        </div>
                    </div>

                    <div className="flex justify-between items-center gap-3 p-3.5 border rounded-lg">
                        <div className="min-w-0">
                            <h4 className="font-semibold text-sm text-gray-800">Peringatan Piutang Telah Jatuh Tempo</h4>
                            <p className="text-xs text-gray-500 mt-0.5">Dapatkan notifikasi saat piutang melewati tanggal pembayaran.</p>
                        </div>
                        <ToggleSwitch
                            name="receivableOverdueAlert"
                            checked={localSettings.receivableOverdueAlert}
                            onChange={handleChange}
                            disabled={!canEditNotifications}
                        />
                    </div>

                    <div className="flex justify-between items-center gap-3 p-3.5 border rounded-lg">
                        <div className="min-w-0">
                            <h4 className="font-semibold text-sm text-gray-800">Notifikasi Order Baru Masuk Antrian</h4>
                            <p className="text-xs text-gray-500 mt-0.5">Terima notifikasi setiap kali order baru masuk ke antrian produksi.</p>
                        </div>
                        <ToggleSwitch
                            name="newOrderInQueueAlert"
                            checked={localSettings.newOrderInQueueAlert}
                            onChange={handleChange}
                            disabled={!canEditNotifications}
                        />
                    </div>

                    <div className="flex justify-between items-center gap-3 p-3.5 border rounded-lg">
                        <div className="min-w-0">
                            <h4 className="font-semibold text-sm text-gray-800">Jatuh Tempo Piutang Otomatis</h4>
                            <p className="text-xs text-gray-500 mt-0.5">Jumlah hari setelah tanggal order untuk jatuh tempo otomatis.</p>
                        </div>
                        <div className="flex items-center space-x-1.5 flex-shrink-0">
                            <input
                                type="number"
                                name="defaultDueDateDays"
                                value={localSettings.defaultDueDateDays ?? 7}
                                onChange={handleChange}
                                disabled={!canEditNotifications}
                                className="w-16 p-1 border rounded-md text-sm text-center disabled:bg-gray-100 disabled:text-gray-500"
                            />
                            <span className="text-xs text-gray-600">hari</span>
                        </div>
                    </div>
                </div>

                {canEditNotifications && (
                    <div className="flex justify-end mt-6 border-t pt-4">
                        <button
                            type="button"
                            onClick={handleSave}
                            className="bg-pink-600 text-white px-5 py-2 rounded-lg text-sm font-semibold hover:bg-pink-700 transition-colors"
                        >
                            Simpan Perubahan
                        </button>
                    </div>
                )}
            </div>

            {/* Kolom Kanan: Pengaturan Chat Tim (Per Cabang) */}
            <div className="bg-white border border-gray-200 rounded-xl p-5">
                <div className="flex items-start justify-between gap-2 mb-4">
                    <div>
                        <h3 className="text-lg font-bold text-gray-800">Pengaturan Chat Tim</h3>
                        <p className="text-xs text-gray-500 mt-0.5">
                            Berlaku khusus untuk <strong>{branchDisplayName}</strong> (terisolasi per cabang).
                        </p>
                    </div>
                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-pink-50 text-pink-700 border border-pink-200 whitespace-nowrap">
                        Per Cabang
                    </span>
                </div>

                {isLoadingChatSettings ? (
                    <div className="py-10 text-center text-xs text-gray-500">
                        Memuat pengaturan Chat Tim cabang...
                    </div>
                ) : (
                    <>
                        <div className="space-y-4">
                            <div className="flex justify-between items-center gap-3 p-3.5 border rounded-lg">
                                <div className="min-w-0">
                                    <h4 className="font-semibold text-sm text-gray-800">Aktifkan Chat Tim di Cabang Ini</h4>
                                    <p className="text-xs text-gray-500 mt-0.5">
                                        Menampilkan tombol Chat Tim di bilah atas bagi seluruh staf di {branchDisplayName}.
                                    </p>
                                </div>
                                <ToggleSwitch
                                    name="enabled"
                                    checked={chatSettings.enabled}
                                    onChange={handleChatSettingChange}
                                    disabled={!canEditChatSettings}
                                />
                            </div>

                            <div className={`flex justify-between items-center gap-3 p-3.5 border rounded-lg ${!chatSettings.enabled ? 'opacity-60 bg-gray-50/70' : ''}`}>
                                <div className="min-w-0">
                                    <h4 className="font-semibold text-sm text-gray-800">Tampilkan Toast 1 Baris Saat Panel Tertutup</h4>
                                    <p className="text-xs text-gray-500 mt-0.5">
                                        Menampilkan pratinjau singkat tanpa suara di kanan atas saat pesan baru masuk.
                                    </p>
                                </div>
                                <ToggleSwitch
                                    name="showClosedToast"
                                    checked={chatSettings.showClosedToast}
                                    onChange={handleChatSettingChange}
                                    disabled={!canEditChatSettings || !chatSettings.enabled}
                                />
                            </div>

                            <div className={`flex justify-between items-center gap-3 p-3.5 border rounded-lg ${!chatSettings.enabled ? 'opacity-60 bg-gray-50/70' : ''}`}>
                                <div className="min-w-0">
                                    <h4 className="font-semibold text-sm text-gray-800">Izinkan Semua Staf Menyematkan (Pin) Pesan</h4>
                                    <p className="text-xs text-gray-500 mt-0.5">
                                        Jika dimatikan, hanya <strong>Admin & Owner</strong> yang dapat menyematkan atau melepas sematan pesan.
                                    </p>
                                </div>
                                <ToggleSwitch
                                    name="allowAllStaffPin"
                                    checked={chatSettings.allowAllStaffPin}
                                    onChange={handleChatSettingChange}
                                    disabled={!canEditChatSettings || !chatSettings.enabled}
                                />
                            </div>

                            <div className="p-3.5 border border-gray-200 bg-gray-50/80 rounded-lg space-y-2.5">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="min-w-0">
                                        <h4 className="font-semibold text-sm text-gray-800">Reset Harian Otomatis 07:00 WIB (00:00 UTC)</h4>
                                        <p className="text-xs text-gray-500 mt-0.5">
                                            Obrolan shift pagi & sore tetap menyatu di hari UTC yang sama dan otomatis bersih setiap pergantian hari UTC.
                                        </p>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => void handleManualCleanup()}
                                        disabled={!canEditChatSettings || isCleaningChats}
                                        className="px-3 py-1.5 rounded-lg border border-gray-300 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-100 disabled:opacity-50 transition-colors whitespace-nowrap"
                                    >
                                        {isCleaningChats ? 'Membersihkan...' : 'Bersihkan Chat Hari Sebelumnya'}
                                    </button>
                                </div>

                                {cleanupFeedback && (
                                    <p
                                        className={`text-xs font-medium ${
                                            cleanupFeedback.type === 'success' ? 'text-emerald-700' : 'text-red-600'
                                        }`}
                                    >
                                        {cleanupFeedback.text}
                                    </p>
                                )}
                            </div>
                        </div>

                        {chatFeedback && (
                            <div
                                className={`mt-4 rounded-lg border px-3 py-2 text-xs font-medium ${
                                    chatFeedback.type === 'success'
                                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                        : 'border-red-200 bg-red-50 text-red-700'
                                }`}
                            >
                                {chatFeedback.text}
                            </div>
                        )}

                        <div className="flex justify-end mt-6 border-t pt-4">
                            <button
                                type="button"
                                onClick={() => void handleSaveChatSettings()}
                                disabled={!canEditChatSettings || isSavingChatSettings}
                                className="bg-pink-600 text-white px-5 py-2 rounded-lg text-sm font-semibold hover:bg-pink-700 disabled:opacity-50 transition-colors"
                            >
                                {isSavingChatSettings ? 'Menyimpan...' : 'Simpan Pengaturan Chat'}
                            </button>
                        </div>
                    </>
                )}
            </div>
        </div>

        {/* Pengaturan Perangkat Lokal (Browser Notification, Lencana & Pola Getar PWA — 0 perubahan skema DB) */}
        <DeviceNotificationPanel
            variant="card"
            scope={{
                tenantId: effectiveTenantId || null,
                branchId: effectiveBranchId || null,
                userId: currentUserId || null,
            }}
            userLevel={currentUserLevel}
            isTenantOwner={!isDemoMode && canEditNotifications}
            menuPermissions={userMenuPermissions}
            isDemoMode={isDemoMode}
        />

        {sectionMode === 'notifications_only' && onOpenAiAddonHub && (
            <div className="bg-indigo-50/60 border border-indigo-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-indigo-950">
                    Pengaturan <strong>Asisten AI</strong>, <strong>Online Order</strong>, <strong>Midtrans</strong>, dan <strong>Online Store</strong> kini terpusat di tab <strong>Add-on</strong>.
                </p>
                <button
                    type="button"
                    onClick={onOpenAiAddonHub}
                    className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700 whitespace-nowrap"
                >
                    Buka Hub Add-on
                </button>
            </div>
        )}
        </>
        )}

        {sectionMode !== 'notifications_only' && (
        <>
        {/* Blok Tenant Artificial Intelligence Assistant (Tepat di atas Pengingat Otomatis & Asisten AI Chat Tim) */}
        <div className="bg-white border border-indigo-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-gray-100">
                <div className="min-w-0">
                    <div className="flex items-center gap-2">
                        <SparklesIcon className="h-5 w-5 text-indigo-600 flex-shrink-0" />
                        <h3 className="text-lg font-bold text-gray-800">
                            Tenant Artificial Intelligence Assistant
                        </h3>
                    </div>
                    <p className="text-xs text-gray-500 mt-0.5">
                        Atur nama dasar asisten AI toko dan saklar aktif/nonaktif modul AI untuk seluruh cabang.
                    </p>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                    <span
                        className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border whitespace-nowrap ${
                            canEditNotifications
                                ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                                : 'bg-gray-100 text-gray-600 border-gray-200'
                        }`}
                    >
                        {canEditNotifications ? 'Khusus Owner' : 'Hanya Baca · Khusus Owner'}
                    </span>
                    <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border whitespace-nowrap ${aiStatusBadge.className}`}>
                        {aiStatusBadge.label}
                    </span>
                </div>
            </div>

            {!canEditNotifications && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700 flex items-center gap-2">
                    <LockClosedIcon className="h-4 w-4 text-slate-500 flex-shrink-0" />
                    <span>
                        Pengaturan nama asisten dan saklar modul AI hanya dapat diubah oleh <strong>Owner</strong>.
                    </span>
                </div>
            )}

            {aiAccess.isForceDisabled && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800 space-y-1">
                    <p className="font-semibold">Kontrol AI Pengembang Sedang Nonaktif</p>
                    <p>
                        {aiAccess.lockMessage ||
                            'Seluruh fitur AI pada toko ini (balasan chat AI, jadwal mode AI natural, Analistic Inteligent, dan Price Inteligent) sedang dinonaktifkan oleh pengembang. Pengingat template non-AI tetap mengikuti izin paket & saklar Owner.'}
                    </p>
                </div>
            )}

            {isLoadingTenantAi ? (
                <div className="py-6 text-center text-xs text-gray-500">
                    Memuat pengaturan Tenant Artificial Intelligence Assistant...
                </div>
            ) : (
                <div className="space-y-4">
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                        {/* Input Nama Dasar & Pratinjau Derivasi */}
                        <div className="lg:col-span-5 space-y-2.5 p-3.5 rounded-xl border border-indigo-100 bg-indigo-50/30">
                            <div className="flex items-center justify-between gap-2">
                                <label
                                    htmlFor="tenant-ai-base-name"
                                    className="block text-xs font-semibold text-gray-800"
                                >
                                    Nama Tampilan Assistant Intelligence
                                </label>
                                <span className="text-[11px] font-mono text-gray-500">
                                    {tenantAiBaseNameInput.length}/{TENANT_AI_MAX_BASE_NAME_LENGTH}
                                </span>
                            </div>
                            <div className="flex items-center">
                                <input
                                    id="tenant-ai-base-name"
                                    type="text"
                                    maxLength={TENANT_AI_MAX_BASE_NAME_LENGTH}
                                    value={tenantAiBaseNameInput}
                                    disabled={!canEditTenantAi}
                                    placeholder="Nala"
                                    onChange={(e) => {
                                        setTenantAiFeedback(null);
                                        setTenantAiBaseNameInput(sanitizeTenantAiBaseNameDraft(e.target.value));
                                    }}
                                    className="w-full min-w-0 px-3 py-2 text-xs font-semibold text-gray-900 bg-white border border-gray-300 rounded-l-lg focus:outline-none focus:ring-2 focus:ring-indigo-200 disabled:bg-gray-100 disabled:text-gray-600"
                                />
                                <span className="px-2.5 py-2 text-xs font-semibold bg-indigo-100/80 text-indigo-800 border border-l-0 border-gray-300 rounded-r-lg whitespace-nowrap">
                                    Assistant AI
                                </span>
                            </div>
                            <p className="text-[11px] text-gray-500 leading-snug">
                                Maksimal 10 karakter (default <strong>Nala</strong> bila kosong). Mention awal{' '}
                                <strong className="font-mono text-indigo-700">{derivedTenantAiLabels.mentionTag}</strong>{' '}
                                otomatis digunakan tanpa menimpa kustomisasi mention cabang yang sudah ada.
                            </p>
                            <div className="rounded-lg border border-indigo-200/70 bg-white px-3 py-2 text-[11px] text-gray-700 space-y-1">
                                <div className="flex items-center justify-between gap-2">
                                    <span className="text-gray-500">Nama Asisten</span>
                                    <strong className="text-gray-900">{derivedTenantAiLabels.assistantDisplayName}</strong>
                                </div>
                                <div className="flex items-center justify-between gap-2">
                                    <span className="text-gray-500">Mention Awal</span>
                                    <code className="font-mono font-semibold text-indigo-700">{derivedTenantAiLabels.mentionTag}</code>
                                </div>
                                <div className="flex items-center justify-between gap-2">
                                    <span className="text-gray-500">Analitik Owner</span>
                                    <strong className="text-gray-900">{derivedTenantAiLabels.ownerAnalystTitle}</strong>
                                </div>
                                <div className="flex items-center justify-between gap-2">
                                    <span className="text-gray-500">Simulasi Harga</span>
                                    <strong className="text-gray-900">{derivedTenantAiLabels.priceAssistantTitle}</strong>
                                </div>
                            </div>
                        </div>

                        {/* 3 Saklar Modul Khusus Owner */}
                        <div className="lg:col-span-7 space-y-2.5">
                            <p className="text-xs font-semibold text-gray-700">
                                Saklar Modul AI (Khusus Owner)
                            </p>
                            <div className="flex items-center justify-between gap-3 p-3 rounded-lg border border-gray-200 bg-gray-50/60">
                                <div className="min-w-0">
                                    <p className="text-xs font-semibold text-gray-900">
                                        Pengingat Otomatis &amp; Asisten AI Chat Tim
                                    </p>
                                    <p className="text-[11px] text-gray-500">
                                        Mengaktifkan jadwal pengingat cabang dan balasan {derivedTenantAiLabels.mentionTag} di Chat Tim.
                                    </p>
                                </div>
                                <ToggleSwitch
                                    name="tenant_ai_chat_reminder"
                                    accent="violet"
                                    checked={tenantAiModules.chatAndReminder}
                                    disabled={!canEditTenantAi}
                                    onChange={(e) => {
                                        if (!canEditTenantAi) return;
                                        setTenantAiFeedback(null);
                                        setTenantAiModules((prev) => ({
                                            ...prev,
                                            chatAndReminder: e.target.checked,
                                        }));
                                    }}
                                />
                            </div>

                            <div className="flex items-center justify-between gap-3 p-3 rounded-lg border border-gray-200 bg-gray-50/60">
                                <div className="min-w-0">
                                    <p className="text-xs font-semibold text-gray-900">
                                        AI Analyst untuk Owner ({derivedTenantAiLabels.ownerAnalystTitle})
                                    </p>
                                    <p className="text-[11px] text-gray-500">
                                        Analisis strategi bisnis, tren, &amp; prioritas aksi on-demand pada menu Analitik Owner.
                                    </p>
                                </div>
                                <ToggleSwitch
                                    name="tenant_ai_owner_analyst"
                                    accent="violet"
                                    checked={tenantAiModules.ownerAnalyst}
                                    disabled={!canEditTenantAi}
                                    onChange={(e) => {
                                        if (!canEditTenantAi) return;
                                        setTenantAiFeedback(null);
                                        setTenantAiModules((prev) => ({
                                            ...prev,
                                            ownerAnalyst: e.target.checked,
                                        }));
                                    }}
                                />
                            </div>

                            <div className="flex items-center justify-between gap-3 p-3 rounded-lg border border-gray-200 bg-gray-50/60">
                                <div className="min-w-0">
                                    <p className="text-xs font-semibold text-gray-900">
                                        Price Inteligent ({derivedTenantAiLabels.priceAssistantTitle})
                                    </p>
                                    <p className="text-[11px] text-gray-500">
                                        Analisis HPP, profil pelanggan, batas DP minimal, &amp; penawaran WA di sub-tab Simulasi Harga (Owner &amp; Admin).
                                    </p>
                                </div>
                                <ToggleSwitch
                                    name="tenant_ai_price_assistant"
                                    accent="violet"
                                    checked={tenantAiModules.priceAssistant}
                                    disabled={!canEditTenantAi}
                                    onChange={(e) => {
                                        if (!canEditTenantAi) return;
                                        setTenantAiFeedback(null);
                                        setTenantAiModules((prev) => ({
                                            ...prev,
                                            priceAssistant: e.target.checked,
                                        }));
                                    }}
                                />
                            </div>
                        </div>
                    </div>

                    {tenantAiFeedback && (
                        <div
                            className={`rounded-lg border px-3 py-2 text-xs font-medium ${
                                tenantAiFeedback.type === 'success'
                                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                    : 'border-red-200 bg-red-50 text-red-700'
                            }`}
                        >
                            {tenantAiFeedback.text}
                        </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-gray-100">
                        <span className="text-[11px] text-gray-500">
                            {canEditNotifications
                                ? 'Perubahan nama & saklar modul langsung diterapkan ke seluruh cabang tanpa mengubah data transaksi.'
                                : 'Mode baca-saja untuk Admin Cabang · Hubungi Owner untuk mengubah pengaturan ini.'}
                        </span>
                        {canEditNotifications && (
                            <button
                                type="button"
                                onClick={() => void handleSaveTenantAiSettings()}
                                disabled={!canEditTenantAi || isSavingTenantAi}
                                className="bg-indigo-600 text-white px-4 py-2 rounded-lg text-xs font-semibold hover:bg-indigo-700 disabled:opacity-50 transition-colors"
                            >
                                {isSavingTenantAi ? 'Menyimpan...' : 'Simpan Pengaturan AI Tenant'}
                            </button>
                        )}
                    </div>
                </div>
            )}
        </div>

        {/* Bagian Bawah (Lebar Penuh): Pengingat Otomatis & Asisten AI Chat Tim */}
        <div className="bg-white border border-gray-200 rounded-xl p-5">
            <div className="flex flex-wrap items-start justify-between gap-3 mb-4 pb-3 border-b border-gray-100">
                <div className="min-w-0">
                    <div className="flex items-center gap-2">
                        <SparklesIcon className="h-5 w-5 text-violet-600 flex-shrink-0" />
                        <h3 className="text-lg font-bold text-gray-800">
                            Pengingat Otomatis & Asisten AI Chat Tim
                        </h3>
                    </div>
                    <p className="text-xs text-gray-500 mt-0.5">
                        Atur jadwal sapaan/notice jam kerja & shift untuk <strong>{branchDisplayName}</strong> serta asisten AI interaktif (@{sanitizeClientBotHandle(aiSettings.botHandle)}).
                    </p>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-sky-50 text-sky-700 border border-sky-200 whitespace-nowrap">
                        Per Cabang · {branchDisplayName}
                    </span>
                    <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border whitespace-nowrap ${aiStatusBadge.className}`}>
                        {aiStatusBadge.label}
                    </span>
                </div>
            </div>

            {!isChatAndReminderEnabledByOwner && (
                <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                    Modul <strong>Pengingat Otomatis &amp; Asisten AI Chat Tim</strong> sedang dinonaktifkan oleh Owner pada pengaturan <strong>Tenant Artificial Intelligence Assistant</strong> di atas.
                </div>
            )}

            {aiSchemaNotReady && !isDemoMode && (
                <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                    Pengaturan Pengingat Otomatis &amp; Asisten Chat untuk cabang ini belum siap digunakan. Silakan hubungi pengembang untuk mengaktifkannya.
                </div>
            )}

            {isLoadingAiSettings ? (
                <div className="py-10 text-center text-xs text-gray-500">
                    Memuat pengaturan Pengingat Otomatis & Asisten AI cabang...
                </div>
            ) : (
                <>
                    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                        {/* Kolom Kiri (7 kolom): Pengingat & Sapaan Otomatis */}
                        <div className="xl:col-span-7 space-y-4">
                            {!canUseRemindersByPlan && (
                                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                                    {aiAccess.reminderLockMessage ||
                                        'Pengingat & Sapaan Otomatis tersedia mulai Paket Basic / Pro ke atas. Upgrade paket langganan untuk mengaktifkannya.'}
                                </div>
                            )}

                            <div className="flex items-center justify-between gap-3 p-3.5 rounded-lg border border-sky-200 bg-sky-50/40">
                                <div className="min-w-0">
                                    <div className="flex items-center gap-2">
                                        <h4 className="font-semibold text-sm text-gray-800">
                                            Aktifkan Pengingat & Sapaan Otomatis
                                        </h4>
                                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-sky-100 text-sky-700">
                                            Sesuai Paket Aktif
                                        </span>
                                    </div>
                                    <p className="text-xs text-gray-600 mt-0.5">
                                        Kirim sapaan masuk kerja, pengingat istirahat, pergantian shift, atau notice pulang otomatis ke Chat Tim cabang (anti-dobel meski banyak PC aktif).
                                    </p>
                                </div>
                                <ToggleSwitch
                                    name="reminderEnabled"
                                    accent="sky"
                                    checked={aiSettings.reminderEnabled}
                                    onChange={(e) => {
                                        if (!canEditAiSettings) return;
                                        setAiFeedback(null);
                                        setAiSettings((prev) => ({ ...prev, reminderEnabled: e.target.checked }));
                                    }}
                                    disabled={!canEditAiSettings}
                                />
                            </div>

                            {/* Zona Waktu, Wilayah Cabang & Opsi Cuaca */}
                            <div className="p-3.5 border border-gray-200 rounded-lg space-y-3">
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    <div>
                                        <label className="block text-xs font-semibold text-gray-700 mb-1">
                                            Zona Waktu Cabang
                                        </label>
                                        <select
                                            value={aiSettings.timezone}
                                            disabled={!canEditAiSettings}
                                            onChange={(e) => {
                                                setAiFeedback(null);
                                                setSlotPreviewMap({});
                                                setAiSettings((prev) => ({
                                                    ...prev,
                                                    timezone: e.target.value as BranchTimezone,
                                                }));
                                            }}
                                            className="w-full px-2.5 py-1.5 text-xs border border-gray-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-sky-200 focus:border-sky-400 disabled:bg-gray-100"
                                        >
                                            {BRANCH_TIMEZONE_OPTIONS.map((opt) => (
                                                <option key={opt.value} value={opt.value}>
                                                    {opt.label}
                                                </option>
                                            ))}
                                        </select>
                                    </div>
                                    <div>
                                        <label className="block text-xs font-semibold text-gray-700 mb-1">
                                            Wilayah / Kota Cabang
                                        </label>
                                        <input
                                            type="text"
                                            value={aiSettings.cityRegion}
                                            disabled={!canEditAiSettings}
                                            maxLength={80}
                                            placeholder="Contoh: Karanganyar, Bandung, Surabaya"
                                            onChange={(e) => {
                                                setAiFeedback(null);
                                                setSlotPreviewMap({});
                                                setAiSettings((prev) => ({ ...prev, cityRegion: e.target.value }));
                                            }}
                                            className="w-full px-2.5 py-1.5 text-xs border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-200 focus:border-sky-400 disabled:bg-gray-100"
                                        />
                                    </div>
                                </div>

                                <div className="flex items-center justify-between gap-3 pt-2.5 border-t border-gray-100">
                                    <div className="min-w-0">
                                        <p className="text-xs font-semibold text-gray-800">
                                            Sertakan Info Cuaca &amp; Suhu Wilayah Cabang
                                        </p>
                                        <p className="text-[11px] text-gray-500 mt-0.5">
                                            Mengikuti Wilayah/Kota &amp; Zona Waktu di atas untuk jadwal yang mengaktifkan cuaca. Jika cuaca tidak tersedia, pesan tetap tampil alami tanpa menyebut cuaca.
                                        </p>
                                    </div>
                                    <ToggleSwitch
                                        name="weatherEnabled"
                                        accent="sky"
                                        checked={activeChatPrefs.weatherEnabled}
                                        onChange={(e) => {
                                            if (!canEditAiSettings) return;
                                            setAiFeedback(null);
                                            setSlotPreviewMap({});
                                            const enabled = e.target.checked;
                                            setAiSettings((prev) => ({
                                                ...prev,
                                                chatPreferences: {
                                                    ...normalizeClientChatPreferences(prev.chatPreferences),
                                                    weatherEnabled: enabled,
                                                },
                                            }));
                                        }}
                                        disabled={!canEditAiSettings}
                                    />
                                </div>
                            </div>

                            {/* Mode Jam Kerja / Shift */}
                            <div className="p-3.5 border border-gray-200 rounded-lg space-y-3">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div>
                                        <h4 className="font-semibold text-xs text-gray-800 uppercase tracking-wide">
                                            Pola Jam Kerja Cabang
                                        </h4>
                                        <p className="text-[11px] text-gray-500">
                                            Pilih jam kerja reguler (non-shift) atau sistem beberapa shift.
                                        </p>
                                    </div>
                                    <div className="inline-flex rounded-lg border border-gray-200 p-0.5 bg-gray-50">
                                        <button
                                            type="button"
                                            disabled={!canEditAiSettings}
                                            onClick={() => {
                                                setAiFeedback(null);
                                                setAiSettings((prev) => ({ ...prev, workMode: 'non_shift' }));
                                            }}
                                            className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors ${
                                                aiSettings.workMode === 'non_shift'
                                                    ? 'bg-white text-sky-700 shadow-sm'
                                                    : 'text-gray-600 hover:text-gray-800'
                                            }`}
                                        >
                                            Non-Shift
                                        </button>
                                        <button
                                            type="button"
                                            disabled={!canEditAiSettings}
                                            onClick={() => {
                                                setAiFeedback(null);
                                                setAiSettings((prev) => ({ ...prev, workMode: 'shift' }));
                                            }}
                                            className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors ${
                                                aiSettings.workMode === 'shift'
                                                    ? 'bg-white text-sky-700 shadow-sm'
                                                    : 'text-gray-600 hover:text-gray-800'
                                            }`}
                                        >
                                            Multi-Shift
                                        </button>
                                    </div>
                                </div>

                                {aiSettings.workMode === 'non_shift' ? (
                                    <div className="grid grid-cols-2 gap-3 pt-1">
                                        <div>
                                            <label className="block text-[11px] font-medium text-gray-600 mb-1">
                                                Jam Masuk
                                            </label>
                                            <input
                                                type="time"
                                                value={aiSettings.workHours.start}
                                                disabled={!canEditAiSettings}
                                                onChange={(e) => {
                                                    setAiFeedback(null);
                                                    setAiSettings((prev) => ({
                                                        ...prev,
                                                        workHours: { ...prev.workHours, start: e.target.value },
                                                    }));
                                                }}
                                                className="w-full px-2.5 py-1.5 text-xs border border-gray-300 rounded-md disabled:bg-gray-100"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-[11px] font-medium text-gray-600 mb-1">
                                                Jam Pulang
                                            </label>
                                            <input
                                                type="time"
                                                value={aiSettings.workHours.end}
                                                disabled={!canEditAiSettings}
                                                onChange={(e) => {
                                                    setAiFeedback(null);
                                                    setAiSettings((prev) => ({
                                                        ...prev,
                                                        workHours: { ...prev.workHours, end: e.target.value },
                                                    }));
                                                }}
                                                className="w-full px-2.5 py-1.5 text-xs border border-gray-300 rounded-md disabled:bg-gray-100"
                                            />
                                        </div>
                                    </div>
                                ) : (
                                    <div className="space-y-2 pt-1">
                                        {aiSettings.shifts.map((shift) => (
                                            <div key={shift.id} className="grid grid-cols-12 gap-2 items-center">
                                                <input
                                                    type="text"
                                                    value={shift.name}
                                                    disabled={!canEditAiSettings}
                                                    maxLength={32}
                                                    placeholder="Nama Shift"
                                                    onChange={(e) => handleUpdateShift(shift.id, 'name', e.target.value)}
                                                    className="col-span-5 px-2.5 py-1.5 text-xs border border-gray-300 rounded-md disabled:bg-gray-100"
                                                />
                                                <input
                                                    type="time"
                                                    value={shift.start}
                                                    disabled={!canEditAiSettings}
                                                    onChange={(e) => handleUpdateShift(shift.id, 'start', e.target.value)}
                                                    className="col-span-3 px-2 py-1.5 text-xs border border-gray-300 rounded-md disabled:bg-gray-100"
                                                />
                                                <input
                                                    type="time"
                                                    value={shift.end}
                                                    disabled={!canEditAiSettings}
                                                    onChange={(e) => handleUpdateShift(shift.id, 'end', e.target.value)}
                                                    className="col-span-3 px-2 py-1.5 text-xs border border-gray-300 rounded-md disabled:bg-gray-100"
                                                />
                                                <div className="col-span-1 flex justify-end">
                                                    <button
                                                        type="button"
                                                        disabled={!canEditAiSettings || aiSettings.shifts.length <= 1}
                                                        onClick={() => handleRemoveShift(shift.id)}
                                                        title="Hapus Shift"
                                                        className="p-1 text-gray-400 hover:text-red-600 disabled:opacity-30"
                                                    >
                                                        <TrashIcon className="h-4 w-4" />
                                                    </button>
                                                </div>
                                            </div>
                                        ))}
                                        {aiSettings.shifts.length < 6 && (
                                            <button
                                                type="button"
                                                disabled={!canEditAiSettings}
                                                onClick={handleAddShift}
                                                className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700 hover:text-sky-800 disabled:opacity-40"
                                            >
                                                <PlusCircleIcon className="h-4 w-4" />
                                                Tambah Shift
                                            </button>
                                        )}
                                    </div>
                                )}
                            </div>

                            {/* Daftar Jadwal Sapaan & Notice */}
                            <div className="p-3.5 border border-gray-200 rounded-lg space-y-3">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div>
                                        <h4 className="font-semibold text-xs text-gray-800 uppercase tracking-wide">
                                            Daftar Jadwal Sapaan &amp; Notice ({aiSettings.schedules.length}/12)
                                        </h4>
                                        <p className="text-[11px] text-gray-500">
                                            Lihat pratinjau langsung atau klik <strong>Tes Kirim</strong> (berlabel <code>[Tes]</code>) tanpa memotong jadwal asli maupun batas panggilan mention.
                                        </p>
                                    </div>
                                    <button
                                        type="button"
                                        disabled={!canEditAiSettings || aiSettings.schedules.length >= 12}
                                        onClick={handleAddScheduleSlot}
                                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-sky-200 bg-sky-50 text-xs font-semibold text-sky-700 hover:bg-sky-100 disabled:opacity-40 transition-colors"
                                    >
                                        <PlusCircleIcon className="h-4 w-4" />
                                        Tambah Jadwal
                                    </button>
                                </div>

                                {aiSettings.schedules.length === 0 ? (
                                    <div className="text-center py-4 text-xs text-gray-400 border border-dashed rounded-lg">
                                        Belum ada jadwal pengingat. Klik &ldquo;Tambah Jadwal&rdquo; untuk menambahkan.
                                    </div>
                                ) : (
                                    <div className="space-y-3 max-h-[620px] overflow-y-auto pr-1">
                                        {aiSettings.schedules.map((rawSlot) => {
                                            const slot = normalizeClientScheduleSlot(rawSlot, rawSlot.id);
                                            const livePreview = slotPreviewMap[slot.id];
                                            const testSendState = slotTestSendMap[slot.id];
                                            const hasCity = Boolean(aiSettings.cityRegion.trim());
                                            const weatherActiveForSlot =
                                                activeChatPrefs.weatherEnabled && slot.includeWeather && hasCity;
                                            const instantPreviewText =
                                                livePreview?.message ||
                                                buildLocalSchedulePreviewText({
                                                    slot,
                                                    branchName: branchDisplayName,
                                                    cityRegion: aiSettings.cityRegion,
                                                    timezone: aiSettings.timezone,
                                                    weatherEnabled: activeChatPrefs.weatherEnabled,
                                                    weather: livePreview?.weather || null,
                                                });

                                            return (
                                                <div
                                                    key={slot.id}
                                                    className={`p-3 rounded-lg border space-y-2.5 transition-colors ${
                                                        slot.enabled
                                                            ? 'border-gray-200 bg-white'
                                                            : 'border-gray-200 bg-gray-50/70 opacity-80'
                                                    }`}
                                                >
                                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                                        <div className="flex items-center gap-2 min-w-0 flex-1">
                                                            <input
                                                                type="checkbox"
                                                                checked={slot.enabled}
                                                                disabled={!canEditAiSettings}
                                                                onChange={(e) =>
                                                                    handleUpdateScheduleSlot(slot.id, 'enabled', e.target.checked)
                                                                }
                                                                className="h-4 w-4 rounded border-gray-300 text-sky-600 focus:ring-sky-500"
                                                            />
                                                            <input
                                                                type="time"
                                                                value={slot.time}
                                                                disabled={!canEditAiSettings}
                                                                onChange={(e) =>
                                                                    handleUpdateScheduleSlot(slot.id, 'time', e.target.value)
                                                                }
                                                                className="px-2 py-1 text-xs font-semibold border border-gray-300 rounded-md bg-white disabled:bg-gray-100"
                                                            />
                                                            <input
                                                                type="text"
                                                                value={slot.label}
                                                                disabled={!canEditAiSettings}
                                                                maxLength={48}
                                                                placeholder="Nama jadwal (mis. Sapaan Pagi)"
                                                                onChange={(e) =>
                                                                    handleUpdateScheduleSlot(slot.id, 'label', e.target.value)
                                                                }
                                                                className="flex-1 min-w-[130px] px-2.5 py-1 text-xs border border-gray-300 rounded-md disabled:bg-gray-100"
                                                            />
                                                        </div>
                                                        <button
                                                            type="button"
                                                            disabled={!canEditAiSettings}
                                                            onClick={() => handleRemoveScheduleSlot(slot.id)}
                                                            title="Hapus Jadwal"
                                                            className="p-1 text-gray-400 hover:text-red-600 disabled:opacity-30"
                                                        >
                                                            <TrashIcon className="h-4 w-4" />
                                                        </button>
                                                    </div>

                                                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                                        <select
                                                            value={slot.purpose}
                                                            disabled={!canEditAiSettings}
                                                            onChange={(e) =>
                                                                handleUpdateScheduleSlot(
                                                                    slot.id,
                                                                    'purpose',
                                                                    e.target.value as SchedulePurpose
                                                                )
                                                            }
                                                            className="px-2 py-1 text-xs border border-gray-300 rounded-md bg-white disabled:bg-gray-100"
                                                        >
                                                            {SCHEDULE_PURPOSE_OPTIONS.map((p) => (
                                                                <option key={p.value} value={p.value}>
                                                                    {p.label}
                                                                </option>
                                                            ))}
                                                        </select>

                                                        <select
                                                            value={slot.roomTag}
                                                            disabled={!canEditAiSettings}
                                                            onChange={(e) =>
                                                                handleUpdateScheduleSlot(slot.id, 'roomTag', e.target.value)
                                                            }
                                                            className="px-2 py-1 text-xs border border-gray-300 rounded-md bg-white disabled:bg-gray-100"
                                                        >
                                                            {CHAT_DIVISION_TARGETS.map((div) => (
                                                                <option key={div} value={div}>
                                                                    Target: {div}
                                                                </option>
                                                            ))}
                                                        </select>

                                                        <select
                                                            value={slot.mode}
                                                            disabled={!canEditAiSettings}
                                                            onChange={(e) =>
                                                                handleUpdateScheduleSlot(
                                                                    slot.id,
                                                                    'mode',
                                                                    e.target.value as ScheduleMessageMode
                                                                )
                                                            }
                                                            className="px-2 py-1 text-xs border border-gray-300 rounded-md bg-white disabled:bg-gray-100"
                                                        >
                                                            <option value="natural_template">Template Alami</option>
                                                            <option value="custom">Teks Kustom</option>
                                                            <option value="ai_natural" disabled={!canUseAiNaturalMode}>
                                                                Variasi AI Alami {!canUseAiNaturalMode ? '(Enterprise)' : ''}
                                                            </option>
                                                        </select>
                                                    </div>

                                                    {/* Gaya / Prompt & Opsi Cuaca per Jadwal */}
                                                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                                                        {slot.mode !== 'custom' ? (
                                                            <div className="sm:col-span-7">
                                                                <select
                                                                    value={slot.stylePreset}
                                                                    disabled={!canEditAiSettings}
                                                                    onChange={(e) =>
                                                                        handleUpdateScheduleSlot(
                                                                            slot.id,
                                                                            'stylePreset',
                                                                            e.target.value as ScheduleStylePreset
                                                                        )
                                                                    }
                                                                    aria-label="Gaya atau arahan sapaan"
                                                                    className="w-full px-2 py-1 text-xs border border-gray-300 rounded-md bg-white disabled:bg-gray-100"
                                                                >
                                                                    {SCHEDULE_STYLE_PRESET_OPTIONS.map((opt) => (
                                                                        <option key={opt.value} value={opt.value}>
                                                                            Gaya: {opt.label}
                                                                        </option>
                                                                    ))}
                                                                </select>
                                                            </div>
                                                        ) : (
                                                            <div className="sm:col-span-7 text-[10px] text-gray-500">
                                                                Variabel: <code className="font-mono">{'{cabang}'}</code>,{' '}
                                                                <code className="font-mono">{'{kota}'}</code>,{' '}
                                                                <code className="font-mono">{'{jam}'}</code>,{' '}
                                                                <code className="font-mono">{'{cuaca}'}</code>,{' '}
                                                                <code className="font-mono">{'{suhu}'}</code>
                                                            </div>
                                                        )}

                                                        <label
                                                            className={`sm:col-span-5 inline-flex items-center gap-1.5 text-[11px] px-2 py-1 rounded-md border ${
                                                                activeChatPrefs.weatherEnabled
                                                                    ? 'border-sky-200 bg-sky-50/50 text-sky-900'
                                                                    : 'border-gray-200 bg-gray-50 text-gray-400'
                                                            }`}
                                                            title={
                                                                !activeChatPrefs.weatherEnabled
                                                                    ? 'Aktifkan sakelar cuaca cabang di atas terlebih dahulu'
                                                                    : !hasCity
                                                                      ? 'Isi Wilayah / Kota Cabang di atas untuk mengambil data cuaca'
                                                                      : 'Sertakan kondisi cuaca & suhu wilayah pada jadwal ini'
                                                            }
                                                        >
                                                            <input
                                                                type="checkbox"
                                                                checked={slot.includeWeather}
                                                                disabled={!canEditAiSettings || !activeChatPrefs.weatherEnabled}
                                                                onChange={(e) =>
                                                                    handleUpdateScheduleSlot(
                                                                        slot.id,
                                                                        'includeWeather',
                                                                        e.target.checked
                                                                    )
                                                                }
                                                                className="h-3.5 w-3.5 rounded border-gray-300 text-sky-600 focus:ring-sky-500"
                                                            />
                                                            <span className="font-medium truncate">
                                                                Sertakan Cuaca &amp; Suhu
                                                            </span>
                                                        </label>
                                                    </div>

                                                    {slot.mode !== 'custom' && slot.stylePreset === 'custom_prompt' && (
                                                        <textarea
                                                            rows={2}
                                                            value={slot.customStylePrompt}
                                                            disabled={!canEditAiSettings}
                                                            maxLength={220}
                                                            placeholder={
                                                                slot.mode === 'ai_natural'
                                                                    ? 'Tulis arahan gaya sapaan kustom (mis. Santai hangat ala tim percetakan, beri semangat untuk tim cetak & finishing)...'
                                                                    : 'Tulis catatan tambahan / gaya penutup kustom (mis. Jangan lupa cek bahan & antrian prioritas ya!)...'
                                                            }
                                                            onChange={(e) =>
                                                                handleUpdateScheduleSlot(
                                                                    slot.id,
                                                                    'customStylePrompt',
                                                                    e.target.value
                                                                )
                                                            }
                                                            className="w-full px-2.5 py-1.5 text-xs border border-gray-300 rounded-md resize-none focus:outline-none focus:ring-2 focus:ring-sky-200 disabled:bg-gray-100"
                                                        />
                                                    )}

                                                    {aiSettings.workMode === 'shift' && (
                                                        <div>
                                                            <select
                                                                value={slot.shiftName}
                                                                disabled={!canEditAiSettings}
                                                                onChange={(e) =>
                                                                    handleUpdateScheduleSlot(slot.id, 'shiftName', e.target.value)
                                                                }
                                                                className="w-full sm:w-1/2 px-2 py-1 text-xs border border-gray-300 rounded-md bg-white disabled:bg-gray-100"
                                                            >
                                                                <option value="">Berlaku untuk semua shift</option>
                                                                {aiSettings.shifts.map((sh) => (
                                                                    <option key={sh.id} value={sh.name}>
                                                                        Shift: {sh.name} ({sh.start}–{sh.end})
                                                                    </option>
                                                                ))}
                                                            </select>
                                                        </div>
                                                    )}

                                                    {slot.mode === 'custom' && (
                                                        <textarea
                                                            rows={2}
                                                            value={slot.customText}
                                                            disabled={!canEditAiSettings}
                                                            maxLength={360}
                                                            placeholder="Contoh: Semangat tim {kota}, walau cuaca lagi {cuaca} ({suhu}), yuk mulai aktivitas jam {jam}!"
                                                            onChange={(e) =>
                                                                handleUpdateScheduleSlot(slot.id, 'customText', e.target.value)
                                                            }
                                                            className="w-full px-2.5 py-1.5 text-xs border border-gray-300 rounded-md resize-none focus:outline-none focus:ring-2 focus:ring-sky-200 disabled:bg-gray-100"
                                                        />
                                                    )}

                                                    <div className="flex flex-wrap items-center gap-1">
                                                        <span className="text-[11px] text-gray-500 mr-1">Hari:</span>
                                                        {DAY_OF_WEEK_OPTIONS.map((day) => {
                                                            const active = slot.daysOfWeek.includes(day.value);
                                                            return (
                                                                <button
                                                                    key={day.value}
                                                                    type="button"
                                                                    disabled={!canEditAiSettings}
                                                                    onClick={() => handleToggleScheduleDay(slot.id, day.value)}
                                                                    className={`px-2 py-0.5 text-[11px] font-medium rounded border transition-colors ${
                                                                        active
                                                                            ? 'bg-sky-600 text-white border-sky-600'
                                                                            : 'bg-white text-gray-600 border-gray-300 hover:bg-gray-50'
                                                                    } disabled:opacity-50`}
                                                                >
                                                                    {day.short}
                                                                </button>
                                                            );
                                                        })}
                                                    </div>

                                                    {/* Kotak Pratinjau & Tombol Tes Kirim */}
                                                    <div className="rounded-lg border border-gray-200 bg-gray-50/80 px-2.5 py-2 space-y-1.5">
                                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                                            <div className="flex items-center gap-1.5 flex-wrap">
                                                                <span className="text-[10px] font-semibold uppercase tracking-wide text-gray-500">
                                                                    Pratinjau Pesan
                                                                </span>
                                                                {livePreview?.weather && (
                                                                    <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-sky-100 text-sky-800">
                                                                        {livePreview.weather.locationLabel}: {livePreview.weather.conditionText} ({livePreview.weather.temperatureC}°C)
                                                                    </span>
                                                                )}
                                                                {!livePreview?.weather && weatherActiveForSlot && (
                                                                    <span className="text-[10px] text-sky-700">
                                                                        (Klik Pratinjau Aktual untuk muat cuaca)
                                                                    </span>
                                                                )}
                                                                {activeChatPrefs.weatherEnabled && slot.includeWeather && !hasCity && (
                                                                    <span className="text-[10px] text-amber-700">
                                                                        Isi Wilayah/Kota Cabang agar info cuaca tampil
                                                                    </span>
                                                                )}
                                                            </div>
                                                            <div className="flex items-center gap-1.5">
                                                                <button
                                                                    type="button"
                                                                    disabled={!canEditAiSettings || livePreview?.loading}
                                                                    onClick={() => void handleLoadLiveSchedulePreview(slot)}
                                                                    className="px-2 py-1 rounded border border-gray-300 bg-white text-[11px] font-semibold text-gray-700 hover:bg-gray-100 disabled:opacity-50 transition-colors"
                                                                >
                                                                    {livePreview?.loading ? 'Memuat...' : 'Pratinjau Aktual'}
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    disabled={!canEditAiSettings || testSendState?.sending}
                                                                    onClick={() => void handleSendTestScheduleSlot(slot)}
                                                                    className="px-2.5 py-1 rounded border border-sky-600 bg-sky-600 text-[11px] font-semibold text-white hover:bg-sky-700 disabled:opacity-50 transition-colors"
                                                                >
                                                                    {testSendState?.sending ? 'Mengirim...' : 'Tes Kirim'}
                                                                </button>
                                                            </div>
                                                        </div>

                                                        <p className="text-[11px] text-gray-800 leading-relaxed whitespace-pre-line">
                                                            {instantPreviewText}
                                                        </p>

                                                        {livePreview?.error && (
                                                            <p className="text-[10px] font-medium text-red-600">
                                                                {livePreview.error}
                                                            </p>
                                                        )}

                                                        {testSendState?.text && (
                                                            <p
                                                                className={`text-[10px] font-medium ${
                                                                    testSendState.status === 'success'
                                                                        ? 'text-emerald-700'
                                                                        : 'text-red-600'
                                                                }`}
                                                            >
                                                                {testSendState.text}
                                                            </p>
                                                        )}
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>
                        </div>

                        {/* Kolom Kanan (5 kolom): Asisten AI Interaktif (@nala.bot) */}
                        <div className="xl:col-span-5 space-y-4">
                            <div className="p-4 rounded-xl border border-violet-200 bg-violet-50/30 space-y-4">
                                <div className="flex items-start justify-between gap-3">
                                    <div className="min-w-0">
                                        <h4 className="font-bold text-sm text-gray-800 flex items-center gap-1.5">
                                            {!aiAccess.canUseInteractiveAi || aiAccess.isForceDisabled ? (
                                                <LockClosedIcon className="h-4 w-4 text-amber-600 flex-shrink-0" />
                                            ) : (
                                                <SparklesIcon className="h-4 w-4 text-violet-600 flex-shrink-0" />
                                            )}
                                            Asisten AI Interaktif (@{sanitizeClientBotHandle(aiSettings.botHandle)})
                                        </h4>
                                        <p className="text-xs text-gray-600 mt-0.5">
                                            Staf dapat menyebut <strong>@{sanitizeClientBotHandle(aiSettings.botHandle)}</strong> di Chat Tim untuk obrolan singkat atau tanya info operasional cabang ini secara ringkas.
                                        </p>
                                    </div>
                                    <ToggleSwitch
                                        name="aiEnabled"
                                        accent="violet"
                                        checked={aiAccess.canUseInteractiveAi && !aiAccess.isForceDisabled ? aiSettings.aiEnabled : false}
                                        onChange={(e) => {
                                            if (!canEditAiSettings || !aiAccess.canUseInteractiveAi || aiAccess.isForceDisabled) return;
                                            setAiFeedback(null);
                                            setAiSettings((prev) => ({ ...prev, aiEnabled: e.target.checked }));
                                        }}
                                        disabled={!canEditAiSettings || !aiAccess.canUseInteractiveAi || aiAccess.isForceDisabled}
                                    />
                                </div>

                                {aiAccess.isForceDisabled ? (
                                    <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800 space-y-1">
                                        <p className="font-semibold">Asisten AI Dinonaktifkan oleh Pengembang</p>
                                        <p>{aiAccess.lockMessage || 'Layanan Asisten AI sedang dikunci sementara oleh pengembang. Mode Pengingat Otomatis tetap dapat berjalan normal.'}</p>
                                    </div>
                                ) : !aiAccess.canUseInteractiveAi ? (
                                    <div className="rounded-lg border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900 space-y-2">
                                        <div className="flex items-center gap-1.5 font-semibold">
                                            <LockClosedIcon className="h-4 w-4 text-amber-700 flex-shrink-0" />
                                            <span>Eksklusif Paket Tertinggi (Enterprise)</span>
                                        </div>
                                        <p className="leading-relaxed">
                                            {aiAccess.lockMessage ||
                                                `Asisten AI pintar (${derivedTenantAiLabels.mentionTag}) eksklusif Paket Enterprise atau dapat diajukan melalui request khusus & perjanjian ke pengembang.`}
                                        </p>
                                        <p className="text-[11px] text-amber-800">
                                            Selama belum aktif, cabang tetap dapat menggunakan <strong>Mode Pengingat & Sapaan Otomatis</strong> di sebelah kiri tanpa batas.
                                        </p>
                                        {supportContact && (
                                            <p className="text-[11px] font-semibold text-amber-900 pt-1 border-t border-amber-200/70">
                                                Hubungi Pengembang / Upgrade: {supportContact}
                                            </p>
                                        )}
                                    </div>
                                ) : (
                                    <>
                                        {aiAccess.accessSource === 'custom_granted' && aiAccess.customExpiresAt && (
                                            <div className="rounded-lg border border-violet-200 bg-violet-100/60 px-3 py-2 text-[11px] text-violet-900">
                                                Akses AI aktif melalui izin khusus pengembang hingga{' '}
                                                <strong>{new Date(aiAccess.customExpiresAt).toLocaleDateString('id-ID')}</strong>.
                                            </div>
                                        )}

                                        <div className={`space-y-3 ${!aiSettings.aiEnabled ? 'opacity-60' : ''}`}>
                                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                                <div>
                                                    <label className="block text-xs font-semibold text-gray-700 mb-1">
                                                        Nama Tampilan Bot
                                                    </label>
                                                    <input
                                                        type="text"
                                                        value={aiSettings.botName}
                                                        disabled={!canEditAiSettings || !aiSettings.aiEnabled}
                                                        maxLength={40}
                                                        placeholder={derivedTenantAiLabels.assistantDisplayName}
                                                        onChange={(e) => {
                                                            setAiFeedback(null);
                                                            setAiSettings((prev) => ({ ...prev, botName: e.target.value }));
                                                        }}
                                                        className="w-full px-2.5 py-1.5 text-xs border border-gray-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-violet-200 disabled:bg-gray-100"
                                                    />
                                                </div>
                                                <div>
                                                    <label className="block text-xs font-semibold text-gray-700 mb-1">
                                                        Panggilan Mention (@)
                                                    </label>
                                                    <div className="flex items-center">
                                                        <span className="px-2 py-1.5 text-xs font-semibold bg-gray-100 border border-r-0 border-gray-300 rounded-l-md text-gray-600">
                                                            @
                                                        </span>
                                                        <input
                                                            type="text"
                                                            value={aiSettings.botHandle}
                                                            disabled={!canEditAiSettings || !aiSettings.aiEnabled}
                                                            maxLength={24}
                                                            placeholder={derivedTenantAiLabels.mentionHandle}
                                                            onChange={(e) => {
                                                                setAiFeedback(null);
                                                                setAiSettings((prev) => ({
                                                                    ...prev,
                                                                    botHandle: e.target.value.replace(/^@+/, ''),
                                                                }));
                                                            }}
                                                            onBlur={() =>
                                                                setAiSettings((prev) => ({
                                                                    ...prev,
                                                                    botHandle: sanitizeClientBotHandle(
                                                                        prev.botHandle || derivedTenantAiLabels.mentionHandle
                                                                    ),
                                                                }))
                                                            }
                                                            className="w-full px-2.5 py-1.5 text-xs border border-gray-300 rounded-r-md bg-white focus:outline-none focus:ring-2 focus:ring-violet-200 disabled:bg-gray-100"
                                                        />
                                                    </div>
                                                </div>
                                            </div>

                                            {/* Gaya Bahasa / Logat Balasan */}
                                            <div className="p-3 rounded-lg border border-violet-200/80 bg-white space-y-2">
                                                <div className="flex items-center justify-between gap-2">
                                                    <label className="text-xs font-semibold text-gray-800">
                                                        Gaya Bahasa / Logat Balasan
                                                    </label>
                                                    <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-violet-50 text-violet-700 border border-violet-200">
                                                        Santai &amp; Gaul
                                                    </span>
                                                </div>
                                                <select
                                                    value={activeChatPrefs.languageStyle}
                                                    disabled={!canEditAiSettings || !aiSettings.aiEnabled}
                                                    onChange={(e) => {
                                                        setAiFeedback(null);
                                                        const nextLang = e.target.value as BranchAiLanguageStyle;
                                                        setAiSettings((prev) => ({
                                                            ...prev,
                                                            chatPreferences: {
                                                                ...normalizeClientChatPreferences(prev.chatPreferences),
                                                                languageStyle: nextLang,
                                                            },
                                                        }));
                                                    }}
                                                    className="w-full px-2.5 py-1.5 text-xs border border-gray-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-violet-200 disabled:bg-gray-100"
                                                >
                                                    {AI_LANGUAGE_STYLE_OPTIONS.map((opt) => (
                                                        <option key={opt.value} value={opt.value}>
                                                            {opt.label}
                                                        </option>
                                                    ))}
                                                </select>
                                                <p className="text-[11px] text-violet-800 bg-violet-50/70 border border-violet-100 rounded px-2 py-1.5 italic leading-snug">
                                                    &ldquo;{selectedLanguageOption.sample}&rdquo;
                                                </p>
                                                <p className="text-[10px] text-gray-500">
                                                    Angka, nomor nota, nama pelanggan, dan status operasional tetap disampaikan jelas.
                                                </p>
                                            </div>

                                            {/* Hiburan & Pencair Suasana (Lagu & Info Viral) */}
                                            <div className="p-3 rounded-lg border border-violet-200/80 bg-white">
                                                <label className="flex items-start justify-between gap-3 cursor-pointer">
                                                    <div className="min-w-0">
                                                        <div className="flex items-center gap-1.5 flex-wrap">
                                                            <span className="text-xs font-semibold text-gray-800">
                                                                Hiburan &amp; Pencair Suasana (Lagu &amp; Info Viral)
                                                            </span>
                                                            <span
                                                                className={`text-[10px] font-medium px-1.5 py-0.5 rounded border ${
                                                                    activeChatPrefs.entertainmentEnabled
                                                                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                                                        : 'bg-gray-100 text-gray-600 border-gray-200'
                                                                }`}
                                                            >
                                                                {activeChatPrefs.entertainmentEnabled ? 'Aktif' : 'Nonaktif'}
                                                            </span>
                                                        </div>
                                                        <p className="text-[10px] text-gray-500 mt-0.5 leading-snug">
                                                            Izinkan asisten menanggapi obrolan lagu viral, info hiburan ringan, pantun, dan candaan tim tanpa mengubah akses data cabang.
                                                        </p>
                                                    </div>
                                                    <input
                                                        type="checkbox"
                                                        checked={activeChatPrefs.entertainmentEnabled}
                                                        disabled={!canEditAiSettings || !aiSettings.aiEnabled}
                                                        onChange={(e) => {
                                                            setAiFeedback(null);
                                                            const checked = e.target.checked;
                                                            setAiSettings((prev) => ({
                                                                ...prev,
                                                                chatPreferences: {
                                                                    ...normalizeClientChatPreferences(prev.chatPreferences),
                                                                    entertainmentEnabled: checked,
                                                                },
                                                            }));
                                                        }}
                                                        className="mt-0.5 w-4 h-4 rounded border-gray-300 text-violet-600 focus:ring-violet-500 shrink-0 disabled:opacity-50"
                                                    />
                                                </label>
                                            </div>

                                            {/* Batas Panggilan Mention (@) & Panjang Pesan */}
                                            <div className="p-3 rounded-lg border border-gray-200 bg-white space-y-2.5">
                                                <div>
                                                    <h5 className="text-xs font-semibold text-gray-800">
                                                        Batas Panggilan Mention (@) &amp; Panjang Pesan
                                                    </h5>
                                                    <p className="text-[10px] text-gray-500 mt-0.5">
                                                        Isi <strong>0</strong> pada batas per menit, per jam, atau per hari jika tanpa batas khusus cabang.
                                                    </p>
                                                </div>

                                                <div className="grid grid-cols-3 gap-2">
                                                    <div>
                                                        <label className="block text-[10px] font-medium text-gray-600 mb-0.5">
                                                            Per Menit (0–60)
                                                        </label>
                                                        <input
                                                            type="number"
                                                            min={0}
                                                            max={60}
                                                            value={aiSettings.chatPreferences?.mentionLimits?.maxPerMinute ?? activeChatPrefs.mentionLimits.maxPerMinute}
                                                            disabled={!canEditAiSettings || !aiSettings.aiEnabled}
                                                            onChange={(e) => handleUpdateMentionLimit('maxPerMinute', e.target.value)}
                                                            className="w-full px-2 py-1 text-xs border border-gray-300 rounded-md bg-white disabled:bg-gray-100"
                                                        />
                                                    </div>
                                                    <div>
                                                        <label className="block text-[10px] font-medium text-gray-600 mb-0.5">
                                                            Per Jam (0–500)
                                                        </label>
                                                        <input
                                                            type="number"
                                                            min={0}
                                                            max={500}
                                                            value={aiSettings.chatPreferences?.mentionLimits?.maxPerHour ?? activeChatPrefs.mentionLimits.maxPerHour}
                                                            disabled={!canEditAiSettings || !aiSettings.aiEnabled}
                                                            onChange={(e) => handleUpdateMentionLimit('maxPerHour', e.target.value)}
                                                            className="w-full px-2 py-1 text-xs border border-gray-300 rounded-md bg-white disabled:bg-gray-100"
                                                        />
                                                    </div>
                                                    <div>
                                                        <label className="block text-[10px] font-medium text-gray-600 mb-0.5">
                                                            Per Hari (0–5000)
                                                        </label>
                                                        <input
                                                            type="number"
                                                            min={0}
                                                            max={5000}
                                                            value={aiSettings.chatPreferences?.mentionLimits?.maxPerDay ?? activeChatPrefs.mentionLimits.maxPerDay}
                                                            disabled={!canEditAiSettings || !aiSettings.aiEnabled}
                                                            onChange={(e) => handleUpdateMentionLimit('maxPerDay', e.target.value)}
                                                            className="w-full px-2 py-1 text-xs border border-gray-300 rounded-md bg-white disabled:bg-gray-100"
                                                        />
                                                    </div>
                                                    <div>
                                                        <label className="block text-[10px] font-medium text-gray-600 mb-0.5">
                                                            Maks Pesan (kar)
                                                        </label>
                                                        <input
                                                            type="number"
                                                            min={60}
                                                            max={1000}
                                                            value={aiSettings.chatPreferences?.mentionLimits?.maxInputChars ?? activeChatPrefs.mentionLimits.maxInputChars}
                                                            disabled={!canEditAiSettings || !aiSettings.aiEnabled}
                                                            onChange={(e) => handleUpdateMentionLimit('maxInputChars', e.target.value)}
                                                            className="w-full px-2 py-1 text-xs border border-gray-300 rounded-md bg-white disabled:bg-gray-100"
                                                        />
                                                    </div>
                                                    <div>
                                                        <label className="block text-[10px] font-medium text-gray-600 mb-0.5">
                                                            Maks Balasan (kar)
                                                        </label>
                                                        <input
                                                            type="number"
                                                            min={120}
                                                            max={800}
                                                            value={aiSettings.chatPreferences?.mentionLimits?.maxReplyChars ?? activeChatPrefs.mentionLimits.maxReplyChars}
                                                            disabled={!canEditAiSettings || !aiSettings.aiEnabled}
                                                            onChange={(e) => handleUpdateMentionLimit('maxReplyChars', e.target.value)}
                                                            className="w-full px-2 py-1 text-xs border border-gray-300 rounded-md bg-white disabled:bg-gray-100"
                                                        />
                                                    </div>
                                                    <div>
                                                        <label className="block text-[10px] font-medium text-gray-600 mb-0.5">
                                                            Maks Baris (1–4)
                                                        </label>
                                                        <input
                                                            type="number"
                                                            min={1}
                                                            max={4}
                                                            value={aiSettings.chatPreferences?.mentionLimits?.maxReplyLines ?? activeChatPrefs.mentionLimits.maxReplyLines}
                                                            disabled={!canEditAiSettings || !aiSettings.aiEnabled}
                                                            onChange={(e) => handleUpdateMentionLimit('maxReplyLines', e.target.value)}
                                                            className="w-full px-2 py-1 text-xs border border-gray-300 rounded-md bg-white disabled:bg-gray-100"
                                                        />
                                                    </div>
                                                </div>
                                            </div>

                                            {/* Varian Pesan Saat Batas Tercapai */}
                                            <div className="p-3 rounded-lg border border-gray-200 bg-white space-y-2">
                                                <div>
                                                    <label className="block text-xs font-semibold text-gray-800">
                                                        Varian Pesan Saat Batas Tercapai
                                                    </label>
                                                    <p className="text-[10px] text-gray-500 mt-0.5">
                                                        Ditampilkan langsung sebagai balasan di ruang chat saat batas panggilan mention tercapai.
                                                    </p>
                                                </div>
                                                <select
                                                    value={activeChatPrefs.limitReplyVariant}
                                                    disabled={!canEditAiSettings || !aiSettings.aiEnabled}
                                                    onChange={(e) => {
                                                        setAiFeedback(null);
                                                        const nextVariant = e.target.value as BranchAiLimitReplyVariant;
                                                        setAiSettings((prev) => ({
                                                            ...prev,
                                                            chatPreferences: {
                                                                ...normalizeClientChatPreferences(prev.chatPreferences),
                                                                limitReplyVariant: nextVariant,
                                                            },
                                                        }));
                                                    }}
                                                    className="w-full px-2.5 py-1.5 text-xs border border-gray-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-violet-200 disabled:bg-gray-100"
                                                >
                                                    {AI_LIMIT_REPLY_VARIANT_OPTIONS.map((opt) => (
                                                        <option key={opt.value} value={opt.value}>
                                                            {opt.label}
                                                        </option>
                                                    ))}
                                                </select>
                                                <p className="text-[10px] text-gray-500">
                                                    {selectedLimitVariantOption.desc}
                                                </p>

                                                {activeChatPrefs.limitReplyVariant === 'custom' && (
                                                    <div className="space-y-1">
                                                        <textarea
                                                            rows={2}
                                                            maxLength={240}
                                                            value={aiSettings.chatPreferences?.limitReplyCustomText ?? ''}
                                                            disabled={!canEditAiSettings || !aiSettings.aiEnabled}
                                                            placeholder="Contoh: Santai dulu ya {nama}, panggilan ke {bot} lagi padat. Coba panggil lagi sebentar lagi ya!"
                                                            onChange={(e) => {
                                                                setAiFeedback(null);
                                                                const val = e.target.value;
                                                                setAiSettings((prev) => ({
                                                                    ...prev,
                                                                    chatPreferences: {
                                                                        ...normalizeClientChatPreferences(prev.chatPreferences),
                                                                        limitReplyCustomText: val,
                                                                    },
                                                                }));
                                                            }}
                                                            className="w-full px-2.5 py-1.5 text-xs border border-gray-300 rounded-md resize-none focus:outline-none focus:ring-2 focus:ring-violet-200 disabled:bg-gray-100"
                                                        />
                                                        <p className="text-[10px] text-gray-400">
                                                            Opsional: pakai <code className="font-mono">{'{nama}'}</code> untuk nama pengirim atau <code className="font-mono">{'{bot}'}</code> untuk nama asisten.
                                                        </p>
                                                    </div>
                                                )}

                                                <div className="rounded-md border border-gray-200 bg-gray-50 px-2.5 py-2 space-y-0.5">
                                                    <span className="block text-[10px] font-semibold text-gray-500">
                                                        Contoh balasan di Chat Tim:
                                                    </span>
                                                    <p className="text-[11px] text-gray-800 leading-snug">
                                                        {limitReplyPreviewText}
                                                    </p>
                                                </div>
                                            </div>

                                            {/* Izin Akses Data Cabang (Opsional, terlipat secara default) */}
                                            <div className="rounded-lg border border-gray-200 bg-white overflow-hidden">
                                                <button
                                                    type="button"
                                                    onClick={() => setShowDataTopicsPanel((prev) => !prev)}
                                                    className="w-full flex items-center justify-between gap-2 px-3 py-2 text-left hover:bg-gray-50 transition-colors"
                                                    aria-expanded={showDataTopicsPanel}
                                                >
                                                    <span className="text-xs font-semibold text-gray-700">
                                                        Izin Akses Data Cabang (Opsional)
                                                    </span>
                                                    <span className="text-[11px] font-medium text-violet-700">
                                                        {enabledDataTopicsCount}/4 aktif {showDataTopicsPanel ? '▲' : '▼'}
                                                    </span>
                                                </button>
                                                {showDataTopicsPanel && (
                                                    <div className="px-2.5 pb-2.5 pt-1 border-t border-gray-100 space-y-2">
                                                        {([
                                                            {
                                                                key: 'orders',
                                                                title: 'Order & Nota Cabang',
                                                                desc: 'Hanya dibaca jika staf menanyakan nomor nota, nama pelanggan, atau status ambil.',
                                                            },
                                                            {
                                                                key: 'receivables',
                                                                title: 'Piutang & Status Pembayaran',
                                                                desc: 'Hanya dibaca jika staf menanyakan status lunas/DP atau sisa tagihan.',
                                                            },
                                                            {
                                                                key: 'production',
                                                                title: 'Produksi & Antrian Cetak',
                                                                desc: 'Hanya dibaca jika staf menanyakan antrian cetak atau progres produksi.',
                                                            },
                                                            {
                                                                key: 'inventory',
                                                                title: 'Stok & Bahan Operasional',
                                                                desc: 'Hanya dibaca jika staf menanyakan sisa stok bahan cabang.',
                                                            },
                                                        ] as const).map((topic) => (
                                                            <div
                                                                key={topic.key}
                                                                className="flex items-center justify-between gap-3 p-2 rounded-lg border border-gray-200 bg-gray-50/60"
                                                            >
                                                                <div className="min-w-0">
                                                                    <p className="text-xs font-semibold text-gray-800">{topic.title}</p>
                                                                    <p className="text-[11px] text-gray-500">{topic.desc}</p>
                                                                </div>
                                                                <ToggleSwitch
                                                                    name={`topic_${topic.key}`}
                                                                    accent="violet"
                                                                    checked={aiSettings.allowedTopics[topic.key]}
                                                                    onChange={(e) => {
                                                                        if (!canEditAiSettings || !aiSettings.aiEnabled) return;
                                                                        setAiFeedback(null);
                                                                        setAiSettings((prev) => ({
                                                                            ...prev,
                                                                            allowedTopics: {
                                                                                ...prev.allowedTopics,
                                                                                [topic.key]: e.target.checked,
                                                                            },
                                                                        }));
                                                                    }}
                                                                    disabled={!canEditAiSettings || !aiSettings.aiEnabled}
                                                                />
                                                            </div>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    </>
                                )}

                                <p className="text-[11px] text-gray-500 pt-2 border-t border-violet-200/70">
                                    Privasi ketat: asisten hanya membaca data milik <strong>{branchDisplayName}</strong> sesuai izin aktif, tanpa akses HPP/modal, gaji staf, maupun info internal sistem.
                                </p>
                            </div>
                        </div>
                    </div>

                    {aiFeedback && (
                        <div
                            className={`mt-4 rounded-lg border px-3 py-2 text-xs font-medium ${
                                aiFeedback.type === 'success'
                                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                    : 'border-red-200 bg-red-50 text-red-700'
                            }`}
                        >
                            {aiFeedback.text}
                        </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 mt-5 border-t pt-4">
                        <span className="text-[11px] text-gray-500">
                            Dapat diatur oleh <strong>Owner</strong> maupun <strong>Admin Cabang</strong> untuk {branchDisplayName}.
                        </span>
                        <button
                            type="button"
                            onClick={() => void handleSaveAiSettings()}
                            disabled={!canEditAiSettings || isSavingAiSettings}
                            className="bg-violet-600 text-white px-5 py-2 rounded-lg text-sm font-semibold hover:bg-violet-700 disabled:opacity-50 transition-colors"
                        >
                            {isSavingAiSettings ? 'Menyimpan...' : 'Simpan Pengaturan Pengingat & AI'}
                        </button>
                    </div>
                </>
            )}
        </div>
        </>
        )}
        </div>
    );
};

// --- Settings Component ---
interface SettingsProps {
    users: Profile[];
    branches: BranchItem[];
    menuPermissions: MenuPermissions;
    currentUser: Profile | null;
    currentUserLevel: UserLevel;
    notificationSettings: NotificationSettings;
    tenantAiSettings?: TenantAiSettings;
    onTenantAiSettingsUpdated?: (next: TenantAiSettings) => void;
    tenantAddonsSnapshot?: TenantAddonsSnapshotState | null;
    onTenantAddonsSnapshotUpdated?: (next: TenantAddonsSnapshotState) => void;
    storeInfo: StoreInfo | null;
    resolvedLogoUrl?: string;
    themeSettings: ThemeSettings;
    tenantInfo: TenantInfo | null;
    platformBranding?: PlatformBranding;
    paymentMethods: PaymentMethod[];
    initialTab?: string;
    getAccessToken: () => Promise<string | null>;
    onBranchesChanged: () => Promise<void> | void;
    onRefreshTenant: () => Promise<void>;
    onImportCompleted?: () => Promise<void> | void;
    onOpenSuspendedExport?: () => void;
    onForceLocalLogout?: () => void;
    onCreateTeamMember: (payload: {
        name: string;
        email: string;
        password: string;
        level: UserLevel;
        position?: string;
        branchId?: string;
    }) => Promise<{ ok: boolean; error?: string }>;
    onResetTeamPassword: (userId: string, newPassword: string) => Promise<{ ok: boolean; error?: string }>;
    onDeleteTeamMember: (userId: string) => Promise<{ ok: boolean; error?: string }>;
    onUpdateUser: (updatedUser: Profile) => void;
    onUpdateMenuPermissions: (permissions: MenuPermissions) => void;
    onUpdateNotificationSettings: (settings: NotificationSettings) => void;
    onUpdateStoreInfo: (newInfo: StoreInfo) => Promise<{ ok: boolean; error?: string }> | void;
    onUploadStoreLogo: (file: File) => Promise<{ ok: boolean; logoUrl?: string; previewUrl?: string; error?: string }>;
    onUpdateThemeSettings: (newTheme: ThemeSettings) => Promise<void> | void;
    onUpdatePaymentMethods: (newMethods: PaymentMethod[]) => void;
    isDemoMode?: boolean;
    activeBranch?: BranchItem | null;
    isTenantOwner?: boolean;
    displayStoreInfo?: StoreInfo;
    onUpdateBranchContact?: (
        branchId: string,
        contact: { address: string; phone: string }
    ) => Promise<{ ok: boolean; error?: string }>;
    onFetchActivityLogs?: (params: ActivityLogQueryParams) => Promise<ActivityLogQueryResult>;
    onRecordActivityLog?: (input: RecordActivityLogInput) => void;
}

const TABS_ADMIN = [
    { key: 'storeInfo', label: 'Toko & Tema Warna' },
    { key: 'paymentMethods', label: 'Metode Pembayaran' },
    { key: 'addons', label: 'Add-on' },
    { key: 'userManagement', label: 'Manajemen Tim & Akses' },
    { key: 'linkedDevices', label: 'Perangkat Tertaut' },
    { key: 'branches', label: 'Manajemen Cabang' },
    { key: 'subscription', label: 'Paket & Langganan' },
    { key: 'notifications', label: 'Notifikasi' },
    { key: 'activityLogs', label: 'Log Aktivitas' },
    { key: 'backupImport', label: 'Backup & Restore Data' },
];

const TABS_BRANCH_ADMIN = [
    { key: 'storeInfo', label: 'Identitas & Kontak Cabang' },
    { key: 'paymentMethods', label: 'Metode Pembayaran' },
    { key: 'addons', label: 'Add-on' },
    { key: 'userManagement', label: 'Manajemen Tim Cabang' },
    { key: 'linkedDevices', label: 'Perangkat Tertaut' },
    { key: 'notifications', label: 'Notifikasi' },
    { key: 'activityLogs', label: 'Log Aktivitas' },
    { key: 'backupImport', label: 'Backup & Restore Data' },
];

const TABS_USER = [
    { key: 'userManagement', label: 'Profil Saya' },
    { key: 'linkedDevices', label: 'Perangkat Tertaut' },
];

const OwnerPasswordChangeCard: React.FC<{
    getAccessToken: () => Promise<string | null>;
    currentUser: Profile | null;
    isDemoMode: boolean;
    supportContact?: string;
}> = ({ getAccessToken, currentUser, isDemoMode, supportContact }) => {
    const [isLoadingStatus, setIsLoadingStatus] = useState(false);
    const [statusData, setStatusData] = useState<{
        mustChangePassword: boolean;
        canChangeNow: boolean;
        activeRequest: {
            id: string;
            status: string;
            reason?: string | null;
            created_at?: string;
            expires_at?: string | null;
            review_notes?: string | null;
        } | null;
        latestRequest: {
            id: string;
            status: string;
            reason?: string | null;
            created_at?: string;
            expires_at?: string | null;
            used_at?: string | null;
            review_notes?: string | null;
        } | null;
        migrationMissing?: boolean;
    } | null>(null);
    const [reason, setReason] = useState('');
    const [isSubmittingRequest, setIsSubmittingRequest] = useState(false);
    const [newPassword, setNewPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [showNewPassword, setShowNewPassword] = useState(false);
    const [showConfirmPassword, setShowConfirmPassword] = useState(false);
    const [isSubmittingChange, setIsSubmittingChange] = useState(false);
    const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

    const loadStatus = React.useCallback(async () => {
        if (isDemoMode) return;
        setIsLoadingStatus(true);
        try {
            const token = await getAccessToken();
            if (!token) return;
            const res = await fetch('/api/account/password-change-status', {
                headers: { Authorization: `Bearer ${token}` },
            });
            const json = await res.json().catch(() => ({}));
            if (res.ok) {
                setStatusData({
                    mustChangePassword: Boolean(json.mustChangePassword),
                    canChangeNow: Boolean(json.canChangeNow),
                    activeRequest: json.activeRequest || null,
                    latestRequest: json.latestRequest || null,
                    migrationMissing: Boolean(json.migrationMissing),
                });
            }
        } catch {
            // Biarkan silent agar tidak mengganggu tampilan tabel tim
        } finally {
            setIsLoadingStatus(false);
        }
    }, [getAccessToken, isDemoMode]);

    useEffect(() => {
        void loadStatus();
    }, [loadStatus]);

    const handleRequestPasswordChange = async (e: React.FormEvent) => {
        e.preventDefault();
        setFeedback(null);
        setIsSubmittingRequest(true);
        try {
            const token = await getAccessToken();
            if (!token) throw new Error('Sesi login tidak ditemukan.');
            const res = await fetch('/api/account/password-change-request', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${token}`,
                },
                body: JSON.stringify({ reason: reason.trim() }),
            });
            const json = await res.json().catch(() => ({}));
            if (!res.ok) {
                throw new Error(json?.error || `Gagal mengirim permintaan (HTTP ${res.status}).`);
            }
            setReason('');
            setFeedback({
                type: 'success',
                text: 'Permintaan ganti password terkirim ke Tim Developer. Setelah disetujui, form ganti password 1x akan terbuka di sini.',
            });
            await loadStatus();
        } catch (err: unknown) {
            setFeedback({
                type: 'error',
                text: err instanceof Error ? err.message : 'Gagal mengirim permintaan ganti password.',
            });
        } finally {
            setIsSubmittingRequest(false);
        }
    };

    const handleExecuteChangeOnce = async (e: React.FormEvent) => {
        e.preventDefault();
        setFeedback(null);
        if (newPassword.length < 6) {
            setFeedback({ type: 'error', text: 'Password baru minimal 6 karakter.' });
            return;
        }
        if (newPassword !== confirmPassword) {
            setFeedback({ type: 'error', text: 'Konfirmasi password baru tidak cocok.' });
            return;
        }
        setIsSubmittingChange(true);
        try {
            const token = await getAccessToken();
            if (!token) throw new Error('Sesi login tidak ditemukan.');
            const res = await fetch('/api/account/change-password-once', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${token}`,
                    ...getCurrentDeviceSessionHeader(),
                },
                body: JSON.stringify({ newPassword, confirmPassword }),
            });
            const json = await res.json().catch(() => ({}));
            if (!res.ok) {
                throw new Error(json?.error || `Gagal mengubah password (HTTP ${res.status}).`);
            }
            setNewPassword('');
            setConfirmPassword('');
            setFeedback({
                type: 'success',
                text: 'Password akun Admin/Owner berhasil diperbarui! Izin ganti password 1x telah otomatis dikunci kembali.',
            });
            await loadStatus();
        } catch (err: unknown) {
            setFeedback({
                type: 'error',
                text: err instanceof Error ? err.message : 'Gagal mengubah password.',
            });
        } finally {
            setIsSubmittingChange(false);
        }
    };

    const formatShortDate = (iso?: string | null) => {
        if (!iso) return '-';
        try {
            return new Date(iso).toLocaleString('id-ID', {
                day: '2-digit',
                month: 'short',
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
            });
        } catch {
            return iso;
        }
    };

    return (
        <div className="mt-6 rounded-xl border border-gray-200 bg-gray-50/70 p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                    <div className="w-9 h-9 rounded-lg bg-pink-100 text-pink-700 flex items-center justify-center shrink-0 mt-0.5">
                        <KeyIcon className="h-5 w-5" />
                    </div>
                    <div>
                        <h3 className="text-sm sm:text-base font-bold text-gray-900">
                            Keamanan Akun Admin/Owner (Ganti Password 1x)
                        </h3>
                        <p className="text-xs text-gray-600 mt-0.5 leading-relaxed">
                            Penggantian password akun Admin/Owner ({currentUser?.email || currentUser?.name}) memerlukan persetujuan Tim Developer untuk keamanan toko. Setelah disetujui, Anda dapat mengganti password 1 kali (berlaku 24 jam).
                        </p>
                    </div>
                </div>
                {!isDemoMode && (
                    <button
                        type="button"
                        disabled={isLoadingStatus}
                        onClick={() => void loadStatus()}
                        className="px-3 py-1.5 rounded-lg border border-gray-300 bg-white hover:bg-gray-50 text-xs font-semibold text-gray-700 disabled:opacity-50"
                    >
                        {isLoadingStatus ? 'Memeriksa...' : 'Cek Status'}
                    </button>
                )}
            </div>

            {feedback && (
                <div
                    className={`p-3 rounded-lg border text-xs sm:text-sm ${
                        feedback.type === 'success'
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                            : 'bg-red-50 border-red-200 text-red-700'
                    }`}
                >
                    {feedback.text}
                </div>
            )}

            {isDemoMode ? (
                <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                    Fitur pengajuan ganti password ke Tim Developer dinonaktifkan pada mode Demo 1 Jam.
                </p>
            ) : statusData?.migrationMissing ? (
                <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                    Layanan permintaan ganti password sedang dalam persiapan oleh Tim Developer. Hubungi dukungan jika butuh bantuan segera.
                </p>
            ) : statusData?.canChangeNow ? (
                <form onSubmit={handleExecuteChangeOnce} className="bg-white rounded-lg border border-emerald-200 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-bold text-emerald-800">
                            Izin Ganti Password 1x Aktif
                        </p>
                        {statusData.activeRequest?.expires_at && (
                            <span className="text-[11px] text-emerald-700 font-medium">
                                Berlaku s/d {formatShortDate(statusData.activeRequest.expires_at)}
                            </span>
                        )}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                            <label className="block text-xs font-semibold text-gray-700 mb-1">Password Baru *</label>
                            <div className="relative">
                                <input
                                    type={showNewPassword ? 'text' : 'password'}
                                    required
                                    minLength={6}
                                    value={newPassword}
                                    onChange={(e) => setNewPassword(e.target.value)}
                                    placeholder="Minimal 6 karakter"
                                    className="w-full px-3 py-2 pr-9 border border-gray-300 rounded-lg text-sm"
                                />
                                <button
                                    type="button"
                                    onClick={() => setShowNewPassword((p) => !p)}
                                    className="absolute right-2.5 top-2.5 text-gray-400 hover:text-gray-600"
                                >
                                    {showNewPassword ? <EyeSlashIcon className="h-4 w-4" /> : <EyeIcon className="h-4 w-4" />}
                                </button>
                            </div>
                        </div>
                        <div>
                            <label className="block text-xs font-semibold text-gray-700 mb-1">Konfirmasi Password Baru *</label>
                            <div className="relative">
                                <input
                                    type={showConfirmPassword ? 'text' : 'password'}
                                    required
                                    minLength={6}
                                    value={confirmPassword}
                                    onChange={(e) => setConfirmPassword(e.target.value)}
                                    placeholder="Ulangi password baru"
                                    className="w-full px-3 py-2 pr-9 border border-gray-300 rounded-lg text-sm"
                                />
                                <button
                                    type="button"
                                    onClick={() => setShowConfirmPassword((p) => !p)}
                                    className="absolute right-2.5 top-2.5 text-gray-400 hover:text-gray-600"
                                >
                                    {showConfirmPassword ? <EyeSlashIcon className="h-4 w-4" /> : <EyeIcon className="h-4 w-4" />}
                                </button>
                            </div>
                        </div>
                    </div>
                    <div className="flex justify-end">
                        <button
                            type="submit"
                            disabled={isSubmittingChange}
                            className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-semibold disabled:opacity-50"
                        >
                            {isSubmittingChange ? 'Menyimpan...' : 'Simpan Password Baru (1x Pakai)'}
                        </button>
                    </div>
                </form>
            ) : statusData?.activeRequest?.status === 'pending' ? (
                <div className="rounded-lg bg-amber-50 border border-amber-200 p-3.5 text-xs text-amber-900 space-y-1">
                    <p className="font-bold">Menunggu Persetujuan Tim Developer</p>
                    <p>
                        Diajukan pada {formatShortDate(statusData.activeRequest.created_at)}
                        {statusData.activeRequest.reason ? ` — Alasan: "${statusData.activeRequest.reason}"` : ''}.
                    </p>
                    <p className="text-[11px] text-amber-800">
                        {supportContact
                            ? `Butuh percepatan? Hubungi Tim Developer di ${supportContact}, lalu klik "Cek Status" setelah disetujui.`
                            : 'Setelah Tim Developer menyetujui, klik "Cek Status" untuk memunculkan form ganti password 1x.'}
                    </p>
                </div>
            ) : (
                <div className="space-y-3">
                    {statusData?.latestRequest?.status === 'rejected' && (
                        <div className="rounded-lg bg-red-50 border border-red-200 p-3 text-xs text-red-800">
                            Permintaan terakhir ditolak
                            {statusData.latestRequest.review_notes
                                ? `: "${statusData.latestRequest.review_notes}"`
                                : '.'}{' '}
                            Anda dapat mengajukan permintaan baru di bawah.
                        </div>
                    )}
                    {statusData?.latestRequest?.status === 'expired' && (
                        <div className="rounded-lg bg-gray-100 border border-gray-200 p-3 text-xs text-gray-700">
                            Izin ganti password sebelumnya telah kedaluwarsa karena melewati batas 24 jam. Silakan ajukan ulang jika masih diperlukan.
                        </div>
                    )}
                    <form onSubmit={handleRequestPasswordChange} className="flex flex-col sm:flex-row gap-2.5">
                        <input
                            type="text"
                            maxLength={250}
                            value={reason}
                            onChange={(e) => setReason(e.target.value)}
                            placeholder="Alasan ganti password (opsional, mis. ganti password berkala)"
                            className="flex-1 px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white"
                        />
                        <button
                            type="submit"
                            disabled={isSubmittingRequest}
                            className="px-4 py-2 rounded-lg bg-pink-600 hover:bg-pink-700 text-white text-xs sm:text-sm font-semibold whitespace-nowrap disabled:opacity-50"
                        >
                            {isSubmittingRequest ? 'Mengirim...' : 'Ajukan Ganti Password ke Developer'}
                        </button>
                    </form>
                </div>
            )}
        </div>
    );
};

const Settings: React.FC<SettingsProps> = ({
    users,
    branches,
    menuPermissions,
    currentUser,
    currentUserLevel,
    notificationSettings,
    tenantAiSettings,
    onTenantAiSettingsUpdated,
    tenantAddonsSnapshot,
    onTenantAddonsSnapshotUpdated,
    storeInfo,
    resolvedLogoUrl,
    themeSettings,
    tenantInfo,
    platformBranding,
    paymentMethods,
    initialTab,
    getAccessToken,
    onBranchesChanged,
    onRefreshTenant,
    onImportCompleted,
    onOpenSuspendedExport,
    onForceLocalLogout,
    onCreateTeamMember,
    onResetTeamPassword,
    onDeleteTeamMember,
    onUpdateUser,
    onUpdateMenuPermissions,
    onUpdateNotificationSettings,
    onUpdateStoreInfo,
    onUploadStoreLogo,
    onUpdateThemeSettings,
    onUpdatePaymentMethods,
    isDemoMode = false,
    activeBranch = null,
    isTenantOwner = true,
    displayStoreInfo,
    onUpdateBranchContact,
    onFetchActivityLogs,
    onRecordActivityLog,
}) => {
    const effectiveIsOwner = isDemoMode ? true : Boolean(isTenantOwner);
    const isSuspended = (tenantInfo?.status || '').toLowerCase() === 'suspended';
    const accessCtx = useMemo(
        () => ({ isDemoMode, plan: tenantInfo?.plan, isSuspended, menuOverrides: tenantInfo?.menuOverrides }),
        [isDemoMode, tenantInfo?.plan, isSuspended, tenantInfo?.menuOverrides]
    );
    const rawTabs = useMemo(() => {
        if (currentUserLevel !== 'Admin') return TABS_USER;
        if (isSuspended) {
            return effectiveIsOwner ? TABS_ADMIN.filter((t) => t.key === 'subscription') : [];
        }
        return effectiveIsOwner ? TABS_ADMIN : TABS_BRANCH_ADMIN;
    }, [currentUserLevel, isSuspended, effectiveIsOwner]);
    const accessibleTabs = useMemo(
        () => rawTabs.filter((t) => isTabAllowed(`settings/${t.key}`, accessCtx)),
        [rawTabs, accessCtx]
    );
    const visibleTabs = useMemo(
        () => (isDemoMode ? TABS_ADMIN : rawTabs),
        [isDemoMode, rawTabs]
    );
    const normalizedInitialTab = initialTab === 'midtransGateway' ? 'addons' : initialTab;
    const [selectedAddonHubCode, setSelectedAddonHubCode] = useState<AddonCode>(
        initialTab === 'midtransGateway' ? 'midtrans_gateway' : 'ai_assistant'
    );
    const [activeTab, setActiveTab] = useState(
        normalizedInitialTab && accessibleTabs.some((t) => t.key === normalizedInitialTab)
            ? normalizedInitialTab
            : accessibleTabs[0]?.key || ''
    );
    useEffect(() => {
        if (initialTab === 'midtransGateway') {
            setSelectedAddonHubCode('midtrans_gateway');
        }
        if (normalizedInitialTab && accessibleTabs.some((t) => t.key === normalizedInitialTab)) {
            setActiveTab(normalizedInitialTab);
        }
    }, [initialTab, normalizedInitialTab, accessibleTabs]);
    const [modalState, setModalState] = useState<{ isOpen: boolean; user?: Profile | null }>({ isOpen: false });
    const [isAddModalOpen, setIsAddModalOpen] = useState(false);
    const [resetPasswordUser, setResetPasswordUser] = useState<Profile | null>(null);
    const [teamAdminReady, setTeamAdminReady] = useState<boolean | null>(null);
    const [keyRoleValid, setKeyRoleValid] = useState<boolean>(true);
    const [teamActionMsg, setTeamActionMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

    const [localStoreInfo, setLocalStoreInfo] = useState<StoreInfo>({
        name: '',
        shortTitle: '',
        slogan: '',
        logoUrl: '',
        address: '',
        phone: '',
        email: '',
        openHours: '',
    });
    const [branchContact, setBranchContact] = useState<{ address: string; phone: string }>({
        address: '',
        phone: '',
    });
    const [localLogoPreview, setLocalLogoPreview] = useState<string>('');
    const [isUploadingLogo, setIsUploadingLogo] = useState(false);
    const [logoFeedback, setLogoFeedback] = useState<string>('');
    const [isSavingStore, setIsSavingStore] = useState(false);
    const [storeFeedback, setStoreFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

    const [draftTheme, setDraftTheme] = useState<ThemeSettings>(themeSettings || DEFAULT_THEME_SETTINGS);
    const [hexInput, setHexInput] = useState<string>(themeSettings?.primaryHex || DEFAULT_THEME_SETTINGS.primaryHex);
    const [isSavingTheme, setIsSavingTheme] = useState(false);
    const [themeFeedback, setThemeFeedback] = useState<string>('');

    useEffect(() => {
        if (storeInfo) {
            setLocalStoreInfo({
                name: storeInfo.name || '',
                shortTitle: storeInfo.shortTitle || '',
                slogan: storeInfo.slogan || '',
                logoUrl: storeInfo.logoUrl || '',
                address: storeInfo.address || '',
                phone: storeInfo.phone || '',
                email: storeInfo.email || '',
                openHours: storeInfo.openHours || '',
            });
        }
    }, [storeInfo]);

    useEffect(() => {
        const nextAddress =
            (activeBranch?.address ?? '').trim() ||
            (activeBranch?.isDefault ? storeInfo?.address || '' : '') ||
            (!activeBranch ? displayStoreInfo?.address || storeInfo?.address || '' : '');
        const nextPhone =
            (activeBranch?.phone ?? '').trim() ||
            (activeBranch?.isDefault ? storeInfo?.phone || '' : '') ||
            (!activeBranch ? displayStoreInfo?.phone || storeInfo?.phone || '' : '');
        setBranchContact({
            address: nextAddress,
            phone: nextPhone,
        });
        setStoreFeedback(null);
    }, [activeBranch?.id, activeBranch?.address, activeBranch?.phone, activeBranch?.isDefault, storeInfo?.address, storeInfo?.phone, displayStoreInfo?.address, displayStoreInfo?.phone]);

    useEffect(() => {
        if (resolvedLogoUrl) {
            setLocalLogoPreview(resolvedLogoUrl);
        } else if (storeInfo?.logoUrl && !storeInfo.logoUrl.startsWith('storage:')) {
            setLocalLogoPreview(storeInfo.logoUrl);
        } else {
            setLocalLogoPreview('');
        }
    }, [resolvedLogoUrl, storeInfo?.logoUrl]);

    useEffect(() => {
        if (themeSettings) {
            setDraftTheme(themeSettings);
            setHexInput(themeSettings.primaryHex);
        }
    }, [themeSettings]);

    useEffect(() => {
        if (isDemoMode || !isTabAllowed('settings/userManagement', accessCtx)) return;
        if (currentUserLevel === 'Admin' && activeTab === 'userManagement') {
            fetch('/api/health')
                .then(res => res.json())
                .then(data => {
                    setTeamAdminReady(Boolean(data?.teamAdminReady));
                    setKeyRoleValid(data?.keyRoleValid !== false);
                })
                .catch(() => setTeamAdminReady(null));
        }
    }, [currentUserLevel, activeTab, isDemoMode, accessCtx]);

    const handleStoreInfoChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        const { name, value } = e.target;
        setStoreFeedback(null);
        if (name === 'shortTitle') {
            setLocalStoreInfo(prev => {
                const nextShort = value.slice(0, 15);
                const prevName = (prev.name || '').trim();
                const shouldSyncName = !prevName || prevName === DEFAULT_STORE_FULL_NAME || prevName === (prev.shortTitle || '').trim();
                return {
                    ...prev,
                    shortTitle: nextShort,
                    ...(shouldSyncName && nextShort.trim() ? { name: nextShort.trim() } : {}),
                };
            });
            return;
        }
        if (name === 'slogan') {
            setLocalStoreInfo(prev => ({ ...prev, slogan: value.slice(0, 30) }));
            return;
        }
        if (name === 'name') {
            setLocalStoreInfo(prev => {
                const prevShort = (prev.shortTitle || '').trim();
                const prevName = (prev.name || '').trim();
                const shouldSyncShort = !prevShort || prevShort === DEFAULT_STORE_SHORT_TITLE || prevShort === prevName.slice(0, 15);
                return {
                    ...prev,
                    name: value,
                    ...(shouldSyncShort ? { shortTitle: value.trim().slice(0, 15) } : {}),
                };
            });
            return;
        }
        setLocalStoreInfo(prev => ({ ...prev, [name]: value }));
    };

    const handleSaveStoreInfo = async () => {
        setIsSavingStore(true);
        setStoreFeedback(null);

        const cleanAddress = branchContact.address.trim();
        const cleanPhone = branchContact.phone.trim();

        // Admin Cabang (non-Owner): hanya memperbarui alamat & WA cabang sendiri
        if (!effectiveIsOwner) {
            if (!activeBranch?.id || !onUpdateBranchContact) {
                setIsSavingStore(false);
                setStoreFeedback({ type: 'error', text: 'Data cabang aktif tidak ditemukan.' });
                return;
            }
            const branchRes = await onUpdateBranchContact(activeBranch.id, {
                address: cleanAddress,
                phone: cleanPhone,
            });
            setIsSavingStore(false);
            if (!branchRes.ok) {
                setStoreFeedback({ type: 'error', text: branchRes.error || 'Gagal menyimpan kontak cabang.' });
            } else {
                setStoreFeedback({
                    type: 'success',
                    text: `Alamat & WhatsApp cabang "${activeBranch.name}" berhasil disimpan dan langsung aktif di Nota, Struk, Invoice, dan Lacak Pesanan.`,
                });
            }
            return;
        }

        // Owner: simpan identitas global (Nama/Logo/Slogan/Email/Jam Operasional) + alamat/WA cabang aktif
        const isDefaultOrSingleBranch = !activeBranch || activeBranch.isDefault;
        const payloadStoreInfo: StoreInfo = isDefaultOrSingleBranch
            ? {
                  ...localStoreInfo,
                  address: cleanAddress,
                  phone: cleanPhone,
              }
            : {
                  ...localStoreInfo,
                  address: storeInfo?.address || localStoreInfo.address,
                  phone: storeInfo?.phone || localStoreInfo.phone,
              };

        const res = await onUpdateStoreInfo(payloadStoreInfo);
        let branchErr = '';
        if (activeBranch?.id && onUpdateBranchContact && !isDemoMode) {
            const branchRes = await onUpdateBranchContact(activeBranch.id, {
                address: cleanAddress,
                phone: cleanPhone,
            });
            if (!branchRes.ok) {
                branchErr = branchRes.error || 'Gagal memperbarui alamat/WA cabang.';
            }
        }
        setIsSavingStore(false);
        if (res && !res.ok) {
            setStoreFeedback({ type: 'error', text: res.error || 'Gagal menyimpan info toko.' });
        } else if (branchErr) {
            setStoreFeedback({ type: 'error', text: `Identitas global tersimpan, namun: ${branchErr}` });
        } else {
            setStoreFeedback({
                type: 'success',
                text: activeBranch
                    ? `Identitas toko global & kontak cabang "${activeBranch.name}" berhasil disimpan dan langsung aktif di Nota, Struk, Invoice, dan Lacak Pesanan.`
                    : 'Identitas toko berhasil disimpan & langsung aktif di Sidebar, Nota Dot Matrix, Struk, dan Invoice.',
            });
        }
    };

    const handleLogoFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        setLogoFeedback('');
        setIsUploadingLogo(true);
        const result = await onUploadStoreLogo(file);
        setIsUploadingLogo(false);
        e.target.value = '';

        if (result.ok && result.logoUrl) {
            const updatedInfo: StoreInfo = {
                ...localStoreInfo,
                logoUrl: result.logoUrl,
            };
            setLocalStoreInfo(updatedInfo);
            if (result.previewUrl) {
                setLocalLogoPreview(result.previewUrl);
            }
            const saveRes = await onUpdateStoreInfo(updatedInfo);
            if (saveRes && !saveRes.ok) {
                setLogoFeedback(saveRes.error || 'Logo terunggah, tetapi gagal menyimpan ke sistem.');
            } else {
                setLogoFeedback('Logo toko berhasil diunggah dan diterapkan.');
            }
        } else {
            setLogoFeedback(result.error || 'Gagal mengunggah logo.');
        }
    };

    const handleRemoveLogo = async () => {
        const updatedInfo: StoreInfo = { ...localStoreInfo, logoUrl: '' };
        setLocalStoreInfo(updatedInfo);
        setLocalLogoPreview('');
        await onUpdateStoreInfo(updatedInfo);
        setLogoFeedback('Logo toko dihapus. Sidebar kembali menggunakan inisial toko.');
    };

    const handleSelectColorHex = (hex: string, presetId?: string) => {
        const norm = normalizeHex(hex);
        setDraftTheme({ primaryHex: norm, presetId });
        setHexInput(norm);
        setThemeFeedback('');
    };

    const handleHexInputChange = (val: string) => {
        setHexInput(val);
        const cleaned = val.trim();
        if (/^#?[0-9a-fA-F]{6}$/.test(cleaned)) {
            const norm = normalizeHex(cleaned);
            setDraftTheme({ primaryHex: norm, presetId: undefined });
        }
    };

    const handleSaveTheme = async () => {
        setIsSavingTheme(true);
        setThemeFeedback('');
        await onUpdateThemeSettings(draftTheme);
        setIsSavingTheme(false);
        setThemeFeedback('Tema warna highlight berhasil disimpan untuk seluruh tim.');
    };

    const previewPalette = useMemo(
        () => generatePaletteTriplets(draftTheme.primaryHex),
        [draftTheme.primaryHex]
    );
    const previewIsLight = useMemo(
        () => isColorLight(draftTheme.primaryHex),
        [draftTheme.primaryHex]
    );

    useEffect(() => {
        if (initialTab && accessibleTabs.some(t => t.key === initialTab)) {
            setActiveTab(initialTab);
        }
    }, [initialTab, accessibleTabs]);

    useEffect(() => {
        if (accessibleTabs.length > 0 && !accessibleTabs.some(t => t.key === activeTab)) {
            setActiveTab(accessibleTabs[0].key);
        } else if (accessibleTabs.length === 0 && activeTab !== '') {
            setActiveTab('');
        }
    }, [accessibleTabs, activeTab]);

    const TabButton: React.FC<{ label: string; tabKey: string }> = ({ label, tabKey }) => {
        const fullKey = `settings/${tabKey}`;
        const isLocked = !isTabAllowed(fullKey, accessCtx);
        const badgeLabel = isLocked ? getLockedBadgeLabel(fullKey, accessCtx) : '';
        return (
            <button
                type="button"
                disabled={isLocked}
                title={isLocked ? getLockedTooltip(fullKey, accessCtx) : undefined}
                onClick={() => !isLocked && setActiveTab(tabKey)}
                className={`${
                    isLocked
                        ? 'border-transparent text-gray-400 opacity-75 cursor-not-allowed'
                        : activeTab === tabKey
                            ? 'border-pink-500 text-pink-600'
                            : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
                } whitespace-nowrap py-4 px-1 border-b-2 font-medium text-sm transition-colors inline-flex items-center gap-1.5`}
                aria-current={!isLocked && activeTab === tabKey ? 'page' : undefined}
            >
                <span>{label}</span>
                {isLocked && (
                    <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold bg-gray-100 text-gray-500 px-1.5 py-0.5 rounded">
                        <LockClosedIcon className="h-3 w-3" />
                        <span>{badgeLabel}</span>
                    </span>
                )}
            </button>
        );
    };

    const handleSaveUser = (data: Profile) => {
        onUpdateUser(data);
        setModalState({ isOpen: false });
    };

    const handleDeleteMemberClick = async (user: Profile) => {
        if (user.id === currentUser?.id) return;
        if (!window.confirm(`Hapus akun "${user.name}" (${user.level}) dari workspace toko ini?`)) {
            return;
        }
        setTeamActionMsg(null);
        const res = await onDeleteTeamMember(user.id);
        if (res.ok) {
            setTeamActionMsg({ type: 'success', text: `Akun "${user.name}" berhasil dihapus.` });
        } else {
            setTeamActionMsg({ type: 'error', text: res.error || 'Gagal menghapus anggota tim.' });
        }
    };

    const isLevelEditable = currentUserLevel === 'Admin';
    const resolvedPreview = resolveStoreBranding(localStoreInfo, tenantInfo?.name);
    const previewTitle = resolvedPreview.displayShortTitle;
    const previewSlogan = (resolvedPreview.slogan || 'Slogan Percetakan Anda').slice(0, 30);

    return (
        <>
            {modalState.isOpen && modalState.user && (
                <EditProfileModal
                    profile={modalState.user}
                    onClose={() => setModalState({ isOpen: false })}
                    onSave={handleSaveUser}
                    isLevelEditable={isLevelEditable}
                />
            )}
            {isAddModalOpen && (
                <AddTeamMemberModal
                    branches={branches}
                    tenantInfo={tenantInfo}
                    existingUsers={users}
                    isTenantOwner={effectiveIsOwner}
                    activeBranch={activeBranch}
                    onClose={() => setIsAddModalOpen(false)}
                    onSave={async (payload) => {
                        const res = await onCreateTeamMember(payload);
                        if (res.ok) {
                            setTeamActionMsg({ type: 'success', text: `Akun tim "${payload.name}" (${payload.email}) berhasil dibuat dan siap login.` });
                        }
                        return res;
                    }}
                />
            )}
            {resetPasswordUser && (
                <ResetPasswordModal
                    user={resetPasswordUser}
                    onClose={() => setResetPasswordUser(null)}
                    onSave={async (userId, pwd) => {
                        const res = await onResetTeamPassword(userId, pwd);
                        if (res.ok) {
                            setTeamActionMsg({ type: 'success', text: `Password untuk "${resetPasswordUser.name}" berhasil diperbarui.` });
                        }
                        return res;
                    }}
                />
            )}

            <div className="bg-white p-6 rounded-xl shadow-md">
                <h2 className="text-xl font-bold text-gray-800">Pengaturan</h2>

                {/* Mobile Tabs (< md): grid 2 kolom rapi seperti Produksi */}
                <div className="md:hidden grid grid-cols-2 gap-1.5 mt-3 pb-2.5 border-b border-gray-200" role="tablist" aria-label="Tabs Pengaturan">
                    {visibleTabs.map((tab, idx) => {
                        const fullKey = `settings/${tab.key}`;
                        const isLocked = !isTabAllowed(fullKey, accessCtx);
                        const badgeLabel = isLocked ? getLockedBadgeLabel(fullKey, accessCtx) : '';
                        const isLastOdd = visibleTabs.length % 2 === 1 && idx === visibleTabs.length - 1;
                        return (
                            <button
                                key={tab.key}
                                type="button"
                                role="tab"
                                aria-selected={!isLocked && activeTab === tab.key}
                                disabled={isLocked}
                                title={isLocked ? getLockedTooltip(fullKey, accessCtx) : tab.label}
                                onClick={() => !isLocked && setActiveTab(tab.key)}
                                className={`${isLastOdd ? 'col-span-2' : ''} min-h-[36px] px-2.5 py-1.5 rounded-lg border text-xs font-semibold inline-flex items-center justify-center gap-1 leading-tight text-center transition-colors ${
                                    isLocked
                                        ? 'bg-gray-50 text-gray-400 border-gray-200 opacity-75 cursor-not-allowed'
                                        : activeTab === tab.key
                                            ? 'bg-pink-600 text-white border-pink-600 shadow-sm'
                                            : 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100'
                                }`}
                            >
                                <span className="truncate">{tab.label}</span>
                                {isLocked && (
                                    <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold bg-gray-200/80 text-gray-500 px-1 py-0.5 rounded flex-shrink-0">
                                        <LockClosedIcon className="h-2.5 w-2.5" />
                                        <span>{badgeLabel}</span>
                                    </span>
                                )}
                            </button>
                        );
                    })}
                </div>

                {/* Desktop Tabs (md: ke atas — 100% utuh seperti semula) */}
                <div className="hidden md:block border-b border-gray-200 mt-4 overflow-x-auto">
                    <nav className="-mb-px flex space-x-6" aria-label="Tabs">
                        {visibleTabs.map(tab => <TabButton key={tab.key} label={tab.label} tabKey={tab.key} />)}
                    </nav>
                </div>

                <div className="mt-6">
                    {accessibleTabs.length === 0 && (
                        <div className="p-8 rounded-xl border border-gray-200 bg-gray-50 text-center text-gray-500 space-y-2">
                            <LockClosedIcon className="h-8 w-8 mx-auto text-gray-400" />
                            <p className="font-semibold text-gray-700">Tab Pengaturan Terkunci di Paket Saat Ini</p>
                            <p className="text-sm">Hubungi Admin atau upgrade paket langganan untuk mengakses pengaturan ini.</p>
                        </div>
                    )}
                    {activeTab === 'storeInfo' && isTabAllowed('settings/storeInfo', accessCtx) && (
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                            {/* Left Column: Identitas Toko & Kontak Cabang */}
                            <div className="space-y-4">
                                <div className="flex items-center gap-2 border-b pb-2">
                                    <PhotoIcon className="h-5 w-5 text-pink-600" />
                                    <h3 className="text-lg font-bold text-gray-800">
                                        {effectiveIsOwner ? 'Identitas & Branding Toko' : 'Identitas Toko & Kontak Cabang'}
                                    </h3>
                                </div>

                                {!effectiveIsOwner && (
                                    <div className="p-3.5 rounded-lg bg-blue-50 border border-blue-200 text-xs text-blue-900">
                                        Logo, Nama Toko, dan Tema Warna mengikuti pengaturan global Toko Pusat (hanya dapat diubah oleh Owner). Anda dapat memperbarui <strong>Alamat Workshop</strong> dan <strong>Nomor Telp / WhatsApp</strong> khusus untuk cabang <strong>{activeBranch?.name || 'Anda'}</strong> di bawah ini.
                                    </div>
                                )}

                                {/* Upload Logo & Live Sidebar Header Preview */}
                                <div className="bg-gray-50 border rounded-xl p-4 space-y-3">
                                    <p className="text-xs font-semibold uppercase tracking-wider text-gray-500">
                                        {effectiveIsOwner ? 'Preview Pojok Kiri Atas (Sidebar — Berlaku Semua Cabang)' : 'Identitas Brand Toko (Global)'}
                                    </p>
                                    <div className="bg-white border rounded-lg p-3 flex items-center gap-3 shadow-sm w-64 max-w-full">
                                        {localLogoPreview ? (
                                            <img src={localLogoPreview} alt="Logo Toko" className="h-10 w-10 rounded-lg object-contain bg-gray-50 border flex-shrink-0" />
                                        ) : (
                                            <div className="h-10 w-10 rounded-lg bg-pink-600 text-white font-bold text-sm flex items-center justify-center flex-shrink-0">
                                                {previewTitle.slice(0, 2).toUpperCase()}
                                            </div>
                                        )}
                                        <div className="min-w-0 flex-1">
                                            <p
                                                title={previewTitle}
                                                className={`font-extrabold ${previewTitle.length > 11 ? 'text-sm' : 'text-base'} text-gray-900 leading-tight truncate tracking-tight`}
                                            >
                                                {previewTitle}
                                            </p>
                                            <p className="text-[11px] text-gray-500 leading-tight truncate mt-0.5">{previewSlogan}</p>
                                        </div>
                                    </div>
                                    {effectiveIsOwner && (
                                        <>
                                            <div className="flex flex-wrap items-center gap-2 pt-1">
                                                <label className="cursor-pointer inline-flex items-center bg-pink-600 text-white px-3.5 py-1.5 rounded-lg text-xs font-semibold hover:bg-pink-700 transition-colors">
                                                    <PhotoIcon className="h-4 w-4 mr-1.5" />
                                                    {isUploadingLogo ? 'Mengunggah...' : 'Upload Logo Toko'}
                                                    <input
                                                        type="file"
                                                        accept="image/png,image/jpeg,image/webp,image/svg+xml"
                                                        onChange={handleLogoFileSelect}
                                                        className="hidden"
                                                        disabled={isUploadingLogo}
                                                    />
                                                </label>
                                                {localLogoPreview && (
                                                    <button
                                                        type="button"
                                                        onClick={handleRemoveLogo}
                                                        className="px-3 py-1.5 rounded-lg border border-red-200 text-red-600 text-xs font-semibold hover:bg-red-50"
                                                    >
                                                        Hapus Logo
                                                    </button>
                                                )}
                                                <span className="text-[11px] text-gray-500">PNG, JPG, WEBP, atau SVG (disarankan rasio 1:1).</span>
                                            </div>
                                            {logoFeedback && (
                                                <p className="text-xs text-pink-700 bg-pink-50 border border-pink-200 px-2.5 py-1.5 rounded">{logoFeedback}</p>
                                            )}
                                        </>
                                    )}
                                </div>

                                {effectiveIsOwner ? (
                                    <>
                                        <div>
                                            <label className="block text-sm font-medium text-gray-700">Nama Lengkap Toko (Global — Tampil di Nota, Invoice &amp; Laporan)</label>
                                            <input
                                                type="text"
                                                name="name"
                                                placeholder="Contoh: Percetakan Maju Jaya Digital Printing"
                                                value={localStoreInfo.name}
                                                onChange={handleStoreInfoChange}
                                                className="mt-1 w-full p-2 border border-gray-300 rounded-md"
                                            />
                                        </div>

                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                            <div>
                                                <div className="flex justify-between items-center">
                                                    <label className="block text-sm font-medium text-gray-700">Judul Pendek (Kiri Atas &amp; Struk)</label>
                                                    <span className="text-xs text-gray-400">{(localStoreInfo.shortTitle || '').length}/15</span>
                                                </div>
                                                <input
                                                    type="text"
                                                    name="shortTitle"
                                                    maxLength={15}
                                                    placeholder="Maks 15 huruf"
                                                    value={localStoreInfo.shortTitle || ''}
                                                    onChange={handleStoreInfoChange}
                                                    className="mt-1 w-full p-2 border border-gray-300 rounded-md"
                                                />
                                            </div>
                                            <div>
                                                <div className="flex justify-between items-center">
                                                    <label className="block text-sm font-medium text-gray-700">Slogan Toko</label>
                                                    <span className="text-xs text-gray-400">{(localStoreInfo.slogan || '').length}/30</span>
                                                </div>
                                                <input
                                                    type="text"
                                                    name="slogan"
                                                    maxLength={30}
                                                    placeholder="Maks 30 huruf"
                                                    value={localStoreInfo.slogan || ''}
                                                    onChange={handleStoreInfoChange}
                                                    className="mt-1 w-full p-2 border border-gray-300 rounded-md"
                                                />
                                            </div>
                                        </div>
                                    </>
                                ) : (
                                    <div className="p-3.5 rounded-lg bg-gray-50 border border-gray-200 text-sm space-y-1">
                                        <p className="text-xs text-gray-500">Nama Lengkap Toko</p>
                                        <p className="font-bold text-gray-800">{localStoreInfo.name || tenantInfo?.name || '-'}</p>
                                    </div>
                                )}

                                {/* Alamat & Telp/WhatsApp Khusus Cabang Aktif */}
                                <div className="p-4 rounded-xl bg-pink-50/50 border border-pink-200 space-y-3">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <p className="text-xs font-bold uppercase tracking-wider text-pink-800">
                                            Kontak &amp; Alamat Cabang Aktif: {activeBranch?.name || 'Cabang Pusat'}
                                        </p>
                                        {activeBranch?.code && (
                                            <span className="text-[11px] font-mono bg-white border border-pink-200 text-pink-700 px-2 py-0.5 rounded">
                                                {activeBranch.code}
                                            </span>
                                        )}
                                    </div>
                                    <p className="text-[11px] text-gray-600">
                                        Alamat dan nomor WhatsApp ini tercetak khusus di Nota, Struk, Invoice, pesan WA, dan halaman Lacak Pesanan untuk cabang ini.
                                    </p>
                                    <div>
                                        <label className="block text-sm font-medium text-gray-700">Alamat Workshop / Cabang</label>
                                        <textarea
                                            name="branchAddress"
                                            placeholder="Alamat lengkap cabang ini untuk tercetak di nota & pesan WhatsApp"
                                            value={branchContact.address}
                                            onChange={(e) => {
                                                setStoreFeedback(null);
                                                setBranchContact((prev) => ({ ...prev, address: e.target.value }));
                                            }}
                                            className="mt-1 w-full p-2 border border-gray-300 bg-white rounded-md"
                                            rows={2}
                                        ></textarea>
                                    </div>
                                    <div>
                                        <label className="block text-sm font-medium text-gray-700">Telp / WhatsApp Cabang</label>
                                        <input
                                            type="tel"
                                            name="branchPhone"
                                            placeholder="08xx-xxxx-xxxx"
                                            value={branchContact.phone}
                                            onChange={(e) => {
                                                setStoreFeedback(null);
                                                setBranchContact((prev) => ({ ...prev, phone: e.target.value }));
                                            }}
                                            className="mt-1 w-full p-2 border border-gray-300 bg-white rounded-md"
                                        />
                                    </div>
                                </div>

                                {effectiveIsOwner && (
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                        <div>
                                            <label className="block text-sm font-medium text-gray-700">Email Toko</label>
                                            <input
                                                type="email"
                                                name="email"
                                                placeholder="halo@percetakananda.com"
                                                value={localStoreInfo.email}
                                                onChange={handleStoreInfoChange}
                                                className="mt-1 w-full p-2 border border-gray-300 rounded-md"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-sm font-medium text-gray-700">Jam Operasional (Info WA Siap Ambil)</label>
                                            <input
                                                type="text"
                                                name="openHours"
                                                placeholder="Contoh: Senin - Sabtu, 08.00 - 20.00 WIB"
                                                value={localStoreInfo.openHours || ''}
                                                onChange={handleStoreInfoChange}
                                                className="mt-1 w-full p-2 border border-gray-300 rounded-md"
                                            />
                                        </div>
                                    </div>
                                )}

                                {storeFeedback && (
                                    <div
                                        className={`p-2.5 rounded-lg border text-xs font-medium ${
                                            storeFeedback.type === 'success'
                                                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                                : 'bg-red-50 border-red-200 text-red-700'
                                        }`}
                                    >
                                        {storeFeedback.text}
                                    </div>
                                )}

                                <div className="flex justify-end pt-3 border-t">
                                    <button
                                        type="button"
                                        onClick={handleSaveStoreInfo}
                                        disabled={isSavingStore}
                                        className="bg-pink-600 text-white px-5 py-2 rounded-lg text-sm font-semibold hover:bg-pink-700 transition-colors disabled:opacity-50"
                                    >
                                        {isSavingStore
                                            ? 'Menyimpan...'
                                            : effectiveIsOwner
                                            ? 'Simpan Identitas & Kontak Cabang'
                                            : 'Simpan Kontak Cabang'}
                                    </button>
                                </div>
                            </div>

                            {/* Right Column: Highlight Warna & Colour Viewer (Owner only) */}
                            {effectiveIsOwner ? (
                            <div className="space-y-4">
                                <div className="flex items-center justify-between border-b pb-2">
                                    <div className="flex items-center gap-2">
                                        <SwatchIcon className="h-5 w-5 text-pink-600" />
                                        <h3 className="text-lg font-bold text-gray-800">Highlight Warna &amp; Colour Viewer</h3>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => handleSelectColorHex(DEFAULT_THEME_SETTINGS.primaryHex, DEFAULT_THEME_SETTINGS.presetId)}
                                        className="text-xs text-gray-500 hover:text-gray-800 underline"
                                    >
                                        Reset Default
                                    </button>
                                </div>

                                {/* Preset Palettes */}
                                <div>
                                    <p className="text-xs font-semibold uppercase tracking-wider text-gray-500 mb-2">Palet Cepat Percetakan &amp; Studio</p>
                                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                                        {THEME_PRESETS.map(preset => {
                                            const isSelected = draftTheme.primaryHex.toLowerCase() === preset.hex.toLowerCase();
                                            return (
                                                <button
                                                    key={preset.id}
                                                    type="button"
                                                    onClick={() => handleSelectColorHex(preset.hex, preset.id)}
                                                    className={`p-2 rounded-lg border text-left transition-all flex items-center gap-2 ${
                                                        isSelected ? 'border-gray-900 bg-gray-50 ring-2 ring-gray-900/15' : 'border-gray-200 hover:border-gray-300'
                                                    }`}
                                                >
                                                    <span
                                                        className="w-5 h-5 rounded-full flex-shrink-0 border border-black/10"
                                                        style={{ backgroundColor: preset.hex }}
                                                    />
                                                    <span className="text-[11px] font-semibold text-gray-700 truncate">{preset.name}</span>
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>

                                {/* Interactive Swatch Colour Viewer */}
                                <div className="bg-gray-50 border rounded-xl p-4 space-y-3">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <p className="text-xs font-semibold uppercase tracking-wider text-gray-600">Colour Viewer (Spektrum Swatch)</p>
                                        <span className="text-[11px] px-2 py-0.5 rounded bg-white border text-gray-600">
                                            Kontras Teks: <strong>{previewIsLight ? 'Gelap Otomatis' : 'Putih'}</strong>
                                        </span>
                                    </div>

                                    {/* Visual Color Matrix like Corel/Illustrator Swatch Panel */}
                                    <div className="grid grid-cols-11 gap-1.5 bg-white p-2.5 rounded-lg border">
                                        {COLOUR_VIEWER_SWATCHES.map((col, colIdx) => (
                                            <div key={colIdx} className="flex flex-col gap-1.5">
                                                {col.map((swatchHex) => {
                                                    const active = draftTheme.primaryHex.toLowerCase() === swatchHex.toLowerCase();
                                                    return (
                                                        <button
                                                            key={swatchHex}
                                                            type="button"
                                                            onClick={() => handleSelectColorHex(swatchHex)}
                                                            title={swatchHex.toUpperCase()}
                                                            className={`w-full aspect-square rounded transition-transform ${
                                                                active ? 'ring-2 ring-offset-1 ring-gray-900 scale-110 z-10' : 'hover:scale-105'
                                                            }`}
                                                            style={{ backgroundColor: swatchHex }}
                                                        />
                                                    );
                                                })}
                                            </div>
                                        ))}
                                    </div>

                                    {/* Fine Color Picker & Hex Input */}
                                    <div className="flex flex-wrap items-center gap-3 pt-1">
                                        <label className="flex items-center gap-2 text-xs font-medium text-gray-700">
                                            <span>Custom Picker:</span>
                                            <input
                                                type="color"
                                                value={draftTheme.primaryHex}
                                                onChange={(e) => handleSelectColorHex(e.target.value)}
                                                className="w-10 h-9 p-0.5 border border-gray-300 rounded cursor-pointer bg-white"
                                            />
                                        </label>
                                        <div className="flex items-center gap-2">
                                            <span className="text-xs font-medium text-gray-700">Hex:</span>
                                            <input
                                                type="text"
                                                value={hexInput}
                                                onChange={(e) => handleHexInputChange(e.target.value)}
                                                placeholder="#db2777"
                                                maxLength={7}
                                                className="w-28 px-2.5 py-1.5 border border-gray-300 rounded-md font-mono text-xs uppercase bg-white"
                                            />
                                        </div>
                                    </div>
                                </div>

                                {/* Live Mini UI Preview */}
                                <div className="border rounded-xl p-4 bg-white space-y-3">
                                    <p className="text-xs font-semibold uppercase tracking-wider text-gray-500 flex items-center gap-1.5">
                                        <SparklesIcon className="h-4 w-4" style={{ color: `rgb(${previewPalette['600']})` }} />
                                        Live Preview Tampilan Aplikasi
                                    </p>
                                    <div className="grid grid-cols-12 gap-3 bg-gray-100 p-3 rounded-lg border">
                                        {/* Mini Sidebar */}
                                        <div className="col-span-4 bg-white rounded-md p-2 space-y-1.5 shadow-sm">
                                            <div className="flex items-center gap-1.5 pb-1.5 border-b">
                                                <div
                                                    className="w-5 h-5 rounded flex items-center justify-center text-[9px] font-bold"
                                                    style={{
                                                        backgroundColor: `rgb(${previewPalette['600']})`,
                                                        color: previewIsLight ? '#0f172a' : '#ffffff',
                                                    }}
                                                >
                                                    {previewTitle.slice(0, 2).toUpperCase()}
                                                </div>
                                                <span className="text-[10px] font-bold text-gray-800 truncate">{previewTitle}</span>
                                            </div>
                                            <div
                                                className="px-2 py-1 rounded text-[10px] font-semibold"
                                                style={{
                                                    backgroundColor: `rgb(${previewPalette['600']})`,
                                                    color: previewIsLight ? '#0f172a' : '#ffffff',
                                                }}
                                            >
                                                Penjualan
                                            </div>
                                            <div
                                                className="px-2 py-1 rounded text-[10px] font-medium"
                                                style={{
                                                    backgroundColor: `rgb(${previewPalette['50']})`,
                                                    color: `rgb(${previewPalette['700']})`,
                                                }}
                                            >
                                                Produksi
                                            </div>
                                        </div>
                                        {/* Mini Content */}
                                        <div className="col-span-8 bg-white rounded-md p-2.5 space-y-2 shadow-sm">
                                            <div className="flex items-center justify-between border-b pb-1">
                                                <span
                                                    className="text-[11px] font-bold border-b-2 pb-0.5"
                                                    style={{
                                                        borderColor: `rgb(${previewPalette['600']})`,
                                                        color: `rgb(${previewPalette['700']})`,
                                                    }}
                                                >
                                                    Tab Aktif
                                                </span>
                                                <span
                                                    className="text-[10px] px-2 py-0.5 rounded-full font-semibold"
                                                    style={{
                                                        backgroundColor: `rgb(${previewPalette['100']})`,
                                                        color: `rgb(${previewPalette['800']})`,
                                                    }}
                                                >
                                                    Status Cetak
                                                </span>
                                            </div>
                                            <div className="flex items-center justify-between pt-1">
                                                <span className="text-[11px] text-gray-600">Total Nota</span>
                                                <span className="text-xs font-bold font-mono" style={{ color: `rgb(${previewPalette['600']})` }}>
                                                    Rp 450.000
                                                </span>
                                            </div>
                                            <div className="flex justify-end">
                                                <span
                                                    className="px-3 py-1 rounded text-[10px] font-bold"
                                                    style={{
                                                        backgroundColor: `rgb(${previewPalette['600']})`,
                                                        color: previewIsLight ? '#0f172a' : '#ffffff',
                                                    }}
                                                >
                                                    Simpan Order
                                                </span>
                                            </div>
                                        </div>
                                    </div>
                                </div>

                                {themeFeedback && (
                                    <p className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-2 rounded-lg">
                                        {themeFeedback}
                                    </p>
                                )}

                                <div className="flex justify-end pt-3 border-t">
                                    <button
                                        type="button"
                                        onClick={handleSaveTheme}
                                        disabled={isSavingTheme}
                                        className="bg-pink-600 text-white px-5 py-2 rounded-lg text-sm font-semibold hover:bg-pink-700 transition-colors disabled:opacity-50"
                                    >
                                        {isSavingTheme ? 'Menyimpan Tema...' : 'Terapkan & Simpan Tema'}
                                    </button>
                                </div>
                            </div>
                            ) : (
                            <div className="space-y-4">
                                <div className="flex items-center gap-2 border-b pb-2">
                                    <ShieldCheckIcon className="h-5 w-5 text-pink-600" />
                                    <h3 className="text-lg font-bold text-gray-800">Informasi Cabang &amp; Akses</h3>
                                </div>
                                <div className="p-4 rounded-xl bg-gray-50 border border-gray-200 space-y-2.5 text-xs text-gray-700">
                                    <p className="font-semibold text-gray-900">
                                        Cabang Anda: {activeBranch?.name || 'Cabang Anda'}{activeBranch?.code ? ` (${activeBranch.code})` : ''}
                                    </p>
                                    <p>
                                        Seluruh data order, produk, pelanggan, stok, keuangan, dan laporan di cabang ini terpisah penuh dari cabang lain.
                                    </p>
                                    <p>
                                        Pengaturan global seperti Logo, Nama Toko, Warna Tema, Manajemen Cabang, Paket Langganan, dan Hak Akses Menu dikelola terpusat oleh Owner.
                                    </p>
                                </div>
                            </div>
                            )}
                        </div>
                    )}

                    {activeTab === 'paymentMethods' && isTabAllowed('settings/paymentMethods', accessCtx) && (
                        <PaymentMethodsManager methods={paymentMethods} onSave={onUpdatePaymentMethods} />
                    )}

                    {activeTab === 'userManagement' && isTabAllowed('settings/userManagement', accessCtx) && (
                        <div>
                            {currentUserLevel === 'Admin' ? (
                                <>
                                    <div className="flex flex-wrap justify-between items-center gap-3 mb-4">
                                        <div>
                                            <p className="text-gray-600">Kelola akun tim (Kasir, Office, Produksi, Admin) langsung dengan email &amp; password serta atur hak akses menu.</p>
                                            {currentUser?.tenantId && (
                                                <p className="text-xs text-gray-500 mt-1">
                                                    Workspace / Tenant ID: <code className="bg-gray-100 px-1.5 py-0.5 rounded border text-gray-700">{currentUser.tenantId}</code>
                                                </p>
                                            )}
                                        </div>
                                        <button
                                            onClick={() => setIsAddModalOpen(true)}
                                            className="flex items-center bg-pink-600 text-white px-4 py-2 rounded-lg font-semibold text-sm hover:bg-pink-700 transition-colors"
                                        >
                                            <PlusCircleIcon className="mr-2 h-4 w-4" />
                                            Tambah Anggota Tim
                                        </button>
                                    </div>

                                    {teamAdminReady === false && (
                                        <div className="mb-4 p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-800">
                                            <strong>Info Layanan:</strong>{' '}
                                            {!keyRoleValid
                                                ? 'Kunci akses layanan manajemen tim di server belum valid. Silakan hubungi tim developer.'
                                                : 'Layanan pembuatan akun tim di server belum aktif. Silakan hubungi tim developer.'}
                                        </div>
                                    )}

                                    {teamActionMsg && (
                                        <div
                                            className={`mb-4 p-3 rounded-lg border text-sm ${
                                                teamActionMsg.type === 'success'
                                                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                                    : 'bg-red-50 border-red-200 text-red-700'
                                            }`}
                                        >
                                            {teamActionMsg.text}
                                        </div>
                                    )}

                                    <div className="overflow-x-auto border rounded-lg">
                                        <table className="min-w-full bg-white">
                                            <thead className="bg-gray-50">
                                                <tr>
                                                    <th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase">Nama</th>
                                                    <th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase">Email Login</th>
                                                    <th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase">Cabang</th>
                                                    <th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase">Role</th>
                                                    <th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase">Jabatan / Posisi</th>
                                                    <th className="py-3 px-4 text-left text-xs font-medium text-gray-500 uppercase">Aksi</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-gray-200">
                                                {(effectiveIsOwner || !activeBranch?.id
                                                    ? users
                                                    : users.filter((u) => u.branchId === activeBranch.id || u.id === currentUser?.id)
                                                ).map(user => {
                                                    const isSelf = user.id === currentUser?.id;
                                                    const isOwnerAccount = Boolean(tenantInfo?.ownerUserId && user.id === tenantInfo.ownerUserId);
                                                    const canModifyRow = effectiveIsOwner || !isOwnerAccount;
                                                    const userBranch = branches.find(b => b.id === user.branchId);
                                                    return (
                                                        <tr key={user.id}>
                                                            <td className="py-3.5 px-4 whitespace-nowrap text-sm font-medium text-gray-800">
                                                                {user.name}
                                                                {isSelf && (
                                                                    <span className="ml-2 text-xs text-pink-700 font-semibold">
                                                                        · Anda
                                                                    </span>
                                                                )}
                                                                {isOwnerAccount && (
                                                                    <span className="ml-2 text-[11px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-semibold">
                                                                        Owner
                                                                    </span>
                                                                )}
                                                            </td>
                                                            <td className="py-3.5 px-4 whitespace-nowrap text-sm text-gray-600">{user.email || '-'}</td>
                                                            <td className="py-3.5 px-4 whitespace-nowrap text-xs text-gray-700">
                                                                {userBranch ? `${userBranch.name} (${userBranch.code})` : 'Cabang Pusat'}
                                                            </td>
                                                            <td className="py-3.5 px-4 whitespace-nowrap text-sm font-semibold text-gray-800">
                                                                {user.level}
                                                            </td>
                                                            <td className="py-3.5 px-4 whitespace-nowrap text-sm text-gray-600">{user.position || '-'}</td>
                                                            <td className="py-3.5 px-4 whitespace-nowrap text-sm space-x-2">
                                                                <button
                                                                    onClick={() => setModalState({ isOpen: true, user })}
                                                                    disabled={!canModifyRow}
                                                                    className="p-1.5 text-gray-500 hover:text-blue-600 disabled:opacity-30 disabled:cursor-not-allowed"
                                                                    title={canModifyRow ? 'Edit Profil & Role' : 'Akun Owner tidak dapat diubah'}
                                                                >
                                                                    <PencilIcon className="h-4 w-4" />
                                                                </button>
                                                                <button
                                                                    onClick={() => setResetPasswordUser(user)}
                                                                    disabled={isSelf || !canModifyRow}
                                                                    className="p-1.5 text-gray-500 hover:text-amber-600 disabled:opacity-30 disabled:cursor-not-allowed"
                                                                    title={isSelf ? 'Gunakan panel Keamanan Akun Admin/Owner di bawah untuk mengajukan ganti password sendiri' : !canModifyRow ? 'Akun Owner tidak dapat direset' : 'Reset Password'}
                                                                >
                                                                    <KeyIcon className="h-4 w-4" />
                                                                </button>
                                                                <button
                                                                    onClick={() => handleDeleteMemberClick(user)}
                                                                    disabled={isSelf || !canModifyRow}
                                                                    className="p-1.5 text-gray-500 hover:text-red-600 disabled:opacity-30 disabled:cursor-not-allowed"
                                                                    title={isSelf ? 'Tidak dapat menghapus akun sendiri' : !canModifyRow ? 'Akun Owner tidak dapat dihapus' : 'Hapus Anggota'}
                                                                >
                                                                    <TrashIcon className="h-4 w-4" />
                                                                </button>
                                                            </td>
                                                        </tr>
                                                    );
                                                })}
                                            </tbody>
                                        </table>
                                    </div>
                                    {effectiveIsOwner && (
                                        <>
                                            <OwnerPasswordChangeCard
                                                getAccessToken={getAccessToken}
                                                currentUser={currentUser}
                                                isDemoMode={isDemoMode}
                                                supportContact={
                                                    platformBranding?.visibility?.showSupportContact !== false
                                                        ? platformBranding?.supportContact
                                                        : ''
                                                }
                                            />
                                            <MenuAccessManager
                                                permissions={menuPermissions}
                                                onSave={onUpdateMenuPermissions}
                                                menuOverrides={tenantInfo?.menuOverrides}
                                                isDemoMode={isDemoMode}
                                            />
                                        </>
                                    )}
                                </>
                            ) : (
                                currentUser && (
                                    <div className="max-w-md">
                                        <h3 className="text-lg font-bold text-gray-700 mb-4">Profil Saya</h3>
                                        <div className="bg-gray-50 p-4 rounded-lg border space-y-2">
                                            <div>
                                                <p className="text-sm text-gray-500">Nama Pengguna</p>
                                                <p className="font-semibold text-gray-800">{currentUser.name}</p>
                                            </div>
                                            {currentUser.email && (
                                                <div>
                                                    <p className="text-sm text-gray-500">Email</p>
                                                    <p className="font-semibold text-gray-800">{currentUser.email}</p>
                                                </div>
                                            )}
                                            <div>
                                                <p className="text-sm text-gray-500">Role</p>
                                                <p className="font-semibold text-gray-800">
                                                    {currentUser.level}{currentUser.position ? ` (${currentUser.position})` : ''}
                                                </p>
                                            </div>
                                            <div className="border-t pt-3">
                                                <button
                                                    onClick={() => setModalState({ isOpen: true, user: currentUser })}
                                                    className="flex items-center text-sm text-pink-600 hover:underline font-semibold"
                                                >
                                                    <PencilIcon className="h-4 w-4 mr-1" />
                                                    Edit Profil
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                )
                            )}
                        </div>
                    )}

                    {activeTab === 'linkedDevices' && isTabAllowed('settings/linkedDevices', accessCtx) && (
                        <LinkedDevicesPanel
                            getAccessToken={getAccessToken}
                            currentUser={currentUser}
                            isTenantOwner={effectiveIsOwner}
                            isDemoMode={isDemoMode}
                            onForceLocalLogout={onForceLocalLogout}
                        />
                    )}

                    {activeTab === 'branches' && effectiveIsOwner && currentUserLevel === 'Admin' && isTabAllowed('settings/branches', accessCtx) && (
                        <BranchesManager
                            branches={branches}
                            tenantInfo={tenantInfo}
                            getAccessToken={getAccessToken}
                            onBranchesChanged={onBranchesChanged}
                            isDemoMode={isDemoMode}
                        />
                    )}

                    {activeTab === 'addons' && currentUserLevel === 'Admin' && isTabAllowed('settings/addons', accessCtx) && (
                        <TenantAddonsHubPanel
                            tenantId={tenantInfo?.id || currentUser?.tenantId || ''}
                            addonsSnapshot={tenantAddonsSnapshot}
                            onAddonsSnapshotUpdated={onTenantAddonsSnapshotUpdated}
                            initialAddonCode={selectedAddonHubCode}
                            branches={branches}
                            storeName={localStoreInfo.name || storeInfo?.name || tenantInfo?.name || 'Toko'}
                            storePhone={localStoreInfo.phone || storeInfo?.phone || ''}
                            storeAddress={localStoreInfo.address || storeInfo?.address || ''}
                            storeOpenHours={localStoreInfo.openHours || storeInfo?.openHours || ''}
                            tenantFallbackLogoUrl={resolvedLogoUrl || localLogoPreview || ''}
                            isTenantOwner={effectiveIsOwner}
                            currentUserLevel={currentUserLevel}
                            isDemoMode={isDemoMode}
                            getAccessToken={getAccessToken}
                            supportContact={
                                platformBranding?.visibility?.showSupportContact !== false
                                    ? platformBranding?.supportContact
                                    : ''
                            }
                            renderAiSettingsPanel={() => (
                                <NotificationSettingsManager
                                    settings={notificationSettings}
                                    onSave={onUpdateNotificationSettings}
                                    tenantAiSettings={tenantAiSettings}
                                    onTenantAiSettingsUpdated={onTenantAiSettingsUpdated}
                                    canEditNotifications={effectiveIsOwner}
                                    tenantId={tenantInfo?.id || currentUser?.tenantId || ''}
                                    activeBranch={activeBranch}
                                    isDemoMode={isDemoMode}
                                    isTenantSuspended={isSuspended}
                                    getAccessToken={getAccessToken}
                                    tenantPlan={tenantInfo?.plan}
                                    supportContact={
                                        platformBranding?.visibility?.showSupportContact !== false
                                            ? platformBranding?.supportContact
                                            : ''
                                    }
                                    currentUserId={currentUser?.id || null}
                                    currentUserLevel={currentUserLevel}
                                    userMenuPermissions={menuPermissions[currentUserLevel] || []}
                                    sectionMode="ai_only"
                                />
                            )}
                        />
                    )}

                    {activeTab === 'subscription' && effectiveIsOwner && currentUserLevel === 'Admin' && isTabAllowed('settings/subscription', accessCtx) && (
                        <TenantBillingPanel
                            tenantInfo={tenantInfo}
                            platformBranding={platformBranding}
                            usersCount={users.length}
                            branches={branches}
                            storeName={localStoreInfo.name}
                            ownerName={currentUser?.name || ''}
                            getAccessToken={getAccessToken}
                            onRefreshTenant={onRefreshTenant}
                            onOpenSuspendedExport={onOpenSuspendedExport}
                            isDemoMode={isDemoMode}
                        />
                    )}

                    {activeTab === 'notifications' && currentUserLevel === 'Admin' && isTabAllowed('settings/notifications', accessCtx) && (
                        <NotificationSettingsManager
                            settings={notificationSettings}
                            onSave={onUpdateNotificationSettings}
                            tenantAiSettings={tenantAiSettings}
                            onTenantAiSettingsUpdated={onTenantAiSettingsUpdated}
                            canEditNotifications={effectiveIsOwner}
                            tenantId={tenantInfo?.id || currentUser?.tenantId || ''}
                            activeBranch={activeBranch}
                            isDemoMode={isDemoMode}
                            isTenantSuspended={isSuspended}
                            getAccessToken={getAccessToken}
                            tenantPlan={tenantInfo?.plan}
                            supportContact={
                                platformBranding?.visibility?.showSupportContact !== false
                                    ? platformBranding?.supportContact
                                    : ''
                            }
                            currentUserId={currentUser?.id || null}
                            currentUserLevel={currentUserLevel}
                            userMenuPermissions={menuPermissions[currentUserLevel] || []}
                            sectionMode="notifications_only"
                            onOpenAiAddonHub={() => {
                                setSelectedAddonHubCode('ai_assistant');
                                setActiveTab('addons');
                            }}
                        />
                    )}

                    {activeTab === 'activityLogs' && currentUserLevel === 'Admin' && isTabAllowed('settings/activityLogs', accessCtx) && onFetchActivityLogs && (
                        <ActivityLogPanel
                            onFetchActivityLogs={onFetchActivityLogs}
                            activeBranch={activeBranch}
                            branches={branches}
                            isTenantOwner={effectiveIsOwner}
                            isDemoMode={isDemoMode}
                        />
                    )}

                    {activeTab === 'backupImport' && currentUserLevel === 'Admin' && isTabAllowed('settings/backupImport', accessCtx) && (
                        <BackupImportPanel
                            tenantInfo={tenantInfo}
                            storeName={localStoreInfo.name}
                            activeBranch={activeBranch}
                            getAccessToken={getAccessToken}
                            onImportCompleted={async () => {
                                if (onImportCompleted) await onImportCompleted();
                            }}
                            onRecordActivityLog={onRecordActivityLog}
                            isDemoMode={isDemoMode}
                        />
                    )}
                </div>
            </div>
        </>
    );
};

export default Settings;