import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  maxWidthClass?: string;
  centeredOnMobile?: boolean;
  fitViewport?: boolean;
}

export const Modal: React.FC<ModalProps> = ({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  maxWidthClass = 'max-w-lg',
  centeredOnMobile = false,
  fitViewport = false,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const modalContent = (
    <div
      className={`fixed inset-0 z-50 flex justify-center bg-slate-950/45 backdrop-blur-[2px] ${
        fitViewport
          ? 'items-center overflow-hidden p-2 sm:p-4'
          : centeredOnMobile
            ? 'items-center overflow-y-auto p-4 sm:p-6'
            : 'items-end overflow-y-auto p-0 sm:items-center sm:p-4'
      }`}
      style={
        fitViewport
          ? {
              paddingTop: 'max(0.5rem, env(safe-area-inset-top))',
              paddingRight: 'max(0.5rem, env(safe-area-inset-right))',
              paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom))',
              paddingLeft: 'max(0.5rem, env(safe-area-inset-left))',
            }
          : centeredOnMobile
            ? {
                paddingTop: 'max(1rem, env(safe-area-inset-top))',
                paddingRight: 'max(1rem, env(safe-area-inset-right))',
                paddingBottom: 'max(1rem, env(safe-area-inset-bottom))',
                paddingLeft: 'max(1rem, env(safe-area-inset-left))',
              }
            : undefined
      }
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className={`flex w-full flex-col overflow-hidden border border-slate-200/80 bg-white shadow-2xl dark:border-slate-800 dark:bg-[#111B27] ${
          fitViewport
            ? 'animate-scale-pop my-auto max-h-[calc(100dvh-1rem)] rounded-2xl sm:max-h-[calc(100dvh-2rem)] sm:rounded-3xl'
            : centeredOnMobile
              ? 'animate-scale-pop my-auto max-h-[calc(100dvh-2rem)] rounded-2xl sm:rounded-3xl'
              : 'animate-sheet-up sm:animate-scale-pop max-h-[90dvh] rounded-t-3xl sm:rounded-3xl'
        } ${maxWidthClass}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className={`shrink-0 border-b border-slate-100 dark:border-slate-800 ${
            fitViewport
              ? 'px-3.5 py-2.5 sm:px-5 sm:py-3'
              : centeredOnMobile
                ? 'px-4 py-3.5 sm:px-5 sm:py-4'
                : 'px-5 py-4'
          }`}
        >
          {!centeredOnMobile && !fitViewport && (
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-slate-300 sm:hidden dark:bg-slate-700" />
          )}
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="font-display text-base font-bold text-slate-900 sm:text-lg dark:text-slate-100">
                {title}
              </h2>
              {subtitle && (
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200 cursor-pointer"
              aria-label="Close modal"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
        <div
          className={
            fitViewport
              ? 'flex min-h-0 flex-1 flex-col overflow-hidden px-3 py-2.5 sm:px-5 sm:py-3.5'
              : centeredOnMobile
                ? 'overflow-y-auto px-4 py-4 sm:px-5'
                : 'overflow-y-auto px-5 py-4'
          }
        >
          {children}
        </div>
        {footer && (
          <div className="shrink-0 border-t border-slate-100 bg-slate-50/70 px-5 py-3.5 dark:border-slate-800 dark:bg-[#0E1621]">
            {footer}
          </div>
        )}
      </div>
    </div>
  );

  if (typeof document !== 'undefined') {
    return createPortal(modalContent, document.body);
  }
  return modalContent;
};
