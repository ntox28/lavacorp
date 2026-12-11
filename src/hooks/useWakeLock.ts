import { useCallback, useEffect, useRef, useState } from 'react';

interface WakeLockSentinelLike {
    released: boolean;
    release: () => Promise<void>;
    addEventListener?: (type: string, listener: EventListenerOrEventListenerObject) => void;
    removeEventListener?: (type: string, listener: EventListenerOrEventListenerObject) => void;
}

interface NavigatorWithWakeLock {
    wakeLock?: {
        request: (type: 'screen') => Promise<WakeLockSentinelLike>;
    };
}

export interface UseWakeLockOptions {
    /**
     * When this key changes (for example user logout or active branch switch),
     * any active wake lock is automatically released and desired state reset.
     */
    resetKey?: string;
    /**
     * Automatically acquire wake lock while true (e.g. while QR scanner camera is open).
     */
    autoAcquire?: boolean;
}

export interface UseWakeLockResult {
    isSupported: boolean;
    isActive: boolean;
    isDesired: boolean;
    error: string | null;
    request: () => Promise<boolean>;
    release: () => Promise<void>;
    toggle: () => Promise<boolean>;
}

export function useWakeLock(options: UseWakeLockOptions = {}): UseWakeLockResult {
    const { resetKey, autoAcquire = false } = options;

    const isSupported =
        typeof navigator !== 'undefined' &&
        'wakeLock' in navigator &&
        typeof (navigator as unknown as NavigatorWithWakeLock).wakeLock?.request === 'function';

    const sentinelRef = useRef<WakeLockSentinelLike | null>(null);
    const desiredRef = useRef<boolean>(false);
    const [isActive, setIsActive] = useState<boolean>(false);
    const [isDesired, setIsDesired] = useState<boolean>(false);
    const [error, setError] = useState<string | null>(null);

    const releaseSentinelOnly = useCallback(async () => {
        const current = sentinelRef.current;
        sentinelRef.current = null;
        if (current && !current.released) {
            try {
                await current.release();
            } catch {
                // Ignore release errors when browser already released the sentinel
            }
        }
        setIsActive(false);
    }, []);

    const acquireSentinel = useCallback(async (): Promise<boolean> => {
        if (!isSupported) {
            setError('Perangkat atau browser ini belum mendukung Screen Wake Lock.');
            setIsActive(false);
            return false;
        }
        if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
            return false;
        }
        if (sentinelRef.current && !sentinelRef.current.released) {
            setIsActive(true);
            setError(null);
            return true;
        }

        try {
            const nav = navigator as unknown as NavigatorWithWakeLock;
            const sentinel = await nav.wakeLock!.request('screen');
            sentinelRef.current = sentinel;
            setIsActive(true);
            setError(null);

            const handleRelease = () => {
                if (sentinelRef.current === sentinel) {
                    sentinelRef.current = null;
                }
                setIsActive(false);
            };
            sentinel.addEventListener?.('release', handleRelease);
            return true;
        } catch (err) {
            const message =
                err instanceof Error
                    ? err.message
                    : 'Gagal mengaktifkan layar tetap menyala.';
            setError(message);
            setIsActive(false);
            return false;
        }
    }, [isSupported]);

    const request = useCallback(async (): Promise<boolean> => {
        desiredRef.current = true;
        setIsDesired(true);
        return acquireSentinel();
    }, [acquireSentinel]);

    const release = useCallback(async (): Promise<void> => {
        desiredRef.current = false;
        setIsDesired(false);
        setError(null);
        await releaseSentinelOnly();
    }, [releaseSentinelOnly]);

    const toggle = useCallback(async (): Promise<boolean> => {
        if (desiredRef.current || isActive) {
            await release();
            return false;
        }
        return request();
    }, [isActive, release, request]);

    // Auto-acquire/release when used by transient UI such as QR scanner camera
    useEffect(() => {
        if (!autoAcquire) return;
        let cancelled = false;
        desiredRef.current = true;
        setIsDesired(true);
        void acquireSentinel().then(() => {
            if (cancelled) {
                void releaseSentinelOnly();
            }
        });
        return () => {
            cancelled = true;
            desiredRef.current = false;
            setIsDesired(false);
            void releaseSentinelOnly();
        };
    }, [autoAcquire, acquireSentinel, releaseSentinelOnly]);

    // Re-acquire when returning to foreground if user still wants wake lock active
    useEffect(() => {
        if (typeof document === 'undefined') return;
        const handleVisibilityChange = () => {
            if (document.visibilityState === 'visible' && desiredRef.current) {
                void acquireSentinel();
            }
        };
        document.addEventListener('visibilitychange', handleVisibilityChange);
        return () => {
            document.removeEventListener('visibilitychange', handleVisibilityChange);
        };
    }, [acquireSentinel]);

    // Automatically release on branch switch / logout
    const prevResetKeyRef = useRef<string | undefined>(resetKey);
    useEffect(() => {
        if (prevResetKeyRef.current !== resetKey) {
            prevResetKeyRef.current = resetKey;
            desiredRef.current = false;
            setIsDesired(false);
            setError(null);
            void releaseSentinelOnly();
        }
    }, [resetKey, releaseSentinelOnly]);

    // Cleanup on unmount
    useEffect(() => {
        return () => {
            desiredRef.current = false;
            void releaseSentinelOnly();
        };
    }, [releaseSentinelOnly]);

    return {
        isSupported,
        isActive,
        isDesired,
        error,
        request,
        release,
        toggle,
    };
}
