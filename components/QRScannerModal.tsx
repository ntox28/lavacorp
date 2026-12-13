import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    type InventoryItem,
    type KanbanData,
    type MenuKey,
    type ProductData,
    type ProductionStatus,
    type ReceivableItem,
    type SavedOrder,
} from '../types';
import { useWakeLock } from '../src/hooks/useWakeLock';
import { type HistorySearchSummary } from '../src/utils/supabaseRangeQuery';
import {
    BoltIcon,
    CameraIcon,
    CheckCircleIcon,
    CubeIcon,
    DocumentTextIcon,
    ExclamationTriangleIcon,
    MagnifyingGlassIcon,
    PhotoIcon,
    QrCodeIcon,
    XMarkIcon,
} from './Icons';

interface BarcodeDetectorResultLike {
    rawValue?: string;
}

interface BarcodeDetectorLike {
    detect: (source: ImageBitmapSource) => Promise<BarcodeDetectorResultLike[]>;
}

interface BarcodeDetectorConstructorLike {
    new (options?: { formats?: string[] }): BarcodeDetectorLike;
    getSupportedFormats?: () => Promise<string[]>;
}

interface TorchMediaTrackCapabilities extends MediaTrackCapabilities {
    torch?: boolean;
}

interface TorchConstraintSet extends MediaTrackConstraintSet {
    torch?: boolean;
}

interface Html5QrcodeInstanceLike {
    stop: () => Promise<void>;
    clear: () => void;
    getRunningTrackCapabilities?: () => MediaTrackCapabilities;
    applyVideoConstraints?: (constraints: MediaTrackConstraints) => Promise<void>;
}

const WANTED_BARCODE_FORMATS = ['qr_code', 'code_128', 'code_39', 'ean_13', 'ean_8', 'upc_a', 'upc_e'];
const DETECT_INTERVAL_MS = 220;

async function createNativeBarcodeDetector(): Promise<BarcodeDetectorLike | null> {
    if (typeof window === 'undefined') return null;
    const BarcodeDetectorCtor = (
        window as unknown as { BarcodeDetector?: BarcodeDetectorConstructorLike }
    ).BarcodeDetector;
    if (typeof BarcodeDetectorCtor !== 'function') return null;

    let formats = WANTED_BARCODE_FORMATS;
    if (typeof BarcodeDetectorCtor.getSupportedFormats === 'function') {
        try {
            const supported = await BarcodeDetectorCtor.getSupportedFormats();
            const filtered = WANTED_BARCODE_FORMATS.filter((f) => supported.includes(f));
            if (filtered.length > 0) formats = filtered;
        } catch {
            // Fall back to default wanted formats
        }
    }
    return new BarcodeDetectorCtor({ formats });
}

async function decodeImageWithNativeDetector(file: File): Promise<string | null> {
    const detector = await createNativeBarcodeDetector();
    if (!detector) return null;

    if (typeof createImageBitmap === 'function') {
        let bitmap: ImageBitmap | null = null;
        try {
            bitmap = await createImageBitmap(file);
            const results = await detector.detect(bitmap);
            const firstValue = results.find((r) => r.rawValue && r.rawValue.trim())?.rawValue;
            if (firstValue) return firstValue.trim();
        } catch {
            // Fall through to HTMLImageElement fallback
        } finally {
            try {
                bitmap?.close();
            } catch {
                // Ignore
            }
        }
    }

    const objectUrl = URL.createObjectURL(file);
    try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
            const el = new Image();
            el.onload = () => resolve(el);
            el.onerror = () => reject(new Error('Gagal memuat gambar.'));
            el.src = objectUrl;
        });
        const results = await detector.detect(img);
        const firstValue = results.find((r) => r.rawValue && r.rawValue.trim())?.rawValue;
        return firstValue ? firstValue.trim() : null;
    } catch {
        return null;
    } finally {
        URL.revokeObjectURL(objectUrl);
    }
}

async function decodeImageWithHtml5Qrcode(file: File): Promise<string | null> {
    if (typeof document === 'undefined') return null;
    const tempId = `nala-qr-file-${Math.random().toString(36).slice(2, 9)}`;
    const tempDiv = document.createElement('div');
    tempDiv.id = tempId;
    tempDiv.setAttribute('aria-hidden', 'true');
    tempDiv.style.position = 'fixed';
    tempDiv.style.left = '-10000px';
    tempDiv.style.top = '0';
    tempDiv.style.width = '1px';
    tempDiv.style.height = '1px';
    tempDiv.style.overflow = 'hidden';
    document.body.appendChild(tempDiv);

    let scanner: { scanFile: (imageFile: File, showImage?: boolean) => Promise<string>; clear: () => void } | null = null;
    try {
        const { Html5Qrcode } = await import('html5-qrcode');
        scanner = new Html5Qrcode(tempId, { verbose: false });
        const decoded = await scanner.scanFile(file, false);
        return decoded && decoded.trim() ? decoded.trim() : null;
    } catch {
        return null;
    } finally {
        try {
            scanner?.clear();
        } catch {
            // Ignore cleanup errors
        }
        if (tempDiv.parentNode) {
            tempDiv.parentNode.removeChild(tempDiv);
        }
    }
}

export interface QRScannerModalProps {
    isOpen: boolean;
    onClose: () => void;
    mode?: 'global' | 'receivables';
    isDemoMode?: boolean;
    activeBranchName?: string | null;
    allOrders: SavedOrder[];
    unprocessedOrders: SavedOrder[];
    receivables: ReceivableItem[];
    kanbanData: KanbanData;
    inventory: InventoryItem[];
    products: ProductData[];
    canViewBillingInfo: boolean;
    allowedMenus: string[];
    onSelectOrderInReceivables: (orderId: string) => void;
    onSelectOrderInProduction?: (orderId: string, targetTab?: ProductionStatus) => void;
    onSearchArchiveOrder?: (query: string) => Promise<HistorySearchSummary>;
    onNavigateMenu: (menu: MenuKey) => void;
}

type ScanMatch =
    | {
          kind: 'order';
          order: SavedOrder | null;
          receivable: ReceivableItem | null;
          orderId: string;
          customer: string;
          orderDate: string;
          productionLabel: string;
          isUnprocessed: boolean;
          rawCode: string;
      }
    | {
          kind: 'inventory';
          item: InventoryItem;
          rawCode: string;
      }
    | {
          kind: 'not_found';
          rawCode: string;
      };

const formatCurrency = (val: number) =>
    new Intl.NumberFormat('id-ID', {
        style: 'currency',
        currency: 'IDR',
        minimumFractionDigits: 0,
        maximumFractionDigits: 0,
    }).format(Math.round(val || 0));

function normalizeScannedCode(raw: string): string {
    const trimmed = (raw || '').trim();
    if (!trimmed) return '';

    // Support URL-encoded QR payloads such as https://app.nalamedia.com/cek-order?toko=...&inv=INV-33332 or #INV-33332
    try {
        if (/^https?:\/\//i.test(trimmed)) {
            const url = new URL(trimmed);
            const entries = Array.from(url.searchParams.entries());
            for (const key of ['inv', 'nota', 'order', 'id', 'sku']) {
                const matched = entries.find(([k, v]) => k.toLowerCase() === key && v.trim());
                if (matched) return matched[1].trim();
            }
            const lastSeg = url.pathname.split('/').filter(Boolean).pop();
            if (lastSeg) return decodeURIComponent(lastSeg).trim();
        }
    } catch {
        // Fallback to raw trimmed string
    }

    return trimmed.replace(/^#/, '').trim();
}

const QRScannerModal: React.FC<QRScannerModalProps> = ({
    isOpen,
    onClose,
    mode = 'global',
    isDemoMode = false,
    activeBranchName,
    allOrders,
    unprocessedOrders,
    receivables,
    kanbanData,
    inventory,
    products,
    canViewBillingInfo,
    allowedMenus,
    onSelectOrderInReceivables,
    onSelectOrderInProduction,
    onSearchArchiveOrder,
    onNavigateMenu,
}) => {
    // Auto-keep screen awake while scanner modal is open
    const wakeLock = useWakeLock({ autoAcquire: isOpen });

    const videoRef = useRef<HTMLVideoElement | null>(null);
    const streamRef = useRef<MediaStream | null>(null);
    const detectTimerRef = useRef<number | null>(null);
    const isDetectingFrameRef = useRef<boolean>(false);
    const html5QrRef = useRef<Html5QrcodeInstanceLike | null>(null);
    const html5ContainerId = useMemo(() => `nala-qr-reader-${Math.random().toString(36).slice(2, 8)}`, []);
    const isProcessingRef = useRef(false);
    const isDecodingImageRef = useRef(false);
    const galleryInputRef = useRef<HTMLInputElement | null>(null);
    const handleCodeDetectedRef = useRef<(rawCode: string) => void>(() => undefined);

    const [cameraStatus, setCameraStatus] = useState<'idle' | 'starting' | 'active' | 'fallback' | 'error'>('idle');
    const [engineLabel, setEngineLabel] = useState<string>('');
    const [cameraError, setCameraError] = useState<string | null>(null);
    const [manualInput, setManualInput] = useState<string>('');
    const [matchResult, setMatchResult] = useState<ScanMatch | null>(null);
    const [scanNonce, setScanNonce] = useState<number>(0);
    const [isSearchingArchive, setIsSearchingArchive] = useState<boolean>(false);
    const [pendingArchiveCode, setPendingArchiveCode] = useState<string | null>(null);
    const archiveSearchedCodeRef = useRef<string | null>(null);
    const [torchSupported, setTorchSupported] = useState<boolean>(false);
    const [torchEnabled, setTorchEnabled] = useState<boolean>(false);
    const [isTogglingTorch, setIsTogglingTorch] = useState<boolean>(false);
    const [isDecodingImage, setIsDecodingImage] = useState<boolean>(false);
    const [galleryError, setGalleryError] = useState<string | null>(null);

    const hasReceivablesMenu = allowedMenus.includes('receivables');
    const hasProductionMenu = allowedMenus.includes('production');
    const hasSalesMenu = allowedMenus.includes('sales');
    const hasInventoryMenu = allowedMenus.includes('inventory');

    const productNameById = useMemo(() => {
        const map = new Map<number, string>();
        products.forEach((p) => map.set(p.id, p.name));
        return map;
    }, [products]);

    const resolveProductionLabel = useCallback(
        (orderId: string, receivable: ReceivableItem | null, isUnprocessed: boolean): string => {
            if (isUnprocessed) return 'Belum Diproses (Order Masuk)';
            const upper = orderId.toUpperCase();
            if (kanbanData.queue.some((c) => c.id.toUpperCase() === upper)) return 'Dalam Antrian';
            if (kanbanData.printing.some((c) => c.id.toUpperCase() === upper)) return 'Proses Cetak';
            if (kanbanData.warehouse.some((c) => c.id.toUpperCase() === upper)) return 'Siap Ambil';
            if (kanbanData.delivered.some((c) => c.id.toUpperCase() === upper)) return 'Telah Dikirim';
            if (receivable?.productionStatus) return receivable.productionStatus;
            return 'Tercatat di Sistem';
        },
        [kanbanData]
    );

    const resolveProductionTab = useCallback(
        (orderId: string, receivable: ReceivableItem | null, isUnprocessed: boolean): ProductionStatus => {
            if (isUnprocessed) return 'queue';
            const upper = orderId.toUpperCase();
            if (kanbanData.printing.some((c) => c.id.toUpperCase() === upper)) return 'printing';
            if (kanbanData.warehouse.some((c) => c.id.toUpperCase() === upper)) return 'warehouse';
            if (kanbanData.delivered.some((c) => c.id.toUpperCase() === upper)) return 'delivered';
            if (kanbanData.queue.some((c) => c.id.toUpperCase() === upper)) return 'queue';
            switch (receivable?.productionStatus) {
                case 'Proses Cetak':
                    return 'printing';
                case 'Siap Ambil':
                    return 'warehouse';
                case 'Telah Dikirim':
                    return 'delivered';
                case 'Dalam Antrian':
                default:
                    return 'queue';
            }
        },
        [kanbanData]
    );

    const getActiveVideoTrack = useCallback((): MediaStreamTrack | null => {
        if (streamRef.current) {
            const track = streamRef.current.getVideoTracks()[0];
            if (track && track.readyState === 'live') return track;
        }
        if (typeof document !== 'undefined') {
            const fallbackVideo = document.querySelector<HTMLVideoElement>(`#${html5ContainerId} video`);
            const srcObj = fallbackVideo?.srcObject;
            if (srcObj && 'getVideoTracks' in srcObj) {
                const track = (srcObj as MediaStream).getVideoTracks()[0];
                if (track && track.readyState === 'live') return track;
            }
        }
        return null;
    }, [html5ContainerId]);

    const stopCamera = useCallback(async () => {
        if (detectTimerRef.current !== null) {
            window.clearTimeout(detectTimerRef.current);
            detectTimerRef.current = null;
        }
        isDetectingFrameRef.current = false;
        setTorchSupported(false);
        setTorchEnabled(false);

        if (streamRef.current) {
            const tracks = streamRef.current.getTracks();
            for (const track of tracks) {
                try {
                    if (track.kind === 'video' && typeof track.applyConstraints === 'function') {
                        const caps =
                            typeof track.getCapabilities === 'function'
                                ? (track.getCapabilities() as TorchMediaTrackCapabilities)
                                : null;
                        if (caps?.torch) {
                            await track.applyConstraints({
                                advanced: [{ torch: false } as TorchConstraintSet],
                            });
                        }
                    }
                } catch {
                    // Ignore torch disable errors during teardown
                }
                try {
                    track.stop();
                } catch {
                    // Ignore
                }
            }
            streamRef.current = null;
        }
        if (videoRef.current) {
            try {
                videoRef.current.pause();
            } catch {
                // Ignore
            }
            videoRef.current.srcObject = null;
        }
        if (html5QrRef.current) {
            const instance = html5QrRef.current;
            html5QrRef.current = null;
            try {
                await instance.stop();
            } catch {
                // Ignore if already stopped
            }
            try {
                instance.clear();
            } catch {
                // Ignore
            }
        }
    }, []);

    const lookupCode = useCallback(
        (rawInput: string, allowArchiveFallback = true) => {
            const code = normalizeScannedCode(rawInput);
            if (!code) return;
            const upper = code.toUpperCase();

            // 1. Search processed orders & receivables in active branch
            const matchedOrder =
                allOrders.find((o) => o.id.toUpperCase() === upper) ||
                allOrders.find((o) => o.id.toUpperCase().includes(upper)) ||
                null;
            const matchedUnprocessed =
                unprocessedOrders.find((o) => o.id.toUpperCase() === upper) ||
                unprocessedOrders.find((o) => o.id.toUpperCase().includes(upper)) ||
                null;
            const matchedReceivable =
                receivables.find((r) => r.id.toUpperCase() === upper) ||
                (matchedOrder ? receivables.find((r) => r.id.toUpperCase() === matchedOrder.id.toUpperCase()) : null) ||
                null;

            if (matchedOrder || matchedUnprocessed || matchedReceivable) {
                const orderObj = matchedOrder || matchedUnprocessed;
                const isUnprocessed = Boolean(matchedUnprocessed && !matchedOrder && !matchedReceivable);
                const resolvedId = orderObj?.id || matchedReceivable?.id || code;
                const resolvedCustomer = orderObj?.customer || matchedReceivable?.customer || 'Pelanggan';
                const resolvedDate = orderObj?.orderDate || matchedReceivable?.due || '-';

                setPendingArchiveCode(null);
                setMatchResult({
                    kind: 'order',
                    order: orderObj,
                    receivable: matchedReceivable,
                    orderId: resolvedId,
                    customer: resolvedCustomer,
                    orderDate: resolvedDate,
                    productionLabel: resolveProductionLabel(resolvedId, matchedReceivable, isUnprocessed),
                    isUnprocessed,
                    rawCode: code,
                });
                return;
            }

            // 2. Search inventory SKU (only when user has access to inventory)
            if (hasInventoryMenu) {
                const matchedInventory =
                    inventory.find((item) => item.sku && item.sku.toUpperCase() === upper) ||
                    inventory.find((item) => item.sku && item.sku.toUpperCase().includes(upper)) ||
                    null;

                if (matchedInventory) {
                    setPendingArchiveCode(null);
                    setMatchResult({
                        kind: 'inventory',
                        item: matchedInventory,
                        rawCode: code,
                    });
                    return;
                }
            }

            // 3. Fallback: search older orders (>30 hari) in Supabase archive when not in demo mode
            if (
                allowArchiveFallback &&
                !isDemoMode &&
                onSearchArchiveOrder &&
                archiveSearchedCodeRef.current !== upper
            ) {
                archiveSearchedCodeRef.current = upper;
                setIsSearchingArchive(true);
                setPendingArchiveCode(code);
                setMatchResult({
                    kind: 'not_found',
                    rawCode: code,
                });
                void onSearchArchiveOrder(code)
                    .catch(() => undefined)
                    .finally(() => {
                        setIsSearchingArchive(false);
                    });
                return;
            }

            setPendingArchiveCode(null);
            setMatchResult({
                kind: 'not_found',
                rawCode: code,
            });
        },
        [
            allOrders,
            unprocessedOrders,
            receivables,
            inventory,
            hasInventoryMenu,
            resolveProductionLabel,
            isDemoMode,
            onSearchArchiveOrder,
        ]
    );

    // Re-evaluate lookup once archive search finishes merging data into allOrders/receivables
    useEffect(() => {
        if (!isOpen || !pendingArchiveCode || isSearchingArchive) return;
        lookupCode(pendingArchiveCode, false);
    }, [isOpen, pendingArchiveCode, isSearchingArchive, allOrders, receivables, lookupCode]);

    const handleCodeDetected = useCallback(
        (rawCode: string) => {
            if (isProcessingRef.current) return;
            const normalized = normalizeScannedCode(rawCode);
            if (!normalized) return;
            isProcessingRef.current = true;
            setGalleryError(null);
            try {
                if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
                    navigator.vibrate(45);
                }
            } catch {
                // Ignore vibration restrictions
            }
            void stopCamera();
            setCameraStatus('idle');
            if (mode === 'receivables') {
                onSelectOrderInReceivables(normalized);
                onClose();
                return;
            }
            archiveSearchedCodeRef.current = null;
            setManualInput(normalized);
            lookupCode(normalized, true);
        },
        [lookupCode, stopCamera, mode, onSelectOrderInReceivables, onClose]
    );

    useEffect(() => {
        handleCodeDetectedRef.current = handleCodeDetected;
    }, [handleCodeDetected]);

    const handleToggleTorch = useCallback(async () => {
        if (!torchSupported || isTogglingTorch) return;
        const nextTorch = !torchEnabled;
        setIsTogglingTorch(true);
        try {
            const track = getActiveVideoTrack();
            if (track && typeof track.applyConstraints === 'function') {
                await track.applyConstraints({
                    advanced: [{ torch: nextTorch } as TorchConstraintSet],
                });
                setTorchEnabled(nextTorch);
                return;
            }
            if (html5QrRef.current && typeof html5QrRef.current.applyVideoConstraints === 'function') {
                await html5QrRef.current.applyVideoConstraints({
                    advanced: [{ torch: nextTorch } as TorchConstraintSet],
                });
                setTorchEnabled(nextTorch);
                return;
            }
            setTorchSupported(false);
            setTorchEnabled(false);
        } catch {
            setTorchEnabled(false);
        } finally {
            setIsTogglingTorch(false);
        }
    }, [torchSupported, isTogglingTorch, torchEnabled, getActiveVideoTrack]);

    const handleGalleryFileChange = useCallback(
        async (e: React.ChangeEvent<HTMLInputElement>) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;

            if (file.type && !file.type.startsWith('image/')) {
                setGalleryError('Pilih file gambar (JPG, PNG, atau screenshot) yang berisi QR/barcode.');
                return;
            }

            setGalleryError(null);
            isDecodingImageRef.current = true;
            setIsDecodingImage(true);
            try {
                let decoded = await decodeImageWithNativeDetector(file);
                if (!decoded) {
                    decoded = await decodeImageWithHtml5Qrcode(file);
                }
                if (decoded) {
                    handleCodeDetectedRef.current(decoded);
                } else {
                    setGalleryError(
                        'QR atau barcode tidak terdeteksi pada gambar. Pastikan kode terlihat jelas dan tidak terpotong.'
                    );
                    if (!streamRef.current && !html5QrRef.current && isOpen && !matchResult) {
                        setScanNonce((n) => n + 1);
                    }
                }
            } catch {
                setGalleryError('Gagal memindai gambar dari galeri. Silakan coba gambar lain atau ketik nomor nota.');
            } finally {
                isDecodingImageRef.current = false;
                setIsDecodingImage(false);
            }
        },
        [isOpen, matchResult]
    );

    // Start camera scanner whenever modal is open and no matchResult is displayed
    useEffect(() => {
        if (!isOpen) {
            isProcessingRef.current = false;
            isDecodingImageRef.current = false;
            archiveSearchedCodeRef.current = null;
            setMatchResult(null);
            setManualInput('');
            setCameraError(null);
            setGalleryError(null);
            setCameraStatus('idle');
            setIsSearchingArchive(false);
            setPendingArchiveCode(null);
            setIsDecodingImage(false);
            void stopCamera();
            return;
        }
        if (matchResult) {
            return;
        }
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
            return;
        }

        let cancelled = false;
        isProcessingRef.current = false;

        const startScanner = async () => {
            setCameraError(null);
            setCameraStatus('starting');
            setTorchSupported(false);
            setTorchEnabled(false);

            if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
                setCameraStatus('error');
                setCameraError('Kamera tidak tersedia di perangkat/browser ini. Gunakan galeri atau input kode di bawah.');
                return;
            }

            // Engine 1: Native BarcodeDetector API (fast, zero bundle overhead)
            const nativeDetector = await createNativeBarcodeDetector();

            if (nativeDetector && !cancelled) {
                try {
                    const stream = await navigator.mediaDevices.getUserMedia({
                        video: {
                            facingMode: { ideal: 'environment' },
                            width: { ideal: 960, max: 1280 },
                            height: { ideal: 720, max: 720 },
                        },
                        audio: false,
                    });

                    if (cancelled) {
                        stream.getTracks().forEach((t) => t.stop());
                        return;
                    }

                    streamRef.current = stream;
                    const videoTrack = stream.getVideoTracks()[0];
                    if (videoTrack && typeof videoTrack.getCapabilities === 'function') {
                        try {
                            const caps = videoTrack.getCapabilities() as TorchMediaTrackCapabilities;
                            setTorchSupported(Boolean(caps?.torch));
                        } catch {
                            setTorchSupported(false);
                        }
                    }

                    const videoEl = videoRef.current;
                    if (videoEl) {
                        videoEl.srcObject = stream;
                        videoEl.setAttribute('playsinline', 'true');
                        await videoEl.play();
                    }

                    if (cancelled) {
                        void stopCamera();
                        return;
                    }

                    setEngineLabel('BarcodeDetector');
                    setCameraStatus('active');

                    // Sequential timer-based detection loop with lock to prevent overlapping detect() calls on mobile
                    const scheduleNextDetect = (delayMs: number) => {
                        if (cancelled || isProcessingRef.current) return;
                        detectTimerRef.current = window.setTimeout(() => {
                            detectTimerRef.current = null;
                            void runDetectStep();
                        }, delayMs);
                    };

                    const runDetectStep = async () => {
                        if (cancelled || isProcessingRef.current) return;
                        if (
                            typeof document !== 'undefined' &&
                            document.visibilityState !== 'visible'
                        ) {
                            scheduleNextDetect(400);
                            return;
                        }
                        const el = videoRef.current;
                        if (el && el.readyState >= 2 && !el.paused && !isDetectingFrameRef.current) {
                            isDetectingFrameRef.current = true;
                            try {
                                const results = await nativeDetector.detect(el);
                                if (cancelled || isProcessingRef.current) return;
                                const firstValue = results.find((r) => r.rawValue && r.rawValue.trim())?.rawValue;
                                if (firstValue) {
                                    handleCodeDetectedRef.current(firstValue);
                                    return;
                                }
                            } catch {
                                // Ignore single-frame detection errors
                            } finally {
                                isDetectingFrameRef.current = false;
                            }
                        }
                        scheduleNextDetect(DETECT_INTERVAL_MS);
                    };

                    scheduleNextDetect(150);
                    return;
                } catch (nativeErr) {
                    // If user denied camera permission, do not retry fallback
                    if (
                        nativeErr instanceof DOMException &&
                        (nativeErr.name === 'NotAllowedError' || nativeErr.name === 'PermissionDeniedError')
                    ) {
                        if (!cancelled) {
                            setCameraStatus('error');
                            setCameraError(
                                'Izin kamera ditolak. Aktifkan izin kamera pada browser, pilih foto dari galeri, atau ketik kode nota/SKU secara manual.'
                            );
                        }
                        return;
                    }
                    // Otherwise fall through to html5-qrcode dynamic fallback
                }
            }

            if (cancelled) return;

            // Engine 2: Dynamic import html5-qrcode fallback (iOS Safari / Firefox / Desktop)
            try {
                if (!cancelled) {
                    setEngineLabel('html5-qrcode');
                    setCameraStatus('fallback');
                }
                // Wait one paint so the fallback container div mounts in the DOM
                await new Promise((res) => setTimeout(res, 60));
                if (cancelled) return;

                const { Html5Qrcode } = await import('html5-qrcode');
                if (cancelled) return;

                const containerEl = document.getElementById(html5ContainerId);
                if (!containerEl) {
                    throw new Error('Area kamera tidak ditemukan.');
                }

                const qrInstance = new Html5Qrcode(html5ContainerId, { verbose: false }) as unknown as Html5QrcodeInstanceLike & {
                    start: (
                        cameraIdOrConfig: MediaTrackConstraints,
                        configuration: { fps: number; qrbox: { width: number; height: number }; aspectRatio: number },
                        qrCodeSuccessCallback: (decodedText: string) => void,
                        qrCodeErrorCallback: () => void
                    ) => Promise<null>;
                };
                html5QrRef.current = qrInstance;

                await qrInstance.start(
                    { facingMode: 'environment' },
                    {
                        fps: 6,
                        qrbox: { width: 220, height: 220 },
                        aspectRatio: 1.333,
                    },
                    (decodedText) => {
                        handleCodeDetectedRef.current(decodedText);
                    },
                    () => {
                        // Frame without barcode — ignore
                    }
                );

                if (cancelled) {
                    void stopCamera();
                    return;
                }

                // Check torch support defensively on html5-qrcode running track
                try {
                    const caps = (
                        typeof qrInstance.getRunningTrackCapabilities === 'function'
                            ? qrInstance.getRunningTrackCapabilities()
                            : getActiveVideoTrack()?.getCapabilities?.()
                    ) as TorchMediaTrackCapabilities | undefined;
                    setTorchSupported(Boolean(caps?.torch));
                } catch {
                    setTorchSupported(false);
                }
            } catch (fallbackErr) {
                if (!cancelled) {
                    const msg =
                        fallbackErr instanceof Error && /permission|notallowed/i.test(fallbackErr.message)
                            ? 'Izin kamera ditolak. Aktifkan izin kamera, pilih foto dari galeri, atau masukkan kode nota/SKU secara manual.'
                            : 'Kamera belum dapat diakses pada perangkat ini. Gunakan tombol Ambil dari Galeri atau ketik kode nota/SKU di bawah.';
                    setCameraStatus('error');
                    setCameraError(msg);
                }
            }
        };

        void startScanner();

        return () => {
            cancelled = true;
            void stopCamera();
        };
    }, [isOpen, matchResult, scanNonce, html5ContainerId, stopCamera, getActiveVideoTrack]);

    // Pause and release camera tracks cleanly when app/tab goes to background or closes
    useEffect(() => {
        if (!isOpen || typeof document === 'undefined' || typeof window === 'undefined') return;

        const handleVisibilityChange = () => {
            if (document.visibilityState === 'hidden') {
                void stopCamera();
            } else if (
                document.visibilityState === 'visible' &&
                !matchResult &&
                !isProcessingRef.current &&
                !isDecodingImageRef.current
            ) {
                setScanNonce((n) => n + 1);
            }
        };

        const handlePageHide = () => {
            void stopCamera();
        };

        document.addEventListener('visibilitychange', handleVisibilityChange);
        window.addEventListener('pagehide', handlePageHide);
        return () => {
            document.removeEventListener('visibilitychange', handleVisibilityChange);
            window.removeEventListener('pagehide', handlePageHide);
        };
    }, [isOpen, matchResult, stopCamera]);

    // Close on Escape
    useEffect(() => {
        if (!isOpen) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                onClose();
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [isOpen, onClose]);

    if (!isOpen) return null;

    const handleManualSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        const normalized = normalizeScannedCode(manualInput);
        if (!normalized) return;
        void stopCamera();
        setCameraStatus('idle');
        if (mode === 'receivables') {
            onSelectOrderInReceivables(normalized);
            onClose();
            return;
        }
        archiveSearchedCodeRef.current = null;
        lookupCode(normalized, true);
    };

    const handleRescan = () => {
        archiveSearchedCodeRef.current = null;
        setIsSearchingArchive(false);
        setPendingArchiveCode(null);
        setGalleryError(null);
        setMatchResult(null);
        setManualInput('');
        setScanNonce((n) => n + 1);
    };

    // Billing calculations (strictly rendered only when canViewBillingInfo is true)
    const billingSummary = (() => {
        if (!canViewBillingInfo || !matchResult || matchResult.kind !== 'order') return null;
        const rec = matchResult.receivable;
        const ord = matchResult.order;
        const grossTotal = rec ? rec.amount : ord?.totalPrice || 0;
        const discount = rec?.discount || 0;
        const netTotal = Math.max(0, grossTotal - discount);
        const totalPaid = (rec?.payments || []).reduce((sum, p) => sum + (p.amount || 0), 0);
        const remaining = Math.max(0, netTotal - totalPaid);
        const statusLabel = rec
            ? rec.paymentStatus
            : matchResult.isUnprocessed
            ? 'Belum Diproses'
            : 'Belum Lunas';
        return { netTotal, totalPaid, remaining, statusLabel };
    })();

    const isCameraRunning = cameraStatus === 'active' || cameraStatus === 'fallback';

    return (
        <div
            className="fixed inset-0 z-[80] bg-black/75 flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={onClose}
            role="dialog"
            aria-modal="true"
            aria-label="Scan QR & Barcode Nota atau SKU"
        >
            <div
                className="bg-white w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden max-h-[92dvh] flex flex-col"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Header */}
                <div className="flex items-center justify-between px-4 py-3.5 border-b bg-slate-50">
                    <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-9 h-9 rounded-xl bg-pink-100 text-pink-600 flex items-center justify-center flex-shrink-0">
                            <QrCodeIcon className="h-5 w-5" />
                        </div>
                        <div className="min-w-0">
                            <h3 className="text-sm font-bold text-slate-900 truncate">
                                {mode === 'receivables' ? 'Scan QR Pencarian Pembayaran' : 'Scan QR / Barcode'}
                            </h3>
                            <p className="text-[11px] text-slate-500 truncate">
                                {mode === 'receivables'
                                    ? 'Hasil pindai langsung mengisi pencarian Pembayaran (termasuk arsip >30 hari)'
                                    : activeBranchName
                                        ? `Cabang: ${activeBranchName}`
                                        : 'Nota, SPK, atau SKU Inventori'}
                                {wakeLock.isActive ? ' · Layar terjaga' : ''}
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-200"
                        aria-label="Tutup pemindai"
                    >
                        <XMarkIcon className="h-5 w-5" />
                    </button>
                </div>

                {/* Body */}
                <div className="flex-1 overflow-y-auto p-4 space-y-3.5">
                    {!matchResult ? (
                        <>
                            {/* Camera Viewport */}
                            <div className="relative rounded-xl overflow-hidden bg-slate-950 border border-slate-800 aspect-[4/3] flex items-center justify-center">
                                {cameraStatus === 'fallback' ? (
                                    <div id={html5ContainerId} className="w-full h-full" />
                                ) : (
                                    <video
                                        ref={videoRef}
                                        muted
                                        playsInline
                                        autoPlay
                                        className={`w-full h-full object-cover ${cameraStatus === 'active' ? 'block' : 'hidden'}`}
                                    />
                                )}

                                {/* Lightweight GPU-friendly scanning guide frame (no 9999px shadow spread) */}
                                {cameraStatus === 'active' && (
                                    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                                        <div className="w-52 h-52 rounded-2xl border border-pink-400/75 relative">
                                            <span className="absolute -top-0.5 -left-0.5 w-6 h-6 border-t-4 border-l-4 border-pink-500 rounded-tl-xl" />
                                            <span className="absolute -top-0.5 -right-0.5 w-6 h-6 border-t-4 border-r-4 border-pink-500 rounded-tr-xl" />
                                            <span className="absolute -bottom-0.5 -left-0.5 w-6 h-6 border-b-4 border-l-4 border-pink-500 rounded-bl-xl" />
                                            <span className="absolute -bottom-0.5 -right-0.5 w-6 h-6 border-b-4 border-r-4 border-pink-500 rounded-br-xl" />
                                        </div>
                                        <span className="mt-3 px-2.5 py-1 rounded-full bg-black/70 text-white text-[11px] font-medium">
                                            Arahkan kamera ke QR SPK / Struk / Barcode SKU
                                        </span>
                                    </div>
                                )}

                                {cameraStatus === 'starting' && (
                                    <div className="text-center px-4 text-slate-200 space-y-2">
                                        <CameraIcon className="h-8 w-8 mx-auto text-pink-400 animate-pulse" />
                                        <p className="text-xs font-medium">Menyiapkan kamera pemindai...</p>
                                    </div>
                                )}

                                {cameraStatus === 'error' && (
                                    <div className="text-center px-5 py-6 text-slate-200 space-y-2.5">
                                        <ExclamationTriangleIcon className="h-8 w-8 mx-auto text-amber-400" />
                                        <p className="text-xs leading-relaxed text-slate-200">{cameraError}</p>
                                        <button
                                            type="button"
                                            onClick={() => setScanNonce((n) => n + 1)}
                                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-pink-600 text-white text-xs font-semibold hover:bg-pink-700"
                                        >
                                            Coba Aktifkan Kamera Lagi
                                        </button>
                                    </div>
                                )}

                                {engineLabel && isCameraRunning && (
                                    <span className="absolute top-2.5 right-2.5 px-2 py-0.5 rounded bg-black/60 text-[10px] font-medium text-slate-200">
                                        {engineLabel}
                                    </span>
                                )}
                            </div>

                            {/* Compact Camera Helper Controls: Flash (defensive) & Gallery / Screenshot Decode */}
                            <div className="space-y-2">
                                <input
                                    ref={galleryInputRef}
                                    type="file"
                                    accept="image/*"
                                    onChange={(e) => void handleGalleryFileChange(e)}
                                    className="hidden"
                                />
                                <div className="grid grid-cols-2 gap-2">
                                    <button
                                        type="button"
                                        onClick={() => void handleToggleTorch()}
                                        disabled={!isCameraRunning || !torchSupported || isTogglingTorch}
                                        className={`min-h-[40px] px-3 py-2 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                                            !isCameraRunning || !torchSupported
                                                ? 'border-slate-200 bg-slate-50 text-slate-400 cursor-not-allowed'
                                                : torchEnabled
                                                ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
                                                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                                        }`}
                                        title={
                                            !isCameraRunning
                                                ? 'Flash tersedia saat kamera aktif'
                                                : !torchSupported
                                                ? 'Perangkat atau browser ini tidak mendukung lampu kilat (flash)'
                                                : torchEnabled
                                                ? 'Matikan lampu kilat'
                                                : 'Nyalakan lampu kilat'
                                        }
                                    >
                                        <BoltIcon className="h-4 w-4 flex-shrink-0" />
                                        <span className="truncate">
                                            {!isCameraRunning || !torchSupported
                                                ? 'Flash Tidak Tersedia'
                                                : torchEnabled
                                                ? 'Flash Aktif'
                                                : 'Nyalakan Flash'}
                                        </span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setGalleryError(null);
                                            galleryInputRef.current?.click();
                                        }}
                                        disabled={isDecodingImage}
                                        className="min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-60 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                                        title="Pindai QR atau barcode dari foto struk atau tangkapan layar secara lokal di perangkat"
                                    >
                                        <PhotoIcon className="h-4 w-4 flex-shrink-0 text-pink-600" />
                                        <span className="truncate">
                                            {isDecodingImage ? 'Memindai Foto...' : 'Ambil dari Galeri'}
                                        </span>
                                    </button>
                                </div>
                                {galleryError && (
                                    <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800 flex items-start gap-2">
                                        <ExclamationTriangleIcon className="h-4 w-4 flex-shrink-0 mt-0.5 text-amber-600" />
                                        <span>{galleryError}</span>
                                    </div>
                                )}
                            </div>

                            {/* Manual Lookup Form */}
                            <form onSubmit={handleManualSubmit} className="space-y-2">
                                <label className="block text-xs font-semibold text-slate-700">
                                    Atau ketik / tempel Nomor Nota atau SKU
                                </label>
                                <div className="flex gap-2">
                                    <div className="relative flex-1">
                                        <input
                                            type="text"
                                            value={manualInput}
                                            onChange={(e) => setManualInput(e.target.value)}
                                            placeholder="Contoh: NM-2026... atau SKU-01"
                                            className="w-full pl-3 pr-3 py-2.5 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-pink-500"
                                        />
                                    </div>
                                    <button
                                        type="submit"
                                        disabled={!manualInput.trim()}
                                        className="px-4 py-2.5 rounded-xl bg-pink-600 text-white text-xs font-bold hover:bg-pink-700 disabled:bg-slate-300 flex items-center gap-1.5 flex-shrink-0"
                                    >
                                        <MagnifyingGlassIcon className="h-4 w-4" />
                                        Cari
                                    </button>
                                </div>
                            </form>
                        </>
                    ) : matchResult.kind === 'order' ? (
                        /* Quick Detail Card: Order / SPK */
                        <div className="space-y-3.5">
                            <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                    <div className="flex items-center gap-1.5 text-emerald-700 text-xs font-bold">
                                        <CheckCircleIcon className="h-4 w-4 flex-shrink-0" />
                                        <span>Nota Ditemukan</span>
                                    </div>
                                    <p className="text-base font-extrabold text-slate-900 mt-0.5 break-all">
                                        {matchResult.orderId}
                                    </p>
                                    <p className="text-xs text-slate-600 mt-0.5">
                                        Pelanggan: <span className="font-semibold text-slate-800">{matchResult.customer}</span>
                                    </p>
                                    <p className="text-[11px] text-slate-500">Tanggal: {matchResult.orderDate}</p>
                                </div>
                                <span className="px-2.5 py-1 rounded-full bg-white border border-emerald-200 text-[11px] font-bold text-emerald-800 whitespace-nowrap">
                                    {matchResult.productionLabel}
                                </span>
                            </div>

                            {/* Order items (visible to all authorized roles including Produksi) */}
                            {matchResult.order && matchResult.order.orderItems.length > 0 && (
                                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2">
                                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                                        Rincian Item Produksi ({matchResult.order.orderItems.length})
                                    </p>
                                    <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
                                        {matchResult.order.orderItems.map((item, idx) => {
                                            const prodName = item.productId ? productNameById.get(item.productId) : null;
                                            const hasSize = Boolean(item.length && item.width);
                                            return (
                                                <div
                                                    key={item.id ?? idx}
                                                    className="bg-white rounded-lg border border-slate-200 p-2.5 text-xs space-y-0.5"
                                                >
                                                    <div className="flex items-start justify-between gap-2">
                                                        <p className="font-bold text-slate-900">
                                                            {idx + 1}. {item.description || prodName || 'Item Cetak'}
                                                        </p>
                                                        <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold text-[11px] whitespace-nowrap">
                                                            {item.qty} pcs
                                                        </span>
                                                    </div>
                                                    {prodName && (
                                                        <p className="text-[11px] text-slate-600">Bahan: {prodName}</p>
                                                    )}
                                                    <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-slate-500">
                                                        {hasSize && (
                                                            <span>
                                                                Ukuran: {item.length} × {item.width} m
                                                            </span>
                                                        )}
                                                        {item.finishing && <span>Finishing: {item.finishing}</span>}
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}

                            {/* Billing Info — STRICTLY GATED by canViewBillingInfo */}
                            {canViewBillingInfo && billingSummary && (
                                <div className="rounded-xl border border-pink-200 bg-pink-50/60 p-3 space-y-1.5">
                                    <div className="flex items-center justify-between">
                                        <span className="text-[11px] font-bold uppercase tracking-wider text-pink-700">
                                            Ringkasan Tagihan
                                        </span>
                                        <span
                                            className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                                                billingSummary.statusLabel === 'Lunas'
                                                    ? 'bg-emerald-100 text-emerald-700'
                                                    : 'bg-amber-100 text-amber-800'
                                            }`}
                                        >
                                            {billingSummary.statusLabel}
                                        </span>
                                    </div>
                                    <div className="grid grid-cols-3 gap-2 pt-1 text-xs">
                                        <div className="bg-white rounded-lg p-2 border border-pink-100">
                                            <p className="text-[10px] text-slate-500">Total</p>
                                            <p className="font-bold text-slate-900 tabular-nums">
                                                {formatCurrency(billingSummary.netTotal)}
                                            </p>
                                        </div>
                                        <div className="bg-white rounded-lg p-2 border border-pink-100">
                                            <p className="text-[10px] text-slate-500">Dibayar</p>
                                            <p className="font-bold text-emerald-700 tabular-nums">
                                                {formatCurrency(billingSummary.totalPaid)}
                                            </p>
                                        </div>
                                        <div className="bg-white rounded-lg p-2 border border-pink-100">
                                            <p className="text-[10px] text-slate-500">Sisa</p>
                                            <p className="font-bold text-red-600 tabular-nums">
                                                {formatCurrency(billingSummary.remaining)}
                                            </p>
                                        </div>
                                    </div>
                                </div>
                            )}

                            {/* Action Buttons */}
                            <div className="flex flex-wrap gap-2 pt-1">
                                {canViewBillingInfo && hasReceivablesMenu && !matchResult.isUnprocessed && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            onSelectOrderInReceivables(matchResult.orderId);
                                            onClose();
                                        }}
                                        className="flex-1 min-w-[140px] py-2.5 px-3 rounded-xl bg-pink-600 text-white text-xs font-bold hover:bg-pink-700 flex items-center justify-center gap-1.5"
                                    >
                                        <DocumentTextIcon className="h-4 w-4" />
                                        Buka di Pembayaran
                                    </button>
                                )}
                                {hasSalesMenu && matchResult.isUnprocessed && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            onNavigateMenu('sales');
                                            onClose();
                                        }}
                                        className="flex-1 min-w-[140px] py-2.5 px-3 rounded-xl bg-pink-600 text-white text-xs font-bold hover:bg-pink-700 flex items-center justify-center gap-1.5"
                                    >
                                        <DocumentTextIcon className="h-4 w-4" />
                                        Buka di Order
                                    </button>
                                )}
                                {hasProductionMenu && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            const targetTab = resolveProductionTab(
                                                matchResult.orderId,
                                                matchResult.receivable,
                                                matchResult.isUnprocessed
                                            );
                                            if (onSelectOrderInProduction) {
                                                onSelectOrderInProduction(matchResult.orderId, targetTab);
                                            } else {
                                                onNavigateMenu('production');
                                            }
                                            onClose();
                                        }}
                                        className="flex-1 min-w-[130px] py-2.5 px-3 rounded-xl bg-slate-800 text-white text-xs font-bold hover:bg-slate-900 flex items-center justify-center gap-1.5"
                                    >
                                        Buka Produksi
                                    </button>
                                )}
                                <button
                                    type="button"
                                    onClick={handleRescan}
                                    className="w-full py-2 px-3 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50"
                                >
                                    Scan Kode Lain
                                </button>
                            </div>
                        </div>
                    ) : matchResult.kind === 'inventory' ? (
                        /* Quick Detail Card: Inventory SKU */
                        <div className="space-y-3.5">
                            <div className="p-3.5 rounded-xl bg-sky-50 border border-sky-200 space-y-1">
                                <div className="flex items-center gap-1.5 text-sky-700 text-xs font-bold">
                                    <CubeIcon className="h-4 w-4" />
                                    <span>Item Inventori Ditemukan</span>
                                </div>
                                <p className="text-base font-extrabold text-slate-900">{matchResult.item.name}</p>
                                <p className="text-xs text-slate-600">
                                    SKU: <span className="font-mono font-bold text-slate-800">{matchResult.item.sku}</span> ·{' '}
                                    {matchResult.item.type}
                                </p>
                            </div>
                            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 flex items-center justify-between">
                                <span className="text-xs text-slate-600">Stok Tercatat Saat Ini</span>
                                <span className="text-lg font-extrabold text-slate-900 tabular-nums">
                                    {matchResult.item.stock} <span className="text-xs font-semibold text-slate-500">{matchResult.item.unit}</span>
                                </span>
                            </div>
                            <div className="flex flex-wrap gap-2">
                                {hasInventoryMenu && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            onNavigateMenu('inventory');
                                            onClose();
                                        }}
                                        className="flex-1 py-2.5 px-3 rounded-xl bg-pink-600 text-white text-xs font-bold hover:bg-pink-700"
                                    >
                                        Buka Halaman Inventori
                                    </button>
                                )}
                                <button
                                    type="button"
                                    onClick={handleRescan}
                                    className="flex-1 py-2.5 px-3 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50"
                                >
                                    Scan Kode Lain
                                </button>
                            </div>
                        </div>
                    ) : (
                        /* Not Found / Searching Archive State */
                        <div className="space-y-3.5 text-center py-3">
                            {isSearchingArchive ? (
                                <>
                                    <div className="w-10 h-10 rounded-full border-2 border-pink-200 border-t-pink-600 animate-spin mx-auto" />
                                    <div className="space-y-1">
                                        <h4 className="text-sm font-bold text-slate-900">Mencari di Riwayat Database...</h4>
                                        <p className="text-xs text-slate-600">
                                            Memeriksa arsip nota lama (&gt;30 hari) untuk kode{' '}
                                            <span className="font-mono font-bold text-slate-900">{matchResult.rawCode}</span>.
                                        </p>
                                    </div>
                                </>
                            ) : (
                                <>
                                    <div className="w-12 h-12 rounded-full bg-amber-100 text-amber-600 flex items-center justify-center mx-auto">
                                        <ExclamationTriangleIcon className="h-6 w-6" />
                                    </div>
                                    <div className="space-y-1">
                                        <h4 className="text-sm font-bold text-slate-900">Data Tidak Ditemukan di Cabang Aktif</h4>
                                        <p className="text-xs text-slate-600">
                                            Kode <span className="font-mono font-bold text-slate-900">{matchResult.rawCode}</span> tidak cocok dengan nomor nota atau SKU pada cabang ini.
                                        </p>
                                    </div>
                                    <div className="flex flex-col gap-2">
                                        {canViewBillingInfo && hasReceivablesMenu && (
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    onSelectOrderInReceivables(matchResult.rawCode);
                                                    onClose();
                                                }}
                                                className="w-full py-2.5 px-4 rounded-xl bg-slate-800 text-white text-xs font-bold hover:bg-slate-900"
                                            >
                                                Cari di Halaman Pembayaran
                                            </button>
                                        )}
                                        <button
                                            type="button"
                                            onClick={handleRescan}
                                            className="w-full py-2.5 px-4 rounded-xl bg-pink-600 text-white text-xs font-bold hover:bg-pink-700"
                                        >
                                            Scan Ulang / Cari Kode Lain
                                        </button>
                                    </div>
                                </>
                            )}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};

export default QRScannerModal;
