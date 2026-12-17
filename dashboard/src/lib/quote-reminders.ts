import type { QuoteReminderStep } from '@/types';

export function sampleValues(company: string) {
  return {
    client: 'Camille Martin',
    entreprise: company,
    reference: 'DEV-0042',
    validite: '30/06/2027',
  };
}

export function preview(text: string, company: string) {
  const values = sampleValues(company);
  return text.replace(
    /\{(client|entreprise|reference|validite)\}/g,
    (_, key: keyof typeof values) => values[key],
  );
}

export function reminderError(steps: QuoteReminderStep[]) {
  for (const [index, step] of steps.entries()) {
    const prefix = 'Relance ' + (index + 1) + ' · ';
    if (!Number.isInteger(step.days) || step.days < 1 || step.days > 90)
      return prefix + 'Indiquez un délai entier de 1 à 90 jours.';
    if (index && step.days <= steps[index - 1].days)
      return prefix + 'Choisissez un délai supérieur au précédent.';
    if (!step.subject.trim() || !step.message.trim())
      return prefix + 'Renseignez l’objet et le message.';
    if (/[{}]/.test(preview(step.subject + '\n' + step.message, '')))
      return prefix + 'Utilisez uniquement les variables proposées.';
  }
}
