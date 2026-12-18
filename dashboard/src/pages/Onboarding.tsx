import { useEffect, useRef, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { PLACEHOLDER_COMPANY_NAME } from '@/lib/onboarding';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  Search,
  X,
  Wrench,
  Building2,
  Layers,
  Leaf,
  Droplets,
  Triangle,
  Plus,
} from '@/lib/icons';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { Logo } from '@/components/Logo';
import { ZoneEditor } from '@/components/ZoneEditor';
import { useAuth } from '@/hooks/useAuth';
import { api, userMessage } from '@/lib/api';
import { presetCatalog } from '@/lib/catalog';
import { TRADES, type CatalogItem, type TradeId } from '@/lib/trades';
import { cn } from '@/lib/cn';
import { z } from 'zod';
import { companySchema, newCompanySchema } from '@/lib/validation/settings';
import { toast } from '@/lib/toast';

// Mêmes champs que Réglages > Entreprise, + email/téléphone déjà gérés par l'onboarding.
const onboardingSchema = companySchema.safeExtend({
  name: z.string().trim().min(1, 'Raison sociale requise'),
  defaultVatRate: z
    .number({ error: 'Saisissez un taux.' })
    .min(0, 'Taux négatif')
    .max(100, '100 % maximum')
    .transform((percent) => percent / 100),
  address: z.string().trim().min(1, 'Adresse requise'),
  contactEmail: newCompanySchema.shape.contactEmail.refine((v) => !!v?.trim(), 'E-mail requis'),
  contactPhone: z.string().trim().min(1, 'Téléphone requis'),
});
type OnboardingInput = z.input<typeof onboardingSchema>;
type OnboardingValues = z.infer<typeof onboardingSchema>;

const STEPS = ['Métiers', 'Zone d’intervention', 'Entreprise', 'Devis', 'Facturation'] as const;
type Step = 1 | 2 | 3 | 4 | 5;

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
  const [savingName, setSavingName] = useState(false);
  useEffect(() => {
    window.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
    try {
      if (storageKey) sessionStorage.setItem(storageKey, String(Math.min(step, 3)));
    } catch {
      /* Navigation privée sans stockage. */
    }
  }, [step, storageKey]);
  const [metiers, setMetiers] = useState<TradeId[]>(
    co?.metiers?.length ? co.metiers : co?.metier ? [co.metier] : [],
  );
  const [activities, setActivities] = useState(() =>
    (co?.customActivity ?? '').split(', ').filter(Boolean),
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
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<OnboardingInput, unknown, OnboardingValues>({
    resolver: zodResolver(onboardingSchema),
    shouldFocusError: false,
    defaultValues: {
      name: currentName === PLACEHOLDER_COMPANY_NAME ? '' : currentName,
      siret: co?.siret ?? '',
      address: co?.address ?? '',
      defaultVatRate: Number(((co?.defaultVatRate ?? 0.2) * 100).toFixed(4)),
      legalForm: co?.legalForm ?? '',
      shareCapital: co?.shareCapital ?? '',
      rcsRm: co?.rcsRm ?? '',
      apeCode: co?.apeCode ?? '',
      vatNumber: co?.vatNumber ?? '',
      invoiceReminders: co?.invoiceReminders ?? false,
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

  // Étape 1 → 2 : enregistre les métiers et pré-remplit le catalogue s'il est vide.
  const custom = activities.join(', ');
  const count = metiers.length + activities.length;
  const canContinue = metiers.length > 0 || custom.length > 0;
  const confirmMetier = async () => {
    if (!canContinue || savingMetier) return;
    if (testMode) {
      setStep(2);
      return;
    }
    setSavingMetier(true);
    try {
      if (metiers.length) {
        const existing = await api.get<CatalogItem[]>('/api/v1/pricing/items');
        if (existing.length === 0) {
          const seed = metiers.flatMap((m) =>
            presetCatalog(m).map(({ label, unit, unitPrice }) => ({ label, unit, unitPrice })),
          );
          await api.put<CatalogItem[]>('/api/v1/pricing/items', seed);
        }
      }
      await api.patch('/api/v1/companies/current', { metiers, customActivity: custom || null });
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
      if (v.invoiceReminders !== (co?.invoiceReminders ?? false)) {
        payload.invoiceReminders = !!v.invoiceReminders;
      }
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

  const [name, rate, exempt, reminders] = useWatch({
    control,
    name: ['name', 'defaultVatRate', 'vatExempt', 'invoiceReminders'],
  });
  const trade = [...metiers.map((m) => SHORT_LABELS[m]), custom].filter(Boolean).join(', ');
  const [title, description] = [
    [
      'Quels sont vos métiers ?',
      'Choisissez une ou plusieurs activités. Vous pouvez aussi ajouter la vôtre.',
    ],
    ['Où intervenez-vous ?', 'Le chat chiffre les demandes situées dans votre zone.'],
    [
      'Comment s’appelle votre entreprise ?',
      'Remplissez les champs marqués d’un * pour continuer ou passez la suite avec la raison sociale seule.',
    ],
    ['Quelle TVA appliquer ?', 'Choisissez le taux par défaut de vos devis.'],
    [
      'Comment suivre vos factures ?',
      'Choisissez comment relancer les clients en retard de paiement.',
    ],
  ][step - 1];
  const vatLabel = exempt
    ? 'Franchise en base'
    : (rate / 100).toLocaleString('fr-FR', { style: 'percent', maximumFractionDigits: 3 });
  const summaries = [trade, '', name, vatLabel];
  const rates = [20, 10, 5.5, 0];
  const selectStyle = (selected: boolean) =>
    cn(
      'cursor-pointer rounded-xl border p-4 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2',
      selected
        ? 'border-brand-600 bg-brand-50 text-brand-800 ring-1 ring-brand-600'
        : 'border-slate-200 hover:border-brand-300',
    );

  return (
    <div className="min-h-dvh bg-white text-slate-900 lg:grid lg:grid-cols-[clamp(320px,31vw,500px)_1fr]">
      <header className="relative isolate overflow-hidden bg-[#163d68] px-5 py-4 text-white lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col lg:px-[4vw] lg:py-12">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Logo className="[&>span:first-child]:bg-white [&>span:first-child]:text-[#163d68] [&>span:last-child]:text-xl [&>span:last-child]:font-semibold [&>span:last-child]:text-white" />
          {testMode && (
            <span className="text-xs text-amber-100">Mode test · sans enregistrement</span>
          )}
        </div>
        <ol aria-label="Progression" className="mt-4 flex gap-1.5 lg:mt-[9vh] lg:block">
          {STEPS.map((label, i) => {
            const done = i + 1 < step,
              active = i + 1 === step;
            return (
              <li
                key={label}
                aria-current={active ? 'step' : undefined}
                className={cn(
                  'relative flex h-1 flex-1 items-start gap-4 rounded-full lg:h-auto lg:rounded-none lg:bg-transparent lg:pb-[min(4vh,36px)] lg:last:pb-0',
                  active || done ? 'bg-white' : 'bg-white/25',
                )}
              >
                {i < 4 && (
                  <span
                    aria-hidden
                    className="absolute top-9 bottom-0 left-[17px] hidden w-px bg-white/25 lg:block"
                  />
                )}
                <span
                  className={cn(
                    'hidden size-9 shrink-0 place-items-center rounded-full border text-sm font-medium lg:grid',
                    active
                      ? 'border-white bg-white text-[#163d68] ring-4 ring-white/15'
                      : 'border-white/40',
                  )}
                >
                  {done ? <Check className="size-4" /> : i + 1}
                </span>
                <span
                  className={cn(
                    'hidden min-w-0 pt-1.5 lg:block',
                    active ? 'font-semibold' : 'text-blue-100',
                  )}
                >
                  <span className="sr-only">{done ? 'Terminé · ' : ''}</span>
                  {label}
                  {done && summaries[i] && (
                    <span className="mt-1 block truncate text-xs text-blue-100">
                      {summaries[i]}
                    </span>
                  )}
                </span>
              </li>
            );
          })}
        </ol>
        <svg
          aria-hidden="true"
          viewBox="0 0 400 240"
          fill="none"
          stroke="currentColor"
          className="absolute inset-x-0 bottom-0 -z-10 hidden w-full text-blue-200/65 lg:block [@media(max-height:710px)]:opacity-20"
        >
          <defs>
            <pattern id="paper" width="20" height="20" patternUnits="userSpaceOnUse">
              <path d="M20 0H0V20" strokeOpacity=".19" />
            </pattern>
          </defs>
          <rect width="400" height="240" fill="url(#paper)" stroke="none" />
          <path
            strokeOpacity=".55"
            strokeDasharray="4 4"
            d="M0 220H400M65 70V240M307 22V225M131 22V237M0 111H400M0 48H400"
          />
          <path d="M54 111L131 48H242L319 111H54ZM131 48L208 111M65 111V211H307V111M198 111V211M45 211H329M109 211V145H153V211M115 211V151H147V211M222 139H284V181H222ZM253 139V181M222 160H284M242 48L251 55V31H273V73M44 120V208M40 124L48 116M40 212L48 204M65 228H307M61 232L69 224M303 232L311 224M198 228L202 224" />
          <circle cx="131" cy="87" r="11" />
          <path d="M120 87H142M131 76V98M153 56L211 103H295L238 56ZM174 56L232 103M195 56L253 103M216 56L274 103M182 79H266" />
        </svg>
      </header>
      <main className="mx-auto w-full max-w-[760px] min-w-0 px-5 py-8 sm:px-10 lg:py-[10vh]">
        <section aria-labelledby="setup-title">
          <p className="text-brand-700 mb-3 text-xs font-semibold tracking-widest uppercase">
            Étape {step} sur 5 · {STEPS[step - 1]}
          </p>
          <h1
            ref={heading}
            id="setup-title"
            tabIndex={-1}
            className="text-[28px] leading-tight font-semibold tracking-tight outline-none sm:text-4xl"
          >
            {title}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-600 sm:text-base">{description}</p>
          {step === 1 && (
            <fieldset disabled={savingMetier} className="mt-6 min-w-0">
              <legend className="sr-only">Vos métiers</legend>
              <TradeChecklist
                value={metiers}
                onChange={setMetiers}
                activities={activities}
                setActivities={setActivities}
              />
              <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-slate-600" aria-live="polite">
                  {count === 0
                    ? 'Aucun métier sélectionné'
                    : count === 1
                      ? '1 métier sélectionné'
                      : `${count} métiers sélectionnés`}
                </p>
                <Button
                  size="lg"
                  disabled={!canContinue}
                  loading={savingMetier}
                  onClick={confirmMetier}
                  className="w-full sm:w-auto"
                >
                  Continuer <ArrowRight className="size-4" />
                </Button>
              </div>
            </fieldset>
          )}
          {step === 2 && (
            <ZoneStep dryRun={testMode} onBack={() => setStep(1)} onNext={() => setStep(3)} />
          )}
          {step >= 3 && (
            <form
              onSubmit={handleSubmit(
                async (v) => {
                  if (step === 5) await saveCompany(v);
                  else setStep(step === 3 ? 4 : 5);
                },
                (errs) => {
                  setStep(
                    errs.name || errs.address || errs.contactEmail || errs.contactPhone ? 3 : 4,
                  );
                  requestAnimationFrame(() => focusFirstError(errs));
                },
              )}
              className="mt-6 flex flex-col gap-3"
              noValidate
            >
              <fieldset
                disabled={isSubmitting || savingName}
                className={step === 3 ? 'grid min-w-0 gap-4 sm:grid-cols-2' : 'hidden'}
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
                    required
                    autoComplete="organization"
                    placeholder="Plomberie Martin"
                    invalid={!!errors.name}
                    {...register('name')}
                  />
                </Field>
                <Field
                  label="Adresse"
                  htmlFor="address"
                  required
                  className="sm:col-span-2"
                  error={errors.address?.message}
                >
                  <Input
                    id="address"
                    required
                    autoComplete="street-address"
                    placeholder="12 rue des Artisans, 69003 Lyon"
                    invalid={!!errors.address}
                    {...register('address')}
                  />
                </Field>
                <Field
                  label="E-mail"
                  htmlFor="contactEmail"
                  required
                  error={errors.contactEmail?.message}
                >
                  <Input
                    id="contactEmail"
                    required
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
                  required
                  error={errors.contactPhone?.message}
                >
                  <Input
                    id="contactPhone"
                    required
                    type="tel"
                    autoComplete="tel"
                    placeholder="06 12 34 56 78"
                    invalid={!!errors.contactPhone}
                    {...register('contactPhone')}
                  />
                </Field>
              </fieldset>
              <div className={step === 4 ? 'grid gap-3' : 'hidden'}>
                <div className="mb-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {rates.map((r) => (
                    <button
                      type="button"
                      key={r}
                      aria-pressed={!exempt && Number(rate) === r}
                      className={selectStyle(!exempt && Number(rate) === r)}
                      onClick={() => {
                        setValue('defaultVatRate', r);
                        setValue('vatExempt', false);
                      }}
                    >
                      {(r / 100).toLocaleString('fr-FR', {
                        style: 'percent',
                        maximumFractionDigits: 3,
                      })}
                    </button>
                  ))}
                  <button
                    type="button"
                    className={cn(selectStyle(!!exempt), 'col-span-full')}
                    aria-pressed={!!exempt}
                    onClick={() => {
                      if (!Number.isFinite(rate) || rate < 0 || rate > 100)
                        setValue('defaultVatRate', 20);
                      setValue('vatExempt', true);
                    }}
                  >
                    Franchise en base de TVA (art. 293 B du CGI)
                  </button>
                  {!exempt && (
                    <details className="col-span-full text-sm text-slate-700">
                      <summary className="cursor-pointer">
                        Taux personnalisé
                        {Number.isFinite(rate) && !rates.includes(rate) ? ' · ' + vatLabel : ''}
                      </summary>
                      <Field
                        label="Taux de TVA (%)"
                        htmlFor="defaultVatRate"
                        error={errors.defaultVatRate?.message}
                        className="mt-2"
                      >
                        <Input
                          type="number"
                          step="any"
                          min="0"
                          max="100"
                          id="defaultVatRate"
                          invalid={!!errors.defaultVatRate}
                          {...register('defaultVatRate', { valueAsNumber: true })}
                        />
                      </Field>
                    </details>
                  )}
                </div>
                <details className="group rounded-xl border border-slate-200 bg-white">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-5 py-3.5 text-sm font-semibold">
                    SIREN ou SIRET et mentions légales{' '}
                    <ChevronDown className="size-4 text-slate-500 group-open:rotate-180" />
                  </summary>
                  <div className="grid gap-4 border-t border-slate-200 p-5 sm:grid-cols-2">
                    <Field label="SIREN ou SIRET" htmlFor="siret" error={errors.siret?.message}>
                      <Input
                        id="siret"
                        inputMode="numeric"
                        placeholder="123 456 789 00012"
                        invalid={!!errors.siret}
                        {...register('siret')}
                      />
                    </Field>
                    <Field label="Forme juridique" htmlFor="legalForm">
                      <Input
                        id="legalForm"
                        placeholder="SARL, SASU, auto-entrepreneur…"
                        {...register('legalForm')}
                      />
                    </Field>
                    <Field label="Capital social" htmlFor="shareCapital">
                      <Input
                        id="shareCapital"
                        placeholder="5 000 €"
                        {...register('shareCapital')}
                      />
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
                      <Input
                        id="vatNumber"
                        placeholder="FR12900123456"
                        {...register('vatNumber')}
                      />
                    </Field>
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
              </div>
              {step === 5 && (
                <fieldset disabled={isSubmitting} className="grid gap-3">
                  <legend className="sr-only">Relances de factures</legend>
                  {[false, true].map((auto) => (
                    <label
                      key={String(auto)}
                      className={cn(
                        selectStyle(auto === reminders),
                        'flex items-start gap-3 has-[:focus-visible]:outline-2',
                      )}
                    >
                      <input
                        type="radio"
                        name="reminders"
                        className="accent-brand-600 mt-1 size-4 shrink-0"
                        checked={auto === reminders}
                        onChange={() => setValue('invoiceReminders', auto)}
                      />
                      <span>
                        <strong className="font-semibold">
                          {auto ? 'Relances automatiques' : 'Suivi manuel'}
                        </strong>
                        <span className="mt-1 block text-sm text-slate-600">
                          {auto
                            ? 'Un e-mail est envoyé au client 3, 10 et 20 jours après l’échéance si la facture reste impayée.'
                            : 'Vous décidez quand contacter vos clients.'}
                        </span>
                      </span>
                    </label>
                  ))}
                </fieldset>
              )}
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                <Button
                  type="button"
                  variant="ghost"
                  disabled={isSubmitting || savingName}
                  onClick={() => setStep(step === 5 ? 4 : step === 4 ? 3 : 2)}
                >
                  <ArrowLeft className="size-4" /> Retour
                </Button>
                <Button type="submit" size="lg" loading={isSubmitting} disabled={savingName}>
                  {step === 5 ? 'Terminer' : 'Continuer'} <ArrowRight className="size-4" />
                </Button>
              </div>
              {step === 3 && (
                <button
                  type="button"
                  disabled={isSubmitting || savingName}
                  onClick={() => void saveCompany(null)}
                  className="self-end rounded-lg py-2 text-sm font-medium text-slate-600 underline-offset-4 hover:text-slate-900 hover:underline"
                >
                  {savingName ? 'Enregistrement…' : 'Enregistrer uniquement la raison sociale'}
                </button>
              )}
            </form>
          )}
        </section>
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

// Libellés courts pour l'affichage (les ids restent inchangés).
const SHORT_LABELS: Partial<Record<TradeId, string>> = {
  reno: 'Rénovation énergétique',
  plomberie: 'Plomberie',
  electricite: 'Électricité',
  menuiserie: 'Menuiserie',
  peinture: 'Peinture',
  serrurerie: 'Serrurerie',
};

const aliases: Record<TradeId, string> = {
  reno: 'isolation isolateur solaire photovoltaïque pompe à chaleur pac',
  plomberie: 'plombier chauffagiste chauffage sanitaire chaudière',
  electricite: 'électricien domotique',
  menuiserie: 'menuisier fenêtres',
  peinture: 'peintre tapisserie',
  serrurerie: 'serrurier dépannage',
};

// Les métiers sans catalogue sont enregistrés via customActivity (120 caractères).
const additional = [
  ['Maçonnerie', 'maçon béton gros œuvre', Building2],
  ['Couverture', 'couvreur toiture zingueur', Triangle],
  ['Carrelage', 'carreleur faïence', Layers],
  ['Paysagisme', 'paysagiste jardinier espaces verts', Leaf],
  ['Charpente', 'charpentier ossature bois', Triangle],
  ['Plâtrerie', 'plaquiste plâtrier placo cloisons', Layers],
  ['Climatisation', 'climaticien frigoriste ventilation', Wrench],
  ['Terrassement', 'terrassier excavation', Building2],
  ['Façades', 'façadier ravalement enduit', Building2],
  ['Étanchéité', 'étancheur infiltration', Droplets],
  ['Piscines', 'pisciniste piscinier', Droplets],
  ['Revêtements de sol', 'parquet parqueteur moquette solier', Layers],
  ['Vitrerie', 'vitrier miroitier', Layers],
  ['Métallerie', 'métallier ferronnier soudeur', Wrench],
  ['Assainissement', 'canalisation drainage fosse', Droplets],
  ['Démolition', 'déconstruction démolisseur', Building2],
  ['Nettoyage', 'entretien propreté', Droplets],
  ['Architecture', 'architecte maîtrise d’œuvre', Building2],
] as const;
const options = [
  ...TRADES.map(({ id, label, icon }) => ({
    id,
    label: SHORT_LABELS[id] ?? label,
    icon,
    keywords: aliases[id],
  })),
  ...additional.map(([label, keywords, icon]) => ({ id: null, label, keywords, icon })),
];
const normalize = (text: string) =>
  text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
const pageSize = 6;

function TradeChecklist({
  value,
  onChange,
  activities,
  setActivities,
}: {
  value: TradeId[];
  onChange: (v: TradeId[]) => void;
  activities: string[];
  setActivities: (v: string[]) => void;
}) {
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const term = normalize(query);
  const matches = options.filter(({ label, keywords }) =>
    term.split(/\s+/).every((word) => normalize(label + ' ' + keywords).includes(word)),
  );
  const visible = matches.slice(page * pageSize, (page + 1) * pageSize);
  const selected = [
    ...value.map((id) => ({ id, label: SHORT_LABELS[id] ?? id })),
    ...activities.map((label) => ({ id: null, label })),
  ];
  const hidden = selected.filter(
    (item) => !visible.some((o) => o.label === item.label && o.id === item.id),
  );
  const fits = (label: string) => [...activities, label].join(', ').length <= 120;
  function toggle(id: TradeId | null, label: string) {
    if (id) onChange(value.includes(id) ? value.filter((m) => m !== id) : [...value, id]);
    else if (activities.includes(label)) setActivities(activities.filter((m) => m !== label));
    else if (fits(label)) setActivities([...activities, label]);
  }
  const canAdd =
    !!term && !matches.length && !selected.some((item) => normalize(item.label) === term);
  const add = () => {
    if (canAdd && fits(query.trim())) {
      toggle(null, query.trim());
      setQuery('');
      setPage(0);
    }
  };
  return (
    <>
      <div className="relative mb-4">
        <Search
          aria-hidden
          className="absolute top-1/2 left-3 size-5 -translate-y-1/2 text-slate-500"
        />
        <Input
          type="search"
          aria-label="Rechercher un métier"
          placeholder="Rechercher un métier, ex. maçon…"
          value={query}
          className="h-12 pl-11"
          onChange={(e) => {
            setQuery(e.target.value);
            setPage(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) add();
          }}
        />
      </div>
      {hidden.length > 0 && (
        <div className="mb-3 flex flex-wrap gap-2">
          {hidden.map(({ id, label }) => (
            <button
              type="button"
              key={id ?? label}
              onClick={() => toggle(id, label)}
              aria-label={'Retirer ' + label}
              className="bg-brand-50 text-brand-700 flex max-w-full items-center gap-2 rounded-lg px-3 py-2 text-sm [overflow-wrap:anywhere]"
            >
              {label}
              <X aria-hidden className="size-4 shrink-0" />
            </button>
          ))}
        </div>
      )}
      <div className="grid gap-2.5 sm:grid-cols-2">
        {visible.map(({ id, label, icon: Icon }) => {
          const on = id ? value.includes(id) : activities.includes(label);
          return (
            <label
              key={label}
              className={cn(
                'has-[:focus-visible]:outline-brand-500 flex min-h-14 cursor-pointer items-center gap-3 rounded-xl border px-4 py-3 transition-colors has-[:disabled]:opacity-50 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 sm:min-h-16',
                on
                  ? 'border-brand-600 bg-brand-50 ring-brand-600 ring-1'
                  : 'hover:border-brand-300 border-slate-200 bg-white',
              )}
            >
              <input
                type="checkbox"
                checked={on}
                disabled={!id && !on && !fits(label)}
                onChange={() => toggle(id, label)}
                className="accent-brand-600 order-last ml-auto size-4 shrink-0"
              />
              <Icon
                aria-hidden
                className={cn(
                  'size-8 shrink-0 rounded-lg p-1.5 sm:size-10 sm:p-2',
                  on ? 'bg-brand-600 text-white' : 'bg-brand-50 text-brand-700',
                )}
              />
              <span className="text-[15px] font-medium">{label}</span>
            </label>
          );
        })}
      </div>
      {!matches.length && (
        <div className="py-4 text-sm" role="status">
          {canAdd ? (
            <button
              type="button"
              disabled={!fits(query.trim())}
              onClick={add}
              className="text-brand-700 flex max-w-full items-center gap-2 font-medium [overflow-wrap:anywhere]"
            >
              <Plus aria-hidden className="size-4 shrink-0" />
              Ajouter « {query.trim()} »
            </button>
          ) : (
            'Métier déjà sélectionné'
          )}
        </div>
      )}
      {((canAdd && !fits(query.trim())) ||
        visible.some((o) => !o.id && !activities.includes(o.label) && !fits(o.label))) && (
        <p role="alert" className="mt-2 text-sm text-rose-700">
          Les activités personnalisées sont limitées à 120 caractères au total.
        </p>
      )}
      {matches.length > pageSize && (
        <div className="mt-3 flex items-center justify-between text-sm text-slate-600">
          <span aria-live="polite">
            {page * pageSize + 1}–{page * pageSize + visible.length} sur {matches.length} métiers
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label="Métiers précédents"
              disabled={!page}
              onClick={() => setPage(page - 1)}
              className="rounded-lg border border-slate-200 p-2 disabled:opacity-30"
            >
              <ArrowLeft className="size-4" />
            </button>
            <button
              type="button"
              aria-label="Métiers suivants"
              disabled={(page + 1) * pageSize >= matches.length}
              onClick={() => setPage(page + 1)}
              className="rounded-lg border border-slate-200 p-2 disabled:opacity-30"
            >
              <ArrowRight className="size-4" />
            </button>
          </div>
        </div>
      )}
    </>
  );
}
