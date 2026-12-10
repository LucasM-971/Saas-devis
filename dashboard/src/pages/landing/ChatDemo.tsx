import type { CSSProperties, ReactNode } from 'react';
import { Bot, FileText, Send } from 'lucide-react';
import { cn } from '@/lib/cn';

// Morceaux du chat public (balisage de ChatThread et HostedChat), partagés par la démo
// vidéo et le téléphone du hero. Les couleurs viennent des variables --chat-accent posées
// par accentStyle() sur un parent. `compact` : tailles réduites pour l'écran du téléphone.

type Size = { compact?: boolean };

export function ChatBotText({ content, compact }: { content: string } & Size) {
  return (
    <p className={cn('leading-relaxed text-slate-800', compact ? 'text-[0.75rem]' : 'text-sm')}>
      {content
        .split(/(\*\*[^*]+\*\*)/g)
        .map((part, i) =>
          part.startsWith('**') ? (
            <strong key={i}>{part.slice(2, -2)}</strong>
          ) : (
            <span key={i}>{part}</span>
          ),
        )}
    </p>
  );
}

function BotAvatar({ compact }: Size) {
  return (
    <span
      className={cn(
        'grid shrink-0 place-items-center rounded-full bg-[var(--chat-accent-soft)] text-[var(--chat-accent)]',
        compact ? 'size-6' : 'size-7',
      )}
    >
      <Bot className={compact ? 'size-3' : 'size-3.5'} />
    </span>
  );
}

const botBox = (compact?: boolean) =>
  cn(
    'rounded-2xl rounded-bl-sm border border-slate-200 bg-white shadow-sm',
    compact ? 'px-3 py-2' : 'px-3.5 py-2.5',
  );

// Message de l'assistant, avec un éventuel contenu dessous (boutons, carte devis).
export function ChatBotMessage({
  text,
  children,
  compact,
  className,
}: { text: string; children?: ReactNode; className?: string } & Size) {
  return (
    <div className={cn('flex justify-start', className)}>
      <div className={cn('flex flex-col', compact ? 'max-w-[94%] gap-1.5' : 'max-w-[85%] gap-2')}>
        <div className={cn('flex items-end', compact ? 'gap-1.5' : 'gap-2')}>
          <BotAvatar compact={compact} />
          <div className={botBox(compact)}>
            <ChatBotText content={text} compact={compact} />
          </div>
        </div>
        {children}
      </div>
    </div>
  );
}

export function ChatUserMessage({
  text,
  compact,
  className,
}: { text: string; className?: string } & Size) {
  return (
    <div className={cn('flex justify-end', className)}>
      <div
        className={cn(
          'max-w-[85%] rounded-2xl rounded-br-sm bg-[var(--chat-accent)] text-white',
          compact ? 'px-3 py-2 text-[0.75rem] leading-relaxed' : 'px-3.5 py-2.5 text-sm',
        )}
      >
        {text}
      </div>
    </div>
  );
}

// L'assistant « écrit » : trois points qui rebondissent.
export function ChatTyping({ compact, className }: { className?: string } & Size) {
  return (
    <div className={cn('flex items-end', compact ? 'gap-1.5' : 'gap-2', className)}>
      <BotAvatar compact={compact} />
      <div className={botBox(compact)}>
        <div className="flex items-center gap-1 px-1 py-0.5">
          {[0, 1, 2].map((i) => (
            <span
              key={i}
              className="lp-dot size-1.5 rounded-full bg-slate-400"
              style={{ '--i': i } as CSSProperties}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

// Boutons de réponse rapide sous un message de l'assistant.
export function ChatChips({ chips, compact }: { chips: readonly string[] } & Size) {
  return (
    <div className={cn('flex flex-wrap gap-1.5', compact ? 'ml-[1.875rem]' : 'ml-9 gap-2')}>
      {chips.map((c) => (
        <span
          key={c}
          className={cn(
            'rounded-full border border-[var(--chat-accent-border)] bg-white font-medium text-[var(--chat-accent)] shadow-sm',
            compact ? 'px-2.5 py-1 text-[0.6875rem]' : 'px-3 py-1.5 text-xs',
          )}
        >
          {c}
        </span>
      ))}
    </div>
  );
}

export type ChatEstimateData = {
  reference: string;
  total: string; // TTC formaté
  footer: string; // ex. « Total HT 2 040,00 € · TVA 5,5% »
  lines: readonly { label: string; amount: string }[];
};

// Carte « Devis estimatif » affichée dans le fil (QuoteCard de ChatThread).
export function ChatEstimate({
  quote,
  compact,
  className,
}: { quote: ChatEstimateData; className?: string } & Size) {
  const pad = compact ? 'px-3 py-1.5' : 'px-3.5 py-2';
  return (
    <div
      className={cn(
        'overflow-hidden rounded-xl border border-[var(--chat-accent-border)] bg-white shadow-sm',
        !compact && 'ml-9',
        className,
      )}
    >
      <div
        className={cn(
          'flex bg-[var(--chat-accent-soft)]',
          compact ? 'flex-col items-start gap-0.5' : 'items-center justify-between gap-2',
          pad,
        )}
      >
        <span
          className={cn(
            'font-semibold whitespace-nowrap text-[var(--chat-accent)]',
            compact ? 'text-[0.6875rem]' : 'text-xs',
          )}
        >
          Devis estimatif {quote.reference}
        </span>
        <span
          className={cn(
            'font-bold whitespace-nowrap text-slate-900',
            compact ? 'text-[0.875rem]' : 'text-sm',
          )}
        >
          {quote.total}
        </span>
      </div>
      <ul className="divide-y divide-slate-100">
        {quote.lines.map((l) => (
          <li
            key={l.label}
            className={cn(
              'flex items-center justify-between gap-3',
              pad,
              compact ? 'text-[0.6875rem]' : 'text-xs',
            )}
          >
            <span className={cn('min-w-0 flex-1 text-slate-700', !compact && 'truncate')}>
              {l.label}
            </span>
            <span className="shrink-0 font-medium text-slate-900 tabular-nums">{l.amount}</span>
          </li>
        ))}
      </ul>
      <div className={cn('text-slate-500', pad, compact ? 'text-[0.625rem]' : 'text-xs')}>
        {quote.footer}
      </div>
    </div>
  );
}

// Bouton « Générer mon devis estimatif » au-dessus de la saisie.
export function ChatGenerate({
  compact,
  pressed,
  className,
}: { pressed?: boolean; className?: string } & Size) {
  return (
    <div
      className={cn(
        'shrink-0 border-t border-slate-100',
        compact ? 'px-2.5 pt-2' : 'px-3 pt-3',
        className,
      )}
    >
      <span
        className={cn(
          'flex w-full items-center justify-center gap-2 rounded-full bg-[var(--chat-accent)] font-semibold text-white transition-transform duration-150',
          compact ? 'px-3 py-2 text-[0.75rem]' : 'px-4 py-2.5 text-sm',
          pressed && 'scale-[0.97] brightness-90',
        )}
      >
        <FileText className={compact ? 'size-3.5' : 'size-4'} /> Générer mon devis estimatif
      </span>
    </div>
  );
}

// Zone de saisie : le texte s'écrit lettre par lettre, le bouton d'envoi s'allume.
export function ChatComposer({
  draft,
  compact,
  placeholder = 'Écrivez votre question…',
  className,
}: { draft: string; placeholder?: string; className?: string } & Size) {
  return (
    <div
      className={cn(
        'shrink-0 border-t border-slate-200 bg-white',
        compact ? 'p-2.5' : 'p-3',
        className,
      )}
    >
      <div className="flex items-center gap-2">
        <span
          className={cn(
            'min-w-0 flex-1 truncate rounded-full border transition-colors',
            compact ? 'px-3 py-1.5 text-[0.75rem]' : 'px-4 py-2 text-sm',
            draft
              ? 'border-[var(--chat-accent)] bg-white text-slate-800'
              : 'border-slate-300 bg-slate-50 text-slate-400',
          )}
        >
          {draft || placeholder}
          {draft && (
            <span
              className={cn(
                'lp-dash-caret ml-px inline-block w-px translate-y-0.5 bg-slate-800',
                compact ? 'h-3' : 'h-4',
              )}
            />
          )}
        </span>
        <span
          className={cn(
            'grid shrink-0 place-items-center rounded-full bg-[var(--chat-accent)] text-white transition-opacity',
            compact ? 'size-8' : 'size-9',
            !draft && 'opacity-40',
          )}
        >
          <Send className={compact ? 'size-3.5' : 'size-4'} />
        </span>
      </div>
    </div>
  );
}

export function ChatPoweredBy({ compact }: Size) {
  return (
    <p
      className={cn(
        'shrink-0 bg-slate-50 text-center text-slate-400',
        compact ? 'px-3 pt-1 pb-3 text-[0.625rem]' : 'px-4 py-2 text-[11px]',
      )}
    >
      Propulsé par <span className="font-semibold text-slate-500">Quottra</span>
    </p>
  );
}
