// Logique de conversation partagée (aperçu dashboard et page hébergée).
//
// Page hébergée : erreur affichée avec réessai.
// Aperçu : repli sur le matching local.

import { useCallback, useRef, useState } from 'react';
import { api, BASE_URL } from '@/lib/api';
import { shrinkImage } from '@/lib/image';
import { blocLabel, match, shorten, type MatchResult, type MatchSource, type MessageBloc, type QA, type TarifM2 } from '@/lib/chat-match';

export type QuoteLineResult = {
  label: string;
  unit: string;
  quantity: number;
  unit_price: number;
  line_total: number;
};

export type QuoteResult = {
  reference: string;
  subtotal: number;
  tax_rate: number;
  tax_amount: number;
  total: number;
  currency: string;
  lines: QuoteLineResult[];
};

export type ChatMsg = {
  id: string;
  role: 'bot' | 'user';
  content: string;
  buttons?: string[];
  loading?: boolean;
  source?: MatchSource; // origine de la réponse (mode debug)
  score?: number; // confiance 0..1 (mode debug)
  via?: 'api' | 'local'; // réponse de l'IA ou du matching local
  quote?: QuoteResult; // devis chiffré rattaché (bulle spéciale)
  imageUrl?: string; // photo du chantier jointe par le prospect
  sent?: boolean; // demande transmise (devis ou prospect)
  contactForm?: boolean; // l'IA demande les coordonnées : formulaire affiché sous la bulle
  callbackForm?: boolean; // fin de conversation proche : formulaire de rappel (prospect)
  limitReached?: boolean; // limite de messages atteinte : saisie désactivée
};

export type ChatConfig = {
  companyName: string;
  qas: QA[];
  blocs: MessageBloc[];
  prixM2?: string;
  tarifs?: TarifM2[]; // tarifs au m² par catégorie / zone
  greeting?: string | null; // message d'accueil personnalisé (sinon message par défaut)
  companyPublicId?: string; // requis pour générer un devis
};

// Limites de l'API publique (llm/schemas.py)
export const MAX_MESSAGE_LEN = 2000;
export const MAX_HISTORY_ITEMS = 60;

// Boutons de fin de conversation proposés par l'IA (alignés sur backend/app/llm/prompts.py).
export const QUOTE_BUTTON = 'Faire la demande de devis';
export const INFO_BUTTON = 'Plus de renseignements';
// Tour enregistré côté serveur pour une photo (PHOTO_TURN dans backend/app/llm/prompts.py).
export const PHOTO_TURN = '[Photo du chantier jointe]';

// Tolère les petites variations d'un modèle (casse, ponctuation, « Faire ma demande… »).
export function isQuoteButton(label: string): boolean {
  const norm = label.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  return norm.includes('demande de devis');
}

// Bouton « Être contacté » (CONTACT_BUTTON dans backend/app/llm/prompts.py).
export const CONTACT_BUTTON = 'Être contacté';
export function isContactButton(label: string): boolean {
  const norm = label.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  return norm.includes('etre contacte') || norm.includes('etre recontacte');
}

// Coordonnées saisies dans le formulaire, mises en forme pour l'IA et l'extraction
// (préfixe = CONTACT_FORM_PREFIX côté serveur).
export type ContactInfo = { firstName: string; lastName: string; email: string; phone: string };
export function contactMessage(c: ContactInfo): string {
  const parts = [`${c.firstName.trim()} ${c.lastName.trim()}`];
  if (c.email.trim()) parts.push(`email ${c.email.trim()}`);
  if (c.phone.trim()) parts.push(`téléphone ${c.phone.trim()}`);
  return `Mes coordonnées : ${parts.join(', ')}`;
}

export function uid() {
  return Math.random().toString(36).slice(2, 9);
}

// Premier message du bot : accueil + boutons de démarrage puisés dans la base.
export function botGreeting(cfg: ChatConfig): ChatMsg {
  const firstButtons = [
    ...cfg.blocs.slice(0, 1).map((b) => blocLabel(b)),
    ...cfg.qas.slice(0, 2).map((q) => shorten(q.question)),
  ].slice(0, 3);
  const content =
    cfg.greeting?.trim() ||
    `Bonjour ! Je suis l'assistant de **${cfg.companyName}**. Je suis là pour répondre à vos questions et vous aider à obtenir votre devis. Par où voulez-vous commencer ?`;
  return {
    id: uid(),
    role: 'bot',
    content,
    buttons: firstButtons.length > 0 ? firstButtons : ['Obtenir un devis', 'Devis gratuit ?'],
  };
}

// Questions de démarrage proposées sous le chat (puise dans la base configurée).
export function starterSuggestions(qas: QA[], blocs: MessageBloc[], prixM2?: string, tarifs: TarifM2[] = []): string[] {
  const out: string[] = [];
  if (blocs[0]) out.push(blocLabel(blocs[0]));
  if (prixM2 || tarifs.length) out.push('Quel est votre tarif au m² ?');
  for (const qa of qas) {
    if (out.length >= 4) break;
    out.push(shorten(qa.question));
  }
  return out.slice(0, 4);
}

type MessageApiResponse = {
  answer: string;
  buttons: string[];
  contact_form?: boolean;
  callback_form?: boolean;
  limit_reached?: boolean;
  session_uid?: string | null;
};

type PhotoApiResponse = {
  callback_form?: boolean;
  limit_reached?: boolean;
  photo_id: string;
  answer?: string | null;
  buttons: string[];
};

type QuoteApiResponse = {
  outcome: 'quote' | 'lead' | 'missing_info';
  quote?: QuoteResult;
  missing_fields?: string[];
  lead_reason?: string | null;
  message: string;
};

// État + logique de conversation, réutilisables par plusieurs interfaces.
export function useChatConversation(cfg: ChatConfig) {
  const [messages, setMessages] = useState<ChatMsg[]>(() => [botGreeting(cfg)]);
  const [busy, setBusy] = useState(false);
  // uid de session généré côté client pour dédupliquer les réessais
  const sessionRef = useRef<{ company: string; session_uid: string; session_token: string } | null>(null);
  const getSession = useCallback(async (company: string) => {
    if (sessionRef.current?.company !== company) {
      const session = await api.post<{ session_uid: string; session_token: string }>(
        '/api/v1/chat/session', { company_public_id: company },
      );
      sessionRef.current = { company, ...session };
    }
    return { session_uid: sessionRef.current.session_uid, session_token: sessionRef.current.session_token };
  }, []);
  // Dernier message dont l'envoi a échoué (page hébergée) : proposé au réessai.
  const [failedText, setFailedText] = useState<string | null>(null);

  const reset = useCallback(() => {
    setMessages([botGreeting(cfg)]);
    sessionRef.current = null;
    setFailedText(null);
  }, [cfg]);

  const send = useCallback(
    async (text: string, opts?: { isRetry?: boolean }) => {
      const trimmed = text.trim().slice(0, MAX_MESSAGE_LEN);
      if (!trimmed || busy) return;
      setBusy(true);
      setFailedText(null);

      const loadingId = uid();

      // Historique avant ajout du message, sans le doubler au réessai
      let historyMsgs = messages.filter((m) => !m.loading);
      if (opts?.isRetry) {
        const last = historyMsgs[historyMsgs.length - 1];
        if (last?.role === 'user' && last.content === trimmed) {
          historyMsgs = historyMsgs.slice(0, -1);
        }
      }
      const historyForApi = historyMsgs
        .slice(-MAX_HISTORY_ITEMS)
        .map((m) => ({
          role: m.role === 'bot' ? ('assistant' as const) : ('user' as const),
          content: m.content.slice(0, MAX_MESSAGE_LEN),
        }));

      const userMsg: ChatMsg = { id: uid(), role: 'user', content: trimmed };
      setMessages((p) => [
        ...(opts?.isRetry ? p : [...p, userMsg]),
        { id: loadingId, role: 'bot', content: '', loading: true },
      ]);

      // Le matching local sert de référence (debug) et de secours en APERÇU.
      const local: MatchResult = match(trimmed, cfg.qas, cfg.blocs, cfg.prixM2 || undefined, cfg.tarifs);
      let reply: ChatMsg;

      try {
        // Page hébergée : endpoint public ; aperçu : endpoint authentifié
        if (cfg.companyPublicId) {
          const result = await api.post<MessageApiResponse>('/api/v1/chat/message', {
            company_public_id: cfg.companyPublicId,
            message: trimmed,
            history: historyForApi,
            ...await getSession(cfg.companyPublicId),
          });
          reply = { id: loadingId, role: 'bot', content: result.answer, buttons: result.buttons, contactForm: result.contact_form, callbackForm: result.callback_form, limitReached: result.limit_reached, via: 'api', source: local.source };
        } else {
          const result = await api.post<MessageApiResponse>('/api/v1/widget/preview/message', {
            message: trimmed,
            qas: cfg.qas.map(({ question, answer }) => ({ question, answer })),
            blocs: cfg.blocs.map(({ trigger, text: t, buttons: b }) => ({ trigger, text: t, buttons: b })),
            history: historyForApi,
            prix_m2: cfg.prixM2 || undefined,
            tarifs_m2: (cfg.tarifs ?? []).map(({ categorie, zone, prix }) => ({ categorie, zone, prix })),
          });
          reply = { id: loadingId, role: 'bot', content: result.answer, buttons: result.buttons, via: 'api', source: local.source };
        }
      } catch {
        if (cfg.companyPublicId) {
          // Page hébergée : pas de repli local
          setMessages((p) => p.filter((m) => m.id !== loadingId));
          setFailedText(trimmed);
          setBusy(false);
          return;
        }
        // Aperçu : repli local (outil de debug, rien à mesurer).
        await new Promise((r) => setTimeout(r, 400 + Math.random() * 300));
        reply = { id: loadingId, role: 'bot', content: local.answer, buttons: local.buttons, via: 'local', source: local.source, score: local.score };
      }

      setMessages((p) => p.map((m) => (m.id === loadingId ? reply : m)));
      setBusy(false);
    },
    [busy, messages, cfg, getSession],
  );

  // Joint des photos du chantier (page hébergée) ; l'IA répond une fois, après la dernière.
  const sendPhotos = useCallback(
    async (files: File[]) => {
      if (busy || !cfg.companyPublicId || files.length === 0) return;
      setBusy(true);
      for (const [i, file] of files.entries()) {
        const isLast = i === files.length - 1;
        const msgId = uid();
        const imageUrl = URL.createObjectURL(file);
        const loadingId = uid();
        setMessages((p) => [
          ...p,
          { id: msgId, role: 'user', content: PHOTO_TURN, imageUrl },
          ...(isLast ? [{ id: loadingId, role: 'bot' as const, content: '', loading: true }] : []),
        ]);
        let error: string | null = null;
        let reply: PhotoApiResponse | null = null;
        try {
          const form = new FormData();
          form.append('company_public_id', cfg.companyPublicId);
          const session = await getSession(cfg.companyPublicId);
          form.append('session_uid', session.session_uid);
          form.append('session_token', session.session_token);
          form.append('reply', isLast ? 'true' : 'false');
          form.append('file', await shrinkImage(file), 'photo.jpg');
          const res = await fetch(`${BASE_URL}/api/v1/chat/photo`, { method: 'POST', body: form });
          if (res.status === 409) error = 'Vous avez atteint le nombre maximum de photos pour cette demande.';
          else if (res.status === 429) error = 'Trop de photos envoyées en peu de temps. Réessayez dans quelques minutes.';
          else if (!res.ok) error = "La photo n'a pas pu être envoyée (formats acceptés : JPEG, PNG ou WebP).";
          else reply = (await res.json()) as PhotoApiResponse;
        } catch {
          error = "La photo n'a pas pu être envoyée. Vérifiez votre connexion et réessayez.";
        }
        if (error) URL.revokeObjectURL(imageUrl);
        setMessages((p) => {
          const kept = p.filter((m) => m.id !== loadingId && !(error && m.id === msgId));
          if (error) return [...kept, { id: uid(), role: 'bot', content: error }];
          if (reply?.answer) {
            return [...kept, { id: uid(), role: 'bot', content: reply.answer, buttons: reply.buttons, callbackForm: reply.callback_form, limitReached: reply.limit_reached, via: 'api' }];
          }
          return kept;
        });
        if (error) break; // limite atteinte ou panne : inutile d'envoyer la suite
      }
            setBusy(false);
    },
    [busy, cfg.companyPublicId, getSession],
  );

  // Relance le dernier message en échec (le serveur déduplique le tour).
  const retry = useCallback(() => {
    if (!failedText) return;
    void send(failedText, { isRetry: true });
  }, [failedText, send]);

  // Génère un devis depuis la conversation ; `label` = bouton cliqué.
  const requestQuote = useCallback(async (label?: string, messageOverride?: string, callback = false) => {
    if (busy || !cfg.companyPublicId) return;
    setBusy(true);
    const loadingId = uid();
    if (label) setMessages((p) => [...p, { id: uid(), role: 'user', content: label }]);

    const history = messages
      .filter((m) => !m.loading)
      .slice(-MAX_HISTORY_ITEMS)
      .map((m) => ({ role: m.role === 'bot' ? ('assistant' as const) : ('user' as const), content: m.content.slice(0, MAX_MESSAGE_LEN) }));
    const lastUser = [...messages].reverse().find((m) => m.role === 'user');

    setMessages((p) => [...p, { id: loadingId, role: 'bot', content: '', loading: true }]);

    let reply: ChatMsg;
    let sent = false;
    try {
      const res = await api.post<QuoteApiResponse>('/api/v1/chat/quote', {
        company_public_id: cfg.companyPublicId,
        message: (messageOverride ?? lastUser?.content ?? 'Je souhaite un devis.').slice(0, MAX_MESSAGE_LEN),
        history,
        ...await getSession(cfg.companyPublicId),
        callback,
      });
      sent = res.outcome !== 'missing_info';
      reply = { id: loadingId, role: 'bot', content: res.message, quote: res.quote, sent, callbackForm: callback && !sent };
    } catch {
      reply = {
        id: loadingId,
        role: 'bot',
        callbackForm: callback,
        content: callback
          ? "La transmission du rappel n’a pas pu être confirmée. Vous pouvez réessayer."
          : "Je n'ai pas pu générer le devis pour le moment. Vous pouvez réessayer dans un instant.",
      };
    }

    // Après l'envoi, l'assistant demande si le prospect a besoin d'autre chose.
    const followUp: ChatMsg[] = sent && !messages.some((m) => m.limitReached)
      ? [{
          id: uid(),
          role: 'bot',
          // Le message du devis annonce déjà l'envoi par email : on ne le répète pas.
          content: reply.quote
            ? 'Avez-vous besoin de plus de renseignements ?'
            : `Votre demande a bien été transmise à l'équipe de **${cfg.companyName}**, qui la vérifiera avant de vous recontacter. Avez-vous besoin de plus de renseignements ?`,
          buttons: ["Oui, j'ai une question", 'Non, merci'],
        }]
      : [];
    setMessages((p) => [...p.map((m) => (m.id === loadingId ? reply : m)), ...followUp]);
    setBusy(false);
  }, [busy, messages, cfg.companyPublicId, cfg.companyName, getSession]);

  return {
    messages,
    busy,
    send,
    reset,
    requestQuote,
    sendPhotos,
    canQuote: Boolean(cfg.companyPublicId),
    // Échec d'envoi visible (page hébergée uniquement) + relance.
    failedText,
    retry,
  };
}
