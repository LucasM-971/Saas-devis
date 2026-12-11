import { Input } from '@/components/ui/Input';

export function CustomActivityField({ value, onChange }: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="mt-4 block text-sm font-medium text-slate-900">
      Précisez votre activité
      <Input
        className="mt-1.5"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder="Ex. Couverture et zinguerie"
        maxLength={120}
        required
      />
    </label>
  );
}
