import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Crown, Download, Eye, FileUp, ImagePlus, Pipette, RotateCcw, Trash2 } from '@/lib/icons';
import { Link } from 'react-router-dom';
import { Modal } from '@/components/ui/Modal';
import { DEFAULT_CANVAS_LAYOUT, withDefaultElements } from '@/lib/canvas-layout';
import { Button } from '@/components/ui/Button';
import { buttonClasses } from '@/components/ui/button-variants';
import { Input } from '@/components/ui/Input';
import { QuoteCanvasEditor } from '@/components/QuoteCanvasEditor';
import { useApi } from '@/hooks/useApi';
import { useAuth } from '@/hooks/useAuth';
import { api, userMessage } from '@/lib/api';
import { toast } from '@/lib/toast';
import { QUOTE_PREVIEW_PATH, type PdfCompany } from '@/lib/quote-pdf';
import { cn } from '@/lib/cn';
import type { CanvasEl, PlanInfo, QuoteTemplate } from '@/types';

// Devis fictif pour l'aperçu du modèle.
const SAMPLE_QUOTE = {
  clientName: 'Marie Lambert',
  clientEmail: 'marie.lambert@email.fr',
  vatRate: 0.1,
  discountType: 'percent' as const,
  discountValue: 0,
  notes: null as string | null, // laisse apparaître les conditions par défaut du modèle
  lines: [
    { id: '1', label: 'Dépose et évacuation ancien carrelage', unit: 'm2', quantity: 24, unitPrice: 18 },
    { id: '2', label: 'Fourniture et pose carrelage 60×60', unit: 'm2', quantity: 24, unitPrice: 62 },
    { id: '3', label: 'Ragréage autolissant', unit: 'm2', quantity: 24, unitPrice: 14.5 },
    { id: '4', label: 'Plinthes assorties', unit: 'ml', quantity: 18, unitPrice: 9 },
  ],
};

const ACCENT_PRESETS = [
  { label: 'Orange', value: '#ea580c' },
  { label: 'Indigo', value: '#4f46e5' },
  { label: 'Bleu', value: '#2563eb' },
  { label: 'Vert BTP', value: '#16a34a' },
  { label: 'Ardoise', value: '#475569' },
  { label: 'Rouge', value: '#dc2626' },
];

const LOGO_POSITIONS = [
  { value: 'left', label: 'Gauche' },
  { value: 'center', label: 'Centre' },
  { value: 'right', label: 'Droite' },
] as const;

const DEFAULTS: QuoteTemplate = {
  accentColor: '#ea580c',
  logoDataUrl: null,
  logoPosition: 'left',
  showReference: true,
  showDate: true,
  showClientEmail: true,
  showCompanyDetails: true,
  showLegal: true,
  footerText: "Devis valable 30 jours à compter de sa date d'émission.",
  conditionsTitle: 'Conditions',
  conditionsText: 'Acompte de 30 % à la commande. Solde à la fin du chantier.',
  backgroundImageUrl: null,
};

type EditorTab = 'style' | 'layout';

export function QuoteTemplateEditor() {
  const { activeMembership } = useAuth();
  const company = activeMembership?.company.name ?? 'Mon entreprise';
  // Émetteur issu de la fiche entreprise
  const companyForPdf: PdfCompany = useMemo(
    () => activeMembership?.company ?? { name: company },
    [activeMembership, company],
  );
  // Vrai si des mentions légales sont renseignées (sinon on invite à les remplir).
  const hasLegalInfo = Boolean(
    activeMembership?.company &&
      (activeMembership.company.siret ||
        activeMembership.company.legalForm ||
        activeMembership.company.insuranceName ||
        activeMembership.company.vatNumber),
  );
  // Personnalisation incluse à partir de l'offre Essentiel. L'offre en session peut être périmée
  // (changement fait ailleurs) : on suit le serveur dès qu'il a répondu.
  const { data: planInfo } = useApi<PlanInfo>('/api/v1/billing/plan');
  const sessionPlan = activeMembership?.company.plan;
  const canCustomize = planInfo
    ? Boolean(planInfo.features.quote_customization)
    : sessionPlan === 'essentiel' || sessionPlan === 'pro';
  const { data: savedTpl, loading, error, refetch } = useApi<QuoteTemplate>('/api/v1/quote-templates');

  if (loading) return <p role="status" className="p-6 text-sm text-slate-600">Chargement du modèle…</p>;
  if (error) return (
    <div role="alert" className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
      <p>Impossible de charger votre modèle. {error}</p>
      <Button variant="secondary" onClick={refetch}>Réessayer</Button>
    </div>
  );

  return <Editor savedTpl={savedTpl} companyForPdf={companyForPdf} canCustomize={canCustomize} hasLegalInfo={hasLegalInfo} />;
}

function Editor({ savedTpl, companyForPdf, canCustomize, hasLegalInfo }: {
  savedTpl: QuoteTemplate | null;
  companyForPdf: PdfCompany;
  canCustomize: boolean;
  hasLegalInfo: boolean;
}) {
  const [baseline, setBaseline] = useState<QuoteTemplate>(() => ({
    ...DEFAULTS, ...savedTpl,
    canvasLayout: withDefaultElements(savedTpl?.canvasLayout ?? DEFAULT_CANVAS_LAYOUT),
  }));
  const [tab, setTab] = useState<EditorTab>('layout');
  const [tpl, setTpl] = useState<QuoteTemplate>(baseline);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [pdfFailed, setPdfFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dialog, setDialog] = useState<'preview' | 'discard' | null>(null);
  const [revision, setRevision] = useState(0);
  const setSaveError = (msg: string) => { toast.error(msg); };
  const fileRef = useRef<HTMLInputElement>(null);
  const bgRef = useRef<HTMLInputElement>(null);

  const dirty = JSON.stringify(tpl) !== JSON.stringify(baseline);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const showPdf = tab === 'style' || dialog === 'preview';
  useEffect(() => {
    if (!showPdf) return;
    const controller = new AbortController();
    const { signal } = controller;
    let url: string | undefined;
    const timer = window.setTimeout(async () => {
      try {
        const sample = companyForPdf.vatExempt ? { ...SAMPLE_QUOTE, vatRate: 0 } : SAMPLE_QUOTE;
        url = await api.blobUrl(QUOTE_PREVIEW_PATH, { ...sample, template: tpl }, signal);
        if (signal.aborted) URL.revokeObjectURL(url);
        else setPdfUrl(url);
      } catch {
        if (!signal.aborted) setPdfFailed(true);
      }
    }, 350);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      if (url) URL.revokeObjectURL(url);
      setPdfUrl(null);
      setPdfFailed(false);
    };
  }, [tpl, companyForPdf, showPdf]);

  const set = (patch: Partial<QuoteTemplate>) => setTpl((t) => ({ ...t, ...patch }));

  const onLayoutChange = (layout: CanvasEl[]) => set({ canvasLayout: layout });

  const readImage = (event: React.ChangeEvent<HTMLInputElement>, key: 'backgroundImageUrl' | 'logoDataUrl') => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const limit = key === 'logoDataUrl' ? 1_500_000 : 4_000_000;
    if (!['image/png', 'image/jpeg'].includes(file.type) || file.size > limit) {
      setSaveError(key === 'logoDataUrl' ? 'Choisissez un logo PNG ou JPG de 1,5 Mo maximum.' : 'Choisissez un fond PNG ou JPG de 4 Mo maximum.');
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => setSaveError('Impossible de lire ce fichier.');
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => setSaveError('Image illisible. Essayez un autre fichier.');
      image.onload = () => {
        if (Math.max(image.width, image.height) > 6000 || image.width * image.height > 16_000_000) {
          setSaveError('Réduisez l’image à 6 000 pixels par côté et 16 mégapixels maximum.');
          return;
        }
        set({ [key]: reader.result });
      };
      image.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  };

  const save = async () => {
    setSaving(true);
    try {
      await api.patch('/api/v1/quote-templates', tpl);
      toast.success('Modèle de devis enregistré');
      setBaseline(tpl);
    } catch (e) {
      setSaveError(userMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const preview = pdfFailed ? (
    <p role="alert" className="p-4 text-sm text-danger">Impossible de générer l’aperçu PDF. Vérifiez les images du modèle.</p>
  ) : pdfUrl ? (
    <iframe src={`${pdfUrl}#toolbar=0&navpanes=0&view=FitH`} title="Aperçu du modèle de devis" className="size-full" />
  ) : (
    <p role="status" className="p-4 text-sm text-slate-600">Préparation de l’aperçu…</p>
  );

  const editor = (
    <div className="@container flex h-full min-h-0 flex-col gap-3">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-2">
        <Segmented
          value={tab}
          options={[
            { value: 'layout', label: 'Éditeur libre' },
            { value: 'style', label: 'Logo et réglages' },
          ]}
          onChange={setTab}
        />
        <div className="flex min-w-0 flex-1 basis-full items-center justify-end gap-1.5 @[640px]:basis-auto">
          <span role="status" className="mr-auto flex items-center gap-1.5 text-xs text-slate-600 @[640px]:mr-2">
            <span className={cn('size-2 rounded-full', dirty ? 'bg-amber-500' : 'bg-emerald-500')} />
            {saving ? 'En cours…' : dirty ? 'Non enregistré' : 'Enregistré'}
          </span>
          {dirty && (
            <Button variant="ghost" size="sm" className="px-1.5 sm:px-2" disabled={saving} onClick={() => setDialog('discard')}
              title="Abandonner les modifications" aria-label="Abandonner les modifications">
              <RotateCcw className="size-4" />
            </Button>
          )}
          <Button variant="secondary" size="sm" className="px-2 sm:px-3" onClick={() => setDialog('preview')} title="Aperçu PDF" aria-label="Aperçu PDF">
            <Eye className="size-4" />
            <span className="hidden @[350px]:inline @[640px]:hidden">PDF</span>
            <span className="hidden @[640px]:inline">Aperçu PDF</span>
          </Button>
          <Button size="sm" onClick={save} loading={saving} disabled={!canCustomize || !dirty}>
            Enregistrer
          </Button>
        </div>
      </div>

      <div className={cn('min-h-0 min-w-0 flex-1', tab !== 'layout' && 'hidden')}>
        <QuoteCanvasEditor
          key={revision}
          tpl={tpl}
          company={companyForPdf}
          onChange={onLayoutChange}
          onSettings={() => setTab('style')}
          active={canCustomize && tab === 'layout' && dialog === null}
        />
      </div>

      {tab === 'style' && (
        <div className="grid min-h-0 flex-1 grid-rows-1 gap-4 @[750px]:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
          <div data-tour="template-style" className="min-w-0 divide-y overflow-y-auto overscroll-contain divide-slate-100 rounded-xl border border-slate-200 bg-white px-4 sm:px-5">
            <Step n={1} title="Logo" hint="PNG ou JPG, 1,5 Mo maximum. Déplacez le logo directement sur la feuille dans l’éditeur libre.">
              {tpl.logoDataUrl ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <img
                      src={tpl.logoDataUrl}
                      alt="Logo"
                      className="h-12 max-w-[120px] rounded-lg border border-slate-200 bg-white object-contain p-1"
                    />
                    <button
                      type="button"
                      onClick={() => fileRef.current?.click()}
                      className="text-sm text-slate-600 transition-colors hover:text-slate-900"
                    >
                      Remplacer
                    </button>
                    <button
                      type="button"
                      onClick={() => set({ logoDataUrl: null })}
                      className="text-sm text-danger transition-colors hover:text-danger-deep"
                    >
                      Supprimer
                    </button>
                  </div>
                  <p className="text-xs text-slate-600">Position sur les factures</p>
                  <Segmented
                    value={tpl.logoPosition}
                    options={LOGO_POSITIONS}
                    onChange={(v) => set({ logoPosition: v })}
                  />
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-brand-200 bg-brand-50/40 py-3 text-sm font-medium text-slate-900 transition-colors hover:border-slate-400 hover:text-slate-700"
                >
                  <ImagePlus className="size-4" />
                  Ajouter un logo
                </button>
              )}
              <input ref={fileRef} type="file" accept="image/png,image/jpeg" className="hidden" onChange={(e) => readImage(e, 'logoDataUrl')} />
            </Step>

            <Step n={2} title="Couleur">
              <div className="flex flex-wrap items-center gap-2">
                {ACCENT_PRESETS.map((c) => {
                  const active = tpl.accentColor.toLowerCase() === c.value;
                  return (
                    <button
                      key={c.value}
                      type="button"
                      title={c.label}
                      aria-label={c.label}
                      aria-pressed={active}
                      onClick={() => set({ accentColor: c.value })}
                      className={cn(
                        'grid size-8 place-items-center rounded-full ring-offset-2 transition-shadow',
                        active ? 'ring-2 ring-slate-900' : 'hover:ring-2 hover:ring-slate-300',
                      )}
                      style={{ backgroundColor: c.value }}
                    >
                      {active && <Check className="size-4 text-white" />}
                    </button>
                  );
                })}
                <label
                  className={cn(
                    'relative flex h-8 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm transition-colors',
                    ACCENT_PRESETS.some((c) => c.value === tpl.accentColor.toLowerCase())
                      ? 'border-slate-200 text-slate-600 hover:border-slate-300'
                      : 'border-slate-900 text-slate-900',
                  )}
                >
                  <Pipette className="size-4" /> Autre
                  <input
                    type="color"
                    value={tpl.accentColor}
                    onChange={(e) => set({ accentColor: e.target.value })}
                    className="absolute inset-0 size-full cursor-pointer opacity-0"
                  />
                </label>
              </div>
            </Step>

            <Step n={3} title="Informations affichées">
              <div className="grid overflow-hidden rounded-card border border-slate-200 bg-surface @[1050px]:grid-cols-2 [&>label]:border-b [&>label]:border-slate-100 @[1050px]:[&>label:nth-child(odd)]:border-r">
                {(
                  [
                    { key: 'showReference', label: 'Référence du devis' },
                    { key: 'showDate', label: "Date d'émission" },
                    { key: 'showClientEmail', label: 'Email du client' },
                    { key: 'showCompanyDetails', label: 'Coordonnées légales' },
                    { key: 'showLegal', label: 'Mentions sur la première page', hint: 'Les informations contractuelles restent en annexe.' },
                  ] as { key: ToggleKey; label: string; hint?: string }[]
                ).map(({ key, label, hint }) => (
                  <Toggle
                    key={key}
                    label={label}
                    hint={hint}
                    checked={tpl[key]}
                    onChange={(v) => set({ [key]: v })}
                  />
                ))}
              </div>
              {!hasLegalInfo && (
                <p className="text-xs text-slate-500">
                  À compléter dans{' '}
                  <Link to="/dashboard/entreprise" className="font-medium text-slate-700 underline">
                    Réglages › Entreprise
                  </Link>
                </p>
              )}
            </Step>

            <Step n={4} title="Conditions">
              <Input
                value={tpl.conditionsTitle ?? ''}
                onChange={(e) => set({ conditionsTitle: e.target.value })}
                placeholder="Conditions"
                maxLength={60}
                aria-label="Titre du bloc conditions"
              />
              <textarea
                value={tpl.conditionsText ?? ''}
                onChange={(e) => set({ conditionsText: e.target.value })}
                placeholder="Acompte de 30 % à la commande. Solde à la fin du chantier."
                maxLength={2000}
                rows={4}
                aria-label="Conditions par défaut"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-brand-500 focus:ring-2 focus:ring-brand-100 focus:outline-none"
              />
              <p className="text-xs text-slate-500">
                Ajoutées à tous vos devis. Les conditions saisies sur un devis remplacent ce texte.
              </p>
            </Step>

            <Step n={5} title="Pied de page">
              <Input
                aria-label="Pied de page"
                maxLength={500}
                value={tpl.footerText}
                onChange={(e) => set({ footerText: e.target.value })}
                placeholder="Devis valable 30 jours"
              />
            </Step>
            <Step n={6} title="Fond de page" hint="Importez votre papier à en-tête au format A4 portrait. PNG ou JPG, 4 Mo maximum.">
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" size="sm" onClick={() => bgRef.current?.click()}>
                  <FileUp className="size-4" /> {tpl.backgroundImageUrl ? 'Remplacer le fond' : 'Importer un fond A4'}
                </Button>
                {tpl.backgroundImageUrl && (
                  <Button variant="ghost" size="sm" className="text-danger" onClick={() => set({ backgroundImageUrl: null })}>
                    <Trash2 className="size-4" /> Retirer le fond
                  </Button>
                )}
                <input ref={bgRef} type="file" accept="image/png,image/jpeg" className="hidden" onChange={(e) => readImage(e, 'backgroundImageUrl')} />
              </div>
            </Step>
          </div>
          <div data-tour="template-preview" className="hidden min-h-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-100 @[750px]:block">
            {dialog !== 'preview' && preview}
          </div>
        </div>
      )}

      <Modal open={dialog === 'preview'} onClose={() => setDialog(null)} title="Aperçu PDF" size="stats">
        <div className="flex h-full flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-slate-600">
            <p>Exemple avec des données fictives. Les devis envoyés utilisent cette mise en page et ses annexes.</p>
            {pdfUrl && (
              <a className={buttonClasses('secondary', 'sm')} href={pdfUrl} download="exemple-devis.pdf">
                <Download className="size-4" /> Télécharger l’exemple
              </a>
            )}
          </div>
          <div className="min-h-0 flex-1 overflow-hidden rounded-lg bg-slate-100">{preview}</div>
        </div>
      </Modal>
      <Modal open={dialog === 'discard'} onClose={() => setDialog(null)} size="md" title="Abandonner les modifications ?">
        <p className="text-sm text-slate-600">Le dernier modèle enregistré remplacera vos modifications et effacera l’historique de cette session.</p>
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <Button size="sm" variant="secondary" onClick={() => setDialog(null)}>Continuer à modifier</Button>
          <Button size="sm" variant="danger" onClick={() => {
            setTpl(baseline);
            setRevision((n) => n + 1);
            setDialog(null);
          }}>Abandonner</Button>
        </div>
      </Modal>
    </div>
  );

  if (canCustomize) return editor;

  // Hors Pro : éditeur visible mais flouté et inactif, avec invitation à changer d'offre.
  return (
    <div className="relative h-full">
      <div inert aria-hidden="true" className="pointer-events-none h-full select-none blur-md">
        {editor}
      </div>
      <div className="absolute inset-0 flex justify-center overflow-y-auto bg-white/40 px-4">
        <div
          role="dialog"
          aria-labelledby="quote-lock-title"
          className="sticky top-1/3 mt-[20vh] h-fit w-full max-w-md rounded-card border border-slate-200 bg-white p-6 text-center shadow-lg"
        >
          <span className="mx-auto grid size-10 place-items-center rounded-full bg-amber-50">
            <Crown className="size-5 text-amber-600" />
          </span>
          <h2 id="quote-lock-title" className="mt-4 text-base font-semibold text-slate-900">
            Personnalisation du devis disponible dès l'offre Essentiel
          </h2>
          <p className="mt-2 text-sm text-slate-500">
            Ajoutez votre logo, vos couleurs et votre propre mise en page sur les devis envoyés à vos clients.
          </p>
          <Link to="/dashboard/subscription" className={buttonClasses('primary', 'md', 'mt-5 w-full')}>
            Changer votre abonnement
          </Link>
        </div>
      </div>
    </div>
  );
}

type ToggleKey = 'showReference' | 'showDate' | 'showClientEmail' | 'showCompanyDetails' | 'showLegal';

function Step({ n, title, hint, children }: { n: number; title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="flex gap-3 py-5">
      <span className="grid size-6 shrink-0 place-items-center rounded-lg bg-brand-50 text-xs font-semibold text-slate-900">
        {n}
      </span>
      <div className="min-w-0 flex-1 space-y-2">
        <div>
          <h2 className="text-sm leading-6 font-semibold text-slate-900">{title}</h2>
          {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
        </div>
        {children}
      </div>
    </section>
  );
}

function Toggle({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-center gap-3 px-3 py-1.5 transition-colors hover:bg-slate-50">
      <span className="min-w-0 flex-1">
        <span className="block text-sm text-slate-700">{label}</span>
        {hint && <span className="block text-xs text-slate-400">{hint}</span>}
      </span>
      <input type="checkbox" className="peer sr-only" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span
        aria-hidden="true"
        className={cn(
          'relative h-5 w-9 shrink-0 rounded-full transition-colors peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand-500',
          checked ? 'bg-brand-600' : 'bg-slate-300',
        )}
      >
        <span
          className={cn(
            'absolute left-0.5 top-0.5 size-4 rounded-full bg-white shadow-sm transition-transform',
            checked && 'translate-x-4',
          )}
        />
      </span>
    </label>
  );
}

function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="inline-flex max-w-full flex-wrap rounded-lg bg-slate-100 p-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            'min-h-9 rounded-md px-2 py-1 text-xs transition-colors sm:px-3 sm:text-sm',
            value === o.value ? 'bg-white font-medium text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
