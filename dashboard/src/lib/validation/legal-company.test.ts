import { describe, expect, it } from 'vitest';
import { legalCompanySchema } from './settings';

const company = {
  name: 'Camille Martin EI', address: '1 rue du Port, 44000 Nantes', siret: '123 456 789',
  legalForm: '', shareCapital: '', rcsRm: '', vatNumber: '', vatExempt: true,
  insuranceName: '', insuranceCoverage: '',
};

describe('Identité de l’entreprise', () => {
  it('normalise le SIREN et exclut les préférences du corps de la requête', () => {
    expect(legalCompanySchema.parse({ ...company, iban: '', invoiceReminders: false }))
      .toEqual({ ...company, siret: '123456789' });
  });

  it.each(['name', 'address', 'siret'])('refuse un champ %s vide', (field) => {
    expect(legalCompanySchema.safeParse({ ...company, [field]: ' ' }).success).toBe(false);
  });

  it('accepte un SIRET et vérifie la couverture si un assureur est saisi', () => {
    const insured = { ...company, siret: '12345678900010', insuranceName: 'Assureur' };
    expect(legalCompanySchema.safeParse(insured).success).toBe(false);
    expect(legalCompanySchema.safeParse({ ...insured, insuranceCoverage: 'France' }).success).toBe(true);
  });
});
