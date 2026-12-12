'use client';

import { Printer } from 'lucide-react';
import { useTranslations } from 'next-intl';

interface PrintHandoutButtonProps {
  className?: string;
}

/**
 * Classroom handout trigger using native `window.print()` backed by `@media print`
 * rules in `globals.css`. Hidden in the printed output itself (`print:hidden`).
 */
export function PrintHandoutButton({ className }: PrintHandoutButtonProps) {
  const t = useTranslations('common');

  return (
    <button
      type="button"
      onClick={() => {
        if (typeof window !== 'undefined' && typeof window.print === 'function') {
          window.print();
        }
      }}
      className={className ?? 'btn btn-secondary print:hidden'}
    >
      <Printer className="h-4 w-4 shrink-0" aria-hidden />
      <span>{t('printHandout')}</span>
    </button>
  );
}
