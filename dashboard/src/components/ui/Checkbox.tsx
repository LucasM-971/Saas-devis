import type { InputHTMLAttributes, Ref } from 'react';
import { cn } from '@/lib/cn';

type Props = InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  ref?: Ref<HTMLInputElement>;
};

export function Checkbox({ label, className, id, ...props }: Props) {
  return (
    <label htmlFor={id} className={cn('flex items-start gap-2 text-sm leading-5 text-slate-600', className)}>
      <input
        id={id}
        type="checkbox"
        className="mt-0.5 size-4 shrink-0 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
        {...props}
      />
      <span>{label}</span>
    </label>
  );
}
