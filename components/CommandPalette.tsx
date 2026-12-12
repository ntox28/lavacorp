import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { type Profile, type MenuKey, type SavedOrder, type CustomerData, type ProductData, type ExpenseItem, type EmployeeData, type SupplierData, type InventoryItem } from '../types';
import { ShoppingCartIcon, UserIcon, CubeIcon, ReceiptTaxIcon, CircleStackIcon, UsersIcon, QrCodeIcon } from './Icons';
import { ALL_MENU_ITEMS } from '../constants';
import { type HistorySearchSummary } from '../src/utils/supabaseRangeQuery';

const useDebounce = <T,>(value: T, delay: number): T => {
    const [debouncedValue, setDebouncedValue] = useState<T>(value);
    useEffect(() => {
        const handler = setTimeout(() => {
            setDebouncedValue(value);
        }, delay);
        return () => {
            clearTimeout(handler);
        };
    }, [value, delay]);
    return debouncedValue;
};

const escapeRegex = (str: string) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const normalizeCommandSearchQuery = (raw: string): string => {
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

interface SearchResultItem {
    id: string;
    icon: React.ReactNode;
    label: string;
    description?: string;
    action: () => void;
}

interface SearchResult {
    category: string;
    items: SearchResultItem[];
}

interface CommandPaletteProps {
    isOpen: boolean;
    onClose: () => void;
    onNavigate: (menu: MenuKey) => void;
    currentUser: Profile;
    allOrders: SavedOrder[];
    customers: CustomerData[];
    products: ProductData[];
    expenses: ExpenseItem[];
    employees: EmployeeData[];
    suppliers?: SupplierData[];
    inventory?: InventoryItem[];
    menuPermissions: string[];
    onEnsureSearchDataLoaded?: () => Promise<void>;
    onSearchGlobalArchive?: (query: string) => Promise<HistorySearchSummary>;
    onSelectOrderFromSearch?: (orderId: string) => void;
    isSearchDataLoading?: boolean;
    isDemoMode?: boolean;
    onOpenQRScanner?: () => void;
}

const CommandPalette: React.FC<CommandPaletteProps> = ({
    isOpen,
    onClose,
    onNavigate,
    allOrders = [],
    customers = [],
    products = [],
    expenses = [],
    employees = [],
    suppliers = [],
    inventory = [],
    menuPermissions,
    onEnsureSearchDataLoaded,
    onSearchGlobalArchive,
    onSelectOrderFromSearch,
    isSearchDataLoading = false,
    isDemoMode = false,
    onOpenQRScanner,
}) => {
    const [query, setQuery] = useState('');
    const [results, setResults] = useState<SearchResult[]>([]);
    const [activeIndex, setActiveIndex] = useState(0);
    const [isSearchingArchive, setIsSearchingArchive] = useState(false);
    const [archiveStatusMessage, setArchiveStatusMessage] = useState<string | null>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    const resultsRef = useRef<HTMLDivElement>(null);

    const debouncedQuery = useDebounce(query, 200);

    const flatResults = useMemo(() => results.flatMap(group => group.items), [results]);

    useEffect(() => {
        if (isOpen && debouncedQuery.trim().length > 0 && onEnsureSearchDataLoaded) {
            void onEnsureSearchDataLoaded();
        }
    }, [isOpen, debouncedQuery, onEnsureSearchDataLoaded]);

    const performSearch = useCallback((currentQuery: string) => {
        const trimmed = normalizeCommandSearchQuery(currentQuery);
        if (!trimmed) {
            setResults([]);
            return;
        }

        const lowerQuery = trimmed.toLowerCase();
        const searchResults: SearchResult[] = [];

        // --- Data Search ---
        const orderResults: SearchResultItem[] = [];
        if (menuPermissions.includes('sales') || menuPermissions.includes('receivables')) {
             allOrders.forEach(order => {
                if ((order.id || '').toLowerCase().includes(lowerQuery) || (order.customer || '').toLowerCase().includes(lowerQuery)) {
                    orderResults.push({
                        id: `order-${order.id}`,
                        icon: <ShoppingCartIcon className="h-5 w-5 text-gray-500"/>,
                        label: order.id,
                        description: `Pelanggan: ${order.customer} · ${order.orderDate}`,
                        action: () => {
                            if (onSelectOrderFromSearch) {
                                onSelectOrderFromSearch(order.id);
                            } else {
                                onNavigate('receivables');
                            }
                        },
                    });
                }
            });
            if (orderResults.length > 0) searchResults.push({ category: 'Order', items: orderResults.slice(0, 5) });
        }
        
        const customerResults: SearchResultItem[] = [];
        if (menuPermissions.includes('masterData/customers') || menuPermissions.includes('masterData')) {
             customers.forEach(customer => {
                if ((customer.name || '').toLowerCase().includes(lowerQuery) || (customer.contact || '').toLowerCase().includes(lowerQuery)) {
                    customerResults.push({
                        id: `customer-${customer.id}`,
                        icon: <UserIcon className="h-5 w-5 text-gray-500"/>,
                        label: customer.name,
                        description: customer.contact,
                        action: () => onNavigate('masterData'),
                    });
                }
            });
            if (customerResults.length > 0) searchResults.push({ category: 'Pelanggan', items: customerResults.slice(0, 5) });
        }

        const productResults: SearchResultItem[] = [];
        if (menuPermissions.includes('masterData/products') || menuPermissions.includes('masterData') || menuPermissions.includes('sales')) {
            products.forEach(product => {
                if ((product.name || '').toLowerCase().includes(lowerQuery) || (product.category || '').toLowerCase().includes(lowerQuery)) {
                    productResults.push({
                        id: `product-${product.id}`,
                        icon: <CubeIcon className="h-5 w-5 text-gray-500" />,
                        label: product.name,
                        description: `Kategori: ${product.category || '-'}`,
                        action: () => onNavigate('masterData'),
                    });
                }
            });
            if (productResults.length > 0) searchResults.push({ category: 'Produk', items: productResults.slice(0, 5) });
        }

        const expenseResults: SearchResultItem[] = [];
        if (menuPermissions.includes('expenses')) {
            expenses.forEach(exp => {
                if ((exp.name || '').toLowerCase().includes(lowerQuery) || (exp.category || '').toLowerCase().includes(lowerQuery)) {
                    expenseResults.push({
                        id: `expense-${exp.id}`,
                        icon: <ReceiptTaxIcon className="h-5 w-5 text-gray-500" />,
                        label: exp.name || exp.category,
                        description: `${exp.category} · ${exp.date}`,
                        action: () => onNavigate('expenses'),
                    });
                }
            });
            if (expenseResults.length > 0) searchResults.push({ category: 'Pengeluaran', items: expenseResults.slice(0, 5) });
        }

        const employeeResults: SearchResultItem[] = [];
        if (menuPermissions.includes('payroll') || menuPermissions.includes('masterData/karyawan') || menuPermissions.includes('masterData')) {
            employees.forEach(emp => {
                if ((emp.name || '').toLowerCase().includes(lowerQuery) || (emp.position || '').toLowerCase().includes(lowerQuery)) {
                    employeeResults.push({
                        id: `employee-${emp.id}`,
                        icon: <UsersIcon className="h-5 w-5 text-gray-500" />,
                        label: emp.name,
                        description: emp.position || emp.contact || 'Karyawan',
                        action: () => onNavigate(menuPermissions.includes('payroll') ? 'payroll' : 'masterData'),
                    });
                }
            });
            if (employeeResults.length > 0) searchResults.push({ category: 'Karyawan', items: employeeResults.slice(0, 5) });
        }

        const supplierResults: SearchResultItem[] = [];
        if (menuPermissions.includes('masterData/suppliers') || menuPermissions.includes('purchases') || menuPermissions.includes('expenses')) {
            suppliers.forEach(sup => {
                if ((sup.name || '').toLowerCase().includes(lowerQuery) || (sup.contact || '').toLowerCase().includes(lowerQuery) || (sup.specialty || '').toLowerCase().includes(lowerQuery)) {
                    supplierResults.push({
                        id: `supplier-${sup.id}`,
                        icon: <UserIcon className="h-5 w-5 text-gray-500" />,
                        label: sup.name,
                        description: sup.specialty || sup.contact || 'Pemasok',
                        action: () => onNavigate(menuPermissions.includes('purchases') ? 'purchases' : 'masterData'),
                    });
                }
            });
            if (supplierResults.length > 0) searchResults.push({ category: 'Pemasok', items: supplierResults.slice(0, 5) });
        }

        const inventoryResults: SearchResultItem[] = [];
        if (menuPermissions.includes('inventory')) {
            inventory.forEach(item => {
                if ((item.name || '').toLowerCase().includes(lowerQuery)) {
                    inventoryResults.push({
                        id: `inventory-${item.id}`,
                        icon: <CircleStackIcon className="h-5 w-5 text-gray-500" />,
                        label: item.name,
                        description: `Stok: ${item.stock} ${item.unit}`,
                        action: () => onNavigate('inventory'),
                    });
                }
            });
            if (inventoryResults.length > 0) searchResults.push({ category: 'Stok Inventori', items: inventoryResults.slice(0, 5) });
        }

        // --- Navigation & Actions Search ---
        const navActions: SearchResultItem[] = [];
        const permittedMenuItems = ALL_MENU_ITEMS.filter(item => menuPermissions.includes(item.key));
        
        permittedMenuItems.forEach(item => {
            if (item.label.toLowerCase().includes(lowerQuery)) {
                navActions.push({
                    id: `nav-${item.key}`,
                    icon: React.isValidElement<{ className?: string }>(item.icon) ? React.cloneElement(item.icon, { className: 'h-5 w-5 text-gray-500' }) : item.icon,
                    label: `Pergi ke ${item.label}`,
                    action: () => onNavigate(item.key)
                });
            }
        });
        if (onOpenQRScanner && ['scan', 'qr', 'barcode', 'kamera', 'spk', 'nota'].some(k => lowerQuery.includes(k))) {
            navActions.unshift({
                id: 'action-qr-scanner',
                icon: <QrCodeIcon className="h-5 w-5 text-pink-600" />,
                label: 'Scan QR / Barcode (Kamera atau Manual)',
                description: 'Pindai nomor nota, SPK, atau SKU inventori cabang aktif',
                action: () => onOpenQRScanner(),
            });
        }
        if (navActions.length > 0) searchResults.push({ category: 'Navigasi', items: navActions });

        setResults(searchResults);
        setActiveIndex(0);
    }, [allOrders, customers, products, expenses, employees, suppliers, inventory, menuPermissions, onNavigate, onSelectOrderFromSearch, onOpenQRScanner]);

    const handleTriggerArchiveSearch = async () => {
        const trimmed = normalizeCommandSearchQuery(query);
        if (!trimmed || isDemoMode || !onSearchGlobalArchive || isSearchingArchive) return;
        setIsSearchingArchive(true);
        setArchiveStatusMessage(`Mencari "${trimmed}" di seluruh riwayat database...`);
        try {
            const res = await onSearchGlobalArchive(trimmed);
            setArchiveStatusMessage(res.message);
        } catch (err) {
            console.error('Error searching global archive:', err);
            setArchiveStatusMessage('Gagal mencari di riwayat database. Silakan coba lagi.');
        } finally {
            setIsSearchingArchive(false);
        }
    };

    useEffect(() => {
        if (isOpen) {
            performSearch(debouncedQuery);
        }
    }, [debouncedQuery, isOpen, performSearch]);

    useEffect(() => {
        setArchiveStatusMessage(null);
    }, [query]);

    useEffect(() => {
        if (isOpen) {
            inputRef.current?.focus();
            setActiveIndex(0);
        } else {
            setQuery('');
            setArchiveStatusMessage(null);
        }
    }, [isOpen]);
    
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (!isOpen) return;

            if (e.key === 'Escape') {
                onClose();
            } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                if (flatResults.length > 0) {
                    setActiveIndex(prev => (prev + 1) % flatResults.length);
                }
            } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                if (flatResults.length > 0) {
                    setActiveIndex(prev => (prev - 1 + flatResults.length) % flatResults.length);
                }
            } else if (e.key === 'Enter') {
                e.preventDefault();
                if (flatResults[activeIndex]) {
                    flatResults[activeIndex].action();
                    onClose();
                }
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [isOpen, flatResults, activeIndex, onClose]);

    useEffect(() => {
        const activeElement = document.getElementById(`search-result-${activeIndex}`);
        activeElement?.scrollIntoView({ block: 'nearest' });
    }, [activeIndex]);

    const Highlight: React.FC<{ text: string; query: string }> = ({ text, query }) => {
        const trimmed = query.trim();
        if (!trimmed) return <>{text}</>;
        const parts = text.split(new RegExp(`(${escapeRegex(trimmed)})`, 'gi'));
        return <>{parts.map((part, i) => part.toLowerCase() === trimmed.toLowerCase() ? <strong key={i} className="text-pink-600">{part}</strong> : part)}</>;
    };

    const normalizedQuery = normalizeCommandSearchQuery(query);
    const normalizedDebouncedQuery = normalizeCommandSearchQuery(debouncedQuery);

    if (!isOpen) return null;

    return (
        <div className="fixed inset-0 z-50 flex justify-center items-start pt-20" onMouseDown={onClose}>
            <div className="relative bg-white w-full max-w-2xl rounded-xl shadow-2xl border" onMouseDown={e => e.stopPropagation()}>
                <div className="flex items-center p-4 border-b">
                     <svg className="h-5 w-5 text-gray-400 mr-3 flex-shrink-0" fill="currentColor" viewBox="0 0 20 20"><path fillRule="evenodd" d="M8 4a4 4 0 100 8 4 4 0 000-8zM2 8a6 6 0 1110.89 3.476l4.817 4.817a1 1 0 01-1.414 1.414l-4.816-4.816A6 6 0 012 8z" clipRule="evenodd" /></svg>
                    <input
                        ref={inputRef}
                        type="text"
                        value={query}
                        onChange={e => setQuery(e.target.value)}
                        placeholder="Cari nota, pelanggan, produk, karyawan, stok, atau navigasi..."
                        className="w-full text-lg bg-transparent focus:outline-none"
                    />
                    {isSearchDataLoading && (
                        <span className="ml-2 h-4 w-4 rounded-full border-2 border-gray-200 border-t-pink-600 animate-spin flex-shrink-0" aria-hidden="true" />
                    )}
                    {onOpenQRScanner && (
                        <button
                            type="button"
                            onMouseDown={(e) => {
                                e.preventDefault();
                                onClose();
                                onOpenQRScanner();
                            }}
                            className="ml-2 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-pink-200 bg-pink-50 text-pink-700 hover:bg-pink-100 text-xs font-semibold flex-shrink-0 transition-colors"
                            title="Buka pemindai QR / Barcode"
                        >
                            <QrCodeIcon className="h-4 w-4" />
                            <span className="hidden sm:inline">Scan QR</span>
                        </button>
                    )}
                </div>
                {isSearchDataLoading && normalizedDebouncedQuery && (
                    <div className="px-4 py-2 bg-pink-50 border-b border-pink-100 flex items-center gap-2 text-xs text-pink-700">
                        <span className="h-3.5 w-3.5 rounded-full border-2 border-pink-200 border-t-pink-600 animate-spin flex-shrink-0" aria-hidden="true" />
                        <span>Memuat data modul tambahan (karyawan, pemasok, stok) untuk pencarian lengkap...</span>
                    </div>
                )}
                {!isDemoMode && onSearchGlobalArchive && normalizedQuery.length >= 2 && (
                    <div className="px-4 py-2 bg-gray-50 border-b flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="text-gray-600">
                            {archiveStatusMessage || `Butuh mencari nota/pengeluaran lama (>30 hari) untuk "${normalizedQuery}"?`}
                        </span>
                        <button
                            type="button"
                            onMouseDown={(e) => {
                                e.preventDefault();
                                void handleTriggerArchiveSearch();
                            }}
                            disabled={isSearchingArchive}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-pink-600 text-white font-semibold hover:bg-pink-700 disabled:bg-pink-300 whitespace-nowrap"
                        >
                            {isSearchingArchive && (
                                <span className="h-3 w-3 rounded-full border-2 border-white/40 border-t-white animate-spin" aria-hidden="true" />
                            )}
                            <span>{isSearchingArchive ? 'Mencari di Riwayat...' : 'Cari di Riwayat Database'}</span>
                        </button>
                    </div>
                )}
                <div ref={resultsRef} className="max-h-[60vh] overflow-y-auto">
                    {results.length > 0 ? (
                        results.map(group => (
                            <div key={group.category} className="p-2">
                                <h3 className="text-xs font-semibold text-gray-500 uppercase px-3 pb-1">{group.category}</h3>
                                <ul>
                                    {group.items.map((item, index) => {
                                        const globalIndex = results.slice(0, results.indexOf(group)).reduce((acc, g) => acc + g.items.length, 0) + index;
                                        return (
                                            <li
                                                key={item.id}
                                                id={`search-result-${globalIndex}`}
                                                className={`flex items-center p-3 rounded-lg cursor-pointer ${activeIndex === globalIndex ? 'bg-pink-100' : 'hover:bg-gray-100'}`}
                                                onMouseMove={() => setActiveIndex(globalIndex)}
                                                onMouseDown={(e) => { e.preventDefault(); item.action(); onClose(); }}
                                            >
                                                {item.icon}
                                                <div className="ml-3">
                                                    <p className="text-sm font-medium text-gray-800"><Highlight text={item.label} query={normalizedQuery} /></p>
                                                    {item.description && <p className="text-xs text-gray-500"><Highlight text={item.description} query={normalizedQuery} /></p>}
                                                </div>
                                            </li>
                                        );
                                    })}
                                </ul>
                            </div>
                        ))
                    ) : normalizedDebouncedQuery ? (
                        <div className="text-center text-gray-500 py-10 px-4">
                            {isSearchDataLoading || isSearchingArchive ? (
                                <p>Mencari "{normalizedDebouncedQuery}" di seluruh modul & riwayat...</p>
                            ) : (
                                <div className="space-y-2">
                                    <p>Tidak ada hasil cepat untuk "{normalizedDebouncedQuery}" pada data 30 hari terakhir.</p>
                                    {!isDemoMode && onSearchGlobalArchive && normalizedDebouncedQuery.length >= 2 && (
                                        <button
                                            type="button"
                                            onMouseDown={(e) => {
                                                e.preventDefault();
                                                void handleTriggerArchiveSearch();
                                            }}
                                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-pink-600 text-white text-xs font-semibold hover:bg-pink-700"
                                        >
                                            Cari "{normalizedDebouncedQuery}" di seluruh riwayat database
                                        </button>
                                    )}
                                </div>
                            )}
                        </div>
                    ) : (
                         <div className="text-center text-gray-400 py-10">
                            <p>Cari berdasarkan No. Nota (mis. INV-1234), pelanggan, produk, karyawan, stok, atau navigasi halaman.</p>
                        </div>
                    )}
                </div>
                 <div className="p-2 border-t text-xs text-gray-500 flex justify-end space-x-4">
                    <span><kbd className="font-sans border rounded px-1.5 py-0.5 shadow-sm">↑↓</kbd> Navigasi</span>
                    <span><kbd className="font-sans border rounded px-1.5 py-0.5 shadow-sm">Enter</kbd> Pilih</span>
                    <span><kbd className="font-sans border rounded px-1.5 py-0.5 shadow-sm">Esc</kbd> Tutup</span>
                </div>
            </div>
        </div>
    );
};

export default CommandPalette;