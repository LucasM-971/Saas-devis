import { PageHeader } from '@/components/PageHeader';
import { useAuth } from '@/hooks/useAuth';
import { CompanySection } from '@/pages/Settings';

export default function Company() {
  const { activeMembership } = useAuth();
  // Remonte les sections quand on change d'espace actif.
  const companyKey = activeMembership?.company.id ?? 'none';

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="Entreprise" subtitle={activeMembership?.company.name} />
      <div data-tour="company-form" className="flex flex-col gap-6">
        <CompanySection key={companyKey} />
      </div>
    </div>
  );
}
