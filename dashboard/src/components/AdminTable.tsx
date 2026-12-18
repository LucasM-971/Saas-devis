import type { ReactNode } from 'react';
export function Table({ heads, children }: { heads: string[]; children: ReactNode }) {
  return (
    <div className="max-h-96 overflow-auto">
      <table className="w-full text-right text-sm whitespace-nowrap [&_td]:p-3 [&_th]:p-3 [&_tr>*:first-child]:text-left">
        <thead className="sticky top-0 z-10 bg-slate-50 text-xs text-slate-600">
          <tr>
            {heads.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">{children}</tbody>
      </table>
    </div>
  );
}
