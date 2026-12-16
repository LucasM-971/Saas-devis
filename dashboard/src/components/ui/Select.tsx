import type { Ref, SelectHTMLAttributes } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/cn';

type Props = SelectHTMLAttributes<HTMLSelectElement> & { ref?: Ref<HTMLSelectElement> };

// Liste déroulante native stylée pour les formulaires.
export function Select({ className, children, ...props }: Props) {
  return (
    <div className="relative min-w-0">
      <select
        className={cn(
          'h-10 w-full appearance-none rounded-xl border border-slate-300 bg-white pr-9 pl-3 text-sm text-slate-900 hover:border-slate-400 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500',
          'focus:border-brand-500 focus:ring-brand-100 transition-colors focus:ring-[3px] focus:outline-none',
          className,
        )}
        {...props}
      >
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-slate-400" />
    </div>
  );
}
