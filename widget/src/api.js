/** Client HTTP du widget. */

export function createApi(baseUrl) {
  const base = String(baseUrl || '').replace(/\/+$/, '');

  async function postJSON(path, body) {
    const res = await fetch(base + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.json();
  }

  return {
    startSession(companyPublicId) {
      return postJSON('/api/v1/chat/session', { company_public_id: companyPublicId });
    },
    // Configuration publique de l'entreprise (apparence + base de connaissances).
    async getConfig(publicId) {
      const res = await fetch(base + '/api/v1/chat/config/' + encodeURIComponent(publicId));
      if (!res.ok) throw new Error('config HTTP ' + res.status);
      return res.json();
    },
    // Réponse conversationnelle du bot.
    sendMessage(payload) {
      return postJSON('/api/v1/chat/message', payload);
    },
    // Transforme la conversation en devis chiffré (ou en lead).
    requestQuote(payload) {
      return postJSON('/api/v1/chat/quote', payload);
    },
    // Photo du chantier (multipart) ; renvoie le statut HTTP pour distinguer la limite atteinte.
    async sendPhoto({ company_public_id, session_uid, session_token, blob, reply }) {
      const form = new FormData();
      form.append('company_public_id', company_public_id);
      form.append('session_uid', session_uid);
      form.append('session_token', session_token);
      form.append('reply', reply ? 'true' : 'false');
      form.append('file', blob, 'photo.jpg');
      const res = await fetch(base + '/api/v1/chat/photo', { method: 'POST', body: form });
      if (!res.ok) throw Object.assign(new Error('HTTP ' + res.status), { status: res.status });
      return res.json();
    },
  };
}
