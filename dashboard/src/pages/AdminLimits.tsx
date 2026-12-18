import { useState, useEffect, useCallback, useRef, type FormEvent } from 'react';
import { Table } from '@/components/AdminTable';
import { Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { LoadingState, ErrorState } from '@/components/AsyncStates';
import { api, userMessage } from '@/lib/api';

const names = { gratuit: 'Gratuit', essentiel: 'Essentiel', pro: 'Pro' };
type Plan = keyof typeof names;
type Policy = {
  plan: Plan;
  budgetCents: number | null;
  tokenLimit: number | null;
  warnPercent: number;
  block: boolean;
  marginAlerts: boolean;
};
type Company = {
  id: number;
  name: string;
  plan: Plan;
  tokens: number;
  costEur: number;
  marginEur: number | null;
  incomeCents: number;
  incomplete: boolean;
  blocked: boolean;
  alerts: { kind: string; severity: 'warning' | 'critical' | 'info'; message: string }[];
};
type Report = {
  month: string;
  plans: Policy[];
  companies: Company[];
  emailEnabled: boolean;
  emailAvailable: boolean;
};
const base = '/api/v1/admin/ai/';
const eur = (n: number) =>
  n.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 6 });
const number = (n: number) => n.toLocaleString('fr-FR');

function Editor({
  policy,
  companies,
  save,
}: {
  policy: Policy;
  companies: Company[];
  save: (policy: Policy) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const clients = companies.filter((c) => c.plan === policy.plan);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const budgetCents = form.get('budget') ? Math.round(Number(form.get('budget')) * 100) : null;
    const tokenLimit = Number(form.get('tokens')) || null;
    const block = form.has('block');
    setMessage('');
    setError('');
    if (block && !budgetCents && !tokenLimit)
      return setError('Fixez au moins un plafond pour activer le blocage.');
    if (block) {
      const impacted = clients.filter(
        (c) =>
          (budgetCents && c.costEur >= budgetCents / 100) || (tokenLimit && c.tokens >= tokenLimit),
      );
      if (
        !window.confirm(
          'Appliquer le blocage à l’offre ' +
            names[policy.plan] +
            ' ? ' +
            impacted.length +
            ' entreprise(s) au plafond sur ' +
            clients.length +
            '.' +
            (impacted.length
              ? '\n' +
                impacted
                  .slice(0, 8)
                  .map((c) => c.name)
                  .join(', ') +
                (impacted.length > 8 ? '…' : '')
              : ''),
        )
      )
        return;
    }
    setBusy(true);
    try {
      await save({
        plan: policy.plan,
        budgetCents,
        tokenLimit,
        warnPercent: Number(form.get('warn')),
        block,
        marginAlerts: form.has('margin'),
      });
      setMessage('Réglages enregistrés.');
    } catch (e) {
      setError(userMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card>
      <CardHeader title={names[policy.plan]} subtitle={clients.length + ' entreprise(s)'} />
      <form
        onSubmit={submit}
        onChange={() => {
          setMessage('');
          setError('');
        }}
      >
        <fieldset disabled={busy} className="min-w-0 space-y-3 text-sm [&>label]:block">
          <label>
            Budget IA (€)
            <Input
              type="number"
              min=".01"
              max="1000000"
              step=".01"
              placeholder="Sans plafond"
              name="budget"
              defaultValue={policy.budgetCents === null ? '' : policy.budgetCents / 100}
            />
          </label>
          <label>
            Tokens par mois
            <Input
              name="tokens"
              type="number"
              min="1"
              max="10000000000"
              step="1"
              placeholder="Sans plafond"
              defaultValue={policy.tokenLimit ?? ''}
            />
          </label>
          <label>
            Seuil d’alerte (%)
            <Input
              name="warn"
              required
              type="number"
              min="1"
              max="99"
              defaultValue={policy.warnPercent}
            />
          </label>
          <label>
            <input name="margin" type="checkbox" defaultChecked={policy.marginAlerts} /> Alerter en
            cas de perte
          </label>
          <label>
            <input name="block" type="checkbox" defaultChecked={policy.block} /> Bloquer l’IA à 100
            %
          </label>
          <Button className="w-full" loading={busy}>
            Enregistrer · {names[policy.plan]}
          </Button>
          {message && (
            <p role="status" className="text-emerald-700">
              {message}
            </p>
          )}
          {error && (
            <p role="alert" className="text-rose-700">
              {error}
            </p>
          )}
        </fieldset>
      </form>
    </Card>
  );
}

function Gauge({
  value,
  max,
  warn,
  money = false,
}: {
  value: number;
  max: number | null;
  warn: number;
  money?: boolean;
}) {
  const format = money ? eur : number;
  const percent = max ? (100 * value) / max : 0;
  return (
    <div className="min-w-32">
      {format(value)} <span className="text-slate-500">/ {max ? format(max) : 'illimité'}</span>
      {max !== null && (
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
          <div
            className={
              percent >= 100
                ? 'h-full bg-rose-600'
                : percent >= warn
                  ? 'h-full bg-amber-500'
                  : 'bg-brand-600 h-full'
            }
            style={{ width: Math.min(100, percent) + '%' }}
          />
        </div>
      )}
    </div>
  );
}

export function AdminLimits({ revision, refresh }: { revision: number; refresh: () => void }) {
  const [data, setData] = useState<Report>();
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('');
  const [plan, setPlan] = useState('');
  const [busy, setBusy] = useState(false);
  const version = useRef(0);
  const reload = useCallback(async () => {
    const id = ++version.current;
    try {
      const report = await api.get<Report>(base + 'limits');
      if (id === version.current) {
        setData(report);
        setError('');
      }
    } catch (e) {
      if (id === version.current) setError(userMessage(e));
    }
  }, []);
  useEffect(() => {
    const first = window.setTimeout(reload, 0);
    const timer = window.setInterval(reload, 60000);
    return () => {
      clearInterval(timer);
      clearTimeout(first);
    };
  }, [reload, revision]);
  async function save(p: Policy) {
    await api.put(base + 'limits/' + p.plan, p);
    refresh();
    await reload();
  }
  async function toggle(enabled: boolean) {
    setBusy(true);
    try {
      await api.put(base + 'notifications', { enabled });
      await reload();
    } catch (e) {
      setError(userMessage(e));
    } finally {
      setBusy(false);
    }
  }
  if (!data) return error ? <ErrorState message={error} onRetry={reload} /> : <LoadingState />;
  const { companies, plans } = data;
  const rows = companies
    .filter(
      (c) =>
        (!plan || plan === c.plan) &&
        c.name.toLowerCase().includes(search.trim().toLowerCase()) &&
        (!filter ||
          (filter === 'blocked'
            ? c.blocked
            : filter === 'loss'
              ? (c.marginEur ?? 0) < 0
              : c.alerts.length)),
    )
    .sort(
      (a, b) =>
        Number(b.blocked) - Number(a.blocked) ||
        b.alerts.length - a.alerts.length ||
        b.costEur - a.costEur,
    );
  return (
    <section className="space-y-4 tabular-nums">
      {error && (
        <p role="alert" className="text-rose-700">
          {error} Dernières données disponibles affichées.
        </p>
      )}
      <Card>
        <CardHeader
          title={'Surveillance IA · ' + data.month}
          subtitle="Mois civil UTC · Actualisation chaque minute"
        />
        <dl className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
          {Object.entries({
            'Coût IA estimé': eur(companies.reduce((n, c) => n + c.costEur, 0)),
            'Entreprises en alerte': companies.filter((c) => c.alerts.length).length,
            'Marges négatives': companies.filter((c) => (c.marginEur ?? 0) < 0).length,
            'IA bloquée': companies.filter((c) => c.blocked).length,
          }).map(([label, v]) => (
            <div key={label} className="bg-brand-50 rounded-xl p-3">
              <dt className="text-xs text-slate-600">{label}</dt>
              <dd className="mt-1 text-lg font-semibold [overflow-wrap:anywhere]">{v}</dd>
            </div>
          ))}
        </dl>
        {companies.some((c) => c.incomplete) && (
          <p className="mb-3 text-sm text-amber-800">
            Données partielles. Les totaux excluent les coûts inconnus.
          </p>
        )}
        <div className="mb-3 grid gap-2 sm:grid-cols-3">
          <Input
            type="search"
            aria-label="Entreprise"
            placeholder="Rechercher une entreprise"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <Select aria-label="Offre" value={plan} onChange={(e) => setPlan(e.target.value)}>
            <option value="">Toutes les offres</option>
            {plans.map((p) => (
              <option key={p.plan} value={p.plan}>
                {names[p.plan]}
              </option>
            ))}
          </Select>
          <Select aria-label="État" value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="">Tous les états</option>
            <option value="alert">En alerte</option>
            <option value="loss">Marge négative</option>
            <option value="blocked">IA bloquée</option>
          </Select>
        </div>
        {rows.length ? (
          <Table
            heads={['Entreprise', 'Coût IA', 'Tokens', 'Recettes HT', 'Marge estimée', 'Alertes']}
          >
            {rows.map((c) => {
              const p = plans.find((p) => p.plan === c.plan)!;
              return (
                <tr key={c.id}>
                  <td>
                    <strong>{c.name}</strong>
                    <div className="text-xs text-slate-600">
                      {names[c.plan]} {c.blocked && <b className="text-rose-700">· IA bloquée</b>}
                    </div>
                  </td>
                  <td>
                    <Gauge
                      value={c.costEur}
                      max={p.budgetCents === null ? null : p.budgetCents / 100}
                      money
                      warn={p.warnPercent}
                    />
                  </td>
                  <td>
                    <Gauge value={c.tokens} max={p.tokenLimit} warn={p.warnPercent} />
                  </td>
                  <td>{c.incomeCents ? eur(c.incomeCents / 100) : 'Aucune recette'}</td>
                  <td className={(c.marginEur ?? 0) < 0 ? 'text-rose-700' : ''}>
                    {c.marginEur === null || c.incomplete ? '—' : eur(c.marginEur)}
                  </td>
                  <td className="min-w-56 text-left whitespace-normal">
                    {c.incomplete && <p className="text-amber-800">Suivi incomplet</p>}
                    {c.alerts.length
                      ? c.alerts.map((a) => (
                          <p
                            key={a.kind}
                            className={
                              a.severity === 'critical'
                                ? 'text-rose-700'
                                : a.severity === 'warning'
                                  ? 'text-amber-800'
                                  : 'text-slate-600'
                            }
                          >
                            {a.message}
                          </p>
                        ))
                      : '—'}
                  </td>
                </tr>
              );
            })}
          </Table>
        ) : (
          <p>Aucune entreprise pour ces filtres.</p>
        )}
        <p className="mt-3 text-xs text-slate-600">
          La marge déduit des recettes HT les charges affectées hors catégorie IA et le coût IA
          estimé. Une recette en attente peut expliquer une perte provisoire.
        </p>
      </Card>
      <div>
        <h2 className="font-semibold">Plafonds mensuels par entreprise</h2>
        <p className="mt-1 text-sm text-slate-600">
          L’offre actuelle s’applique à toute la consommation du mois. Laissez un champ vide pour
          retirer son plafond. Le blocage facultatif empêche les prochains appels dès qu’un plafond
          est atteint. Un appel en cours peut le dépasser. Une perte seule ne bloque jamais l’IA.
        </p>
      </div>
      <div className="grid gap-3 xl:grid-cols-3">
        {plans.map((p) => (
          <Editor key={p.plan} policy={p} companies={companies} save={save} />
        ))}
      </div>
      <Card>
        <CardHeader
          title="Récapitulatif par e-mail"
          subtitle={
            data.emailAvailable
              ? 'Nouvelles alertes vérifiées toutes les 15 minutes. Un envoi par motif, entreprise et mois à votre adresse vérifiée.'
              : 'Indisponible sur le compte de développement ou sans messagerie configurée. Les alertes restent visibles ici.'
          }
        />
        <label className="text-sm">
          <input
            type="checkbox"
            checked={data.emailEnabled}
            disabled={!data.emailAvailable || busy}
            onChange={(e) => toggle(e.target.checked)}
          />{' '}
          Recevoir mes alertes par e-mail
        </label>
      </Card>
    </section>
  );
}
