import { z } from 'zod';
import { emailSchema } from './auth';

export const profileSchema = z.object({
  name: z.string().min(1, 'Nom requis'),
  email: emailSchema,
});

const registrationNumber = z.string().transform((v) => v.replace(/\s/g, ''))
  .pipe(z.string().regex(/^\d{9}(?:\d{5})?$/, 'Saisissez un SIREN ou un SIRET valide'));

export const legalCompanySchema = z.object({
  name: z.string().trim().min(1, 'Nom requis').max(150),
  address: z.string().trim().min(1, 'Adresse requise').max(255),
  siret: registrationNumber,
  legalForm: z.string().trim(),
  shareCapital: z.string().trim(),
  rcsRm: z.string().trim(),
  vatNumber: z.string().trim(),
  vatExempt: z.boolean(),
  insuranceName: z.string().trim(),
  insuranceCoverage: z.string().trim(),
}).refine(v => !v.insuranceName || v.insuranceCoverage, {
  path: ['insuranceCoverage'], message: 'Précisez la zone couverte',
}).refine(v => !v.insuranceCoverage || v.insuranceName, {
  path: ['insuranceName'], message: 'Précisez les coordonnées de l’assureur',
});

export type LegalCompanyValues = z.infer<typeof legalCompanySchema>;

export const companySchema = z.object({
  name: z.string().min(1, 'Raison sociale requise'),
  siret: registrationNumber.or(z.literal('')).optional(),
  address: z.string().optional(),
  defaultVatRate: z.coerce.number().min(0, 'Taux invalide').max(1, 'Saisir un ratio (ex. 0.2)'),
  // Mentions légales françaises (facultatives) affichées sur les devis.
  legalForm: z.string().optional(),
  shareCapital: z.string().optional(),
  rcsRm: z.string().optional(),
  apeCode: z.string().optional(),
  vatNumber: z.string().optional(),
  vatExempt: z.boolean().optional(),
  invoiceReminders: z.boolean().optional(),
  reminderPenalties: z.boolean().optional(),
  insuranceName: z.string().optional(),
  insuranceContract: z.string().optional(),
  insuranceCoverage: z.string().optional(),
  mediatorName: z.string().optional(),
  mediatorUrl: z
    .string()
    .optional()
    .refine((v) => !v || /^https?:\/\/.+/.test(v), 'URL invalide (commence par http)'),
  // Paiement des factures par les clients.
  paymentMethods: z.array(z.enum(['virement', 'cheque', 'especes', 'carte', 'lien'])).optional(),
  bankHolder: z.string().optional(),
  iban: z
    .string()
    .optional()
    .refine((v) => !v || isValidIban(v), 'IBAN invalide'),
  bic: z
    .string()
    .optional()
    .refine((v) => !v || /^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(v.trim().toUpperCase()), 'BIC invalide'),
  checkPayableTo: z.string().optional(),
  paymentLinkUrl: z
    .string()
    .optional()
    .refine((v) => !v || /^https:\/\/.+/.test(v.trim()), 'Lien invalide (commence par https://)'),
  paymentInstructions: z.string().max(255, '255 caractères maximum').optional(),
})
  .refine((v) => !v.paymentMethods?.includes('virement') || !!v.iban, {
    path: ['iban'],
    message: "IBAN requis pour accepter le virement",
  })
  .refine((v) => !v.paymentMethods?.includes('lien') || !!v.paymentLinkUrl, {
    path: ['paymentLinkUrl'],
    message: 'Lien requis pour accepter le paiement en ligne',
  });

// Contrôle ISO 13616 (modulo 97), comme côté serveur.
export function isValidIban(value: string): boolean {
  const iban = value.replace(/\s+/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) return false;
  const digits = (iban.slice(4) + iban.slice(0, 4)).replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  let rest = 0;
  for (const d of digits) rest = (rest * 10 + Number(d)) % 97;
  return rest === 1;
}

// Ajout d'entreprise minimal (sans SIRET).
export const newCompanySchema = z.object({
  name: z.string().min(1, 'Raison sociale requise'),
  address: z.string().optional(),
  contactEmail: z
    .string()
    .optional()
    .refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), 'Email invalide'),
  contactPhone: z.string().optional(),
});

export type ProfileValues = z.infer<typeof profileSchema>;
export type CompanyValues = z.infer<typeof companySchema>;
export type CompanyFormInput = z.input<typeof companySchema>;
export type NewCompanyValues = z.infer<typeof newCompanySchema>;
