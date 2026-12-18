import { Mail } from '@/lib/icons';

export function ReplyCount({ count }: { count?: number }) {
  if (!count) return null;
  return (
    <span className="text-slate-900 mt-0.5 flex items-center gap-1 text-xs font-medium">
      <Mail className="size-3.5" aria-hidden />
      {count} réponse{count > 1 ? 's' : ''}
    </span>
  );
}
