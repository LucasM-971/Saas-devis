import { useEffect, useState } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { api, userMessage } from '@/lib/api';

type Page = { page: number; pageSize: number; total: number };

export function useDocumentPage<T extends Page>(resource: 'quotes' | 'leads', filter: string, search: string) {
  const { activeCompanyId } = useAuth();
  const scope = JSON.stringify([activeCompanyId, resource]);
  const key = JSON.stringify([scope, filter, search]);
  const [cursor, setCursor] = useState({ key, page: 1 });
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ scope: string; data?: T; error?: string }>();
  // Une nouvelle recherche repart de la première page, même après un retour au filtre précédent.
  if (cursor.key !== key) setCursor({ key, page: 1 });
  const page = cursor.key === key ? cursor.page : 1;
  useEffect(() => {
    let current = true;
    const params = new URLSearchParams({ page: String(page), search: search.trim() });
    params.set(resource === 'quotes' ? 'statuses' : 'state', filter);
    const timer = window.setTimeout(() => {
      api.get<T>('/api/v1/' + resource + '/page?' + params).then(
        data => {
          if (current) setResult({ scope, data });
        },
        e => {
          if (current) setResult({ scope, error: userMessage(e) });
        },
      );
    }, search ? 180 : 0);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [scope, resource, filter, search, page, revision]);

  const data = result?.scope === scope ? result.data : undefined;
  return {
    data,
    error: result?.scope === scope ? result.error : undefined,
    refetch: () => setRevision(r => r + 1),
    pager: {
      page: data?.page ?? page,
      pageSize: data?.pageSize ?? 10,
      total: data?.total ?? 0,
      pageCount: data ? Math.ceil(data.total / data.pageSize) : 1,
      setPage: (next: number) => setCursor({ key, page: next }),
    },
  };
}
