import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { PLACEHOLDER_COMPANY_NAME } from '@/lib/onboarding';
import { ArrowLeft, ArrowRight, Check, ChevronDown, HelpCircle, MapPin, FileText, Info, ListChecks, BriefcaseBusiness } from '@/lib/icons';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { CustomActivityField } from '@/components/CustomActivityField';
import { Input } from '@/components/ui/Input';
import { Logo } from '@/components/Logo';
import { ZoneEditor } from '@/components/ZoneEditor';
import { useAuth } from '@/hooks/useAuth';
import { api, userMessage } from '@/lib/api';
import { presetCatalog } from '@/lib/catalog';
import { TRADES, type CatalogItem, type TradeId } from '@/lib/trades';
import { unitLabel } from '@/lib/units';
import { cn } from '@/lib/cn';
import { formatCurrency } from '@/lib/format';
import { z } from 'zod';
import { companySchema, newCompanySchema } from '@/lib/validation/settings';
import { toast } from '@/lib/toast';

// Mêmes champs que Réglages > Entreprise, + email/téléphone déjà gérés par l'onboarding.
const onboardingSchema = companySchema.safeExtend({
  name: z.string().trim().min(1, 'Raison sociale requise'),
  contactEmail: newCompanySchema.shape.contactEmail,
  contactPhone: newCompanySchema.shape.contactPhone,
});
type OnboardingInput = z.input<typeof onboardingSchema>;
type OnboardingValues = z.infer<typeof onboardingSchema>;

type Choice = TradeId | 'autre';
const STEPS = ['Votre métier', 'Votre zone', 'Votre entreprise'] as const;
type Step = 1 | 2 | 3;

// Onboarding : choix du métier, zone d'intervention, puis infos entreprise.
export default function Onboarding() {
  const { user, activeMembership } = useAuth();
  const [params] = useSearchParams();
  // Mode test (Console plateforme) : parcours complet sans aucune écriture côté serveur.
  const testMode = params.get('test') === '1' && !!user?.isSuperadmin;
  const storageKey =
    !testMode && user && activeMembership
      ? `quottra:setup:${user.id}:${activeMembership.company.id}`
      : null;
  return <Setup key={storageKey ?? 'test'} storageKey={storageKey} testMode={testMode} />;
}

function Setup({ storageKey, testMode }: { storageKey: string | null; testMode: boolean }) {
  const { user, activeMembership, refreshSession } = useAuth();
  const navigate = useNavigate();
  const co = activeMembership?.company;
  const [step, setStep] = useState<Step>(() => {
    if (testMode || !storageKey || !(co?.metier || co?.customActivity)) return 1;
    try {
      const previous = sessionStorage.getItem(storageKey);
      return previous === '2' || previous === '3' ? (Number(previous) as Step) : 1;
    } catch {
      return 1;
    }
  });
  const heading = useRef<HTMLHeadingElement>(null);
  const [items, setItems] = useState<CatalogItem[] | null>(null);
  const [catalogUnavailable, setCatalogUnavailable] = useState(false);
  const [savingName, setSavingName] = useState(false);
  useEffect(() => {
    let active = true;
    api
      .get<CatalogItem[]>('/api/v1/pricing/items')
      .then((data) => {
        if (active) setItems(data);
      })
      .catch(() => {
        if (active) setCatalogUnavailable(true);
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    window.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
    try {
      if (storageKey) sessionStorage.setItem(storageKey, String(step));
    } catch {
      /* Navigation privée sans stockage. */
    }
  }, [step, storageKey]);
  const [metier, setMetier] = useState<Choice | null>(
    activeMembership?.company.metier ?? (activeMembership?.company.customActivity ? 'autre' : null),
  );
  const [customActivity, setCustomActivity] = useState(
    activeMembership?.company.customActivity ?? '',
  );
  const [savingMetier, setSavingMetier] = useState(false);
  const setError = (msg: string) => {
    toast.error(msg);
  };

  const currentName = co?.name ?? '';
  const {
    control,
    register,
    handleSubmit,
    getValues,
    trigger,
    formState: { errors, isSubmitting },
  } = useForm<OnboardingInput, unknown, OnboardingValues>({
    resolver: zodResolver(onboardingSchema),
    shouldFocusError: false,
    defaultValues: {
      name: currentName === PLACEHOLDER_COMPANY_NAME ? '' : currentName,
      siret: co?.siret ?? '',
      address: co?.address ?? '',
      defaultVatRate: co?.defaultVatRate ?? 0.2,
      legalForm: co?.legalForm ?? '',
      shareCapital: co?.shareCapital ?? '',
      rcsRm: co?.rcsRm ?? '',
      apeCode: co?.apeCode ?? '',
      vatNumber: co?.vatNumber ?? '',
      vatExempt: co?.vatExempt ?? false,
      insuranceName: co?.insuranceName ?? '',
      insuranceContract: co?.insuranceContract ?? '',
      insuranceCoverage: co?.insuranceCoverage ?? '',
      mediatorName: co?.mediatorName ?? '',
      mediatorUrl: co?.mediatorUrl ?? '',
      contactEmail: co?.contactEmail ?? user?.email ?? '',
      contactPhone: co?.contactPhone ?? '',
    },
  });

  // Étape 1 → 2 : enregistre le métier et pré-remplit le catalogue s'il est vide.
  const confirmMetier = async () => {
    if (!metier || savingMetier || (metier === 'autre' && !customActivity.trim())) return;
    setSavingMetier(true);
    if (testMode) {
      if (metier !== 'autre') setItems(presetCatalog(metier));
      setSavingMetier(false);
      setStep(2);
      return;
    }
    try {
      if (metier === 'autre') {
        await api.patch('/api/v1/companies/current', {
          metiers: [],
          customActivity: customActivity.trim(),
        });
      } else {
        const existing = await api.get<CatalogItem[]>('/api/v1/pricing/items');
        if (existing.length === 0) {
          const seed = presetCatalog(metier).map(({ label, unit, unitPrice }) => ({
            label,
            unit,
            unitPrice,
          }));
          const saved = await api.put<CatalogItem[]>('/api/v1/pricing/items', seed);
          setItems(saved);
        } else setItems(existing);
        setCatalogUnavailable(false);
        if (metier !== co?.metier)
          await api.patch('/api/v1/companies/current', { metier, customActivity: null });
      }
      await refreshSession();
      setStep(2);
    } catch (e) {
      setError(userMessage(e));
    } finally {
      setSavingMetier(false);
    }
  };

  // La saisie rapide ne transmet que la raison sociale.
  const saveCompany = async (v: OnboardingValues | null) => {
    if (!v && !(await trigger('name', { shouldFocus: true }))) return;
    if (!v) setSavingName(true);
    const name = (v?.name ?? getValues('name')).trim();
    const payload: Record<string, string | number | boolean> = { name };
    if (v) {
      const { name: _n, defaultVatRate, vatExempt, ...texts } = v;
      for (const [k, val] of Object.entries(texts)) {
        if (typeof val === 'string' && val.trim()) payload[k] = val.trim();
      }
      payload.defaultVatRate = Number(defaultVatRate);
      payload.vatExempt = !!vatExempt;
    }
    if (testMode) {
      setSavingName(false);
      toast.success('Onboarding de test terminé : rien n’a été enregistré.');
      navigate('/dashboard/admin', { replace: true });
      return;
    }
    try {
      await api.patch('/api/v1/companies/current', payload);
      await refreshSession();
      try {
        if (storageKey) sessionStorage.removeItem(storageKey);
      } catch {
        /* Stockage indisponible. */
      }
      navigate('/dashboard', { replace: true });
    } catch (e) {
      setError(userMessage(e));
    } finally {
      setSavingName(false);
    }
  };

  // Échec de validation : ouvre le bloc replié concerné puis focus le premier champ invalide (ordre du DOM).
  const focusFirstError = (errs: Partial<Record<string, unknown>>) => {
    const el = Array.from(document.querySelectorAll<HTMLInputElement>('form input[name]')).find(
      (i) => i.name in errs,
    );
    if (!el) return;
    const details = el.closest('details');
    if (details) details.open = true;
    requestAnimationFrame(() => {
      el.scrollIntoView({
        block: 'center',
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      });
      el.focus({ preventScroll: true });
    });
  };

  const [name, address, email, phone] = useWatch({
    control,
    name: ['name', 'address', 'contactEmail', 'contactPhone'],
  });
  const trade =
    metier === 'autre' ? customActivity.trim() : CHOICES.find((c) => c.id === metier)?.label;
  const title = ['Quel est votre métier ?', 'Où intervenez-vous ?', 'Votre entreprise'][step - 1];
  const description = [
    items?.length
      ? 'Votre choix personnalise le chat. Vos tarifs actuels seront conservés.'
      : 'Choisissez votre activité principale pour préparer votre catalogue.',
    'Le chat chiffre les demandes situées dans votre zone d’intervention.',
    'Seule la raison sociale est requise pour commencer. Vous pourrez tout modifier dans Entreprise.',
  ][step - 1];
  const count =
    items?.length || (metier === 'autre' ? 0 : presetCatalog(metier ?? 'plomberie').length);
  const preview =
    step === 1 ? (
      <Prices
        key={metier}
        choice={metier}
        items={items}
        unavailable={catalogUnavailable}
        custom={customActivity}
      />
    ) : (
      <ContextPanel step={step} trade={trade} lines={[name, address, email, phone]} />
    );

  return (
    <div className="bg-canvas min-h-dvh text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex min-h-16 w-full max-w-6xl items-center justify-between gap-2 px-4 py-4 sm:px-6">
          <Logo />
          {testMode && (
            <span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-medium text-amber-800">
              Mode test · rien n’est enregistré
            </span>
          )}
          <Stepper step={step} />
        </div>
      </header>
      <main className="mx-auto grid max-w-6xl items-start gap-6 px-4 py-6 sm:px-6 sm:py-10 lg:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)] lg:gap-10 lg:py-12">
        <section className="min-w-0" aria-labelledby="setup-title">
          <p className="text-slate-900 mb-2 text-xs font-semibold tracking-wider uppercase">
            Étape {step} sur 3
          </p>
          <h1
            ref={heading}
            id="setup-title"
            tabIndex={-1}
            className="text-2xl font-semibold tracking-tight outline-none sm:text-3xl"
          >
            {title}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-600 sm:text-base">{description}</p>
          {step === 1 && (
            <>
              <fieldset disabled={savingMetier} className="min-w-0">
                <TradeChoices
                  value={metier}
                  onChange={setMetier}
                  onConfirm={() => void confirmMetier()}
                />
                {metier === 'autre' && (
                  <CustomActivityField value={customActivity} onChange={setCustomActivity} />
                )}
              </fieldset>
              <details key={metier} className="group mt-3 lg:hidden">
                <summary className="text-slate-900 flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg text-sm font-medium [&::-webkit-details-marker]:hidden">
                  <span>
                    {count
                      ? items?.length
                        ? 'Catalogue actuel'
                        : metier
                          ? 'Tarifs proposés'
                          : 'Exemple de catalogue'
                      : 'Catalogue personnalisé'}
                    {count > 0 && ` · ${count} prestation${count === 1 ? '' : 's'}`}
                  </span>
                  <ChevronDown aria-hidden="true" className="size-4 group-open:rotate-180" />
                </summary>
                {preview}
              </details>
              <div className="mt-2 flex justify-end lg:mt-6">
                <Button
                  size="lg"
                  disabled={!metier || (metier === 'autre' && !customActivity.trim())}
                  loading={savingMetier}
                  onClick={confirmMetier}
                  className="w-full sm:w-auto"
                >
                  Continuer <ArrowRight className="size-4" />
                </Button>
              </div>
            </>
          )}
          {step === 2 && <ZoneStep dryRun={testMode} onBack={() => setStep(1)} onNext={() => setStep(3)} />}
          {step === 3 && (
            <form
              onSubmit={handleSubmit((v) => saveCompany(v), focusFirstError)}
              className="mt-6 flex flex-col gap-3"
              noValidate
            >
              <fieldset
                disabled={isSubmitting || savingName}
                className="shadow-card grid min-w-0 gap-4 rounded-2xl border border-slate-200 bg-white p-4 sm:grid-cols-2 sm:p-5"
              >
                <legend className="sr-only">Coordonnées de l’entreprise</legend>
                <Field
                  label="Raison sociale"
                  htmlFor="name"
                  required
                  className="sm:col-span-2"
                  error={errors.name?.message}
                >
                  <Input
                    id="name"
                    autoComplete="organization"
                    placeholder="Plomberie Martin"
                    invalid={!!errors.name}
                    {...register('name')}
                  />
                </Field>
                <Field
                  label="Adresse"
                  htmlFor="address"
                  className="sm:col-span-2"
                  error={errors.address?.message}
                >
                  <Input
                    id="address"
                    autoComplete="street-address"
                    placeholder="12 rue des Artisans, 69003 Lyon"
                    invalid={!!errors.address}
                    {...register('address')}
                  />
                </Field>
                <Field label="E-mail" htmlFor="contactEmail" error={errors.contactEmail?.message}>
                  <Input
                    id="contactEmail"
                    type="email"
                    autoComplete="email"
                    placeholder="contact@entreprise.fr"
                    invalid={!!errors.contactEmail}
                    {...register('contactEmail')}
                  />
                </Field>
                <Field
                  label="Téléphone"
                  htmlFor="contactPhone"
                  error={errors.contactPhone?.message}
                >
                  <Input
                    id="contactPhone"
                    type="tel"
                    autoComplete="tel"
                    placeholder="06 12 34 56 78"
                    invalid={!!errors.contactPhone}
                    {...register('contactPhone')}
                  />
                </Field>
              </fieldset>
              <details className="group rounded-xl border border-slate-200 bg-white">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-5 py-3.5 text-sm font-semibold [&::-webkit-details-marker]:hidden">
                  <span>SIRET et TVA</span>
                  <ChevronDown
                    className="size-4 text-slate-500 group-open:rotate-180"
                    aria-hidden="true"
                  />
                </summary>
                <div className="grid gap-4 border-t border-slate-200 p-5 sm:grid-cols-2">
                  <Field label="SIRET" htmlFor="siret" error={errors.siret?.message}>
                    <Input
                      id="siret"
                      inputMode="numeric"
                      placeholder="123 456 789 00012"
                      invalid={!!errors.siret}
                      {...register('siret')}
                    />
                  </Field>
                  <Field
                    label="TVA par défaut"
                    hint="Par exemple, 0,20 pour 20 %."
                    htmlFor="defaultVatRate"
                    error={errors.defaultVatRate?.message}
                  >
                    <Input
                      id="defaultVatRate"
                      type="number"
                      step="0.01"
                      min="0"
                      max="1"
                      placeholder="0.2"
                      invalid={!!errors.defaultVatRate}
                      {...register('defaultVatRate')}
                    />
                  </Field>
                </div>
              </details>
              <details className="group rounded-xl border border-slate-200 bg-white">
                <summary className="focus-visible:outline-brand-500 flex cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-5 py-3.5 text-sm font-semibold text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 [&::-webkit-details-marker]:hidden">
                  <span>Mentions légales </span>
                  <ChevronDown
                    className="size-4 text-slate-500 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
                    aria-hidden="true"
                  />
                </summary>
                <div className="grid gap-4 border-t border-slate-200 px-5 pt-4 pb-5 sm:grid-cols-2">
                  <Field label="Forme juridique" htmlFor="legalForm">
                    <Input
                      id="legalForm"
                      placeholder="SARL, SASU, auto-entrepreneur…"
                      {...register('legalForm')}
                    />
                  </Field>
                  <Field label="Capital social" htmlFor="shareCapital">
                    <Input id="shareCapital" placeholder="5 000 €" {...register('shareCapital')} />
                  </Field>
                  <Field label="RCS / RM" htmlFor="rcsRm">
                    <Input id="rcsRm" placeholder="RCS Lyon 900 123 456" {...register('rcsRm')} />
                  </Field>
                  <Field label="Code APE / NAF" htmlFor="apeCode">
                    <Input id="apeCode" placeholder="4322A" {...register('apeCode')} />
                  </Field>
                  <Field
                    label="N° TVA intracommunautaire"
                    htmlFor="vatNumber"
                    className="sm:col-span-2"
                  >
                    <Input id="vatNumber" placeholder="FR12900123456" {...register('vatNumber')} />
                  </Field>
                  <label className="flex items-center gap-2.5 text-sm text-slate-800 sm:col-span-2">
                    <input
                      type="checkbox"
                      className="accent-brand-600 size-4 rounded"
                      {...register('vatExempt')}
                    />
                    Franchise en base de TVA (art. 293 B du CGI)
                  </label>
                </div>
              </details>

              <details className="group rounded-xl border border-slate-200 bg-white">
                <summary className="focus-visible:outline-brand-500 flex cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-5 py-3.5 text-sm font-semibold text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 [&::-webkit-details-marker]:hidden">
                  <span>Assurance décennale </span>
                  <ChevronDown
                    className="size-4 text-slate-500 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
                    aria-hidden="true"
                  />
                </summary>
                <div className="grid gap-4 border-t border-slate-200 px-5 pt-4 pb-5 sm:grid-cols-2">
                  <Field label="Assureur" htmlFor="insuranceName">
                    <Input
                      id="insuranceName"
                      placeholder="AXA France"
                      {...register('insuranceName')}
                    />
                  </Field>
                  <Field label="N° de contrat" htmlFor="insuranceContract">
                    <Input
                      id="insuranceContract"
                      placeholder="123456789"
                      {...register('insuranceContract')}
                    />
                  </Field>
                  <Field
                    label="Couverture géographique"
                    htmlFor="insuranceCoverage"
                    className="sm:col-span-2"
                  >
                    <Input
                      id="insuranceCoverage"
                      placeholder="France métropolitaine"
                      {...register('insuranceCoverage')}
                    />
                  </Field>
                </div>
              </details>

              <details className="group rounded-xl border border-slate-200 bg-white">
                <summary className="focus-visible:outline-brand-500 flex cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-5 py-3.5 text-sm font-semibold text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 [&::-webkit-details-marker]:hidden">
                  <span>Médiation de la consommation </span>
                  <ChevronDown
                    className="size-4 text-slate-500 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
                    aria-hidden="true"
                  />
                </summary>
                <div className="grid gap-4 border-t border-slate-200 px-5 pt-4 pb-5 sm:grid-cols-2">
                  <Field label="Médiateur" htmlFor="mediatorName">
                    <Input id="mediatorName" placeholder="CM2C" {...register('mediatorName')} />
                  </Field>
                  <Field
                    label="Site du médiateur"
                    htmlFor="mediatorUrl"
                    error={errors.mediatorUrl?.message}
                  >
                    <Input
                      id="mediatorUrl"
                      type="url"
                      placeholder="https://cm2c.net"
                      invalid={!!errors.mediatorUrl}
                      {...register('mediatorUrl')}
                    />
                  </Field>
                </div>
              </details>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                <Button
                  type="button"
                  variant="ghost"
                  disabled={isSubmitting || savingName}
                  onClick={() => setStep(2)}
                >
                  <ArrowLeft className="size-4" /> Retour
                </Button>
                <Button type="submit" size="lg" loading={isSubmitting} disabled={savingName}>
                  Terminer <ArrowRight className="size-4" />
                </Button>
              </div>
              <button
                type="button"
                disabled={isSubmitting || savingName}
                onClick={() => void saveCompany(null)}
                className="hover:text-slate-900 self-end rounded-lg py-2 text-sm font-medium text-slate-600 underline-offset-4 hover:underline"
              >
                {savingName ? 'Enregistrement…' : 'Enregistrer uniquement la raison sociale'}
              </button>
            </form>
          )}
        </section>
        <aside
          aria-label="Aperçu"
          className={cn('min-w-0 lg:sticky lg:top-8', step === 1 && 'hidden lg:block')}
        >
          {preview}
        </aside>
      </main>
    </div>
  );
}

function ZoneStep({
  onBack,
  onNext,
  dryRun,
}: {
  onBack: () => void;
  onNext: () => void;
  dryRun: boolean;
}) {
  return (
    <div className="shadow-card mt-5 rounded-2xl border border-slate-200 bg-white p-3 sm:p-5">
      <ZoneEditor
        dryRun={dryRun}
        actions={({ save, saving, dirty, empty }) => (
          <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-4">
            <Button type="button" variant="ghost" disabled={saving} onClick={onBack}>
              <ArrowLeft className="size-4" /> Retour
            </Button>
            <div className="flex flex-wrap items-center justify-end gap-2">
              {dirty && (
                <Button variant="ghost" disabled={saving} onClick={onNext}>
                  Ignorer les changements
                </Button>
              )}
              <Button
                size="lg"
                loading={saving}
                onClick={async () => {
                  if (!dirty || (await save())) onNext();
                }}
              >
                {dirty ? 'Enregistrer et continuer' : empty ? 'Définir plus tard' : 'Continuer'}
                <ArrowRight className="size-4" />
              </Button>
            </div>
          </div>
        )}
      />
    </div>
  );
}

// Indicateur d'étapes libellé.
function Stepper({ step }: { step: Step }) {
  return (
    <ol className="flex items-center gap-2 text-xs sm:gap-3" aria-label="Progression">
      {STEPS.map((label, i) => {
        const n = (i + 1) as Step;
        const state = step > n ? 'done' : step === n ? 'current' : 'todo';
        return (
          <li
            key={label}
            className="flex items-center gap-2 sm:gap-3"
            aria-current={state === 'current' ? 'step' : undefined}
          >
            {i > 0 && <span aria-hidden="true" className="h-px w-4 bg-slate-300 sm:w-8" />}
            <span
              className={cn(
                'grid size-7 place-items-center rounded-full text-xs font-semibold',
                state === 'todo'
                  ? 'border border-slate-300 text-slate-500'
                  : state === 'done'
                    ? 'bg-teal-50 text-teal-700'
                    : 'bg-brand-600 ring-brand-50 text-white ring-4',
              )}
            >
              {state === 'done' ? <Check className="size-3.5" aria-hidden="true" /> : n}
            </span>
            <span
              className={cn(
                state === 'current' ? 'font-medium text-slate-900' : 'text-slate-500',
                state === 'current' ? 'inline' : 'hidden sm:inline',
              )}
            >
              {label}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

// Libellés courts pour l'affichage (les ids restent inchangés).
const SHORT_LABELS: Partial<Record<TradeId, string>> = {
  reno: 'Rénovation énergétique',
  plomberie: 'Plomberie',
  electricite: 'Électricité',
  menuiserie: 'Menuiserie',
  peinture: 'Peinture',
  serrurerie: 'Serrurerie',
};

const CHOICES: { id: Choice; label: string; Icon: typeof HelpCircle }[] = [
  ...TRADES.map((t) => ({
    id: t.id as Choice,
    label: SHORT_LABELS[t.id] ?? t.label,
    Icon: t.icon,
  })),
  { id: 'autre', label: 'Autre métier', Icon: HelpCircle },
];

// Groupe radio des métiers : flèches pour se déplacer, Entrée / double-clic pour valider.
function TradeChoices({
  value,
  onChange,
  onConfirm,
}: {
  value: Choice | null;
  onChange: (c: Choice) => void;
  onConfirm: () => void;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const current = CHOICES.findIndex((c) => c.id === value);
  const tabIndexOf = (i: number) => (current === -1 ? (i === 0 ? 0 : -1) : i === current ? 0 : -1);

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const delta =
      e.key === 'ArrowRight' || e.key === 'ArrowDown'
        ? 1
        : e.key === 'ArrowLeft' || e.key === 'ArrowUp'
          ? -1
          : 0;
    if (delta) {
      e.preventDefault();
      const next = (i + delta + CHOICES.length) % CHOICES.length;
      onChange(CHOICES[next].id);
      refs.current[next]?.focus();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (value === CHOICES[i].id) onConfirm();
      else onChange(CHOICES[i].id);
    } else if (e.key === ' ') {
      e.preventDefault();
      onChange(CHOICES[i].id);
    }
  };

  return (
    <div
      role="radiogroup"
      aria-label="Votre métier"
      className="mt-4 grid grid-cols-2 gap-2 sm:mt-6 sm:grid-cols-3"
    >
      {CHOICES.map((c, i) => {
        const active = value === c.id;
        return (
          <button
            key={c.id}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={tabIndexOf(i)}
            onClick={() => onChange(c.id)}
            onDoubleClick={onConfirm}
            onKeyDown={(e) => onKeyDown(e, i)}
            className={cn(
              'relative flex min-h-20 flex-col items-start justify-between gap-2 rounded-xl border bg-white p-2.5 text-left transition-colors sm:min-h-28 sm:p-4',
              'focus-visible:outline-brand-500 focus-visible:outline-2 focus-visible:outline-offset-2',
              c.id === 'autre' &&
                'col-span-full min-h-14 flex-row items-center justify-start border-dashed sm:min-h-14',
              active
                ? 'border-brand-600 bg-brand-600 shadow-card text-white'
                : 'hover:border-brand-300 hover:bg-brand-50/50 border-slate-200',
            )}
          >
            <c.Icon
              className={cn('size-[22px] shrink-0', active ? 'text-white' : 'text-slate-900')}
              aria-hidden="true"
            />
            <span className="text-sm leading-tight font-semibold [overflow-wrap:anywhere]">
              {c.label}
            </span>
            <span
              aria-hidden="true"
              className={cn(
                'absolute top-3 right-3 grid size-[18px] place-items-center rounded-full border',
                c.id === 'autre' && 'top-1/2 -translate-y-1/2',
                active ? 'text-slate-900 border-white bg-white' : 'border-slate-300',
              )}
            >
              {active && <Check className="size-3" strokeWidth={3} />}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function Prices({
  choice,
  items,
  unavailable,
  custom,
}: {
  choice: Choice | null;
  items: CatalogItem[] | null;
  unavailable: boolean;
  custom: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const existing = !!items?.length;
  const sample = choice === 'autre' ? [] : presetCatalog(choice ?? 'plomberie');
  const prices = existing ? items : sample;
  const title = existing
    ? 'Votre catalogue'
    : choice === 'autre'
      ? custom.trim() || 'Votre activité'
      : choice
        ? SHORT_LABELS[choice]
        : 'Exemple en plomberie';
  return (
    <section className="shadow-card overflow-hidden rounded-2xl border border-slate-200 bg-white">
      <header className="flex items-center gap-3 border-b border-slate-100 p-4 sm:p-5">
        <span className="bg-brand-50 text-slate-900 grid size-10 shrink-0 place-items-center rounded-xl">
          <ListChecks className="size-5" />
        </span>
        <div className="min-w-0">
          <p className="mb-0.5 text-xs font-medium text-slate-500">
            {existing ? 'Tarifs enregistrés' : 'Aperçu du catalogue'}
          </p>
          <h2 className="font-semibold tracking-tight [overflow-wrap:anywhere]" aria-live="polite">
            {title}
          </h2>
        </div>
      </header>
      {prices.length > 0 && (
        <>
          <div className="flex justify-between bg-slate-50 px-4 py-2 text-xs font-medium text-slate-600 sm:px-5">
            <span>
              {prices.length} prestation{prices.length > 1 ? 's' : ''}
            </span>
            <span>Prix HT</span>
          </div>
          <ul className="max-h-[55dvh] divide-y divide-slate-100 overflow-y-auto px-4 sm:px-5">
            {(expanded ? prices : prices.slice(0, 4)).map((item) => (
              <li
                key={item.id}
                className="flex items-start justify-between gap-3 py-3 text-sm leading-5"
              >
                <span className="min-w-0 [overflow-wrap:anywhere] text-slate-700">
                  {item.label}
                </span>
                <div className="shrink-0 text-right">
                  <span className="font-semibold tabular-nums">
                    {formatCurrency(item.unitPrice)}
                  </span>
                  <span className="ml-1 text-xs text-slate-500">/ {unitLabel(item.unit)}</span>
                </div>
              </li>
            ))}
          </ul>
          {prices.length > 4 && (
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() => setExpanded(!expanded)}
              className="text-slate-900 hover:bg-brand-50 flex min-h-11 w-full items-center justify-center gap-2 border-t border-slate-100 text-sm font-medium"
            >
              {expanded ? 'Réduire la liste' : `Voir les ${prices.length} prestations`}
              <ChevronDown className={cn('size-4', expanded && 'rotate-180')} aria-hidden="true" />
            </button>
          )}
        </>
      )}
      <div className="flex gap-2 border-t border-slate-100 bg-slate-50/60 p-4 text-sm leading-relaxed text-slate-600 sm:p-5">
        <Info className="text-slate-900 mt-0.5 size-4 shrink-0" />
        <p>
          {existing
            ? 'Changer de métier ne remplace pas vos prestations. Vous pourrez adapter vos prix dans Catalogue.'
            : unavailable
              ? 'Catalogue indisponible. Les tarifs proposés sont indicatifs.'
              : choice === 'autre'
                ? 'Ajoutez vos propres prestations et tarifs dans Catalogue après cette étape.'
                : !choice
                  ? 'Sélectionnez un métier pour découvrir les prestations proposées.'
                  : 'Ces prix indicatifs seront ajoutés si le catalogue est vide. Vous pourrez les modifier dans Catalogue.'}
        </p>
      </div>
    </section>
  );
}

function ContextPanel({
  step,
  trade,
  lines,
}: {
  step: 2 | 3;
  trade?: string;
  lines: (string | undefined)[];
}) {
  const Icon = step === 2 ? MapPin : FileText;
  return (
    <section className="shadow-card rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
      <div className="flex items-center gap-2 text-sm text-teal-700">
        <BriefcaseBusiness className="size-4 shrink-0" />
        <span className="[overflow-wrap:anywhere]">{trade}</span>
        <Check className="size-4 shrink-0" />
      </div>
      <div className="mt-5 flex items-center gap-2 border-t border-slate-100 pt-5">
        <Icon className="text-slate-900 size-5" />
        <h2 className="font-semibold tracking-tight">
          {step === 2 ? 'Votre secteur' : 'En-tête de vos devis'}
        </h2>
      </div>
      {step === 2 ? (
        <ul className="mt-4 space-y-4 text-sm leading-relaxed text-slate-600">
          <li>
            <strong className="block font-medium text-slate-900">Interventions locales</strong>
            Ajoutez les villes ou les codes postaux où vous vous déplacez.
          </li>
          <li>
            <strong className="block font-medium text-slate-900">Secteur étendu</strong>Sélectionnez
            un département ou une région sur la carte pour couvrir tout le territoire choisi.
          </li>
          <li className="border-t border-slate-100 pt-4">
            Vous pourrez ajuster votre sélection dans Zone d’intervention.
          </li>
        </ul>
      ) : (
        <>
          <div className="border-t-brand-600 mt-4 space-y-1 rounded-xl border border-t-4 border-slate-200 p-4 text-sm [overflow-wrap:anywhere] text-slate-600">
            <p className="text-slate-900 font-semibold">
              {lines[0]?.trim() || 'Votre raison sociale'}
            </p>
            {lines.slice(1).map((line, i) => line?.trim() && <p key={i}>{line}</p>)}
          </div>
          <p className="mt-4 text-sm leading-relaxed text-slate-600">
            Avant l’envoi de votre premier devis, complétez les mentions nécessaires dans
            Entreprise.
          </p>
        </>
      )}
    </section>
  );
}
