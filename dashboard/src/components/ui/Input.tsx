import type { InputHTMLAttributes, Ref } from 'react';
import { cn } from '@/lib/cn';

type Props = InputHTMLAttributes<HTMLInputElement> & {
  invalid?: boolean;
  ref?: Ref<HTMLInputElement>;
};

export function Input({ className, invalid, ...props }: Props) {
  return (
    <input
      aria-invalid={invalid || undefined}
      className={cn(
        'h-10 w-full min-w-0 rounded-xl border bg-white px-3 text-sm text-slate-900 transition-colors',
        'placeholder:text-slate-500 focus:ring-[3px] focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500',
        invalid
          ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-100'
          : 'focus:border-brand-500 focus:ring-brand-100 border-slate-300 hover:border-slate-400',
        className,
      )}
      {...props}
    />
  );
}
