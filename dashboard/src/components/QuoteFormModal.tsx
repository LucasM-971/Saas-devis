import { OfferPicker } from '@/components/OfferPicker';
import { OFFER_LABELS } from '@/lib/quote-math';
import type { Offer } from '@/types';
import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronUp, Download, Link2, Plus, Send, Trash2 } from '@/lib/icons';
import { QuoteReplies } from './QuoteReplies';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { useApi } from '@/hooks/useApi';
import { useAuth } from '@/hooks/useAuth';
import { api, userMessage } from '@/lib/api';
import { computeQuoteTotals } from '@/lib/quote-math';
import { QUOTE_PREVIEW_PATH, type PdfCompany } from '@/lib/quote-pdf';
import { formatCurrency, formatPercent } from '@/lib/format';
import { nextActions, STATUS_META } from '@/lib/quote-status';
import { toast } from '@/lib/toast';
import { UNIT_OPTIONS, unitLabel } from '@/lib/units';
import { cn } from '@/lib/cn';
import { ConversationThread } from '@/components/chat/ConversationModal';
import type { DiscountType, Quote, QuoteDraft, QuoteStatus } from '@/types';

// vatRate : '' = TVA du devis, sinon taux propre à la ligne (ex. '0.1').
type LineDraft = { label: string; unit: string; quantity: string; unitPrice: string; vatRate: string };
type PriceItem = { id: string; label: string; unit: string; unitPrice: number };
// Émetteur par défaut si aucune entreprise active (référence stable pour l'effet PDF).
const FALLBACK_COMPANY: PdfCompany = { name: 'Mon entreprise' };
const VAT_OPTIONS = [0.2, 0.1, 0.055, 0];
const emptyLine = (): LineDraft => ({
  label: '',
  unit: 'unit',
  quantity: '1',
  unitPrice: '',
  vatRate: '',
});

function toDraft(lines: QuoteDraft['lines'] | Quote['lines'] | null | undefined): LineDraft[] {
  return lines?.length ? lines.map(l => ({
    label: l.label, unit: l.unit ?? 'unit', quantity: String(l.quantity),
    unitPrice: String(l.unitPrice),
    vatRate: 'vatRate' in l && l.vatRate != null ? String(l.vatRate) : '',
  })) : [emptyLine()];
}

function parseLines(lines: LineDraft[]) {
  return lines.map(l => ({
    label: l.label, unit: l.unit, quantity: Number(l.quantity) || 0,
    unitPrice: Number(l.unitPrice) || 0, vatRate: l.vatRate === '' ? null : Number(l.vatRate),
  }));
}

const validLines = (items: LineDraft[]) => parseLines(items).filter(l => l.label.trim() && l.quantity > 0);

type Props = {
  showReplies?: boolean;
  open: boolean;
  quote: Quote | null; // null = création
  draft?: QuoteDraft | null; // pré-remplissage après import d'un fichier (création only)
  onClose: () => void;
  onSaved: () => void;
};

// Validité par défaut : 30 jours après aujourd'hui (date affichée sur le devis).
function defaultValidity() {
  const d = new Date();
  d.setDate(d.getDate() + 30);
  return d.toISOString().slice(0, 10);
}

export function QuoteFormModal({ showReplies, open, quote, draft, onClose: closeDialog, onSaved }: Props) {
  const { activeMembership } = useAuth();
  // Objet entreprise complet (identité + mentions légales) transmis au PDF.
  const company: PdfCompany = activeMembership?.company ?? FALLBACK_COMPANY;
  // Un devis conforme exige l'identité de l'émetteur : on alerte si elle manque.
  const missingLegal =
    !('siret' in company && company.siret) || !('address' in company && company.address);
  const { data: grille } = useApi<PriceItem[]>('/api/v1/pricing/items');

  const hasThread = quote?.emailStatus === 'sent' || !!quote?.emailReplyCount;
  const [tab, setTab] = useState<'edit' | 'preview' | 'chat' | 'replies'>('edit');
  const [issuedLink, setSharedLink] = useState<{
    quoteId: string;
    url: string;
    decisionCode: string | null;
  } | null>(null);
  const sharedLink = open && issuedLink?.quoteId === quote?.id ? issuedLink : null;
  const onClose = () => {
    setSharedLink(null);
    closeDialog();
  };
  const [clientName, setClientName] = useState('');
  const [clientEmail, setClientEmail] = useState('');
  const [vatRate, setVatRate] = useState(0.2);
  // Franchise en base (art. 293 B) : pas de TVA, le serveur l'impose aussi.
  const vatExempt = !!activeMembership?.company.vatExempt;
  const [discountType, setDiscountType] = useState<DiscountType | ''>('');
  const [discountValue, setDiscountValue] = useState('');
  const [notes, setNotes] = useState('');
  const [clientAddress, setClientAddress] = useState('');
  const [siteAddress, setSiteAddress] = useState('');
  const [validUntil, setValidUntil] = useState('');
  const [executionDelay, setExecutionDelay] = useState('');
  const [paymentTerms, setPaymentTerms] = useState('');
  const [standard, setStandard] = useState([emptyLine()]);
  const [economy, setEconomy] = useState([emptyLine()]);
  const [premium, setPremium] = useState([emptyLine()]);
  const [multiple, setMultiple] = useState(false);
  const [choice, setChoice] = useState<Offer>('standard');
  const lines = { standard, economy, premium }[choice];
  const setLines = { standard: setStandard, economy: setEconomy, premium: setPremium }[choice];
  const [materials, setMaterials] = useState('');
  const [labor, setLabor] = useState('');
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const archivePath = quote && ['envoye', 'accepte', 'refuse', 'expire'].includes(quote.status)
    ? `/api/v1/quotes/${quote.id}/document`
    : null;
  const [saving, setSaving] = useState(false);
  // Passe à true au premier clic sur Enregistrer/Envoyer : les champs requis vides s'encadrent en rouge.
  const [showErrors, setShowErrors] = useState(false);
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clientEmail.trim());
  const nameInvalid = showErrors && !clientName.trim();
  const emailInvalid = showErrors && !emailOk;
  const addressInvalid = showErrors && !clientAddress.trim();
  const setError = (msg: string) => { toast.error(msg); };

  // Initialise le formulaire : devis édité, sinon brouillon importé, sinon vide.
  useEffect(() => {
    if (!open) return;
    setTab(showReplies && quote?.emailReplyCount ? 'replies' : 'edit');
    setShowErrors(false);
    // En création, un brouillon importé sert de source de pré-remplissage.
    const src = quote ?? (draft && !quote ? draft : null);
    setClientName(src?.clientName ?? '');
    setClientEmail(src?.clientEmail ?? '');
    setVatRate(vatExempt ? 0 : src?.vatRate ?? activeMembership?.company.defaultVatRate ?? 0.2);
    setDiscountType(src?.discountType ?? '');
    setDiscountValue(src?.discountValue ? String(src.discountValue) : '');
    setNotes(src?.notes ?? '');
    setClientAddress(src?.clientAddress ?? '');
    setSiteAddress(src?.siteAddress ?? '');
    setValidUntil(src?.validUntil ?? defaultValidity());
    setExecutionDelay(src?.executionDelay ?? '');
    setPaymentTerms(src?.paymentTerms ?? '');
    const strip = (l: LineDraft[]) => (vatExempt ? l.map(x => ({ ...x, vatRate: '' })) : l);
    setStandard(strip(toDraft(src?.lines)));
    setEconomy(toDraft(quote?.economyLines));
    setPremium(toDraft(quote?.premiumLines));
    setMultiple(!!quote?.economyLines);
    setChoice('standard');
    setMaterials(String(quote?.materialsCost ?? ''));
    setLabor(String(quote?.laborCost ?? ''));
  }, [open, quote, draft, activeMembership, showReplies, vatExempt]);

  const parsed = useMemo(() => parseLines(lines), [lines]);

  const draftQuote: Quote = useMemo(
    () => ({
      id: quote?.id ?? 'draft',
      reference: (quote?.reference ?? 'NOUVEAU') + (multiple ? ' - ' + OFFER_LABELS[choice] : ''),
      clientName: clientName || 'Client',
      clientEmail: clientEmail || undefined,
      status: quote?.status ?? 'brouillon',
      vatRate,
      discountType: discountType || null,
      discountValue: Number(discountValue) || 0,
      notes: notes || null,
      createdAt: quote?.createdAt ?? new Date().toISOString().slice(0, 10),
      lines: parsed.map((l, i) => ({ id: String(i), ...l })),
    }),
    [quote, clientName, clientEmail, vatRate, discountType, discountValue, notes, parsed, multiple, choice],
  );

  const totals = useMemo(() => computeQuoteTotals(draftQuote), [draftQuote]);

  // Toutes les formules doivent figurer dans le même PDF, quelle que soit celle en cours d’édition.
  const previewBody = useMemo(() => ({
    quoteId: quote?.id,
    clientName: clientName.trim() || 'Client',
    clientEmail: clientEmail.trim() || undefined,
    vatRate,
    discountType: discountType || null,
    discountValue: Number(discountValue) || 0,
    notes: notes || null,
    clientAddress: clientAddress || null,
    siteAddress: siteAddress || null,
    validUntil: validUntil || null,
    executionDelay: executionDelay || null,
    paymentTerms: paymentTerms || null,
    lines: validLines(standard),
    economyLines: multiple ? validLines(economy) : null,
    premiumLines: multiple ? validLines(premium) : null,
  }), [quote?.id, clientName, clientEmail, vatRate, discountType, discountValue, notes, clientAddress,
    siteAddress, validUntil, executionDelay, paymentTerms, standard, multiple, economy, premium]);

  useEffect(() => {
    setPreviewError(null);
    setPdfUrl(null);
    if (!open || tab !== 'preview') return;
    const controller = new AbortController();
    const { signal } = controller;
    let currentUrl: string | undefined;
    const request = archivePath
      ? api.blobUrl(`${archivePath}/issued`, undefined, signal)
      : api.blobUrl(QUOTE_PREVIEW_PATH, previewBody, signal);
    request.then((url) => {
      if (signal.aborted) URL.revokeObjectURL(url);
      else {
        currentUrl = url;
        setPdfUrl(url);
      }
    }).catch((e) => { if (!signal.aborted) setPreviewError(userMessage(e)); });
    return () => {
      controller.abort();
      if (currentUrl) URL.revokeObjectURL(currentUrl);
    };
  }, [open, tab, archivePath, previewBody]);

  const downloadDraft = async () => {
    try {
      const url = pdfUrl ?? await api.blobUrl(QUOTE_PREVIEW_PATH, previewBody);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${quote?.reference ?? 'NOUVEAU'}.pdf`;
      link.click();
      if (!pdfUrl) URL.revokeObjectURL(url);
    } catch (e) {
      setError(userMessage(e));
    }
  };

  const updateLine = (i: number, patch: Partial<LineDraft>) =>
    setLines((prev) => prev.map((l, idx) => (idx === i ? { ...l, ...patch } : l)));

  // Réordonne les postes (le devis final suit cet ordre).
  const moveLine = (i: number, dir: -1 | 1) =>
    setLines((prev) => {
      const j = i + dir;
      if (j < 0 || j >= prev.length) return prev;
      const next = [...prev];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });


  const price = (items: LineDraft[]) => computeQuoteTotals({
    ...draftQuote, lines: parseLines(items).map((l, i) => ({ ...l, id: String(i) })),
  }).total;
  const costs = Number(materials) + Number(labor);
  const margin = Math.round((totals.netSubtotal - costs) * 100) / 100;
  const validCosts = [materials, labor].every(v => !v || (/^\d+(\.\d{1,2})?$/.test(v) && Number.isFinite(Number(v))));


  // Valide le formulaire ; renvoie le corps à enregistrer, ou null (erreur affichée).
  const buildBody = () => {
    if (!clientName.trim()) return void setError('Le nom du client est requis.'), null;
    if (clientEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clientEmail.trim()))
      return void setError("L'email du client n'est pas valide."), null;
    if (!validCosts) return void setError('Saisissez des coûts positifs ou nuls au centime près.'), null;
    if (multiple) {
      for (const key of ['economy', 'standard', 'premium'] as const) {
        const items = { economy, standard, premium }[key];
        if (!validLines(items).length || items.some(l => (l.label.trim() || l.unitPrice) && (!l.label.trim() || !(Number(l.quantity) > 0) || Number(l.unitPrice) < 0))) {
          setChoice(key);
          setTab('edit');
          return void setError('Complétez les postes de la formule ' + OFFER_LABELS[key] + '.'), null;
        }
      }
    }
    if (!validLines(standard).length) return void setError('Ajoutez au moins une ligne valide.'), null;
    return {
      ...previewBody,
      quoteId: undefined,
      materialsCost: materials ? Number(materials) : null,
      laborCost: labor ? Number(labor) : null,
    };
  };

  const save = async () => {
    const body = buildBody();
    if (!body) return;
    setSaving(true);
    try {
      if (quote) await api.patch(`/api/v1/quotes/${quote.id}`, body);
      else await api.post('/api/v1/quotes', body);
      toast.success(quote ? 'Devis enregistré' : 'Devis créé');
      onSaved();
      onClose();
    } catch (e) {
      setError(userMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const changeStatus = async (status: QuoteStatus) => {
    if (!quote) return;
    try {
      if (status === 'pret') {
        const body = buildBody();
        if (!body) return;
        await api.patch(`/api/v1/quotes/${quote.id}`, body);
      }
      await api.patch(`/api/v1/quotes/${quote.id}/status`, {
        status,
        ...(quote.economyLines && status === 'accepte' && { selectedOffer: choice }),
      });
    } catch (e) {
      toast.error('Statut non modifié', { description: userMessage(e) });
      return;
    }
    toast.success(`Devis ${quote.reference} : ${STATUS_META[status].label.toLowerCase()}`);
    onSaved();
    onClose();
  };

  // Envoie le devis au client par e-mail (le serveur passe le statut à « envoyé »).
  const [sending, setSending] = useState(false);
  const sendByEmail = async () => {
    if (!quote) return;
    // Enregistre d'abord les saisies en cours (adresse, e-mail du client…) :
    // le serveur vérifie les mentions sur le devis stocké, pas sur le formulaire.
    const editable = !['envoye', 'accepte', 'refuse', 'expire'].includes(quote.status);
    setShowErrors(true);
    const body = editable ? buildBody() : undefined;
    if (body === null) return;
    if (!emailOk) return setError("Renseignez un email client valide pour envoyer le devis.");
    const missing = [
      !company.address && "adresse de l'entreprise",
      !company.siret && 'SIREN ou SIRET',
      company.insuranceName && !company.insuranceCoverage && "couverture géographique de l'assurance",
      company.insuranceCoverage && !company.insuranceName && 'assureur décennal',
      !clientAddress.trim() && 'adresse du client',
    ].filter(Boolean);
    if (missing.length)
      return setError(`Mentions obligatoires manquantes : ${missing.join(', ')}.`);
    setSending(true);
    try {
      if (body) await api.patch(`/api/v1/quotes/${quote.id}`, body);
      await api.post(`/api/v1/quotes/${quote.id}/send`);
      toast.success(`Devis ${quote.reference} envoyé`, {
        description: `Envoyé par email à ${clientEmail.trim()}`,
      });
      onSaved();
      onClose();
    } catch (e) {
      setError(userMessage(e));
    } finally {
      setSending(false);
    }
  };

  // Lien client à transmettre soi-même (SMS, WhatsApp…) : le client complète
  // ses coordonnées puis accepte ou refuse. Un devis validé passe à « envoyé ».
  const [sharing, setSharing] = useState(false);
  const copyClientLink = async () => {
    if (!quote) return;
    if ((quote.publicLinkActive || sharedLink) && !window.confirm(
      'Créer un nouveau lien ? Le lien déjà transmis cessera de fonctionner.',
    )) return;
    setSharing(true);
    try {
      const editable = !['envoye', 'accepte', 'refuse', 'expire'].includes(quote.status);
      if (editable) {
        setShowErrors(true);
        const body = buildBody();
        if (body === null) return;
        await api.patch(`/api/v1/quotes/${quote.id}`, body);
      }
      const link = await api.post<{ url: string; decisionCode: string | null }>(
        `/api/v1/quotes/${quote.id}/share-link`,
      );
      setSharedLink({ ...link, quoteId: quote.id });
      onSaved();
    } catch (e) {
      setError(userMessage(e));
    } finally {
      setSharing(false);
    }
  };

  const revokeClientLink = async () => {
    if (!quote || !window.confirm('Révoquer le lien client de ce devis ?')) return;
    setSharing(true);
    try {
      await api.delete(`/api/v1/quotes/${quote.id}/share-link`);
      setSharedLink(null);
      onSaved();
      toast.success('Lien client révoqué');
    } catch (e) {
      setError(userMessage(e));
    } finally {
      setSharing(false);
    }
  };

  const downloadArchive = async (version: 'issued' | 'accepted') => {
    if (!archivePath) return;
    try {
      await api.download(
        `${archivePath}/${version}`,
        `${quote?.reference ?? draftQuote.reference}${version === 'accepted' ? '-accepte' : ''}.pdf`,
      );
    } catch (e) {
      setError(userMessage(e));
    }
  };

  // Supprime le brouillon (les devis engagés se clôturent via les statuts).
  const [deleting, setDeleting] = useState(false);
  const remove = async () => {
    if (!quote) return;
    if (!window.confirm(`Supprimer définitivement le brouillon ${quote.reference} ?`)) return;
    setDeleting(true);
    try {
      await api.delete(`/api/v1/quotes/${quote.id}`);
      toast.success(`Brouillon ${quote.reference} supprimé`);
      onSaved();
      onClose();
    } catch (e) {
      setError(userMessage(e));
    } finally {
      setDeleting(false);
    }
  };

  const footer = (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="secondary"
          onClick={() => archivePath
            ? void downloadArchive('issued')
            : void downloadDraft()}
        >
          <Download className="size-4" />
          {archivePath ? 'PDF présenté' : multiple ? 'PDF des 3 formules' : 'PDF'}
        </Button>
        {quote?.status === 'accepte' && quote.customerDecisionAt && (
          <Button size="sm" variant="secondary" onClick={() => downloadArchive('accepted')}>
            <Download className="size-4" /> PDF accepté
          </Button>
        )}
        {quote &&
          nextActions(quote.status).map((action) =>
            // « Valider et envoyer » doit réellement envoyer l'e-mail au client,
            // pas seulement changer le statut.
            action.to === 'envoye' ? (
              <Button key={action.to} size="sm" onClick={sendByEmail} loading={sending}>
                <Send className="size-4" />
                {action.label}
              </Button>
            ) : (
              <Button
                key={action.to}
                size="sm"
                variant={action.variant}
                onClick={() => changeStatus(action.to)}
              >
                {quote.economyLines && action.to === 'accepte' ? 'Accepter · ' + OFFER_LABELS[choice] : action.label}
              </Button>
            ),
          )}
        {quote && ['pret', 'envoye'].includes(quote.status) && (
          <Button size="sm" variant="secondary" onClick={copyClientLink} loading={sharing}>
            <Link2 className="size-4" />
            {quote.publicLinkActive || sharedLink ? 'Remplacer le lien client' : 'Créer un lien client'}
          </Button>
        )}
        {quote && (quote.publicLinkActive || sharedLink) && (
          <Button size="sm" variant="ghost" onClick={revokeClientLink} disabled={sharing}>
            Révoquer le lien client
          </Button>
        )}
        {quote?.status === 'brouillon' && (
          <Button
            size="sm"
            variant="ghost"
            onClick={remove}
            loading={deleting}
            className="text-danger hover:bg-danger-wash hover:text-danger-deep"
          >
            <Trash2 className="size-4" />
            Supprimer
          </Button>
        )}
      </div>
      <div className="flex gap-2">
        <Button size="sm" variant="ghost" onClick={onClose}>
          Annuler
        </Button>
        {!archivePath && <Button size="sm" onClick={save} loading={saving}>
          Enregistrer
        </Button>}
      </div>
    </div>
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title={
        quote ? `Devis ${quote.reference}` : draft ? 'Devis importé — à vérifier' : 'Nouveau devis'
      }
      footer={tab === 'replies' ? undefined : footer}
    >
      {sharedLink && (
        <div className="mb-4 grid gap-2 rounded-lg border border-slate-200 p-3">
          <Field label="Lien à envoyer au client" htmlFor="shared-quote-url">
            <Input id="shared-quote-url" readOnly value={sharedLink.url}
              onFocus={(event) => event.target.select()} />
          </Field>
          {sharedLink.decisionCode && (
            <Field label="Code à transmettre séparément" htmlFor="shared-quote-code"
              hint="Par exemple, envoyez le lien par SMS et donnez le code par téléphone.">
              <Input id="shared-quote-code" readOnly value={sharedLink.decisionCode}
                onFocus={(event) => event.target.select()} />
            </Field>
          )}
        </div>
      )}
      {/* Onglets */}
      <div className={cn("mb-3 flex gap-1 rounded-lg bg-slate-100 p-1", hasThread && "max-sm:grid max-sm:grid-cols-2")}>
        {(['edit', 'preview', 'chat'] as const).map((id) => (
          <button
            key={id}
            type="button"
            aria-pressed={tab === id}
            onClick={() => setTab(id)}
            className={cn(
              'flex-1 rounded-md py-1 text-sm font-medium transition-colors',
              tab === id
                ? 'bg-surface text-slate-900 shadow-sm'
                : 'text-slate-500 hover:text-slate-700',
            )}
          >
            {id === 'edit' ? 'Modifier' : id === 'preview' ? 'Aperçu PDF' : 'Conversation'}
          </button>
        ))}
        {hasThread && (
          <button type="button" aria-pressed={tab === 'replies'} onClick={() => setTab('replies')}
            className="min-h-9 flex-1 rounded-md py-1 text-sm font-medium text-slate-600 hover:text-slate-900 aria-pressed:text-slate-900 aria-pressed:bg-white aria-pressed:shadow-sm">
            Échanges{quote?.emailReplyCount ? ` (${quote.emailReplyCount})` : ''}
          </button>
        )}
      </div>

      {tab === 'replies' && quote ? (
        <QuoteReplies
          key={quote.id}
          id={quote.id}
          recipient={activeMembership?.role === 'viewer' ? undefined : quote.clientEmail}
          reference={quote.reference}
        />
      ) : tab === 'edit' ? (
        <div className="grid grid-cols-1 items-start gap-x-4 gap-y-2.5 sm:grid-cols-2 [&>*]:min-w-0">
          {draft && !quote && (
            <div
              className={cn(
                'rounded-lg border px-3 py-1.5 text-xs sm:col-span-2',
                draft.parsed
                  ? 'border-amber-200 bg-amber-50 text-amber-700'
                  : 'border-slate-200 bg-slate-50 text-slate-500',
              )}
            >
              {draft.parsed
                ? 'Devis pré-rempli depuis votre fichier — vérifiez les postes, quantités et prix avant d’enregistrer.'
                : 'Aucun poste n’a pu être détecté automatiquement. Ajoutez les lignes manuellement.'}
            </div>
          )}
          {missingLegal && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800 sm:col-span-2">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              <span>
                Pour compléter les mentions du PDF, renseignez le SIREN ou SIRET et l’adresse dans la rubrique{' '}
                <a className="font-semibold underline underline-offset-2" href="/dashboard/entreprise" target="_blank" rel="noopener noreferrer">
                  Entreprise<span className="sr-only"> (nouvel onglet)</span>
                </a>.
              </span>
            </div>
          )}
          <Field label="Client" htmlFor="qf-client" required className="sm:col-span-2">
            <Input
              id="qf-client"
              disabled={!!archivePath}
              invalid={nameInvalid}
              value={clientName}
              onChange={(e) => setClientName(e.target.value)}
              placeholder="Nom du client ou de l'entreprise"
            />
          </Field>
          <Field label="Email du client" htmlFor="qf-email" required>
            <Input
              id="qf-email"
              disabled={!!archivePath}
              invalid={emailInvalid}
              type="email"
              value={clientEmail}
              onChange={(e) => setClientEmail(e.target.value)}
              placeholder="client@email.fr"
            />
          </Field>
          <Field label="Adresse du client" htmlFor="qf-addr" required className="sm:col-span-2">
            <Input
              id="qf-addr"
              disabled={!!archivePath}
              invalid={addressInvalid}
              value={clientAddress}
              onChange={(e) => setClientAddress(e.target.value)}
              placeholder="Obligatoire pour envoyer le devis"
            />
          </Field>
          <Field label="Lieu des travaux (si différent)" htmlFor="qf-site" className="sm:col-span-2">
            <Input
              id="qf-site"
              disabled={!!archivePath}
              value={siteAddress}
              onChange={(e) => setSiteAddress(e.target.value)}
              placeholder="Par défaut : adresse du client"
            />
          </Field>
          <Field label="Valable jusqu'au" htmlFor="qf-valid">
            <Input
              id="qf-valid"
              disabled={!!archivePath}
              type="date"
              value={validUntil}
              onChange={(e) => setValidUntil(e.target.value)}
            />
          </Field>
          <Field label="Début et durée des travaux" htmlFor="qf-delay">
            <Input
              id="qf-delay"
              disabled={!!archivePath}
              value={executionDelay}
              onChange={(e) => setExecutionDelay(e.target.value)}
              placeholder="Ex. début sous 3 semaines, 5 jours"
            />
          </Field>
          <Field label="Modalités de paiement" htmlFor="qf-pay" className="sm:col-span-2">
            <Input
              id="qf-pay"
              disabled={!!archivePath}
              value={paymentTerms}
              onChange={(e) => setPaymentTerms(e.target.value)}
              placeholder="Ex. 30 % à la commande, solde à la fin des travaux"
            />
          </Field>
          <Field label="TVA" htmlFor="qf-vat">
            <Select
              id="qf-vat"
              disabled={!!archivePath || vatExempt}
              title={vatExempt ? 'TVA non applicable, art. 293 B du CGI' : undefined}
              value={vatRate}
              onChange={(e) => setVatRate(Number(e.target.value))}
            >
              {VAT_OPTIONS.map((rate) => (
                <option key={rate} value={rate}>
                  {formatPercent(rate)}
                </option>
              ))}
            </Select>
          </Field>

          <div className="sm:col-span-2">
            {!archivePath && (
              <label className="mb-2 flex items-center gap-2 text-sm font-medium text-slate-800">
                <input type="checkbox" checked={multiple} className="size-4 accent-brand-600"
                  onChange={e => {
                    if (e.target.checked) {
                      setEconomy(standard);
                      setPremium(standard);
                    } else if (!window.confirm('Retirer les formules Économique et Premium et conserver Standard ?')) return;
                    setMultiple(e.target.checked);
                    setChoice('standard');
                  }} />
                Proposer trois formules
              </label>
            )}
            {quote?.selectedOffer && <p className="mb-2 text-sm font-semibold text-slate-900">Formule retenue · {OFFER_LABELS[quote.selectedOffer]}</p>}
            {multiple && (
              <div className="mb-4">
                <p className="text-xs text-slate-600">{archivePath ? 'Sélectionnez une formule pour consulter ses postes.' : 'Les postes Standard sont copiés à l’activation. Personnalisez chaque formule avant l’envoi. La remise est commune.'}</p>
                <OfferPicker value={choice} onChange={setChoice}
                  prices={{ economy: price(economy), standard: price(standard), premium: price(premium) }} />
              </div>
            )}
            <fieldset disabled={!!archivePath}>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <p className="text-xs font-medium tracking-wide text-slate-400 uppercase">Postes</p>
              {grille && grille.length > 0 && (
                <Select
                  value=""
                  onChange={(e) => {
                    const item = grille.find((g) => g.id === e.target.value);
                    if (item)
                      setLines((prev) => [
                        ...prev,
                        {
                          label: item.label,
                          unit: item.unit,
                          quantity: '1',
                          unitPrice: String(item.unitPrice),
                          vatRate: '',
                        },
                      ]);
                  }}
                  className="h-8 max-w-56"
                >
                  <option value="">+ Depuis la grille…</option>
                  {grille.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.label} ({unitLabel(g.unit)})
                    </option>
                  ))}
                </Select>
              )}
            </div>
            <div className="space-y-1.5">
              {lines.map((line, i) => (
                <div
                  key={i}
                  className="flex flex-wrap items-center gap-2 max-sm:border-b max-sm:border-slate-100 max-sm:pb-3 sm:flex-nowrap"
                >
                  <Input
                    value={line.label}
                    onChange={(e) => updateLine(i, { label: e.target.value })}
                    placeholder="Désignation"
                    className="min-w-0 flex-1 max-sm:order-first max-sm:basis-full"
                  />
                  <Select
                    value={line.unit}
                    onChange={(e) => updateLine(i, { unit: e.target.value })}
                    className="w-[4.5rem] sm:w-24"
                  >
                    {UNIT_OPTIONS.map((u) => (
                      <option key={u} value={u}>
                        {unitLabel(u)}
                      </option>
                    ))}
                  </Select>
                  <Input
                    type="number"
                    min="0"
                    value={line.quantity}
                    onChange={(e) => updateLine(i, { quantity: e.target.value })}
                    placeholder="Qté"
                    className="w-14 sm:w-16"
                  />
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    value={line.unitPrice}
                    onChange={(e) => updateLine(i, { unitPrice: e.target.value })}
                    placeholder="PU HT"
                    className="min-w-0 flex-1 sm:w-24 sm:flex-none"
                  />
                  {!vatExempt && <Select
                    aria-label="TVA de la ligne"
                    title="TVA de la ligne"
                    value={line.vatRate}
                    onChange={(e) => updateLine(i, { vatRate: e.target.value })}
                    className="w-[5.5rem] sm:w-24"
                  >
                    <option value="">TVA devis</option>
                    {VAT_OPTIONS.map((rate) => (
                      <option key={rate} value={String(rate)}>
                        {formatPercent(rate)}
                      </option>
                    ))}
                  </Select>}
                  <div className="flex shrink-0 flex-col">
                    <button
                      type="button"
                      aria-label="Monter la ligne"
                      onClick={() => moveLine(i, -1)}
                      disabled={i === 0}
                      className="text-slate-300 hover:text-slate-500 disabled:opacity-30"
                    >
                      <ChevronUp className="size-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label="Descendre la ligne"
                      onClick={() => moveLine(i, 1)}
                      disabled={i === lines.length - 1}
                      className="text-slate-300 hover:text-slate-500 disabled:opacity-30"
                    >
                      <ChevronDown className="size-3.5" />
                    </button>
                  </div>
                  <button
                    type="button"
                    aria-label="Supprimer la ligne"
                    onClick={() => setLines((prev) => prev.filter((_, idx) => idx !== i))}
                    disabled={lines.length === 1}
                    className="grid size-9 shrink-0 place-items-center rounded-lg text-slate-400 hover:bg-danger-wash hover:text-danger disabled:opacity-40"
                  >
                    <Trash2 className="size-4" />
                  </button>
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setLines((prev) => [...prev, emptyLine()])}
              className="text-slate-900 hover:text-slate-900 mt-1.5 inline-flex items-center gap-1.5 text-sm font-medium"
            >
              <Plus className="size-4" /> Ajouter une ligne
            </button>
            </fieldset>
          </div>

          {/* Remise globale */}
          <Field label="Remise" htmlFor="qf-discount-type">
            <div className="flex items-center gap-2">
              <Select
                id="qf-discount-type"
                disabled={!!archivePath}
                value={discountType}
                onChange={(e) => setDiscountType(e.target.value as DiscountType | '')}
                className="w-36"
              >
                <option value="">Aucune</option>
                <option value="percent">Pourcentage</option>
                <option value="amount">Montant (€)</option>
              </Select>
              {discountType && (
                <div className="flex items-center gap-1">
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    disabled={!!archivePath}
                    value={discountValue}
                    onChange={(e) => setDiscountValue(e.target.value)}
                    placeholder={discountType === 'percent' ? '10' : '100'}
                    className="w-24"
                  />
                  <span className="text-sm text-slate-400">
                    {discountType === 'percent' ? '%' : '€'}
                  </span>
                </div>
              )}
            </div>
          </Field>
          <Field
            label="Conditions / mentions"
            htmlFor="qf-notes"
            hint="Affichées en bas du devis (acompte, délais, garanties…)."
          >
            <textarea
              id="qf-notes"
              disabled={!!archivePath}
              rows={1}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ex. Acompte de 30 % à la commande."
              className="focus:ring-brand-500 block min-h-10 w-full resize-y rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 placeholder:text-slate-400 focus:ring-2 focus:outline-none"
            />
          </Field>

          <div className="space-y-1 rounded-lg bg-slate-50 px-3 py-2 text-sm sm:col-span-2">
            <div className="flex justify-between text-slate-500">
              <span>Total HT</span>
              <span className="font-medium text-slate-700 tabular-nums">
                {formatCurrency(totals.subtotal)}
              </span>
            </div>
            {totals.discount > 0 && (
              <>
                <div className="flex justify-between text-emerald-600">
                  <span>
                    Remise{discountType === 'percent' ? ` (${Number(discountValue) || 0} %)` : ''}
                  </span>
                  <span className="font-medium tabular-nums">
                    −{formatCurrency(totals.discount)}
                  </span>
                </div>
                <div className="flex justify-between text-slate-500">
                  <span>HT après remise</span>
                  <span className="font-medium text-slate-700 tabular-nums">
                    {formatCurrency(totals.netSubtotal)}
                  </span>
                </div>
              </>
            )}
            {/* Un taux par ligne de TVA ; la base n'est utile que si plusieurs taux coexistent. */}
            {(totals.vatBreakdown.length ? totals.vatBreakdown : [{ rate: vatRate, base: 0, amount: 0 }]).map((b) => (
              <div key={b.rate} className="flex justify-between text-slate-500">
                <span>
                  TVA {formatPercent(b.rate)}
                  {totals.vatBreakdown.length > 1 && <> sur {formatCurrency(b.base)}</>}
                </span>
                <span className="font-medium text-slate-700 tabular-nums">
                  {formatCurrency(b.amount)}
                </span>
              </div>
            ))}
            <div className="flex justify-between border-t border-slate-200 pt-1.5 font-semibold text-slate-900">
              <span>Total TTC</span>
              <span className="tabular-nums">{formatCurrency(totals.total)}</span>
            </div>
          </div>

          <section className="rounded-xl border border-slate-200 bg-slate-50 p-3 sm:col-span-2">
            <h3 className="text-sm font-semibold text-slate-900">Rentabilité estimée{multiple && ' · ' + OFFER_LABELS[choice]}</h3>
            <p className="mt-1 text-xs text-slate-600">Données internes, invisibles au client.{multiple && ' Coûts communs aux trois formules.'}</p>
            <div className="my-3 grid gap-3 sm:grid-cols-2">
              <Field label="Matériaux (€ HT)" htmlFor="qf-materials">
                <Input id="qf-materials" type="number" step="0.01" min="0" readOnly={!!archivePath}
                  value={materials} placeholder="0,00" onChange={e => setMaterials(e.target.value)} />
              </Field>
              <Field label="Main-d’œuvre (€ HT)" htmlFor="qf-labor">
                <Input id="qf-labor" type="number" step="0.01" min="0" readOnly={!!archivePath}
                  value={labor} placeholder="0,00" onChange={e => setLabor(e.target.value)} />
              </Field>
            </div>
            <div className="flex flex-wrap justify-between gap-2 text-sm tabular-nums" aria-live="polite">
              {!validCosts ? <span className="text-rose-700">Coûts positifs ou nuls, au centime près.</span>
                : !materials || !labor ? <span>Renseignez les deux coûts, même nuls, pour calculer la marge.</span>
                : <>
                  <span>Coût total HT · {formatCurrency(costs)}</span>
                  <strong className={margin < 0 ? 'text-rose-700' : 'text-emerald-700'}>
                    Marge · {formatCurrency(margin)}{totals.netSubtotal > 0 && ' (' + formatPercent(margin / totals.netSubtotal) + ' du HT net)'}
                  </strong>
                </>}
            </div>
          </section>
        </div>
      ) : tab === 'chat' ? (
        quote?.conversationId ? (
          <div className="max-h-[60vh] overflow-y-auto">
            <ConversationThread conversationId={quote.conversationId} />
          </div>
        ) : (
          <div className="flex h-40 items-center justify-center rounded-lg border border-dashed border-slate-200 px-4 text-center text-sm text-slate-500">
            {quote
              ? 'Aucune transcription : ce devis n’a pas été généré depuis une conversation.'
              : 'La transcription apparaîtra ici quand le devis provient d’une conversation.'}
          </div>
        )
      ) : previewError ? (
        <p role="alert" className="p-4 text-sm text-slate-600">{previewError}</p>
      ) : !pdfUrl ? (
        <p role="status" className="p-4 text-sm">Préparation du PDF…</p>
      ) : (
        <iframe
          title="Aperçu du devis (PDF)"
          src={pdfUrl ?? undefined}
          className="h-[60vh] w-full rounded-lg border border-slate-200 bg-slate-50"
        />
      )}
    </Modal>
  );
}
