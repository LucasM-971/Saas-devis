import { PageHeader } from '@/components/PageHeader';
import { useAuth } from '@/hooks/useAuth';
import { CatalogSection } from '@/pages/Settings';

export default function Catalog() {
  const { activeMembership } = useAuth();
  const companyKey = activeMembership?.company.id ?? 'none';
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Catalogue" />
      <CatalogSection key={companyKey} />
    </div>
  );
}
