"""Retire la TVA des devis d'entreprises en franchise en base (art. 293 B du CGI).

Avant le correctif du formulaire, un devis pouvait être enregistré avec 10 ou 20 %
de TVA alors que l'entreprise était en franchise : le PDF affichait « TVA non
applicable » mais un total TTC. Ce script recalcule ces devis sans TVA.

Par défaut, il ne modifie rien : il liste ce qu'il corrigerait.

Usage :
    python -m scripts.corriger_tva_franchise                         # simulation, tous les devis
    python -m scripts.corriger_tva_franchise --entreprise 12         # simulation, une entreprise
    python -m scripts.corriger_tva_franchise --apply --entreprise 12 --ref DEV-2026-0036 --ref DEV-2026-0037
    python -m scripts.corriger_tva_franchise --apply --all

Garde-fous :
- n'écrit qu'avec --apply, et seulement sur les --ref donnés ou avec --all ;
  les références étant numérotées par entreprise, --ref exige --entreprise ;
- ne touche jamais aux PDF archivés (sent_pdf, accepted_pdf) : c'est la pièce
  reçue par le client ; renvoyez le devis corrigé si besoin ;
- laisse de côté les devis acceptés ou déjà facturés (engagement contractuel,
  factures non modifiables), sauf --inclure-acceptes pour les acceptés ;
- ne peut pas savoir si la franchise a été activée APRÈS l'envoi d'un devis
  (devis alors juste avec sa TVA) : relisez la simulation avant --apply.
"""

from __future__ import annotations

import argparse
from dataclasses import dataclass
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.database import SessionLocal
from app.models import Company, Quote
from app.models.invoice import Invoice
from app.services import audit_service
from app.services.pricing_engine import LineInput, compute_quote


@dataclass
class Fix:
    quote: Quote
    old_total: Decimal
    new_total: Decimal
    skipped: str | None = None  # raison pour laquelle le devis n'est pas corrigé


def _has_vat(quote: Quote) -> bool:
    return bool(quote.tax_rate) or any(line.tax_rate for line in quote.lines)


def _recompute(quote: Quote) -> Decimal:
    """Total sans TVA, avec le même moteur de calcul que l'application."""
    result = compute_quote(
        [
            LineInput(line.label, line.unit, line.unit_price, line.quantity, tax_rate=None)
            for line in sorted(quote.lines, key=lambda x: x.position)
        ],
        Decimal("0"),
        discount_type=quote.discount_type,
        discount_value=quote.discount_value or Decimal("0"),
    )
    return result.total


def find_fixes(
    db: Session, refs: list[str] | None, include_accepted: bool, company_id: int | None = None
) -> list[Fix]:
    query = (
        select(Quote)
        .join(Company, Company.id == Quote.company_id)
        .where(Company.vat_exempt.is_(True))
        .order_by(Quote.company_id, Quote.reference)
    )
    if company_id is not None:
        query = query.where(Quote.company_id == company_id)
    if refs:
        query = query.where(Quote.reference.in_(refs))
    fixes = []
    for quote in db.scalars(query):
        if not _has_vat(quote):
            continue
        fix = Fix(quote, Decimal(quote.total), _recompute(quote))
        invoiced = db.scalar(select(func.count()).select_from(Invoice).where(Invoice.quote_id == quote.id))
        if invoiced:
            fix.skipped = f"déjà facturé ({invoiced} facture(s)) : à traiter par avoir"
        elif quote.status == "accepted" and not include_accepted:
            fix.skipped = "accepté par le client (--inclure-acceptes pour forcer)"
        fixes.append(fix)
    return fixes


def apply_fix(db: Session, fix: Fix) -> None:
    quote = fix.quote
    quote.tax_rate = Decimal("0")
    for line in quote.lines:
        line.tax_rate = None
    if quote.offers:  # variantes économique / premium
        quote.offers = {
            key: [{**line, "vatRate": None} for line in lines]
            for key, lines in quote.offers.items()
        }
    quote.total = fix.new_total
    audit_service.record(
        db, company_id=quote.company_id, type_="quote",
        action=f"a retiré la TVA (franchise) : {fix.old_total} € → {fix.new_total} €",
        target=quote.reference, actor="Correction automatique",
    )


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--apply", action="store_true", help="écrire les corrections (sinon simulation)")
    parser.add_argument("--ref", action="append", help="référence de devis à corriger (répétable)")
    parser.add_argument("--entreprise", type=int, help="id de l'entreprise (obligatoire avec --ref)")
    parser.add_argument("--all", action="store_true", help="avec --apply : corriger tous les devis listés")
    parser.add_argument("--inclure-acceptes", action="store_true", help="corriger aussi les devis acceptés")
    args = parser.parse_args(argv)
    if args.apply and not (args.ref or args.all):
        parser.error("--apply exige --ref <référence> ou --all")
    if args.ref and args.entreprise is None:
        parser.error("--ref exige --entreprise <id> : chaque entreprise a sa propre numérotation")

    with SessionLocal() as db:
        fixes = find_fixes(db, args.ref, args.inclure_acceptes, args.entreprise)
        if not fixes:
            print("Aucun devis à corriger.")
            return 0
        done = 0
        for fix in fixes:
            q = fix.quote
            sent = " · PDF déjà envoyé" if q.sent_at else ""
            state = f"IGNORÉ ({fix.skipped})" if fix.skipped else ("corrigé" if args.apply else "à corriger")
            print(f"[entreprise {q.company_id}] {q.reference} ({q.status}{sent}) : "
                  f"{fix.old_total} € → {fix.new_total} € — {state}")
            if args.apply and not fix.skipped:
                apply_fix(db, fix)
                done += 1
        if args.apply:
            db.commit()
            print(f"\n{done} devis corrigé(s). Les PDF déjà envoyés ne changent pas : renvoyez le devis au client si besoin.")
        else:
            print("\nSimulation : rien n'a été modifié. Relancez avec --apply --ref … (ou --all).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
