import { ModalPresence } from '@/components/ui/ModalPresence';
import { useState } from 'react';
import { Repeat } from '@/lib/icons';
import { EmptyState } from '@/components/EmptyState';
import { ErrorState, LoadingState } from '@/components/AsyncStates';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Checkbox';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import { useApi } from '@/hooks/useApi';
import { api, userMessage } from '@/lib/api';
import { formatCurrency, formatDate } from '@/lib/format';
import { toast } from '@/lib/toast';
import type { RecurringFrequency, RecurringInvoice } from '@/types';

const FREQUENCY_LABEL: Record<RecurringFrequency, string> = {
  mensuelle: 'Chaque mois',
  trimestrielle: 'Chaque trimestre',
  annuelle: 'Chaque année',
};

type Draft = Omit<RecurringInvoice, 'id' | 'amount' | 'dueDays'> & {
  amount: string;
  dueDays: string;
};

const today = () => new Date().toISOString().slice(0, 10);

const emptyDraft = (): Draft => ({
  label: '',
  clientName: '',
  clientEmail: '',
  clientAddress: '',
  amount: '',
  frequency: 'mensuelle',
  nextOn: today(),
  endOn: '',
  dueDays: '30',
  autoSend: false,
  active: true,
  notes: '',
});

// Factures émises automatiquement (contrats d'entretien, abonnements) : liste et édition.
export function RecurringInvoices({ onIssued }: { onIssued: () => void }) {
  const list = useApi<RecurringInvoice[]>('/api/v1/recurring-invoices');
  const [editing, setEditing] = useState<RecurringInvoice | 'new' | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  if (list.loading) return <LoadingState label="Chargement…" />;
  if (list.error) return <ErrorState message={list.error} onRetry={list.refetch} />;
  const rows = list.data ?? [];

  const issueNow = async (r: RecurringInvoice) => {
    setBusy(r.id);
    try {
      const res = await api.post<{ reference: string }>(`/api/v1/recurring-invoices/${r.id}/issue`);
      toast.success(`Facture ${res.reference} émise`);
      list.refetch();
      onIssued();
    } catch (e) {
      toast.error(userMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const remove = async (r: RecurringInvoice) => {
    if (!window.confirm(`Supprimer « ${r.label} » ? Les factures déjà émises sont conservées.`))
      return;
    try {
      await api.delete(`/api/v1/recurring-invoices/${r.id}`);
      list.refetch();
    } catch (e) {
      toast.error(userMessage(e));
    }
  };

  return (
    <>
      <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-3 py-3 sm:px-5">
        <p className="text-xs text-slate-500">
          Une facture est émise automatiquement à chaque échéance, et envoyée au client si vous
          l'avez choisi.
        </p>
        <Button size="sm" onClick={() => setEditing('new')}>
          Nouvelle facture récurrente
        </Button>
      </div>
      {rows.length === 0 ? (
        <EmptyState
          icon={Repeat}
          title="Aucune facture récurrente"
          description="Contrat d'entretien, location, abonnement : facturez-les automatiquement."
        />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-slate-50 text-left text-xs font-medium text-slate-500">
                <th className="px-3 py-2.5 font-medium sm:px-5">Prestation</th>
                <th className="hidden px-3 py-2.5 font-medium sm:px-5 md:table-cell">Rythme</th>
                <th className="px-3 py-2.5 text-right font-medium sm:px-5">Montant TTC</th>
                <th className="px-3 py-2.5 font-medium sm:px-5">Prochaine</th>
                <th className="px-3 py-2.5 text-right font-medium sm:px-5">Action</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-slate-100 hover:bg-slate-50/60">
                  <td className="px-3 py-3 sm:px-5">
                    <p className="font-medium text-slate-700">{r.label}</p>
                    <p className="text-xs text-slate-400">
                      {r.clientName}
                      {r.autoSend ? ' · envoi automatique' : ''}
                    </p>
                  </td>
                  <td className="hidden px-3 py-3 text-slate-500 sm:px-5 md:table-cell">
                    {FREQUENCY_LABEL[r.frequency]}
                  </td>
                  <td className="px-3 py-3 text-right tabular-nums sm:px-5">
                    {formatCurrency(r.amount)}
                  </td>
                  <td className="px-3 py-3 sm:px-5">
                    {r.active ? (
                      formatDate(r.nextOn)
                    ) : (
                      <Badge tone="slate">
                        {r.endOn && r.nextOn > r.endOn ? 'Terminée' : 'En pause'}
                      </Badge>
                    )}
                  </td>
                  <td className="px-3 py-3 text-right whitespace-nowrap sm:px-5">
                    <div className="inline-flex gap-2">
                      {r.active && (
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={busy === r.id}
                          title="Émettre la prochaine échéance tout de suite"
                          onClick={() => issueNow(r)}
                        >
                          Émettre maintenant
                        </Button>
                      )}
                      <Button size="sm" variant="secondary" onClick={() => setEditing(r)}>
                        Modifier
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => remove(r)}>
                        Supprimer
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <ModalPresence>
        {editing && (
          <RecurringFormModal
            initial={editing === 'new' ? null : editing}
            onClose={() => setEditing(null)}
            onSaved={() => {
              setEditing(null);
              list.refetch();
            }}
          />
        )}
      </ModalPresence>
    </>
  );
}

function RecurringFormModal({
  initial,
  onClose,
  onSaved,
}: {
  initial: RecurringInvoice | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [draft, setDraft] = useState<Draft>(() =>
    initial
      ? {
          ...initial,
          clientEmail: initial.clientEmail ?? '',
          clientAddress: initial.clientAddress ?? '',
          endOn: initial.endOn ?? '',
          notes: initial.notes ?? '',
          amount: String(initial.amount),
          dueDays: String(initial.dueDays),
        }
      : emptyDraft(),
  );
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) =>
    setDraft((d) => ({ ...d, [key]: value }));

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    const body = {
      ...draft,
      amount: Number(draft.amount.replace(',', '.')),
      dueDays: Number(draft.dueDays),
      clientEmail: draft.clientEmail || null,
      clientAddress: draft.clientAddress || null,
      endOn: draft.endOn || null,
      notes: draft.notes || null,
    };
    try {
      if (initial) await api.put(`/api/v1/recurring-invoices/${initial.id}`, body);
      else await api.post('/api/v1/recurring-invoices', body);
      onSaved();
    } catch (e) {
      toast.error(userMessage(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={initial ? 'Modifier la facture récurrente' : 'Nouvelle facture récurrente'}
    >
      <form className="flex flex-col gap-4" onSubmit={submit}>
        <Field label="Prestation" htmlFor="rec-label" required>
          <Input
            id="rec-label"
            required
            minLength={2}
            maxLength={200}
            placeholder="Contrat d'entretien annuel de la chaudière"
            value={draft.label}
            onChange={(e) => set('label', e.target.value)}
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Client" htmlFor="rec-client" required>
            <Input
              id="rec-client"
              required
              maxLength={200}
              value={draft.clientName}
              onChange={(e) => set('clientName', e.target.value)}
            />
          </Field>
          <Field label="E-mail du client" htmlFor="rec-email">
            <Input
              id="rec-email"
              type="email"
              value={draft.clientEmail ?? ''}
              onChange={(e) => set('clientEmail', e.target.value)}
            />
          </Field>
        </div>
        <Field label="Adresse du client" htmlFor="rec-address">
          <Input
            id="rec-address"
            maxLength={255}
            value={draft.clientAddress ?? ''}
            onChange={(e) => set('clientAddress', e.target.value)}
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Montant TTC par échéance" htmlFor="rec-amount" required>
            <Input
              id="rec-amount"
              required
              inputMode="decimal"
              value={draft.amount}
              onChange={(e) => set('amount', e.target.value)}
            />
          </Field>
          <Field label="Rythme" htmlFor="rec-freq">
            <Select
              id="rec-freq"
              value={draft.frequency}
              onChange={(e) => set('frequency', e.target.value as RecurringFrequency)}
            >
              {Object.entries(FREQUENCY_LABEL).map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Prochaine émission" htmlFor="rec-next" required>
            <Input
              id="rec-next"
              type="date"
              required
              min={initial ? undefined : today()}
              value={draft.nextOn}
              onChange={(e) => set('nextOn', e.target.value)}
            />
          </Field>
          <Field label="Fin (facultatif)" htmlFor="rec-end">
            <Input
              id="rec-end"
              type="date"
              min={draft.nextOn}
              value={draft.endOn ?? ''}
              onChange={(e) => set('endOn', e.target.value)}
            />
          </Field>
          <Field label="Échéance (jours)" htmlFor="rec-due">
            <Input
              id="rec-due"
              type="number"
              min={0}
              max={60}
              value={draft.dueDays}
              onChange={(e) => set('dueDays', e.target.value)}
            />
          </Field>
        </div>
        <Checkbox
          id="rec-send"
          label="Envoyer automatiquement chaque facture au client par e-mail"
          checked={draft.autoSend}
          onChange={(e) => set('autoSend', e.target.checked)}
        />
        {initial && (
          <Checkbox
            id="rec-active"
            label="Active (décocher pour mettre en pause)"
            checked={draft.active}
            onChange={(e) => set('active', e.target.checked)}
          />
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Annuler
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? 'Enregistrement…' : 'Enregistrer'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
