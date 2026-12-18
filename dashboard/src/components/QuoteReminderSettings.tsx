import { useState } from 'react';
import { useApi } from '@/hooks/useApi';
import { api, userMessage } from '@/lib/api';
import { Plus, Trash2 } from '@/lib/icons';
import { preview, reminderError, sampleValues } from '@/lib/quote-reminders';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/cn';
import type { Company, QuoteReminderStep } from '@/types';
import { ErrorState, LoadingState } from './AsyncStates';
import { Card, CardHeader } from './ui/Card';
import { Toggle } from './ui/Toggle';
import { Button } from './ui/Button';
import { Input } from './ui/Input';

const path = '/api/v1/companies/current';

export function QuoteReminderSettings() {
  const { data, loading, error, refetch } = useApi<Company>(path);
  if (loading) return <LoadingState />;
  if (!data?.quoteReminderSteps?.length) return <ErrorState message={error} onRetry={refetch} />;
  return <Editor company={data} initial={data.quoteReminderSteps} />;
}

// Une séquence de 1 à 3 relances, affichée comme une frise : chaque étape se résume en
// une ligne (délai + objet) et ne s'ouvre qu'à l'édition.
function Editor({ company, initial }: { company: Company; initial: QuoteReminderStep[] }) {
  const [enabled, setEnabled] = useState(!!company.quoteReminders);
  const [steps, setSteps] = useState(initial);
  const [open, setOpen] = useState<number | null>(0);
  const [saved, setSaved] = useState({ enabled, steps });
  const [saving, setSaving] = useState(false);
  const error = reminderError(steps);
  const last = steps[steps.length - 1];
  const dirty = enabled !== saved.enabled || steps !== saved.steps;
  const variables = Object.keys(sampleValues(company.name));

  function update(index: number, patch: Partial<QuoteReminderStep>) {
    setSteps(steps.map((step, i) => (index === i ? { ...step, ...patch } : step)));
  }
  function add() {
    setSteps([
      ...steps,
      {
        days: Math.min(90, last.days + 7),
        subject: 'Votre devis {reference}',
        message:
          'Bonjour {client},\n\nAvez-vous des questions sur notre devis, valable jusqu’au {validite} ?\n\n{entreprise}',
      },
    ]);
    setOpen(steps.length);
  }
  function remove(index: number) {
    setSteps(steps.filter((_, i) => i !== index));
    setOpen(null);
  }
  async function save() {
    if (error || saving) return;
    setSaving(true);
    try {
      await api.patch(path, { quoteReminders: enabled, quoteReminderSteps: steps });
      setSaved({ enabled, steps });
      toast.success('Relances enregistrées');
    } catch (e) {
      toast.error(userMessage(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <fieldset disabled={saving} className="min-w-0 text-sm text-slate-700">
          <CardHeader
            title="Relances automatiques"
            action={<Toggle checked={enabled} onChange={setEnabled} label="Relances automatiques des devis" />}
          />
          <p className="text-slate-600">
            Un e-mail de rappel part tout seul si le client n’a pas répondu au devis. Les relances
            s’arrêtent dès qu’il répond{company.quoteReplyTracking ? ' (même par e-mail)' : ''}.
          </p>
          {saved.enabled && !enabled && (
            <p role="status" className="mt-3 rounded-lg bg-amber-50 p-3 text-amber-900">
              En enregistrant, les relances en attente seront annulées.
            </p>
          )}

          <ol className={cn('mt-5 space-y-2', !enabled && 'opacity-60')}>
            {steps.map((step, index) => {
              const isOpen = open === index;
              return (
                <li key={index} className="rounded-lg border border-slate-200 bg-surface">
                  <div className="flex items-center gap-3 px-3 py-2">
                    <label className="flex shrink-0 items-center gap-1.5 font-medium text-slate-900">
                      J+
                      <Input
                        className="h-8 w-16 px-2"
                        type="number"
                        aria-label="Délai en jours"
                        required
                        min={1}
                        max={90}
                        value={step.days || ''}
                        onChange={(e) => update(index, { days: Number(e.target.value) })}
                      />
                    </label>
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() => setOpen(isOpen ? null : index)}
                      className="min-w-0 flex-1 truncate text-left text-slate-700 hover:text-slate-950"
                    >
                      {preview(step.subject, company.name) || 'Sans objet'}
                      <span className="ml-2 text-xs text-brand-700">{isOpen ? 'Fermer' : 'Modifier'}</span>
                    </button>
                    {steps.length > 1 && (
                      <Button
                        type="button"
                        variant="ghost"
                        aria-label={'Supprimer la relance ' + (index + 1)}
                        onClick={() => remove(index)}
                      >
                        <Trash2 className="size-4" aria-hidden />
                      </Button>
                    )}
                  </div>

                  {isOpen && (
                    <div className="space-y-3 border-t border-slate-200 p-3">
                      <label className="block font-medium">
                        Objet
                        <Input
                          className="mt-1 font-normal"
                          required
                          maxLength={150}
                          value={step.subject}
                          onChange={(e) => update(index, { subject: e.target.value })}
                        />
                      </label>
                      <label className="block font-medium">
                        Message
                        <textarea
                          required
                          maxLength={3000}
                          rows={5}
                          className="focus:border-brand-500 focus:ring-brand-100 mt-1 block w-full rounded-lg border border-slate-300 bg-white p-3 font-normal focus:ring-2 focus:outline-none"
                          value={step.message}
                          onChange={(e) => update(index, { message: e.target.value })}
                        />
                      </label>
                      <p className="text-xs text-slate-500">
                        Variables :{' '}
                        {variables.map((key) => (
                          <code key={key} className="mr-1.5 text-brand-700">{'{' + key + '}'}</code>
                        ))}
                      </p>
                      <div className="rounded-lg bg-slate-100 p-3 wrap-anywhere">
                        <p className="mb-1 text-xs font-medium text-slate-500">Aperçu</p>
                        <p className="whitespace-pre-wrap">{preview(step.message, company.name)}</p>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ol>

          {error && (
            <p role="alert" className="mt-3 text-rose-700">
              {error}
            </p>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-3">
            {steps.length < 3 && (
              <Button variant="ghost" type="button" disabled={!!error || last.days >= 90} onClick={add}>
                <Plus className="size-4" aria-hidden />
                Ajouter une relance
              </Button>
            )}
            <Button className="ml-auto" loading={saving} disabled={!!error || !dirty}>
              Enregistrer
            </Button>
          </div>
        </fieldset>
      </form>
    </Card>
  );
}
