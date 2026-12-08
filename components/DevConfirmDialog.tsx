import React, { useEffect, useState } from 'react';
import { ExclamationTriangleIcon, ShieldCheckIcon } from './Icons';

export interface DevConfirmDetailItem {
  label: string;
  value: string;
}

export type DevConfirmTone = 'primary' | 'warning' | 'danger';

export interface DevConfirmDialogProps {
  isOpen: boolean;
  title: string;
  description: string;
  details?: DevConfirmDetailItem[];
  tone?: DevConfirmTone;
  confirmLabel?: string;
  cancelLabel?: string;
  isBusy?: boolean;
  requireDoubleConfirm?: boolean;
  doubleConfirmLabel?: string;
  onCancel: () => void;
  onConfirm: () => void;
}

const DevConfirmDialog: React.FC<DevConfirmDialogProps> = ({
  isOpen,
  title,
  description,
  details = [],
  tone = 'primary',
  confirmLabel = 'Ya, Lanjutkan',
  cancelLabel = 'Batal',
  isBusy = false,
  requireDoubleConfirm = false,
  doubleConfirmLabel = 'Saya memahami dampaknya dan yakin ingin melanjutkan tindakan ini.',
  onCancel,
  onConfirm,
}) => {
  const [doubleConfirmed, setDoubleConfirmed] = useState(false);

  useEffect(() => {
    setDoubleConfirmed(false);
  }, [isOpen, title, description]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isBusy) {
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isBusy, onCancel]);

  if (!isOpen) return null;

  const iconWrapClass =
    tone === 'danger'
      ? 'bg-red-50 text-red-600 border-red-200'
      : tone === 'warning'
        ? 'bg-amber-50 text-amber-600 border-amber-200'
        : 'bg-pink-50 text-pink-600 border-pink-200';

  const confirmBtnClass =
    tone === 'danger'
      ? 'bg-red-600 hover:bg-red-700 text-white'
      : tone === 'warning'
        ? 'bg-amber-600 hover:bg-amber-700 text-white'
        : 'bg-pink-600 hover:bg-pink-700 text-white';

  const canConfirm = !isBusy && (!requireDoubleConfirm || doubleConfirmed);

  return (
    <div
      className="fixed inset-0 z-[60] bg-black/50 backdrop-blur-[1px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="dev-confirm-dialog-title"
      onClick={() => {
        if (!isBusy) onCancel();
      }}
    >
      <div
        className="bg-white rounded-2xl border border-gray-200 shadow-2xl w-full max-w-md overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-5 sm:p-6 space-y-4">
          <div className="flex items-start gap-3">
            <div
              className={`h-10 w-10 rounded-xl border flex items-center justify-center shrink-0 ${iconWrapClass}`}
            >
              {tone === 'primary' ? (
                <ShieldCheckIcon className="h-5 w-5" />
              ) : (
                <ExclamationTriangleIcon className="h-5 w-5" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <h3
                id="dev-confirm-dialog-title"
                className="text-base font-bold text-gray-900 leading-snug"
              >
                {title}
              </h3>
              <p className="text-xs text-gray-600 mt-1 leading-relaxed">{description}</p>
            </div>
          </div>

          {details.length > 0 && (
            <div className="rounded-xl border border-gray-200 bg-gray-50 divide-y divide-gray-200/80 text-xs">
              {details.map((item, idx) => (
                <div
                  key={`${item.label}-${idx}`}
                  className="px-3.5 py-2.5 flex items-start justify-between gap-3"
                >
                  <span className="text-gray-500 shrink-0">{item.label}</span>
                  <span className="font-semibold text-gray-900 text-right break-words">
                    {item.value}
                  </span>
                </div>
              ))}
            </div>
          )}

          {requireDoubleConfirm && (
            <label className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50/70 p-3 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={doubleConfirmed}
                disabled={isBusy}
                onChange={(e) => setDoubleConfirmed(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-red-300 text-red-600 focus:ring-red-500 shrink-0"
              />
              <span className="text-xs font-medium text-red-900 leading-snug">
                {doubleConfirmLabel}
              </span>
            </label>
          )}

          <div className="pt-2 border-t border-gray-100 flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
            <button
              type="button"
              disabled={isBusy}
              onClick={onCancel}
              className="min-h-[40px] px-4 py-2 rounded-lg border border-gray-300 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
            >
              {cancelLabel}
            </button>
            <button
              type="button"
              disabled={!canConfirm}
              onClick={onConfirm}
              className={`min-h-[40px] px-4 py-2 rounded-lg text-xs font-semibold disabled:opacity-50 transition-colors ${confirmBtnClass}`}
            >
              {isBusy ? 'Memproses...' : confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default DevConfirmDialog;
