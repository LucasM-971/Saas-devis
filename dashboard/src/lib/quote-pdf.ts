import type { Company } from '@/types';

export const QUOTE_PREVIEW_PATH = '/api/v1/quotes/preview-pdf';

// Infos entreprise pour le PDF ; seul le nom est requis.
export type PdfCompany = Partial<Company> & { name: string };

// Identité légale de l'émetteur (en-tête).
export function companyIdentityLines(c: PdfCompany): string[] {
  const lines: string[] = [];

  const statut = [c.legalForm, c.shareCapital && `au capital de ${c.shareCapital}`]
    .filter(Boolean)
    .join(' ');
  if (statut) lines.push(statut);

  if (c.address) lines.push(c.address);

  const ident = [c.siret && `${c.siret.replace(/\s/g, '').length === 9 ? 'SIREN' : 'SIRET'} ${c.siret}`, c.apeCode && `APE ${c.apeCode}`]
    .filter(Boolean)
    .join(' · ');
  if (ident) lines.push(ident);

  if (c.rcsRm) lines.push(c.rcsRm);
  if (c.vatNumber) lines.push(`N° TVA ${c.vatNumber}`);

  const contact = [c.contactPhone && `Tél. ${c.contactPhone}`, c.contactEmail]
    .filter(Boolean)
    .join(' · ');
  if (contact) lines.push(contact);

  return lines;
}

// Mentions légales obligatoires du devis.
export function legalMentions(c: PdfCompany): string[] {
  const mentions: string[] = [];

  if (c.vatExempt) mentions.push('TVA non applicable, art. 293 B du CGI.');

  if (c.insuranceName) {
    // Séparateur « · » (et non tiret cadratin) : la police PDF n'a pas le glyphe —.
    const detail = [c.insuranceContract && `contrat ${c.insuranceContract}`, c.insuranceCoverage]
      .filter(Boolean)
      .join(' · ');
    mentions.push(`Assurance décennale : ${c.insuranceName}${detail ? ` (${detail})` : ''}.`);
  }

  // Apostrophe droite (') : la police PDF standard ne rend pas l'apostrophe typographique.
  mentions.push(
    "Devis reçu avant l'exécution des travaux, à retourner daté et signé avec la mention « Bon pour accord ».",
  );

  if (c.mediatorName) {
    mentions.push(
      `Médiation de la consommation : en cas de litige, recours gratuit au médiateur ${c.mediatorName}${c.mediatorUrl ? ` (${c.mediatorUrl})` : ''}.`,
    );
  }

  return mentions;
}
