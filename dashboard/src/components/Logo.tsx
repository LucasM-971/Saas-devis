import { cn } from '@/lib/cn';

type Props = { showText?: boolean; className?: string };

// Marque Quottra : même icône que le favicon (public/favicon.svg) + nom du produit.
export function Logo({ showText = true, className }: Props) {
  return (
    <span className={cn('inline-flex items-center gap-2', className)}>
      <img src="/favicon.svg" alt="" aria-hidden="true" className="size-8" />
      {showText && <span className="text-[15px] font-medium text-slate-900">Quottra</span>}
    </span>
  );
}
