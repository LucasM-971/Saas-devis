import { PageHeader } from '@/components/PageHeader';
import { ZoneEditor } from '@/components/ZoneEditor';
import { Card, CardHeader } from '@/components/ui/Card';
import { useAuth } from '@/hooks/useAuth';

export default function Zone() {
  const { activeMembership } = useAuth();
  const companyKey = activeMembership?.company.id ?? 'none';
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Secteur d’action ou lieux" />
      <Card key={companyKey}>
        <CardHeader title="Zone d’intervention" />
        <ZoneEditor />
      </Card>
    </div>
  );
}
