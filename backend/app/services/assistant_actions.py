"""Actions autorisées. Le modèle ne fournit ni destination HTTP ni valeurs à enregistrer."""
import re
from uuid import uuid4

from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy import select

from app.models import Company, Invoice, Lead, Quote
from app.services.assistant_question import fold
from app.services.permissions import ADMIN_ROLES

# Les formulaires du dashboard restent disponibles pour les commandes incomplètes.
PAGES = {
    "template":r"modele de devis|personnalis.*devis|logo|apparence",
    "settings":r"relances? automatique|mot de passe|notification|profil|double authentification|reglages|mon compte|mes donnees",
    "members":r"membre|invit|equipe|collaborateur|administrateur|role",
    "subscription":r"abonnement|forfait|formule pro|offre pro|resilier",
    "chat":r"chatbot|widget|chat ai|chat automatique|base de connaissance|reponses du chat",
    "catalog":r"catalogue|prestation|tarif|prix unitaire",
    "leads":r"prospect|lead",
    "zones":r"zone|secteur|perimetre",
    "newCompany":r"(cre|ajout).*entreprise",
    "company":r"entreprise|siret|adresse|telephone|tva|iban|stripe|raison sociale|societe",
    "invoices":r"facture|fac-|avoir|acompte|paiement|encaisse|reglement",
    "quotes":r"devis|dev-",
    "audit":r"journal|historique des actions",
    "support":r"support|assistance|contacter quottra",
    "admin":r"console plateforme",
    "home":r"accueil|tableau de bord",
}

def destination(message, plan):
    text=fold(message)
    if plan and plan.metric=="dashboard":
        return plan.page or "menu"
    if re.match(r"^(?:(?:peux.tu|je veux|je voudrais) )?(?:cree|creer|ajoute|ajouter|ouvre|invite|modifie|change|active|desactive|supprime|retire|remplace|passe|transforme|convertis|marque|envoie|exporte|importe|telecharge|personnalise|enregistre|annule|mets?|encaisse|configure|renomme|resilie|accepte|refuse)\b",text):
        return next((page for page,pattern in PAGES.items() if re.search(pattern,text)),"menu")
    return None

def proposal(db,membership,message):
    text=fold(message).strip(" .!?")
    admin=membership.role in ADMIN_ROLES
    if admin:
        match=re.fullmatch(r"(active|desactive) (?:les |mes )?relances?(?: automatiques?)? (?:de |des |pour les |sur les )?(devis|factures?)",text)
        if match:
            field="quoteReminders" if match[2]=="devis" else "invoiceReminders"
            return ("settings", "company", {field:match[1]=="active"},f"{match[1].capitalize()}r les relances automatiques des {match[2]}")
        match=re.fullmatch(r"(?:mets?|passe|change|modifie|fixe) (?:la |ma |le taux de )?tva(?: par defaut)? (?:a |sur )?(\d{1,3}(?:[.,]\d{1,1})?)\s*%",text)
        if match and float(match[1].replace(",","."))<=100:
            return ("company","company",{"defaultVatRate":float(match[1].replace(",","."))/100},f"Définir la TVA par défaut à {match[1]} %")
        match=re.fullmatch(r"invite (\S+@\S+?)(?: (?:comme|en tant que) (admin|administrateur|membre|lecteur))?",message.strip(),re.I)
        if match:
            from app.api.v1.invitations import InviteIn
            role={"admin":"admin","administrateur":"admin","lecteur":"viewer","membre":"member"}[(match[2] or "membre").lower()]
            try:
                payload=InviteIn(email=match[1],role=role)
            except ValidationError:
                return None
            return ("members","invite",payload.model_dump(),f"Envoyer une invitation à {payload.email} · {match[2] or 'membre'}")
    match=re.fullmatch(r"(supprime|envoie|accepte|refuse|marque|passe) (?:le |mon )?(?:devis |brouillon )?(dev-[\d-]+)(?: (?:comme |en )?(pret|accepte|refuse|expire))?",text)
    if match:
        q=db.scalar(select(Quote).where(Quote.company_id==membership.company_id,Quote.reference==match[2].upper()))
        if not q: return None
        verb=match[1]
        target=match[3] if verb in ("marque","passe") else verb
        if not target or (target=="accepte" and q.offers) or (match[3] and target!=match[3]):return None
        if target=="envoie" and not q.customer_email:return None
        label={"supprime":"Supprimer le brouillon","envoie":"Envoyer le devis","accepte":"Marquer accepté","refuse":"Marquer refusé","pret":"Marquer prêt","expire":"Marquer expiré"}[target]
        dest=f" à {q.customer_email}" if target=="envoie" else ""
        return ("quotes","quote",{"id":q.id,"target":target,"version":str(q.updated_at),"status":q.status},f"{label} {q.reference}{dest} · {q.total} € TTC")
    match=re.fullmatch(r"(convertis|transforme|supprime) (?:le |ce )?prospect (.+?)(?: en devis)?",text)
    if match:
        leads=[l for l in db.scalars(select(Lead).where(Lead.company_id==membership.company_id)) if match[2] in (fold(l.email or ""),fold(f"{l.first_name or ''} {l.last_name or ''}".strip()))]
        if len(leads)!=1:return None
        lead=leads[0]
        delete=match[1]=="supprime"
        return ("leads","lead",{"id":lead.id,"delete":delete},("Supprimer le prospect " if delete else "Créer un brouillon de devis pour ")+(lead.email or match[2]))
    match=re.fullmatch(r"(?:enregistre|ajoute|encaisse) (?:un paiement de )?(\d{1,10}(?:[.,]\d{1,2})?)\s*(?:€|euros?) (?:sur|pour) (?:la facture )?(fac-[\d-]+) par (virement|carte|cheque|especes)",text)
    if match and float(match[1].replace(",","."))>0:
        invoice=db.scalar(select(Invoice).where(Invoice.company_id==membership.company_id,Invoice.reference==match[2].upper()))
        if invoice:
            return ("invoices","payment",{"id":invoice.id,"amount":match[1].replace(",","."),"method":match[3]},f"Enregistrer un paiement de {match[1]} € par {match[3]} sur {invoice.reference}")
    return None

def prepare(db,membership,message,page):
    item=proposal(db,membership,message)
    if not item:
        return {"rows":[],"workspace":page,"answer":"Vérifiez les détails dans le formulaire. Chaque modification demandera votre confirmation."},{}
    page,kind,values,label=item
    return {"rows":[],"workspace":page,"answer":label,"actionId":uuid4().hex},{"pendingAction":[kind,values]}

def execute(db,membership,user,item):
    # Ces fonctions appliquent les permissions, le périmètre entreprise et les règles
    # métier du dashboard et valident la transaction contenant aussi le tour de chat.
    from app.api.v1 import companies, invitations, invoices, leads, quotes
    from app.schemas.company import CompanyUpdateIn
    from app.schemas.quote import StatusUpdate
    kind,data=item
    if kind=="company":
        companies.update_current_company(CompanyUpdateIn(**data),db,membership,user)
    elif kind=="invite":
        invitations.invite(invitations.InviteIn(**data),db,membership)
    elif kind=="quote":
        q=db.scalar(select(Quote).where(Quote.company_id==membership.company_id,Quote.id==data["id"]).with_for_update())
        if not q or str(q.updated_at)!=data["version"] or q.status!=data["status"]:
            raise HTTPException(409,"Ce devis a changé.")
        if data["target"]=="supprime":quotes.delete_quote(q.id,db,membership)
        elif data["target"]=="envoie":quotes.send_quote(q.id,db,membership)
        else:quotes.update_status(q.id,StatusUpdate(status=data["target"]),db,membership)
    elif kind=="lead":
        fn=leads.delete_lead if data["delete"] else leads.convert_lead
        fn(data["id"],db,membership)
    elif kind=="payment":
        invoices.add_payment(data["id"],invoices.PaymentCreate(amount=data["amount"],method=data["method"]),db,membership)
    else:
        raise HTTPException(409,"Action inconnue")
