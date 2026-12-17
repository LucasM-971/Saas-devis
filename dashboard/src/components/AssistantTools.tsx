import { lazy, Suspense, useState } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { api,userMessage } from '@/lib/api';
import { threadsPath } from './AssistantHistory';

// Liste fermée. Ni URL, ni composant fourni par le modèle.
const panels = {
  quotes:['Devis',lazy(()=>import('@/pages/Quotes'))],
  invoices:['Factures et paiements',lazy(()=>import('@/pages/Invoices'))],
  template:['Modèle de devis',lazy(()=>import('@/pages/QuoteTemplate'))],
  leads:['Prospects',lazy(()=>import('@/pages/Leads'))],
  members:['Équipe et invitations',lazy(()=>import('@/pages/Members'))],
  chat:['Chat AI',lazy(()=>import('@/pages/ChatAI'))],
  subscription:['Abonnement',lazy(()=>import('@/pages/Subscription'))],
  company:['Entreprise',lazy(()=>import('@/pages/Company'))],
  newCompany:['Nouvelle entreprise',lazy(()=>import('@/pages/CompanyNew'))],
  catalog:['Catalogue',lazy(()=>import('@/pages/Catalog'))],
  zones:['Secteur d’action',lazy(()=>import('@/pages/Zone'))],
  settings:['Réglages et relances',lazy(()=>import('@/pages/Settings'))],
  support:['Contacter le support',lazy(()=>import('@/pages/Contact'))],
  audit:['Journal d’activité',lazy(()=>import('@/pages/Audit'))],
  home:['Accueil',lazy(()=>import('@/pages/Dashboard'))],
  admin:['Console plateforme',lazy(()=>import('@/pages/Admin'))],
} as const;
type Page=keyof typeof panels;
function isPanel(key:string):key is Page{return Object.hasOwn(panels,key)}
export function panelLabel(key:string){return isPanel(key)?panels[key][0]:'Actions du dashboard'}

export function AssistantTools({page,select,close}:{page:string;select:(page:string)=>void;close:()=>void}){
  const {user,activeMembership}=useAuth();
  const allowed=(key:string)=>key!=='admin'||user?.isSuperadmin;
  const Screen=isPanel(page)&&allowed(page)?panels[page][1]:null;
  return <section className="flex h-full flex-col gap-4 text-sm">
    <div className="flex flex-wrap items-center gap-3">
      <button className="rounded-lg border border-slate-200 bg-white px-3 py-2 font-medium" onClick={close}>← Retour au chat</button>
      {Screen && <button className="text-brand-700" onClick={()=>select('menu')}>Toutes les actions</button>}
      <span className="ml-auto font-medium">{activeMembership?.company.name}</span>
    </div>
    <div className="min-h-0 flex-1 overflow-y-auto p-1">
    {Screen?<Suspense fallback={<p role="status">Ouverture…</p>}><Screen key={page}/></Suspense>:<>
      <h2 className="text-xl font-semibold">Actions du dashboard</h2>
      <p className="my-3 text-slate-600">Choisissez une rubrique. Une confirmation sera demandée avant chaque modification.</p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{Object.keys(panels).filter(allowed).map(key=><button key={key} className="rounded-xl border border-slate-200 bg-white p-4 text-left font-medium hover:border-brand-500" onClick={()=>select(key)}>{panelLabel(key)}</button>)}</div>
    </>}
    </div>
  </section>
}

export function Decision({id,threadId,busy,setBusy,finish}:{id:string;threadId:string;busy:boolean;setBusy:(value:boolean)=>void;finish:(answer:string)=>void}){
  const [error,setError]=useState('');
  const {refreshSession,activeMembership}=useAuth();
  async function decide(choice:'cancel'|'confirm'){
    if(busy)return;
    setBusy(true);
    setError('');
    try{
      const data=await api.post<{answer:string}>(threadsPath+'/'+threadId+'/actions/'+id+'/'+choice);
      finish(data.answer);
      if(choice==='confirm')void refreshSession?.();
    }catch(e){setError(userMessage(e)+' Si la proposition a expiré, renouvelez votre demande.')}
    finally{setBusy(false)}
  }
  return <div className="mt-3">
    <p className="mb-2 text-xs text-slate-600">{activeMembership?.company.name} · Confirmation valable 15 minutes</p>
    <button disabled={busy} onClick={()=>void decide('confirm')} className="rounded-lg bg-brand-600 px-4 py-2 text-white disabled:opacity-50">Confirmer cette action</button>
    <button disabled={busy} onClick={()=>void decide('cancel')} className="ml-2 px-4 py-2">Annuler</button>
    {error&&<p role="alert" className="mt-2 text-rose-700">{error}</p>}
  </div>
}
