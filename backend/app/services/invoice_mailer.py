"""E-mail d'envoi de la facture : message court + PDF joint."""

import html as html_lib
from decimal import Decimal

from app.email.sender import render_template, send_email
from app.models import Invoice
from app.services.late_penalties import LatePenalty
from app.services.quote_mailer import _eur


def send_invoice_email(
    invoice: Invoice,
    *,
    to: str,
    reply_to: str | None = None,
    reminder: bool = False,
    amount_due: Decimal | None = None,
    penalty: LatePenalty | None = None,
) -> None:
    """`reminder` : relance d'une facture échue (ton de rappel, objet « Rappel »)."""
    snapshot = invoice.document_snapshot
    pdf = invoice.document_pdf
    if snapshot is None or pdf is None:
        raise ValueError("Facture sans exemplaire archivé")
    company_name = snapshot["company_name"]
    is_deposit = invoice.kind == "deposit"
    is_credit = invoice.kind == "credit"
    kind_label = "avoir" if is_credit else ("facture d'acompte" if is_deposit else "facture")
    reference = html_lib.escape(invoice.reference)
    amount = _eur(invoice.amount)
    if reminder:
        due = invoice.due_on.strftime("%d/%m/%Y") if invoice.due_on else ""
        intro = (
            f"Sauf erreur de notre part, votre {kind_label} <strong>{reference}</strong> "
            f"d'un montant de <strong>{amount}</strong> TTC"
            + (f", arrivée à échéance le <strong>{due}</strong>," if due else "")
            + (
                f" reste à régler, pour un solde de <strong>{_eur(amount_due)}</strong>."
                if amount_due is not None and amount_due < invoice.amount
                else " reste à régler."
            )
            + " Vous la trouverez de nouveau en pièce jointe. "
            "Si le paiement a été effectué entre-temps, merci de ne pas tenir compte de ce message."
        )
    elif is_credit:
        intro = (
            f"Veuillez trouver en pièce jointe votre avoir <strong>{reference}</strong>, "
            f"d'un montant de <strong>{amount}</strong> TTC, qui vient en déduction de votre facture."
        )
    else:
        payment_status = (
            " Cette facture est acquittée." if invoice.status == "paid" else ""
        )
        intro = (
            f"Veuillez trouver en pièce jointe votre {kind_label} <strong>{reference}</strong>, "
            f"d'un montant de <strong>{amount}</strong> TTC.{payment_status}"
        )
    if reminder and penalty is not None:
        intro += (
            f"<br/><br/>Retard de {penalty.days} jour{'s' if penalty.days > 1 else ''} : "
            f"pénalités de retard exigibles à ce jour de <strong>{_eur(penalty.interest)}</strong> "
            f"(taux de {penalty.rate:.2f} % l'an, C. com. art. L441-10). Client professionnel : "
            f"indemnité forfaitaire pour frais de recouvrement de {_eur(penalty.recovery_fee)} "
            "(art. D441-5)."
        )
    due_block = ""
    if invoice.due_on and not reminder:
        due_block = (
            '<p style="margin:0 0 16px;">Règlement attendu avant le '
            f"<strong>{invoice.due_on.strftime('%d/%m/%Y')}</strong>.</p>"
        )
    payment_block = ""
    lines = snapshot["payment_lines"] if invoice.status == "issued" and not is_credit else []
    if lines:
        items = "".join(f'<li style="margin:0 0 4px;">{html_lib.escape(line)}</li>' for line in lines)
        payment_block = (
            '<p style="margin:0 0 6px;font-weight:bold;">Comment régler</p>'
            f'<ul style="margin:0 0 16px;padding-left:18px;color:#334155;font-size:14px;">{items}</ul>'
        )
    url = snapshot["payment_link"] if invoice.status == "issued" and not is_credit else None
    if url:
        payment_block += (
            f'<p style="margin:0 0 16px;"><a href="{html_lib.escape(url, quote=True)}" '
            'style="display:inline-block;background:#ea580c;color:#ffffff;padding:10px 18px;'
            'border-radius:8px;text-decoration:none;font-weight:bold;">Payer en ligne</a></p>'
        )
    notes_block = ""
    if invoice.notes:
        notes_block = (
            '<p style="margin:16px 0 0;padding:12px;background:#f8fafc;border-radius:8px;'
            f'color:#475569;font-size:13px;">{html_lib.escape(invoice.notes)}</p>'
        )
    html = render_template(
        "invoice_to_client.html",
        company_name=html_lib.escape(company_name),
        client_name=html_lib.escape(invoice.customer_name or "client"),
        intro=intro,
        due_block=due_block,
        payment_block=payment_block,
        notes_block=notes_block,
    )
    title = "Votre avoir" if is_credit else ("Votre facture d'acompte" if is_deposit else "Votre facture")
    if reminder:
        title = "Rappel : " + title[0].lower() + title[1:]
    send_email(
        to=to,
        subject=f"{title} {invoice.reference} — {company_name}",
        html=html,
        attachments=[(f"{'avoir' if is_credit else 'facture'}-{invoice.reference}.pdf", pdf, "application/pdf")],
        reply_to=reply_to,
    )
