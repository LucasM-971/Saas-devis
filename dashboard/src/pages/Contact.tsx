import { useState, type FormEvent } from 'react';
import { Send } from 'lucide-react';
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

// Formulaire de contact : le message part par e-mail à l'équipe, qui répond à l'adresse du compte.
export default function Contact() {
  const { user } = useAuth();
  const [topic, setTopic] = useState<string>('question');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);

  const subjectOk = subject.trim().length >= 3;
  const messageOk = message.trim().length >= 10;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!subjectOk || !messageOk) return;
    setSending(true);
    api
      .post('/api/v1/contact', { topic, subject: subject.trim(), message: message.trim() })
      .then(() => {
        toast.success('Message envoyé', { description: `Nous vous répondrons à ${user?.email ?? 'votre adresse'}.` });
        setSubject('');
        setMessage('');
      })
      .catch((err) => toast.error('Message non envoyé', { description: userMessage(err) }))
      .finally(() => setSending(false));
  };

  return (
    <>
      <div className="pt-8 sm:pt-12">
        <PageHeader title="Contact" centered />
      </div>
      <Card className="mx-auto w-full max-w-2xl">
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
          <Field label="Message" htmlFor="contact-message" required hint="10 caractères minimum.">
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
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-slate-500">Réponse envoyée à {user?.email}.</p>
            <Button type="submit" loading={sending} disabled={!subjectOk || !messageOk}>
              <Send className="size-4" /> Envoyer
            </Button>
          </div>
        </form>
      </Card>
    </>
  );
}
