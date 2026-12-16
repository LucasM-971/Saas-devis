import { PageHeader } from '@/components/PageHeader';
import { ZoneEditor } from '@/components/ZoneEditor';
import { Card } from '@/components/ui/Card';
import { useAuth } from '@/hooks/useAuth';

export default function Zone() {
  const { activeMembership } = useAuth();
  const companyKey = activeMembership?.company.id ?? 'none';
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title="Zone d’intervention" />
      <Card data-tour="zone-editor" key={companyKey}>
        <ZoneEditor />
      </Card>
    </div>
  );
}
