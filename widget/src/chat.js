import { openSurface } from './surface.js';
/** Interface de chat du widget (DOM vanilla). */

// Limites de l'API publique
const MAX_MESSAGE_LEN = 4000;
const MAX_HISTORY_ITEMS = 50;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function boundHistory(history) {
  return history
    .slice(-MAX_HISTORY_ITEMS)
    .map((m) => ({ role: m.role, content: String(m.content).slice(0, MAX_MESSAGE_LEN) }));
}

// Rendu minimal du gras **texte** (le bot n'émet pas de markdown complet).
function renderRichText(target, content) {
  const parts = String(content).split(/(\*\*[^*]+\*\*)/g);
  for (const part of parts) {
    if (part.startsWith('**') && part.endsWith('**')) {
      target.appendChild(el('strong', null, part.slice(2, -2)));
    } else if (part) {
      target.appendChild(document.createTextNode(part));
    }
  }
}

// Réduit une photo (≈ 1600 px, JPEG) avant envoi ; repli sur le fichier d'origine.
async function shrinkImage(file) {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.82));
    return blob || file;
  } catch {
    return file;
  }
}

// Tour enregistré côté serveur pour une photo (PHOTO_TURN, backend/app/llm/prompts.py).
const PHOTO_TURN = '[Photo du chantier jointe]';

function formatEUR(n) {
  try {
    return new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(n);
  } catch {
    return n + ' €';
  }
}

// Premier message : accueil personnalisé + boutons de démarrage puisés dans la base.
function greeting(config) {
  const buttons = [];
  if (config.blocs && config.blocs[0]) buttons.push(config.blocs[0].label || config.blocs[0].trigger);
  for (const qa of config.qas || []) {
    if (buttons.length >= 3) break;
    buttons.push(qa.question);
  }
  const content =
    (config.greeting_message && config.greeting_message.trim()) ||
    "Bonjour ! Je suis l'assistant de " + config.company_name + '. Comment puis-je vous aider ?';
  return { content, buttons: buttons.length ? buttons : ['Obtenir un devis', 'Devis gratuit ?'] };
}

// Mention fixe, non personnalisable : IA (AI Act art. 50) + information RGPD (art. 13).
function privacyNotice(config) {
  const box = el('div', 'da-notice');
  const company = config.company_name || "l'entreprise";
  box.appendChild(document.createTextNode(
    'Vous échangez avec un assistant automatisé (IA). Vos réponses, dont vos coordonnées, sont ' +
      'transmises à ' + company + ', responsable du traitement, pour établir votre devis, via ' +
      'Quottra (sous-traitant). Ne communiquez pas d\'informations de santé. '
  ));
  if (config.privacy_url) {
    const link = document.createElement('a');
    link.href = config.privacy_url;
    link.target = '_blank';
    link.rel = 'noopener';
    link.textContent = 'Vos données et vos droits';
    box.appendChild(link);
  }
  return box;
}

export function createChat(mount, { config, api }) {
  const history = []; // [{ role: 'user' | 'assistant', content }]
  let busy = false;
  let quoted = false;
  // Bouton unique « Faire la demande de devis », proposé par l'IA une fois les infos réunies.
  const isQuoteButton = (label) =>
    String(label).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').includes('demande de devis');
  const norm = (label) => String(label).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  // « Être contacté » : transmet la demande comme prospect (hors zone, prestation non couverte…).
  const isContactButton = (label) => /etre (re)?contacte/.test(norm(label));
  let hasContact = false;
  let limitReached = false;
  // Une session par ouverture du widget : relie messages, photos et devis côté serveur.
  let session;
  const getSession = async () => {
    session ??= await api.startSession(config.company_public_id);
    return session;
  };

  const thread = el('div', 'da-thread');
  thread.appendChild(config.company_public_id ? privacyNotice(config) :
    el('div', 'da-notice', 'Démonstration locale. Aucun message transmis. Utilisez des exemples fictifs.'));
  const footer = el('div', 'da-footer');
  const composer = el('form', 'da-composer');
  const field = el('input', 'da-input');
  field.type = 'text';
  field.maxLength = MAX_MESSAGE_LEN;
  field.placeholder = 'Écrivez votre message…';
  const photoInput = el('input');
  photoInput.type = 'file';
  photoInput.accept = 'image/*';
  photoInput.multiple = true;
  photoInput.hidden = true;
  const photoBtn = el('button', 'da-photo');
  photoBtn.type = 'button';
  photoBtn.title = 'Joindre une photo du chantier';
  photoBtn.setAttribute('aria-label', 'Joindre une photo du chantier');
  photoBtn.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/></svg>';
  photoBtn.addEventListener('click', () => photoInput.click());
  const sendBtn = el('button', 'da-send');
  sendBtn.type = 'submit';
  sendBtn.setAttribute('aria-label', 'Envoyer');
  sendBtn.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 2 11 13"/><path d="M22 2 15 22l-4-9-9-4Z"/></svg>';
  if (config.company_public_id) {
    composer.appendChild(photoInput);
    composer.appendChild(photoBtn);
  }
  composer.appendChild(field);
  composer.appendChild(sendBtn);

  mount.appendChild(thread);
  mount.appendChild(footer);
  const areaBtn = el('button', 'da-area', 'Calculer une surface (m²)');
  areaBtn.type = 'button';
  areaBtn.onclick = () => openSurface(areaBtn, result => {
    field.value = [field.value.trim(), result].filter(Boolean).join(' · ');
  });
  mount.appendChild(areaBtn);
  mount.appendChild(composer);

  function scrollToEnd() {
    thread.scrollTop = thread.scrollHeight;
  }

  function disableChoices() {
    thread.querySelectorAll('.da-chip:enabled').forEach(button => { button.disabled = true; });
  }

  function addUser(text) {
    disableChoices();
    const row = el('div', 'da-row da-row--user');
    const bubble = el('div', 'da-bubble da-bubble--user', text);
    row.appendChild(bubble);
    thread.appendChild(row);
    scrollToEnd();
  }

  // Formulaire de coordonnées (prénom, nom, email ou téléphone) dans le pied du widget.
  function showContactForm(callback) {
    if (quoted) return;
    footer.innerHTML = '';
    disableChoices();
    const form = el('form', 'da-contact');
    form.appendChild(el('p', 'da-contact__title', 'Vos coordonnées'));
    const input = (ph, type, auto, max) => {
      const i = el('input', 'da-input da-contact__input');
      i.placeholder = ph; i.type = type; i.autocomplete = auto; i.maxLength = max; i.setAttribute('aria-label', ph);
      form.appendChild(i);
      return i;
    };
    const first = input('Prénom', 'text', 'given-name', 100);
    const last = input('Nom', 'text', 'family-name', 100);
    const email = input('Email', 'email', 'email', 255);
    const phone = input('Téléphone (facultatif si email)', 'tel', 'tel', 30);
    const address = callback ? null : input('Adresse du chantier (n°, rue, code postal, ville)', 'text', 'street-address', 255);
    const error = el('p', 'da-contact__error');
    form.appendChild(error);
    const submit = el('button', 'da-cta', callback ? 'Être recontacté' : 'Envoyer mes coordonnées');
    submit.type = 'submit';
    form.appendChild(submit);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const v = { f: first.value.trim(), l: last.value.trim(), e: email.value.trim(), p: phone.value.trim(), a: address?.value.trim() || '' };
      let msg = '';
      if (!v.f || !v.l) msg = 'Indiquez votre prénom et votre nom.';
      else if (!callback && !v.a) msg = "Indiquez l'adresse du chantier (elle figure sur le devis).";
      else if (!v.e && !v.p) msg = 'Indiquez un email ou un numéro de téléphone.';
      else if (v.e && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.e)) msg = "L'adresse email n'est pas valide.";
      else if (v.p && !/^[+\d][\d .()-]{7,}$/.test(v.p)) msg = "Le numéro de téléphone n'est pas valide.";
      if (msg) { error.textContent = msg; return; }
      const parts = [v.f + ' ' + v.l];
      if (v.e) parts.push('email ' + v.e);
      if (v.p) parts.push('téléphone ' + v.p);
      if (v.a) parts.push('adresse du chantier ' + v.a);
      const text = 'Mes coordonnées : ' + parts.join(', ');
      footer.innerHTML = '';
      hasContact = true;
      if (callback) {
        addUser(text);
        history.push({ role: 'user', content: text });
        requestQuote(text, true);
      } else send(text);
    });
    footer.appendChild(form);
    first.focus();
  }

  function addBot(content, buttons) {
    const row = el('div', 'da-row da-row--bot');
    const bubble = el('div', 'da-bubble da-bubble--bot');
    renderRichText(bubble, content);
    row.appendChild(bubble);
    thread.appendChild(row);
    if (buttons && buttons.length) {
      const wrap = el('div', 'da-quick');
      for (const label of buttons) {
        const b = el('button', 'da-chip', label);
        b.type = 'button';
        b.addEventListener('click', () => {
          if (isQuoteButton(label)) requestQuote();
          else if (isContactButton(label)) {
            if (quoted) return;
            if (hasContact) requestQuote(undefined, true);
            else showContactForm(true);
          } else send(label);
        });
        wrap.appendChild(b);
      }
      thread.appendChild(wrap);
    }
    scrollToEnd();
  }

  function addQuote(quote) {
    const card = el('div', 'da-quote');
    const head = el('div', 'da-quote__head');
    head.appendChild(el('span', 'da-quote__ref', 'Devis approximatif ' + quote.reference));
    head.appendChild(el('span', 'da-quote__total', formatEUR(quote.total) + ' TTC'));
    card.appendChild(head);
    for (const line of quote.lines || []) {
      const li = el('div', 'da-quote__line');
      li.appendChild(el('span', 'da-quote__label', line.label + ' · ' + line.quantity + ' ' + line.unit));
      li.appendChild(el('span', 'da-quote__amount', formatEUR(line.line_total)));
      card.appendChild(li);
    }
    thread.appendChild(card);
    scrollToEnd();
  }

  function showTyping() {
    const row = el('div', 'da-row da-row--bot');
    const bubble = el('div', 'da-bubble da-bubble--bot da-typing');
    bubble.innerHTML = '<span></span><span></span><span></span>';
    row.appendChild(bubble);
    thread.appendChild(row);
    scrollToEnd();
    return row;
  }

  function setBusy(v) {
    busy = v;
    areaBtn.disabled = field.disabled = sendBtn.disabled = photoBtn.disabled = v || limitReached;
    if (limitReached) {
      disableChoices();
      field.placeholder = 'Limite de messages atteinte';
    }
  }


  async function send(text) {
    const trimmed = String(text || '').trim().slice(0, MAX_MESSAGE_LEN);
    if (!trimmed || busy || limitReached) return;
    field.value = '';
    addUser(trimmed);
    history.push({ role: 'user', content: trimmed });
    setBusy(true);
    const typing = showTyping();
    try {
      // La base de connaissances est lue en base côté serveur via le public_id.
      const res = await api.sendMessage({
        company_public_id: config.company_public_id,
        message: trimmed,
        history: boundHistory(history.slice(0, -1)),
        ...await getSession(),
      });
      typing.remove();
      addBot(res.answer, res.buttons);
      history.push({ role: 'assistant', content: res.answer });
      if (res.limit_reached) limitReached = true;
      if (res.callback_form && !quoted) showContactForm(true);
      else if (res.contact_form && !quoted) showContactForm(false);
    } catch {
      typing.remove();
      history.pop();
      field.value = trimmed;
      addBot('Envoi non confirmé. Vérifiez votre connexion et renvoyez votre message.');
    } finally {
      setBusy(false);
    }
  }

  async function requestQuote(messageOverride, callback = false) {
    if (busy || quoted || !config.company_public_id) return;
    disableChoices();
    setBusy(true);
    footer.innerHTML = '';
    const typing = showTyping();
    const lastUser = [...history].reverse().find((m) => m.role === 'user');
    try {
      const res = await api.requestQuote({
        company_public_id: config.company_public_id,
        message: String(messageOverride || (lastUser && lastUser.content) || 'Je souhaite un devis.').slice(0, MAX_MESSAGE_LEN),
        history: boundHistory(history),
        ...await getSession(),
        callback,
      });
      typing.remove();
      addBot(res.message);
      if (res.quote) addQuote(res.quote);
      quoted = res.outcome !== 'missing_info';
      if (callback && !quoted) showContactForm(true);
    } catch {
      typing.remove();
      addBot('Transmission non confirmée. Veuillez réessayer.', callback ? [] : ['Faire la demande de devis']);
      if (callback) showContactForm(true);
    } finally {
      setBusy(false);
    }
  }

  // Renvoie false si l'envoi a échoué (inutile d'envoyer la suite du lot).
  async function sendPhoto(file, wantReply) {
    if (!config.company_public_id) return false;
    const row = el('div', 'da-row da-row--user');
    const img = el('img', 'da-image');
    img.alt = 'Photo du chantier';
    img.src = URL.createObjectURL(file);
    row.appendChild(img);
    thread.appendChild(row);
    scrollToEnd();
    const typing = wantReply ? showTyping() : null;
    try {
      const res = await api.sendPhoto({
        company_public_id: config.company_public_id,
        ...await getSession(),
        blob: await shrinkImage(file),
        reply: wantReply,
      });
      history.push({ role: 'user', content: PHOTO_TURN });
      if (typing) typing.remove();
      if (res.limit_reached) limitReached = true;
      if (res.callback_form && !quoted) showContactForm(true);
      if (res.answer) {
        addBot(res.answer, res.buttons);
        history.push({ role: 'assistant', content: res.answer });
      }
      return true;
    } catch (err) {
      if (typing) typing.remove();
      row.remove();
      URL.revokeObjectURL(img.src);
      addBot(
        err && err.status === 409
          ? 'Vous avez atteint le nombre maximum de photos pour cette demande.'
          : err && err.status === 429
          ? 'Trop de photos envoyées en peu de temps. Réessayez dans quelques minutes.'
          : "La photo n'a pas pu être envoyée (formats acceptés : JPEG, PNG ou WebP)."
      );
      return false;
    }
  }

  photoInput.addEventListener('change', async () => {
    const files = Array.from(photoInput.files || []);
    photoInput.value = '';
    if (busy || limitReached || !files.length) return;
    disableChoices();
    setBusy(true);
    for (let i = 0; i < files.length; i++) {
      if (!(await sendPhoto(files[i], i === files.length - 1))) break;
    }
    setBusy(false);
  });

  composer.addEventListener('submit', (e) => {
    e.preventDefault();
    send(field.value);
  });

  // Message d'accueil.
  const g = greeting(config);
  addBot(g.content, g.buttons);

  return {
    focus() {
      field.focus();
    },
  };
}
