import { useState, type FormEvent } from 'react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { useApi } from '@/hooks/useApi';
import { api, userMessage } from '@/lib/api';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/cn';
import { BETA_STATUS_PATH, type BetaStatus } from './api';

const TEXTAREA =
  'block w-full rounded-xl border border-slate-300 bg-white p-3 text-sm text-slate-900 focus:ring-[3px] focus:ring-brand-100 focus:border-brand-500 focus:outline-none';

const QUESTIONS = [
  { key: 'liked', label: "Qu'en avez-vous pensé ?", placeholder: "Ce qui vous a plu, ce qui vous a gêné…" },
  { key: 'bugs', label: 'Bugs rencontrés', placeholder: 'Où, et ce qui s’est passé…' },
  { key: 'wishes', label: 'Ce que vous aimeriez voir ajouté', placeholder: 'Fonctionnalités, améliorations…' },
] as const;

type Answers = Record<(typeof QUESTIONS)[number]['key'], string>;

// Fin des 7 jours d'offre Pro bêta : formulaire de retour (réapparaît tant qu'il n'est pas envoyé).
export function BetaFeedbackModal() {
  const { data } = useApi<BetaStatus>(BETA_STATUS_PATH);
  const [closed, setClosed] = useState(false);
  const [rating, setRating] = useState(0);
  const [answers, setAnswers] = useState<Answers>({ liked: '', bugs: '', wishes: '' });
  const [busy, setBusy] = useState(false);

  const open = !!data?.feedbackDue && !closed;

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!rating) return toast.error('Donnez une note de 1 à 5.');
    setBusy(true);
    try {
      await api.post<BetaStatus>('/api/v1/beta/feedback', { rating, ...answers });
      toast.success('Merci pour votre retour !');
      setClosed(true);
    } catch (err) {
      toast.error(userMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => setClosed(true)}
      title="Vos 7 jours Pro sont terminés : votre avis ?"
      footer={
        <div className="flex flex-col gap-2 sm:flex-row-reverse">
          <Button type="submit" form="beta-feedback" loading={busy}>Envoyer</Button>
          <Button type="button" variant="secondary" onClick={() => setClosed(true)}>Plus tard</Button>
        </div>
      }
    >
      <form id="beta-feedback" onSubmit={onSubmit} className="flex flex-col gap-4">
        <fieldset>
          <legend className="mb-2 text-sm font-medium text-slate-700">Note globale</legend>
          <div className="flex gap-2">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                aria-pressed={rating === n}
                onClick={() => setRating(n)}
                className={cn(
                  'size-10 rounded-xl border text-sm font-semibold transition-colors',
                  rating >= n ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-300 text-slate-700 hover:bg-slate-50',
                )}
              >
                {n}
              </button>
            ))}
          </div>
        </fieldset>
        {QUESTIONS.map((q) => (
          <label key={q.key} className="flex flex-col gap-1.5 text-sm font-medium text-slate-700">
            {q.label}
            <textarea
              rows={3}
              maxLength={4000}
              placeholder={q.placeholder}
              className={TEXTAREA}
              value={answers[q.key]}
              onChange={(e) => setAnswers((a) => ({ ...a, [q.key]: e.target.value }))}
            />
          </label>
        ))}
      </form>
    </Modal>
  );
}
