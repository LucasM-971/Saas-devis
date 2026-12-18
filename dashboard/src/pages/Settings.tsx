import { PushSettings } from '@/components/PushSettings';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { QuoteReminderSettings } from '@/components/QuoteReminderSettings';
import { Bell, Mail, Check, Plus, Trash2, UserRound, Wand2 } from '@/lib/icons';
import { PageHeader } from '@/components/PageHeader';
import { Pagination, usePagination } from '@/components/Pagination';
import { Tabs, type Tab } from '@/components/Tabs';
import { CustomActivityField } from '@/components/CustomActivityField';
import { TradePicker } from '@/components/TradePicker';
import { TwoFactorSettings } from '@/components/TwoFactorSettings';
import { EmailChangeSettings } from '@/components/EmailChangeSettings';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader } from '@/components/ui/Card';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Toggle } from '@/components/ui/Toggle';
import { useAuth } from '@/hooks/useAuth';
import { useApi } from '@/hooks/useApi';
import { api, userMessage } from '@/lib/api';
import { toast } from '@/lib/toast';
import { mergeCatalog, presetCatalog } from '@/lib/catalog';
import { getTrade, type CatalogItem, type TradeId } from '@/lib/trades';
import { UNIT_OPTIONS, unitLabel } from '@/lib/units';
import {
  legalCompanySchema,
  profileSchema,
  type LegalCompanyValues,
  type ProfileValues,
} from '@/lib/validation/settings';

const TABS: Tab[] = [
  { id: 'profil', label: 'Profil', icon: UserRound },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'donnees', label: 'Données', icon: Trash2 },
];

function uid() {
  return Math.random().toString(36).slice(2, 9);
}

export default function Settings() {
  // Onglet piloté par ?tab=
  const [params, setParams] = useSearchParams();
  const requested = params.get('tab');
  const { activeMembership, user } = useAuth();
  const tabs = activeMembership?.role === 'owner' || activeMembership?.role === 'admin'
    ? [...TABS, { id: 'relances', label: 'Relances', icon: Mail }]
    : TABS;
  const tab = tabs.some((t) => t.id === requested) ? (requested as string) : 'profil';
  const setTab = (id: string) => setParams(id === 'profil' ? {} : { tab: id }, { replace: true });
  // Remonte les sections liées à l'entreprise quand on change d'espace actif.
  const companyKey = activeMembership?.company.id ?? 'none';

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Réglages" />
      <div
        data-tour="settings-tabs"
        role="group"
        aria-label="Section des réglages"
        className="mb-5"
      >
        <Tabs
          tabs={tabs}
          active={tab}
          onChange={setTab}
          className="max-sm:mx-0 max-sm:px-0 max-sm:[&_button]:flex-1 max-sm:[&_button]:justify-center max-sm:[&_button]:px-1 max-sm:[&_button]:text-xs max-sm:[&_svg]:hidden"
        />
      </div>

      {tab === 'profil' && (
        <div className="flex flex-col gap-6">
          <ProfileSection key={user?.email} />
          <EmailChangeSettings />
          <TwoFactorSettings />
        </div>
      )}
      {tab === 'notifications' && <div className="space-y-6"><PushSettings key={user?.id} /><NotificationsSection /></div>}
      {tab === 'relances' && <QuoteReminderSettings key={companyKey} />}
      {tab === 'donnees' && <DataSection key={`d-${companyKey}`} />}
    </div>
  );
}

// État de sauvegarde partagé par les formulaires (appel API réel + confirmation).
function useSave(action: () => Promise<void>) {
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const setError = (msg: string) => {
    toast.error(msg);
  };
  const save = async () => {
    setSaved(false);
    setSaving(true);
    try {
      await action();
      setSaved(true);
    } catch (e) {
      setError(userMessage(e));
    } finally {
      setSaving(false);
    }
  };
  return { saving, saved, save };
}

function SaveRow({ saved, saving }: { saved: boolean; saving: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button type="submit" loading={saving}>
        Enregistrer
      </Button>
      {saved && (
        <span className="inline-flex items-center gap-1.5 text-sm text-emerald-600">
          <Check className="size-4" />
          Modifications enregistrées
        </span>
      )}
    </div>
  );
}

function ProfileSection() {
  const { user, refreshSession } = useAuth();
  const {
    register,
    handleSubmit,
    getValues,
    formState: { errors },
  } = useForm<ProfileValues>({
    resolver: zodResolver(profileSchema),
    defaultValues: { name: user?.name ?? '', email: user?.email ?? '' },
  });

  const { saving, saved, save } = useSave(async () => {
    // Le nom complet saisi est découpé en prénom + nom pour l'API.
    const [first, ...rest] = getValues('name').trim().split(/\s+/);
    await api.patch('/api/v1/auth/me', { first_name: first ?? '', last_name: rest.join(' ') });
    await refreshSession();
  });

  return (
    <Card data-tour="profile-form">
      <CardHeader title="Informations personnelles" />
      <form onSubmit={handleSubmit(save)} className="flex flex-col gap-4" noValidate>
        <Field label="Nom complet" htmlFor="name" required error={errors.name?.message}>
          <Input id="name" invalid={!!errors.name} {...register('name')} />
        </Field>
        <Field
          label="Email"
          htmlFor="email"
          required
          error={errors.email?.message}
          hint="Pour la modifier, utilisez la section « Adresse e-mail » ci-dessous."
        >
          <Input id="email" type="email" disabled invalid={!!errors.email} {...register('email')} />
        </Field>
        <SaveRow saved={saved} saving={saving} />
      </form>
    </Card>
  );
}

export function CompanySection() {
  const { activeMembership, refreshSession } = useAuth();
  const company = activeMembership?.company;
  const {
    register,
    handleSubmit,
    getValues,
    formState: { errors },
  } = useForm<LegalCompanyValues>({
    resolver: zodResolver(legalCompanySchema),
    values: {
      name: company?.name ?? '',
      address: company?.address ?? '',
      siret: company?.siret ?? '',
      legalForm: company?.legalForm ?? '',
      shareCapital: company?.shareCapital ?? '',
      rcsRm: company?.rcsRm ?? '',
      vatNumber: company?.vatNumber ?? '',
      vatExempt: company?.vatExempt ?? false,
      insuranceName: company?.insuranceName ?? '',
      insuranceCoverage: company?.insuranceCoverage ?? '',
    },
  });

  const { saving, saved, save } = useSave(async () => {
    await api.patch('/api/v1/companies/current', legalCompanySchema.parse(getValues()));
    await refreshSession();
  });

  return (
    <Card>
      <CardHeader title="Identité sur les devis et factures" />
      <form onSubmit={handleSubmit(save)} className="flex flex-col gap-5" noValidate>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Nom ou dénomination sociale" htmlFor="cname" required error={errors.name?.message}
            hint="En entreprise individuelle, indiquez vos prénom et nom suivis de EI.">
            <Input id="cname" invalid={!!errors.name} {...register('name')} />
          </Field>
          <Field label="SIREN ou SIRET" htmlFor="siret" required error={errors.siret?.message}
            hint="9 chiffres pour le SIREN ou 14 pour le SIRET.">
            <Input id="siret" inputMode="numeric" invalid={!!errors.siret} {...register('siret')} />
          </Field>
          <Field label="Adresse complète de l’entreprise" htmlFor="address" required
            className="sm:col-span-2" error={errors.address?.message}>
            <Input id="address" invalid={!!errors.address} {...register('address')} />
          </Field>
        </div>
        <fieldset className="grid gap-4 sm:grid-cols-2">
          <legend className="mb-3 text-sm font-semibold">Selon votre statut et votre régime fiscal</legend>
          <Field label="Forme juridique de la société" htmlFor="legalForm">
            <Input id="legalForm" placeholder="SAS, SARL…" {...register('legalForm')} />
          </Field>
          <Field label="Capital social de la société" htmlFor="shareCapital">
            <Input id="shareCapital" placeholder="5 000 €" {...register('shareCapital')} />
          </Field>
          <Field label="Immatriculation au RCS pour les commerçants" htmlFor="rcsRm">
            <Input id="rcsRm" placeholder="RCS Paris 900 123 456" {...register('rcsRm')} />
          </Field>
          <Field label="N° de TVA intracommunautaire" htmlFor="vatNumber">
            <Input id="vatNumber" placeholder="FR12900123456" {...register('vatNumber')} />
          </Field>
          <label className="flex items-center gap-3 text-sm sm:col-span-2">
            <input type="checkbox" className="accent-brand-600 size-4" {...register('vatExempt')} />
            Franchise en base de TVA (article 293 B du CGI)
          </label>
        </fieldset>
        <fieldset className="grid gap-4 sm:grid-cols-2">
          <legend className="mb-3 text-sm font-semibold">Si la garantie décennale est obligatoire pour votre activité</legend>
          <Field label="Nom et coordonnées de l’assureur" htmlFor="insuranceName" error={errors.insuranceName?.message}>
            <Input id="insuranceName" {...register('insuranceName')} />
          </Field>
          <Field label="Couverture géographique" htmlFor="insuranceCoverage" error={errors.insuranceCoverage?.message}>
            <Input id="insuranceCoverage" {...register('insuranceCoverage')} />
          </Field>
        </fieldset>
        <SaveRow saved={saved} saving={saving} />
      </form>
    </Card>
  );
}

// Choix des métiers et grille tarifaire.
export function CatalogSection() {
  const { activeMembership, refreshSession } = useAuth();
  const company = activeMembership?.company;
  // Repli sur `metier` pour les sessions enregistrées avant le multi-métiers.
  const companyMetiers = company?.metiers ?? (company?.metier ? [company.metier] : []);

  const {
    data: apiItems,
    loading,
    error: loadError,
  } = useApi<CatalogItem[]>('/api/v1/pricing/items');
  const [metiers, setMetiers] = useState<TradeId[]>(companyMetiers);
  const [customActivity, setCustomActivity] = useState(company?.customActivity ?? '');
  const [draftChoices, setDraftChoices] = useState<(TradeId | 'autre')[]>(
    customActivity ? [...companyMetiers, 'autre'] : companyMetiers,
  );
  const [draftActivity, setDraftActivity] = useState(customActivity);
  const [savingMetiers, setSavingMetiers] = useState(false);
  const hasSelection = metiers.length > 0 || !!customActivity;
  const hasCustomChoice = draftChoices.includes('autre');
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [pageSize, setPageSize] = useState(10);
  const pager = usePagination(items, pageSize);
  const [saved, setSaved] = useState(false);
  const setSaveError = (msg: string) => {
    toast.error(msg);
  };
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [editingMetier, setEditingMetier] = useState(false);

  // Initialise la grille depuis l'API (une fois chargée).
  useEffect(() => {
    if (apiItems) setItems(apiItems);
  }, [apiItems]);

  const touch = () => {
    setSaved(false);
    setDirty(true);
  };

  const applyMetiers = async () => {
    const nextMetiers = draftChoices.filter((id) => id !== 'autre');
    const nextActivity = hasCustomChoice ? draftActivity.trim() : null;
    const added = nextMetiers.filter((id) => !metiers.includes(id));
    setSavingMetiers(true);
    try {
      await api.patch('/api/v1/companies/current', {
        ...(nextMetiers.join() !== metiers.join() ? { metiers: nextMetiers } : {}),
        customActivity: nextActivity,
      });
      setMetiers(nextMetiers);
      setCustomActivity(nextActivity ?? '');
      setEditingMetier(false);
      if (added.length > 0) {
        setItems((prev) => added.reduce((acc, id) => mergeCatalog(acc, presetCatalog(id)), prev));
        touch();
      }
      await refreshSession();
    } catch (e) {
      setSaveError(userMessage(e));
    } finally {
      setSavingMetiers(false);
    }
  };

  const loadPreset = () => {
    setItems((prev) => metiers.reduce((acc, id) => mergeCatalog(acc, presetCatalog(id)), prev));
    touch();
  };

  const updateItem = (id: string, patch: Partial<CatalogItem>) => {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
    touch();
  };
  const addItem = () => {
    setItems((prev) => [...prev, { id: uid(), label: '', unit: 'unit', unitPrice: 0 }]);
    pager.setPage(Math.ceil((items.length + 1) / pageSize));
    touch();
  };
  const removeItem = (id: string) => {
    setItems((prev) => prev.filter((it) => it.id !== id));
    touch();
  };

  const save = async () => {
    setSaving(true);
    try {
      const body = items
        .filter((it) => it.label.trim())
        .map(({ label, unit, unitPrice }) => ({ label, unit, unitPrice }));
      const savedItems = await api.put<CatalogItem[]>('/api/v1/pricing/items', body);
      setItems(savedItems);
      setDirty(false);
      setSaved(true);
    } catch (e) {
      setSaveError(userMessage(e));
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <p className="py-10 text-center text-sm text-slate-400">Chargement du catalogue…</p>;
  }
  if (loadError) {
    return (
      <p className="text-danger py-10 text-center text-sm">
        Impossible de charger le catalogue : {loadError}
      </p>
    );
  }

  if (!hasSelection || editingMetier) {
    return (
      <Card padded={false}>
        <div className="px-5 pt-5 pb-4">
          <h2 className="text-base font-semibold text-slate-900">Vos métiers</h2>
        </div>
        <div className="px-5 pb-5">
          <TradePicker value={draftChoices} onChange={setDraftChoices} />
          {hasCustomChoice && (
            <CustomActivityField value={draftActivity} onChange={setDraftActivity} />
          )}
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-5 py-3">
          {hasSelection && (
            <Button
              size="sm"
              variant="ghost"
              disabled={savingMetiers}
              onClick={() => {
                setEditingMetier(false);
              }}
            >
              Annuler
            </Button>
          )}
          <Button
            size="sm"
            loading={savingMetiers}
            disabled={draftChoices.length === 0 || (hasCustomChoice && !draftActivity.trim())}
            onClick={applyMetiers}
          >
            Valider{draftChoices.length > 1 ? ` (${draftChoices.length})` : ''}
          </Button>
        </div>
      </Card>
    );
  }

  return (
    <Card padded={false}>
      <div className="flex flex-wrap items-start justify-between gap-3 px-5 pt-5 pb-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Prix des prestations</h2>
          <p className="mt-1 text-sm text-slate-500">
            {items.length} prestation{items.length > 1 ? 's' : ''} · Tarifs hors taxes
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setDraftChoices(customActivity ? [...metiers, 'autre'] : metiers);
            setDraftActivity(customActivity);
            setEditingMetier(true);
          }}
          className="focus-visible:outline-brand-500 flex max-w-full flex-wrap items-center justify-end gap-1.5 rounded-lg p-1 text-sm hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2"
        >
          {metiers.map((id) => (
            <span key={id} className="rounded-md bg-slate-100 px-2 py-0.5 text-slate-700">
              {getTrade(id)?.label}
            </span>
          ))}
          {customActivity && (
            <span className="max-w-full rounded-md bg-slate-100 px-2 py-0.5 break-words text-slate-700">
              {customActivity}
            </span>
          )}
          <span className="text-slate-900 px-1 font-medium">Modifier</span>
        </button>
      </div>

      <div className="flex items-center justify-end gap-2 border-t border-slate-100 px-5 py-3 text-sm text-slate-600">
        <label htmlFor="catalog-page-size">Afficher</label>
        <Select
          id="catalog-page-size"
          value={pageSize}
          onChange={(event) => {
            setPageSize(Number(event.target.value));
            pager.setPage(1);
          }}
          aria-label="Éléments par page"
          className="w-24"
        >
          {[10, 50, 100].map((size) => (
            <option key={size} value={size}>
              {size}
            </option>
          ))}
        </Select>
        <span>éléments par page</span>
      </div>

      {items.length === 0 ? (
        <div className="flex flex-col items-center gap-3 border-t border-slate-100 px-5 py-10 text-center">
          <p className="text-sm text-slate-600">Votre liste est vide.</p>
          {metiers.length > 0 && (
            <Button size="sm" variant="secondary" onClick={loadPreset}>
              <Wand2 className="size-4" aria-hidden="true" />
              Remplir avec les prix courants
            </Button>
          )}
        </div>
      ) : (
        <>
          <div data-tour="catalog-prices" role="table" aria-label="Vos prix" className="px-5">
            <div
              role="row"
              className="hidden grid-cols-[minmax(0,1fr)_6.5rem_8rem_2.5rem] gap-2 border-b border-slate-100 pb-2 text-xs font-medium text-slate-500 sm:grid"
            >
              <span role="columnheader">Prestation</span>
              <span role="columnheader">Unité</span>
              <span role="columnheader" className="pr-7 text-right">
                Prix HT
              </span>
              <span role="columnheader" className="sr-only">
                Supprimer
              </span>
            </div>
            {pager.pageItems.map((it) => (
              <div
                key={it.id}
                role="row"
                className="grid grid-cols-[minmax(0,1fr)_6.5rem_2.5rem] gap-2 border-b border-slate-100 py-2 sm:grid-cols-[minmax(0,1fr)_6.5rem_8rem_2.5rem]"
              >
                <div role="cell" className="col-span-3 sm:col-span-1">
                  <Input
                    value={it.label}
                    onChange={(e) => updateItem(it.id, { label: e.target.value })}
                    placeholder="Ex. Pose de robinetterie"
                    aria-label="Prestation"
                  />
                </div>
                <div role="cell">
                  <Select
                    value={it.unit}
                    onChange={(e) => updateItem(it.id, { unit: e.target.value })}
                    aria-label="Unité"
                  >
                    {UNIT_OPTIONS.map((u) => (
                      <option key={u} value={u}>
                        {unitLabel(u)}
                      </option>
                    ))}
                  </Select>
                </div>
                <div role="cell" className="relative">
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    inputMode="decimal"
                    value={it.unitPrice || ''}
                    onChange={(e) => updateItem(it.id, { unitPrice: Number(e.target.value) || 0 })}
                    placeholder="0"
                    aria-label="Prix HT en euros"
                    className="pr-7 text-right tabular-nums"
                  />
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-sm text-slate-500"
                  >
                    €
                  </span>
                </div>
                <div role="cell">
                  <button
                    type="button"
                    aria-label={`Supprimer ${it.label || 'la prestation'}`}
                    title="Supprimer"
                    onClick={() => removeItem(it.id)}
                    className="hover:bg-danger-wash hover:text-danger focus-visible:outline-brand-500 grid size-10 place-items-center rounded-lg text-slate-400 focus-visible:outline-2 focus-visible:outline-offset-2"
                  >
                    <Trash2 className="size-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}
          </div>
          <Pagination {...pager} onPageChange={pager.setPage} noun="éléments" />
        </>
      )}

      <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-2 rounded-b-xl border-t border-slate-200 bg-white px-4 py-3 sm:px-5">
        <Button size="sm" variant="secondary" onClick={addItem}>
          <Plus className="size-4" aria-hidden="true" />
          Ajouter une ligne
        </Button>
        <Button onClick={save} loading={saving} disabled={!dirty && !saving}>
          Enregistrer
        </Button>
        {saved && (
          <span
            className="order-last inline-flex items-center gap-1.5 text-sm text-emerald-700 sm:order-none"
            role="status"
          >
            <Check className="size-4" aria-hidden="true" />
            Enregistré
          </span>
        )}
      </div>
    </Card>
  );
}

const NOTIFICATIONS = [
  { id: 'new_lead', label: 'Nouveau prospect', desc: 'Un prospect remplit votre widget.' },
  { id: 'quote_accepted', label: 'Devis accepté', desc: 'Un client accepte un devis envoyé.' },
  { id: 'quote_refused', label: 'Devis refusé', desc: 'Un client refuse un devis envoyé.' },
  {
    id: 'weekly',
    label: 'Récapitulatif hebdomadaire',
    desc: 'Un résumé de votre activité chaque lundi.',
  },
];

function NotificationsSection() {
  // Préférences persistées sur le profil (GET /me → PATCH /me).
  const { data: me, loading } = useApi<{ notification_prefs: Record<string, boolean> }>(
    '/api/v1/auth/me',
  );
  const [enabled, setEnabled] = useState<Record<string, boolean>>({});
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');

  useEffect(() => {
    if (me) setEnabled(me.notification_prefs);
  }, [me]);

  const toggle = async (id: string, value: boolean) => {
    const next = { ...enabled, [id]: value };
    setEnabled(next);
    setSaveState('saving');
    try {
      await api.patch('/api/v1/auth/me', { notification_prefs: next });
      setSaveState('saved');
    } catch {
      setSaveState('error');
      toast.error("Échec de l'enregistrement, réessayez.");
      setEnabled(enabled); // revient à l'état précédent
    }
  };

  if (loading) return <p className="py-10 text-center text-sm text-slate-400">Chargement…</p>;

  return (
    <Card>
      <CardHeader
        title="Notifications par email"
        subtitle="Choisissez ce que vous recevez. Vos préférences sont enregistrées automatiquement."
      />
      <ul className="divide-y divide-slate-100 border-t border-slate-100">
        {NOTIFICATIONS.map((item) => (
          <li key={item.id} className="flex items-center justify-between gap-4 py-4">
            <div>
              <p className="text-sm font-medium text-slate-800">{item.label}</p>
              <p className="text-xs text-slate-400">{item.desc}</p>
            </div>
            <Toggle
              checked={enabled[item.id] ?? false}
              onChange={(v) => toggle(item.id, v)}
              label={item.label}
            />
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs">
        {saveState === 'saved' && (
          <span className="text-emerald-600">Préférences enregistrées ✓</span>
        )}
      </p>
    </Card>
  );
}

// RGPD art. 17 et 20 : export des données, suppression de l'entreprise et du compte.
function DataSection() {
  const { activeMembership, logout } = useAuth();
  const company = activeMembership?.company;
  const isOwner = activeMembership?.role === 'owner';
  const canExport = isOwner || activeMembership?.role === 'admin';
  const setError = (msg: string) => {
    toast.error(msg);
  };
  const [busy, setBusy] = useState('');

  const run = async (key: string, action: () => Promise<void>) => {
    setBusy(key);
    try {
      await action();
    } catch (e) {
      setError(userMessage(e));
    } finally {
      setBusy('');
    }
  };

  const exportData = () =>
    run('export', async () => {
      await api.download(
        '/api/v1/companies/current/export?archive=true',
        `quotra-export-${new Date().toISOString().slice(0, 10)}.zip`,
      );
      toast.success('Export des données téléchargé');
    });

  const deleteCompany = () => {
    const confirm = window.prompt(
      `Suppression définitive de l'entreprise, de ses devis, prospects et conversations. Tapez son nom exact pour confirmer : ${company?.name ?? ''}`,
    );
    if (!confirm) return;
    void run('company', async () => {
      await api.delete('/api/v1/companies/current', { confirm });
      logout();
    });
  };

  const deleteAccount = () => {
    const password = window.prompt(
      'Suppression définitive de votre compte. Saisissez votre mot de passe :',
    );
    if (!password) return;
    void run('account', async () => {
      await api.delete('/api/v1/auth/me', { password });
      logout();
    });
  };

  return (
    <Card>
      <CardHeader
        title="Vos données"
        subtitle="Exportez ou supprimez vos données (RGPD, articles 17 et 20)."
      />
      <div className="divide-y divide-slate-100 text-sm text-slate-600">
        {canExport && (
          <div className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
            <span className="flex-1">
              Télécharger les données, documents et photos de l’entreprise (ZIP).
            </span>
            <Button
              className="shrink-0 whitespace-nowrap"
              variant="secondary"
              loading={busy === 'export'}
              onClick={exportData}
            >
              Exporter
            </Button>
          </div>
        )}
        {isOwner && (
          <div className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
            <span className="flex-1">
              Supprimer l'entreprise et toutes ses données. Irréversible.
            </span>
            <Button
              className="shrink-0 whitespace-nowrap"
              variant="danger"
              loading={busy === 'company'}
              onClick={deleteCompany}
            >
              Supprimer l'entreprise
            </Button>
          </div>
        )}
        <div className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
          <span className="flex-1">Fermer toutes vos sessions ouvertes (tous les appareils).</span>
          <Button
            className="shrink-0 whitespace-nowrap"
            variant="secondary"
            loading={busy === 'logout'}
            onClick={() =>
              void run('logout', async () => {
                await api.post('/api/v1/auth/logout-all');
                logout();
              })
            }
          >
            Déconnecter partout
          </Button>
        </div>
        <div className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
          <span className="flex-1">Supprimer votre compte utilisateur. Irréversible.</span>
          <Button
            className="shrink-0 whitespace-nowrap"
            variant="danger"
            loading={busy === 'account'}
            onClick={deleteAccount}
          >
            Supprimer mon compte
          </Button>
        </div>
      </div>
    </Card>
  );
}
