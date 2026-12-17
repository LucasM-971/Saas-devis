import { useState, type FormEvent } from 'react';
import { Paperclip, Send, X } from '@/lib/icons';
import { PageHeader } from '@/components/PageHeader';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { useAuth } from '@/hooks/useAuth';
import { api, userMessage } from '@/lib/api';
import { toast } from '@/lib/toast';

const TOPICS = [
  { value: 'question', label: 'Question' },
  { value: 'bug', label: 'Problème technique' },
  { value: 'facturation', label: 'Facturation' },
  { value: 'suggestion', label: 'Suggestion' },
  { value: 'autre', label: 'Autre' },
] as const;

const MAX_FILES = 5;
const MAX_TOTAL_BYTES = 15 * 1024 * 1024;
const ACCEPT = 'image/*,video/*,application/pdf';

const isAllowed = (f: File) => f.type.startsWith('image/') || f.type.startsWith('video/') || f.type === 'application/pdf';
const formatSize = (bytes: number) =>
  bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} Ko` : `${(bytes / 1024 / 1024).toFixed(1)} Mo`;

// Formulaire de contact : le message part par e-mail à l'équipe, qui répond à l'adresse du compte.
export default function Contact() {
  const { user } = useAuth();
  const [topic, setTopic] = useState<string>('question');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const totalBytes = files.reduce((sum, f) => sum + f.size, 0);

  const addFiles = (list: FileList | null) => {
    if (!list) return;
    const picked = Array.from(list);
    if (picked.some((f) => !isAllowed(f))) {
      toast.error('Format non accepté', { description: 'Images, PDF et vidéos uniquement.' });
    }
    const next = [...files, ...picked.filter(isAllowed)];
    if (next.length > MAX_FILES) {
      toast.error(`${MAX_FILES} fichiers maximum`);
      return;
    }
    if (next.reduce((sum, f) => sum + f.size, 0) > MAX_TOTAL_BYTES) {
      toast.error('Fichiers trop lourds', { description: '15 Mo au total maximum.' });
      return;
    }
    setFiles(next);
  };

  const subjectOk = subject.trim().length >= 3;
  const messageOk = message.trim().length >= 10;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!subjectOk || !messageOk) return;
    setSending(true);
    const form = new FormData();
    form.append('topic', topic);
    form.append('subject', subject.trim());
    form.append('message', message.trim());
    files.forEach((f) => form.append('files', f));
    api
      .postForm('/api/v1/contact', form)
      .then(() => {
        toast.success('Message envoyé', { description: `Nous vous répondrons à ${user?.email ?? 'votre adresse'}.` });
        setSubject('');
        setMessage('');
        setFiles([]);
      })
      .catch((err) => toast.error('Message non envoyé', { description: userMessage(err) }))
      .finally(() => setSending(false));
  };

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Contacter l’équipe Quottra" />
      <Card data-tour="contact-form">
        <form onSubmit={submit} className="flex flex-col gap-4">
          <Field label="Sujet" htmlFor="contact-topic">
            <Select id="contact-topic" value={topic} onChange={(e) => setTopic(e.target.value)}>
              {TOPICS.map((t) => (
                <option key={t.value} value={t.value}>{t.label}</option>
              ))}
            </Select>
          </Field>
          <Field label="Objet" htmlFor="contact-subject" required>
            <Input
              id="contact-subject"
              value={subject}
              maxLength={150}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Ex. Le PDF du devis ne s'affiche pas"
            />
          </Field>
          <Field label="Message" htmlFor="contact-message" required hint={`10 caractères minimum · ${message.length.toLocaleString("fr-FR")} / 5 000`}>
            <textarea
              id="contact-message"
              rows={7}
              maxLength={5000}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Décrivez votre demande avec le plus de détails possible."
              className="focus:ring-brand-500 block w-full resize-y rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 placeholder:text-slate-400 focus:ring-2 focus:outline-none"
            />
          </Field>
          <Field label="Pièces jointes" htmlFor="contact-files" hint={`Images, PDF ou vidéos — ${MAX_FILES} fichiers, 15 Mo au total.`}>
            <div className="flex flex-col gap-2">
              <label data-tour="contact-files"
                htmlFor="contact-files"
                className="hover:border-brand-400 focus-within:ring-brand-500 flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-brand-200 bg-brand-50/40 px-3 py-4 text-sm font-medium text-brand-600 focus-within:ring-2 hover:text-slate-800"
              >
                <Paperclip className="size-4" /> Ajouter des fichiers
                <input
                  id="contact-files"
                  type="file"
                  multiple
                  accept={ACCEPT}
                  className="sr-only"
                  onChange={(e) => {
                    addFiles(e.target.files);
                    e.target.value = '';
                  }}
                />
              </label>
              {files.length > 0 && (
                <ul className="flex flex-col gap-1">
                  {files.map((f, i) => (
                    <li key={`${f.name}-${i}`} className="flex items-center justify-between gap-2 rounded-md bg-slate-50 px-3 py-1.5 text-sm">
                      <span className="truncate text-slate-700">{f.name}</span>
                      <span className="flex shrink-0 items-center gap-2 text-xs text-slate-500">
                        {formatSize(f.size)}
                        <button
                          type="button"
                          aria-label={`Retirer ${f.name}`}
                          onClick={() => setFiles(files.filter((_, j) => j !== i))}
                          className="grid size-9 place-items-center rounded-lg text-slate-500 hover:bg-rose-50 hover:text-rose-600"
                        >
                          <X className="size-4" />
                        </button>
                      </span>
                    </li>
                  ))}
                  <li className="text-right text-xs text-slate-500">{formatSize(totalBytes)} / 15 Mo</li>
                </ul>
              )}
            </div>
          </Field>
          <div className="flex flex-col justify-between gap-3 border-t border-slate-100 pt-4 sm:flex-row sm:items-center">
            <p className="text-sm text-slate-600 [overflow-wrap:anywhere]">Réponse envoyée à {user?.email}.</p>
            <Button type="submit" loading={sending} disabled={!subjectOk || !messageOk}>
              <Send className="size-4" /> Envoyer
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
