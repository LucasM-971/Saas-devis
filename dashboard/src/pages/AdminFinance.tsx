import { Link } from 'react-router-dom';
import { Table } from '@/components/AdminTable';
import { useEffect, useState, type FormEvent } from 'react';
import { api, userMessage } from '@/lib/api';
import { Card, CardHeader } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Button } from '@/components/ui/Button';
import { ErrorState, LoadingState } from '@/components/AsyncStates';

type Company = { id: number; name: string };
type Movement = { incomeCents: number; expenseCents: number };
type Finance = {
  stripeReady: boolean;
  goalCents: number;
  openingCents: number;
  balanceCents: number;
  sharedCents: number;
  forecast: (Movement & { month: string; balanceCents: number })[];
  clients: (Company & Movement)[];
  costs: { category: string; amountCents: number }[];
  months: (Movement & {
    month: number;
    starting: number;
    lost: number;
    trials: number;
    converted: number;
  })[];
  rules: {
    id: number;
    label: string;
    category: string;
    companyId: number | null;
    amountCents: number;
    vatCents: number;
    start: string;
    end: string | null;
  }[];
};
type BankRow = {
  category: string;
  date: string;
  label: string;
  amountCents: number;
  reference: string;
  key: string;
  duplicate: boolean;
  suspect: boolean;
};
const base = '/api/v1/admin';
const money = (n: number) =>
  (n / 100).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });
const rate = (a: number, b: number) =>
  b ? (a / b).toLocaleString('fr-FR', { style: 'percent', maximumFractionDigits: 1 }) : '—';
const date = (s: string) => s.split('-').reverse().join('/');
const today = () => new Date().toLocaleDateString('sv-SE');
const cents = (f: FormData, key: string) => Math.round(Number(f.get(key)) * 100);
const formStyle =
  'grid gap-3 items-end sm:grid-cols-2 lg:grid-cols-3 text-sm font-medium [&_input]:mt-1';
function Bar({ value, max }: { value: number; max: number }) {
  return (
    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
      <div
        className={value >= max ? 'h-full bg-emerald-600' : 'bg-brand-600 h-full'}
        style={{ width: Math.max(0, Math.min(100, (100 * value) / max)) + '%' }}
      />
    </div>
  );
}
type Save = (path: string, data: unknown) => Promise<void>;
function Performance({
  data,
  save,
  busy,
  year,
}: {
  data: Finance;
  save: Save;
  busy: boolean;
  year: number;
}) {
  const { goalCents, openingCents, months, costs } = data;
  const current = months.find((m) => m.month === new Date().getMonth() + 1);
  const total = months.reduce((s, m) => s + m.incomeCents, 0);
  const max = Math.max(1, ...costs.map((c) => c.amountCents));
  return (
    <>
      <Card>
        <CardHeader
          title="Trésorerie et objectifs"
          subtitle="Paramètres communs à tous les exercices."
        />
        <dl className="mb-5 grid gap-4 sm:grid-cols-3">
          {Object.entries({
            'Solde actuel': money(data.balanceCents),
            ['Recettes TTC · ' + year]: money(total),
            'Objectif mensuel atteint':
              year === new Date().getFullYear()
                ? rate(current?.incomeCents ?? 0, goalCents)
                : rate(total, goalCents * 12),
          }).map(([k, v], i) => (
            <div key={k}>
              <dt className="text-sm text-slate-500">
                {i === 2 && year !== new Date().getFullYear() ? 'Objectif annuel atteint' : k}
              </dt>
              <dd className="text-xl font-semibold">{v}</dd>
            </div>
          ))}
        </dl>
        <form
          className={formStyle}
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            void save('/settings', {
              goalCents: cents(f, 'goal'),
              openingCents: cents(f, 'opening'),
            });
          }}
        >
          <label>
            Objectif mensuel TTC (€)
            <Input
              type="number"
              step=".01"
              required
              min="0"
              name="goal"
              defaultValue={goalCents / 100}
            />
          </label>
          <label>
            Solde avant la première écriture (€)
            <Input
              type="number"
              step=".01"
              required
              name="opening"
              defaultValue={openingCents / 100}
            />
          </label>
          <Button loading={busy}>Enregistrer</Button>
        </form>
      </Card>
      <Card>
        <CardHeader
          title="Projection sur les six prochains mois"
          subtitle="Revenu mensuel récurrent estimé, charges programmées et moyenne des autres dépenses des trois derniers mois complets. La projection part du solde actuel."
        />
        <Table heads={['Mois', 'Recettes', 'Dépenses', 'Solde prévu']}>
          {data.forecast.map((m) => (
            <tr key={m.month}>
              <td>{date(m.month)}</td>
              <td>{money(m.incomeCents)}</td>
              <td>{money(m.expenseCents)}</td>
              <td
                className={
                  m.balanceCents < 0
                    ? 'font-semibold text-rose-700'
                    : 'text-brand-700 font-semibold'
                }
              >
                {money(m.balanceCents)}
              </td>
            </tr>
          ))}
        </Table>
      </Card>
      <Card>
        <CardHeader
          title={'Activité mensuelle · ' + year}
          subtitle="Résiliations parmi les abonnés payants en début de mois. Conversion des entreprises inscrites ce mois-là ayant atteint le statut actif à ce jour. Historique limité aux statuts observés."
        />
        <Table
          heads={['Mois', 'Recettes TTC', 'Objectif', 'Dépenses TTC', 'Résiliations', 'Conversion']}
        >
          {months.map((m) => (
            <tr key={m.month}>
              <td className="capitalize">
                {new Date(year, m.month - 1, 1).toLocaleString('fr-FR', { month: 'long' })}
              </td>
              <td>{money(m.incomeCents)}</td>
              <td className="min-w-28">
                {rate(m.incomeCents, goalCents)}
                {goalCents > 0 && <Bar value={m.incomeCents} max={goalCents} />}
              </td>
              <td>{money(m.expenseCents)}</td>
              <td>
                {m.lost}/{m.starting} · {rate(m.lost, m.starting)}
              </td>
              <td>
                {m.converted}/{m.trials} · {rate(m.converted, m.trials)}
              </td>
            </tr>
          ))}
        </Table>
      </Card>
      <div className="grid gap-4 xl:grid-cols-[2fr_1fr]">
        <Card className="min-w-0">
          <CardHeader
            action={
              <Link className="text-brand-700 text-sm font-medium hover:underline" to="?section=ai">
                Voir la marge après consommation IA →
              </Link>
            }
            title={'Marge directe HT du journal · ' + year}
            subtitle={
              'Écritures affectées uniquement. Charges non affectées hors calcul : ' +
              money(data.sharedCents) +
              '.'
            }
          />
          <Table heads={['Entreprise', 'Recettes', 'Charges', 'Marge', 'Taux']}>
            {[...data.clients]
              .sort((a, b) => b.incomeCents - b.expenseCents - a.incomeCents + a.expenseCents)
              .map((c) => {
                const margin = c.incomeCents - c.expenseCents;
                return (
                  <tr key={c.id}>
                    <td>{c.name}</td>
                    <td>{money(c.incomeCents)}</td>
                    <td>{money(c.expenseCents)}</td>
                    <td className={margin < 0 ? 'text-rose-700' : 'font-semibold'}>
                      {money(margin)}
                    </td>
                    <td>{rate(margin, c.incomeCents)}</td>
                  </tr>
                );
              })}
          </Table>
        </Card>
        <Card>
          <CardHeader title={'Charges HT · ' + year} />
          {!costs.length && 'Aucune dépense.'}
          {costs.map((c) => (
            <div key={c.category} className="mb-4 text-sm">
              <div className="flex flex-wrap justify-between gap-2">
                <span className="break-all">{c.category}</span>
                <strong>{money(c.amountCents)}</strong>
              </div>
              <Bar value={c.amountCents} max={max} />
            </div>
          ))}
        </Card>
      </div>
    </>
  );
}
function Bank() {
  const [rows, setRows] = useState<(BankRow & { selected: boolean; vat: string })[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const selected = rows.filter((r) => r.selected);
  async function preview(file: File) {
    setRows([]);
    setBusy(true);
    setMessage('');
    try {
      const result = await api.upload<{ rows: BankRow[] }>(base + '/bank/preview', file);
      setRows(
        result.rows.map((r) => ({
          ...r,
          selected: !r.duplicate && !r.suspect,
          category: r.category || 'Banque',
          vat: '0',
        })),
      );
      if (!result.rows.length) setMessage('Aucune opération.');
    } catch (err) {
      setMessage(userMessage(err) + ' Vérifiez le format du CSV.');
    } finally {
      setBusy(false);
    }
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const result = await api.post<{ imported: number }>(base + '/bank/import', {
        rows: selected.map((r) => ({
          date: r.date,
          label: r.label,
          key: r.key,
          amountCents: r.amountCents,
          reference: r.reference,
          duplicate: r.duplicate,
          suspect: r.suspect,
          category: r.category.trim(),
          vatCents: Math.round(Number(r.vat) * 100),
        })),
      });
      setRows([]);
      setMessage(result.imported + ' opération(s) ajoutée(s) au journal.');
    } catch (err) {
      setMessage(userMessage(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card>
      <CardHeader
        title="Importer un relevé bancaire"
        subtitle="CSV UTF-8 de 1 000 lignes maximum. Date au format JJ/MM/AAAA ou AAAA-MM-JJ, montant signé en euros, référence facultative."
      />
      <code className="mb-3 block bg-slate-50 p-3 text-xs break-all">
        date;libellé;montant;référence
        <br />
        15/04/2026;Hébergement;-24,90;FAC-0426
      </code>
      <Input
        type="file"
        aria-label="Relevé CSV"
        accept=".csv"
        disabled={busy}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void preview(f);
        }}
      />
      <p className="text-brand-700 my-3 text-sm" role="status">
        {busy ? 'Traitement en cours…' : message}
      </p>
      {!!rows.length && (
        <form onSubmit={submit}>
          <p className="mb-3 text-sm text-slate-600">
            Les doublons détectés sont bloqués et les opérations similaires sont décochées. Vérifiez
            les virements Stripe, les charges programmées et les catégories suggérées. Indiquez la
            TVA en euros, positive même pour un débit.
          </p>
          <Button
            type="button"
            className="mb-3"
            variant="secondary"
            disabled={busy}
            onClick={() =>
              setRows(
                rows.map((r) => ({
                  ...r,
                  selected: !selected.length && !r.duplicate && !r.suspect,
                })),
              )
            }
          >
            {selected.length ? 'Tout décocher' : 'Cocher les lignes sans alerte'}
          </Button>
          <Table
            heads={[
              'Retenir',
              'Date',
              'Libellé',
              'Référence',
              'Montant',
              'Contrôle',
              'Catégorie',
              'TVA (€)',
            ]}
          >
            {rows.map((r, i) => (
              <tr key={i}>
                <td>
                  <input
                    aria-label={'Retenir la ligne ' + (i + 1)}
                    type="checkbox"
                    checked={r.selected}
                    disabled={busy || r.duplicate}
                    onChange={() =>
                      setRows(rows.map((x) => (x === r ? { ...x, selected: !x.selected } : x)))
                    }
                  />
                </td>
                <td>{date(r.date)}</td>
                <td>{r.label}</td>
                <td>{r.reference}</td>
                <td>{money(r.amountCents)}</td>
                <td className="text-amber-700">
                  {r.duplicate ? 'Déjà importée' : r.suspect ? 'Doublon possible' : '—'}
                </td>
                <td>
                  <Input
                    className="min-w-36"
                    aria-label={'Catégorie ligne ' + (i + 1)}
                    list="categories"
                    required
                    maxLength={60}
                    value={r.category}
                    disabled={busy || !r.selected}
                    onChange={(e) =>
                      setRows(rows.map((x) => (x === r ? { ...x, category: e.target.value } : x)))
                    }
                  />
                </td>
                <td>
                  <Input
                    className="min-w-28"
                    type="number"
                    step="0.01"
                    min="0"
                    max={Math.abs(r.amountCents) / 100}
                    required
                    aria-label={'TVA ligne ' + (i + 1)}
                    disabled={busy || !r.selected}
                    value={r.vat}
                    onChange={(e) =>
                      setRows(rows.map((x) => (x === r ? { ...x, vat: e.target.value } : x)))
                    }
                  />
                </td>
              </tr>
            ))}
          </Table>
          <Button
            className="mt-4"
            disabled={busy || !selected.length || selected.some((r) => !r.category.trim())}
          >
            Importer la sélection ({selected.length})
          </Button>
        </form>
      )}
    </Card>
  );
}
function Automation({
  data,
  save,
  busy,
  companies,
}: {
  data: Finance;
  save: Save;
  busy: boolean;
  companies: Company[];
}) {
  const [error, setError] = useState('');
  function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const amountCents = cents(f, 'amount'),
      vatCents = cents(f, 'vat');
    if (vatCents > amountCents) return setError('La TVA dépasse le TTC.');
    const start = String(f.get('start')),
      end = String(f.get('end'));
    if (end && end < start) return setError('La fin doit suivre le début.');
    if (
      start < today() &&
      !confirm('Créer aussi les dépenses déjà échues depuis le ' + date(start) + ' ?')
    )
      return;
    setError('');
    void save('/rules', {
      amountCents,
      vatCents,
      label: f.get('label'),
      category: f.get('category'),
      companyId: Number(f.get('company')) || null,
      start,
      end: end || null,
    });
  }
  return (
    <>
      <Card>
        <CardHeader
          title="Abonnements Stripe"
          subtitle="Paiements et remboursements en euros reçus par webhook. Aucun rattrapage des anciennes transactions."
          action={
            <span className={data.stripeReady ? 'text-emerald-700' : 'text-amber-700'}>
              {data.stripeReady ? 'Clés configurées' : 'Configuration requise'}
            </span>
          }
        />
        <p className="text-sm break-words">
          Événements à activer dans Stripe : invoice.payment_succeeded, charge.refunded et
          refund.updated pour le suivi des remboursements en attente.
        </p>
      </Card>
      <Card>
        <CardHeader
          title="Programmer une dépense mensuelle"
          subtitle="Une écriture par mois à la date anniversaire, ou le dernier jour du mois. Rattrapage des échéances passées sur cinq ans maximum."
        />
        <datalist id="categories">
          {['IA', 'Hébergement', 'Abonnements', 'Logiciels', 'Frais bancaires'].map((c) => (
            <option key={c}>{c}</option>
          ))}
        </datalist>
        <form className={formStyle} onSubmit={create}>
          <label>
            Libellé
            <Input name="label" required maxLength={160} />
          </label>
          <label>
            Catégorie
            <Input
              name="category"
              list="categories"
              required
              maxLength={60}
              placeholder="IA, hébergement…"
            />
          </label>
          <label>
            Entreprise
            <Select name="company">
              <option value="">Charge commune</option>
              {companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </label>
          <label>
            Montant TTC (€)
            <Input name="amount" required type="number" step=".01" min=".01" />
          </label>
          <label>
            Dont TVA (€)
            <Input name="vat" required type="number" step=".01" min="0" defaultValue="0" />
          </label>
          <label>
            Première échéance
            <Input name="start" type="date" defaultValue={today()} required />
          </label>
          <label>
            Fin incluse (facultatif)
            <Input name="end" type="date" />
          </label>
          <Button loading={busy}>Programmer</Button>
        </form>
        {error && (
          <p role="alert" className="text-rose-700">
            {error}
          </p>
        )}
        {!!data.rules.length && (
          <div className="mt-5">
            <Table heads={['Dépense', 'Catégorie', 'Entreprise', 'TTC', 'Début', 'Fin', 'Action']}>
              {data.rules.map((r) => (
                <tr key={r.id}>
                  <td>{r.label}</td>
                  <td>{r.category}</td>
                  <td>{companies.find((c) => c.id === r.companyId)?.name ?? 'Commune'}</td>
                  <td>{money(r.amountCents)}</td>
                  <td>{date(r.start)}</td>
                  <td>{r.end ? date(r.end) : '—'}</td>
                  <td>
                    {r.end && r.end <= today() ? (
                      'Terminée'
                    ) : (
                      <Button
                        variant="secondary"
                        disabled={busy}
                        onClick={() => {
                          if (confirm('Arrêter les prochaines échéances de ' + r.label + ' ?'))
                            void save('/rules/' + r.id + '/stop', {});
                        }}
                      >
                        Arrêter
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </Table>
          </div>
        )}
      </Card>
      <Bank />
    </>
  );
}
export function AdminFinance({
  automation,
  revision,
  companies,
}: {
  automation: boolean;
  revision: number;
  companies: Company[];
}) {
  const [year, setYear] = useState(new Date().getFullYear());
  const [version, setVersion] = useState(0);
  const [data, setData] = useState<Finance | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    api
      .get<Finance>(base + '/finance?year=' + year)
      .then((d) => {
        if (active) {
          setData(d);
          setError('');
        }
      })
      .catch((e) => {
        if (active) setError(userMessage(e));
      });
    return () => {
      active = false;
    };
  }, [revision, year, version]);
  async function save(path: string, body: unknown) {
    setBusy(true);
    setMessage('');
    try {
      await api.post(base + path, body);
      setData(null);
      setVersion((v) => v + 1);
      setMessage('Modifications enregistrées.');
    } catch (err) {
      setMessage(userMessage(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="space-y-4 tabular-nums">
      {!automation && (
        <label className="flex items-center gap-3 text-sm font-medium">
          Année
          <Select
            value={year}
            disabled={busy}
            onChange={(e) => {
              setData(null);
              setMessage('');
              setYear(Number(e.target.value));
            }}
          >
            {Array.from({ length: 101 }, (_, i) => (
              <option key={i}>{2100 - i}</option>
            ))}
          </Select>
        </label>
      )}
      {message && (
        <p role="status" className="text-sm font-medium">
          {message}
        </p>
      )}
      {error ? (
        <ErrorState
          message={error}
          onRetry={() => {
            setError('');
            setVersion((v) => v + 1);
          }}
        />
      ) : !data ? (
        <LoadingState />
      ) : automation ? (
        <Automation data={data} busy={busy} save={save} companies={companies} />
      ) : (
        <Performance data={data} busy={busy} save={save} year={year} />
      )}
    </section>
  );
}
