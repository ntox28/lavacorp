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
} from '../types';
import { PencilIcon, TrashIcon, PlusCircleIcon, EyeIcon, EyeSlashIcon, SwatchIcon, PhotoIcon, KeyIcon, ShieldCheckIcon, SparklesIcon, UsersIcon, LockClosedIcon } from './Icons';
import BranchesManager from './BranchesManager';
import TenantBillingPanel from './TenantBillingPanel';
import BackupImportPanel from './BackupImportPanel';
import { ALL_MENU_ITEMS } from '../constants';
import { isTabAllowed, getLockedBadgeLabel, getLockedTooltip } from '../src/utils/planAccess';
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
    DEFAULT_BRANCH_CHAT_SETTINGS,
    fetchBranchChatSettings,
    saveBranchChatSettings,
    triggerManualExpiredChatCleanup,
    type BranchChatSettings,
} from '../src/utils/branchTeamChat';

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
}> = ({ permissions, onSave }) => {
    const [localPermissions, setLocalPermissions] = useState<MenuPermissions>(permissions);

    useEffect(() => {
        setLocalPermissions(permissions);
    }, [permissions]);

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
                        {ALL_MENU_ITEMS.map(menu => (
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
    canEditNotifications: boolean;
    tenantId: string;
    activeBranch: BranchItem | null;
    isDemoMode: boolean;
    isTenantSuspended: boolean;
}> = ({
    settings,
    onSave,
    canEditNotifications,
    tenantId,
    activeBranch,
    isDemoMode,
    isTenantSuspended,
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

    const ToggleSwitch: React.FC<{
        checked: boolean;
        onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
        name: string;
        disabled?: boolean;
    }> = ({ checked, onChange, name, disabled = false }) => (
        <label className={`relative inline-flex items-center ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}>
            <input
                type="checkbox"
                name={name}
                checked={checked}
                onChange={onChange}
                disabled={disabled}
                className="sr-only peer"
            />
            <div className="w-11 h-6 bg-gray-200 rounded-full peer peer-focus:ring-2 peer-focus:ring-pink-300 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-0.5 after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-pink-600"></div>
        </label>
    );

    return (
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
}

const TABS_ADMIN = [
    { key: 'storeInfo', label: 'Toko & Tema Warna' },
    { key: 'paymentMethods', label: 'Metode Pembayaran' },
    { key: 'userManagement', label: 'Manajemen Tim & Akses' },
    { key: 'branches', label: 'Manajemen Cabang' },
    { key: 'subscription', label: 'Paket & Langganan' },
    { key: 'notifications', label: 'Notifikasi' },
    { key: 'backupImport', label: 'Backup & Restore Data' },
];

const TABS_BRANCH_ADMIN = [
    { key: 'storeInfo', label: 'Identitas & Kontak Cabang' },
    { key: 'paymentMethods', label: 'Metode Pembayaran' },
    { key: 'userManagement', label: 'Manajemen Tim Cabang' },
    { key: 'notifications', label: 'Notifikasi' },
    { key: 'backupImport', label: 'Backup & Restore Data' },
];

const TABS_USER = [
    { key: 'userManagement', label: 'Profil Saya' },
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
}) => {
    const effectiveIsOwner = isDemoMode ? true : Boolean(isTenantOwner);
    const isSuspended = (tenantInfo?.status || '').toLowerCase() === 'suspended';
    const accessCtx = useMemo(
        () => ({ isDemoMode, plan: tenantInfo?.plan, isSuspended }),
        [isDemoMode, tenantInfo?.plan, isSuspended]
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
    const [activeTab, setActiveTab] = useState(
        initialTab && accessibleTabs.some((t) => t.key === initialTab)
            ? initialTab
            : accessibleTabs[0]?.key || ''
    );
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

                <div className="border-b border-gray-200 mt-4 overflow-x-auto">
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
                                                supportContact={platformBranding?.supportContact}
                                            />
                                            <MenuAccessManager permissions={menuPermissions} onSave={onUpdateMenuPermissions} />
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

                    {activeTab === 'branches' && effectiveIsOwner && currentUserLevel === 'Admin' && isTabAllowed('settings/branches', accessCtx) && (
                        <BranchesManager
                            branches={branches}
                            tenantInfo={tenantInfo}
                            getAccessToken={getAccessToken}
                            onBranchesChanged={onBranchesChanged}
                            isDemoMode={isDemoMode}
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
                            canEditNotifications={effectiveIsOwner}
                            tenantId={tenantInfo?.id || currentUser?.tenantId || ''}
                            activeBranch={activeBranch}
                            isDemoMode={isDemoMode}
                            isTenantSuspended={isSuspended}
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
                            isDemoMode={isDemoMode}
                        />
                    )}
                </div>
            </div>
        </>
    );
};

export default Settings;