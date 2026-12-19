import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  buildLoginOverlayGradient,
  sanitizeLoginBackgroundConfig,
  type LoginBackgroundConfig,
  type LoginBackgroundItem,
} from '../shared/loginBackgroundConfig';

const SESSION_PICK_STORAGE_KEY = 'nala_login_bg_session_pick_v1';
let inMemoryLockedItemId: string | null = null;

function readSessionLockedId(): string | null {
  if (inMemoryLockedItemId) return inMemoryLockedItemId;
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(SESSION_PICK_STORAGE_KEY);
    if (raw && raw.trim()) {
      inMemoryLockedItemId = raw.trim();
      return inMemoryLockedItemId;
    }
  } catch {
    // Abaikan jika sessionStorage dibatasi browser
  }
  return null;
}

function writeSessionLockedId(itemId: string): void {
  inMemoryLockedItemId = itemId;
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(SESSION_PICK_STORAGE_KEY, itemId);
  } catch {
    // Abaikan jika sessionStorage dibatasi browser
  }
}

function pickRandomIndex(length: number): number {
  if (length <= 1) return 0;
  try {
    if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
      const buf = new Uint32Array(1);
      window.crypto.getRandomValues(buf);
      return buf[0] % length;
    }
  } catch {
    // Fallback ke Math.random
  }
  return Math.floor(Math.random() * length);
}

export function resolveActiveLoginBackground(
  rawConfig?: LoginBackgroundConfig | null
): LoginBackgroundItem | null {
  if (!rawConfig) return null;
  const config = sanitizeLoginBackgroundConfig(rawConfig);
  const activeItems = config.items.filter((item) => item.isActive);
  if (activeItems.length === 0) return null;

  if (config.mode === 'single') {
    if (config.selectedItemId) {
      const chosen = activeItems.find((item) => item.id === config.selectedItemId);
      if (chosen) return chosen;
    }
    return activeItems[0];
  }

  // Mode Acak: kunci pilihan per sesi kunjungan agar tidak berkedip/berubah saat mengetik
  const lockedId = readSessionLockedId();
  if (lockedId) {
    const matched = activeItems.find((item) => item.id === lockedId);
    if (matched) return matched;
  }

  const picked = activeItems[pickRandomIndex(activeItems.length)];
  if (picked) {
    writeSessionLockedId(picked.id);
  }
  return picked || null;
}

interface LoginBackgroundShellProps {
  loginBackground?: LoginBackgroundConfig | null;
  layout?: 'centered' | 'split';
  children:
    | React.ReactNode
    | ((ctx: { hasBackgroundImage: boolean; accentColor: string | null }) => React.ReactNode);
}

const LoginBackgroundShell: React.FC<LoginBackgroundShellProps> = ({
  loginBackground,
  layout = 'centered',
  children,
}) => {
  const sanitizedConfig = useMemo(
    () => sanitizeLoginBackgroundConfig(loginBackground),
    [loginBackground]
  );

  const activeItem = useMemo(
    () => resolveActiveLoginBackground(sanitizedConfig),
    [sanitizedConfig]
  );

  const overlayGradient = useMemo(
    () =>
      buildLoginOverlayGradient(
        sanitizedConfig.overlayColor,
        sanitizedConfig.overlayOpacity
      ),
    [sanitizedConfig.overlayColor, sanitizedConfig.overlayOpacity]
  );

  const accentColor = sanitizedConfig.accentColor || null;

  const imageUrl = activeItem?.url || '';
  const [isLoaded, setIsLoaded] = useState(false);
  const [hasError, setHasError] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    setHasError(false);
    if (!imageUrl) {
      setIsLoaded(false);
      return;
    }
    const imgEl = imgRef.current;
    if (imgEl && imgEl.complete && imgEl.naturalWidth > 0) {
      setIsLoaded(true);
    } else {
      setIsLoaded(false);
    }
  }, [imageUrl]);

  const hasBackgroundImage = Boolean(imageUrl) && isLoaded && !hasError;
  const isSplit = layout === 'split';
  const hasCustomOverlay = (sanitizedConfig.overlayOpacity ?? 35) > 0;

  return (
    <div
      className={
        isSplit
          ? 'relative min-h-screen w-full bg-[#0b0f17] text-white flex flex-col overflow-x-hidden'
          : 'relative min-h-screen bg-gray-100 flex flex-col justify-center items-center p-4 overflow-hidden'
      }
    >
      {isSplit && (
        <div
          aria-hidden="true"
          className="fixed inset-0 pointer-events-none bg-[radial-gradient(ellipse_at_top_left,_#1e293b_0%,_#0f172a_48%,_#090d14_100%)]"
        />
      )}

      {imageUrl && !hasError && (
        <>
          <img
            ref={imgRef}
            src={imageUrl}
            alt=""
            aria-hidden="true"
            draggable={false}
            decoding="async"
            referrerPolicy="no-referrer"
            onLoad={() => setIsLoaded(true)}
            onError={() => {
              setHasError(true);
              setIsLoaded(false);
            }}
            className={`fixed inset-0 w-full h-full object-cover object-center select-none pointer-events-none transition-opacity duration-300 ${
              isLoaded ? 'opacity-100' : 'opacity-0'
            }`}
          />
          {overlayGradient && (
            <div
              aria-hidden="true"
              style={{ backgroundImage: overlayGradient }}
              className={`fixed inset-0 pointer-events-none transition-opacity duration-300 ${
                isLoaded ? 'opacity-100' : 'opacity-0'
              }`}
            />
          )}
          {isSplit && (
            <div
              aria-hidden="true"
              className={`fixed inset-0 pointer-events-none transition-opacity duration-300 ${
                hasCustomOverlay
                  ? 'bg-gradient-to-r from-black/55 via-black/25 to-black/70'
                  : 'bg-gradient-to-r from-black/35 via-black/10 to-black/55'
              } ${isLoaded ? 'opacity-100' : 'opacity-0'}`}
            />
          )}
        </>
      )}

      <div
        className={
          isSplit
            ? 'relative z-10 flex-1 w-full flex flex-col'
            : 'relative z-10 w-full flex flex-col items-center'
        }
      >
        {typeof children === 'function'
          ? children({ hasBackgroundImage, accentColor })
          : children}
      </div>
    </div>
  );
};

export default LoginBackgroundShell;
