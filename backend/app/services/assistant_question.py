"""Masquage positif : seuls les mots du vocabulaire métier sont transmis."""

import re
import unicodedata
from dataclasses import dataclass

from sqlalchemy import select

from app.models import Company, Invoice, Lead, Quote


def fold(value):
    return "".join(
        c
        for c in unicodedata.normalize("NFD", value.casefold())
        if not unicodedata.combining(c)
    )


VOCAB = set(
    fold("""
a au aux avec ai avons ont as avaient ci la sera ete peut pourrait puis avoir montre sortie avant apres an ans année années annuel annuelle aujourd hui
hier demain semaine semaines mois trimestre trimestres jour jours depuis pendant entre et
sur en par de du des à la le l les un une ce cet cette ces celui celle ceux celles d
plus moins supérieur supérieure inférieur inférieure égaux égal que qui où quand combien
quel quelle quelles quels pourquoi comment qu est sont était étaient sera été déjà fait
fais donne montre affiche trouve recherche liste détail détails détaille explique total totaux
somme montant montants nombre moyen moyenne médiane min max minimum maximum gros grosse
petit premier première deuxième dernier dernière derniers dernières passé passée précédent précédente
cours actuel actuelle prochain prochaine récent récents top meilleurs meilleures meilleur
compare comparer comparaison versus vs évolution variation différence hausse baisse progression
mois mensuel mensuelle chaque même période précédent précédente précédents année années
mon ma mes moi je j nous nos notre entreprise société activité bilan résumé point statistiques
tableau synthèse situation financière finances ventes chiffre affaires affaire ca revenu revenus
facturé facturés facturée facturées facturation hors taxes ht ttc tva net brut nette valeur
facture factures avoir avoirs acompte acomptes solde soldes émis émises émise annulées annulée
réglé réglés réglées réglée payé payés payées payée impayé impayés impayées impayée
retard échéance échues échue date dates délai délais paiement paiements encaissé encaissements
encaissés encaissées encaissement reçu reçus reste restant restants dû dus doit doivent
payer régler recouvrer récupérer argent virements cartes espèces chèques modes mode
devis accepté acceptés refusé refusés rejetés signé signés envoyé envoyés validé validés
brouillon brouillons attente expiré expirés sans réponse taux conversion réussite transformation
marge marges rentabilité bénéfice cout coûts matériaux main oeuvre travail chantier chantiers
clients client cliente clientes prospects prospect leads demandes nouveaux nouveau convertis
contactés rappeler contact contacts coordonnées adresse mail email téléphone nom noms
prestations prestation prix tarif tarifs catalogue zones interventions services intervention
relancer relance relances prépare rédige écrire message messages envoyer courrier court courte
chaleureux professionnelle formel reformule plutôt peux tu vous faire bonjour salut merci bonsoir
aide exemple conseils conseil améliorer stratégie réduire augmenter optimiser vendre devis
rien zéro y a t il pas seulement uniquement tous toutes aussi encore dont dont pour concernant
leur leurs lui rapport ils elles me se vos votre es sais capable fonctionne oui non détails
classe classer classement répartition ventile ventilé regroupe regrouper global globale
siret siren raison sociale abonnement offre fiche informations société joindre appeler numéro postal trouver rue ville comparer meilleur principale davantage préparation explication classement pourcentage augmentation baisse diminuer trimestre trimestriel annuel cumul cumulés hebdomadaire semaine semaines période entre pendant reçu nette net nettes variation parmi donc alors maintenant cela ça si toujours mêmes nouvelle recherche filtre seuil limite
cree creer creation ajoute ajouter modifie modifier supprime supprimer retire retirer invite inviter invitation administrateur membre membres equipe lecteur collaborateur role
active activer desactive desactiver automatique automatiques configure configurer change changer remplacer remplace ouvre ouvrir personnalise personnaliser modele apparence logo
widget chatbot chat ia reponses profil notifications reglages securite compte abonnement forfait resilie resilier annule annuler
secteur zone perimetre action convertis transforme transformer marque enregistre encaisse envoie importe exporte telecharge
journal historique accueil support console plateforme donnees entreprise entreprises nouveau nouvelle statut recurrente lien
euro euros janvier février mars avril mai juin juillet août septembre octobre novembre décembre
""").split()
)
TOKEN = re.compile(
    r"https?://\S+|\S+@\S+|[\w]+(?:-\d+)+|\d+(?:[.,]\d+)?|[^\W\d_]+|[?€<>]",
    re.IGNORECASE,
)
REF = re.compile(r"(?:DEV|FAC|AV|AVOIR|FACT|AC)-[0-9-]+", re.IGNORECASE)


@dataclass
class Question:
    text: str
    customer: str | None
    reference: str | None
    customers: tuple[str, ...] = ()


def anonymize(db, company_id, message):
    # Rechercher les noms dans le seul périmètre autorisé avant la segmentation.
    names = set()
    company = db.get(Company, company_id)
    private = (
        {company.name, company.address, company.contact_email} if company else set()
    )
    for model, cols in (
        (Quote, (Quote.customer_first_name, Quote.customer_last_name)),
        (Invoice, (Invoice.customer_name,)),
        (Lead, (Lead.first_name, Lead.last_name)),
    ):
        for row in db.execute(
            select(*cols, *([model.customer_address] if model != Lead else []))
            .where(model.company_id == company_id)
            .distinct()
        ):
            if model != Lead:
                private.add(row[-1])
            name = " ".join(" ".join(v for v in row[: len(cols)] if v).split())
            if name:
                names.add(name)
    normalized = " ".join(fold(message).split())
    for value in sorted(filter(None, private), key=len, reverse=True):
        value = " ".join(fold(value).split())
        if len(value) > 1 and value in normalized:
            normalized = re.sub(
                r"(?<!\w)" + re.escape(value) + r"(?!\w)", " donneemasquee ", normalized
            )
    wordset = set(re.findall(r"\w+", normalized))

    def matches(name):
        return re.search(r"(?<!\w)" + re.escape(fold(name)) + r"(?!\w)", normalized)

    # Remplacer toutes les occurrences avant de tester le vocabulaire métier.
    found = []

    def mask(value):
        nonlocal normalized
        normalized = re.sub(
            r"(?<!\w)" + re.escape(fold(value)) + r"(?!\w)",
            " clientmasque ",
            normalized,
        )

    for name in sorted(names, key=lambda n: (-len(n), n)):
        if fold(name) in normalized and matches(name):
            found.append(name)
            mask(name)
    if not found:
        for word in sorted(
            {w for name in names for w in name.split()}, key=lambda w: (-len(w), w)
        ):
            if (
                len(word) >= 3
                and fold(word) not in VOCAB
                and fold(word) in wordset
                and matches(word)
            ):
                found.append(word)
                mask(word)
    customer = found[0] if len(found) == 1 else None
    out = []
    reference = None
    for word in TOKEN.findall(normalized):
        if word == "clientmasque" and found:
            token = "[CLIENT]"
        elif REF.fullmatch(word):
            reference = word.upper()
            token = "[REFERENCE]"
        elif word in VOCAB or word in ("?", "€", "<", ">"):
            token = word
        elif re.fullmatch(r"(?:19|20)\d{2}", word):
            token = "[ANNEE]"
        elif re.fullmatch(r"\d+(?:[.,]\d+)?", word):
            token = "[VALEUR]"
        else:
            token = "[MASQUE]"
        if token not in ("[MASQUE]", "[VALEUR]") or not out or out[-1] != token:
            out.append(token)
    return Question(" ".join(out) or "[MASQUE]", customer, reference, tuple(found))
