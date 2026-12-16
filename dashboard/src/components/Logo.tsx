import { cn } from '@/lib/cn';

type Props = { showText?: boolean; className?: string };

// Marque Quottra : document validé sur fond bleu encre + nom du produit.
export function Logo({ showText = true, className }: Props) {
  return (
    <span className={cn('inline-flex items-center gap-2', className)}>
      <span className="bg-brand-600 grid size-8 place-items-center rounded-lg text-white">
        <svg viewBox="0 0 24 24" className="size-5" fill="none" aria-hidden="true">
          <path
            d="M13 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9l-6-6Zm0 0v6h6M8 12h4m-4 4 2.5 2.5L16 13"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        </svg>
      </span>
      {showText && <span className="text-[15px] font-medium text-slate-900">Quottra</span>}
    </span>
  );
}
