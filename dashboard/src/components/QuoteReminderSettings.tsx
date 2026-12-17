import { useState } from 'react';
import { useApi } from '@/hooks/useApi';
import { api, userMessage } from '@/lib/api';
import { Plus, Trash2 } from '@/lib/icons';
import { preview, reminderError, sampleValues } from '@/lib/quote-reminders';
import { toast } from '@/lib/toast';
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

function Editor({ company, initial }: { company: Company; initial: QuoteReminderStep[] }) {
  const [enabled, setEnabled] = useState(!!company.quoteReminders);
  const [steps, setSteps] = useState(initial);
  const [saved, setSaved] = useState({ enabled, steps });
  const [saving, setSaving] = useState(false);
  const error = reminderError(steps);
  const last = steps[steps.length - 1];
  function update(index: number, patch: Partial<QuoteReminderStep>) {
    setSteps(steps.map((step, i) => (index === i ? { ...step, ...patch } : step)));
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
            title="Relances automatiques des devis"
            action={
              <Toggle
                checked={enabled}
                onChange={setEnabled}
                label="Relances automatiques des devis"
              />
            }
          />
          <p className="leading-relaxed">
            Seuls les devis envoyés par e-mail après activation sont concernés. Les relances cessent
            dès la réponse au devis ou à son expiration.
          </p>
          <p className="mt-2 text-xs leading-relaxed text-slate-600">
            Chaque délai part de l’envoi du devis. Les modifications s’appliquent aux relances
            restantes. Aucun PDF ni lien de réponse n’est ajouté.
          </p>
          <p className="mt-3 rounded-lg bg-brand-50 p-3 text-sm text-brand-700">
            {company.quoteReplyTracking
              ? 'Les réponses par e-mail apparaissent dans Accueil → Réponses et arrêtent les relances. Elles ne valent pas acceptation du devis.'
              : 'Suivi des réponses par e-mail indisponible. Les réponses arrivent dans votre messagerie et ne suspendent pas les relances.'}
          </p>
          {saved.enabled && !enabled && (
            <p role="status" className="mt-3 rounded-lg bg-amber-50 p-3 text-amber-900">
              Enregistrer cette désactivation annulera les relances en attente.
            </p>
          )}
          <div className="mt-5 rounded-xl bg-slate-50 p-3 text-xs leading-relaxed">
            Variables disponibles dans l’objet et le message
            <div className="mt-2 flex flex-wrap gap-2">
              {Object.keys(sampleValues(company.name)).map((key) => (
                <code
                  className="text-brand-700 rounded border border-slate-200 bg-white px-2 py-1"
                  key={key}
                >
                  {'{' + key + '}'}
                </code>
              ))}
            </div>
          </div>
          {steps.map((step, index) => (
            <fieldset key={index} className="mt-5 min-w-0 space-y-3 border-b border-slate-200 pb-5">
              <legend className="sr-only">Relance {index + 1}</legend>
              <div className="flex flex-wrap items-center gap-2">
                <span className="mr-1 font-semibold text-slate-900">Relance {index + 1}</span>
                <label className="flex items-center gap-2">
                  J +{' '}
                  <Input
                    className="w-20"
                    type="number"
                    aria-label="Délai en jours"
                    required
                    min={1}
                    max={90}
                    value={step.days || ''}
                    onChange={(e) => update(index, { days: Number(e.target.value) })}
                  />{' '}
                  jours
                </label>
                {steps.length > 1 && (
                  <Button
                    type="button"
                    className="ml-auto"
                    variant="ghost"
                    aria-label={'Supprimer la relance ' + (index + 1)}
                    onClick={() => setSteps(steps.filter((_, i) => i !== index))}
                  >
                    <Trash2 className="size-4" aria-hidden />
                  </Button>
                )}
              </div>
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
                  className="focus:border-brand-500 focus:ring-brand-100 mt-1 block w-full rounded-xl border border-slate-300 p-3 font-normal focus:ring-2 focus:outline-none"
                  value={step.message}
                  onChange={(e) => update(index, { message: e.target.value })}
                />
              </label>
              <details className="bg-brand-50 rounded-lg p-3 wrap-anywhere">
                <summary className="text-brand-700 cursor-pointer font-medium">
                  Aperçu avec un client fictif
                </summary>
                <p className="my-3 font-semibold">{preview(step.subject, company.name)}</p>
                <p className="whitespace-pre-wrap">{preview(step.message, company.name)}</p>
              </details>
            </fieldset>
          ))}
          {error && (
            <p role="alert" className="mt-4 text-rose-700">
              {error}
            </p>
          )}
          <div className="mt-5 flex flex-wrap items-center gap-3">
            {steps.length < 3 && (
              <Button
                variant="secondary"
                type="button"
                disabled={!!error || last.days >= 90}
                onClick={() =>
                  setSteps([
                    ...steps,
                    {
                      days: Math.min(90, last.days + 7),
                      subject: 'Votre devis {reference}',
                      message:
                        'Bonjour {client},\n\nAvez-vous des questions sur notre devis, valable jusqu’au {validite} ?\n\n{entreprise}',
                    },
                  ])
                }
              >
                <Plus className="size-4" aria-hidden />
                Ajouter une relance
              </Button>
            )}
            <Button
              className="sm:ml-auto"
              loading={saving}
              disabled={!!error || (enabled === saved.enabled && steps === saved.steps)}
            >
              Enregistrer
            </Button>
          </div>
        </fieldset>
      </form>
    </Card>
  );
}
