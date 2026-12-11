"""E-mail d'envoi de la facture : message court + PDF joint."""

import html as html_lib

from app.email.sender import render_template, send_email
from app.models import Company, Invoice
from app.services.quote_mailer import _eur


def send_invoice_email(
    invoice: Invoice,
    company: Company,
    pdf: bytes,
    *,
    to: str,
    reply_to: str | None = None,
) -> None:
    is_deposit = invoice.kind == "deposit"
    due_block = ""
    if invoice.due_on:
        due_block = (
            '<p style="margin:0 0 16px;">Règlement attendu avant le '
            f"<strong>{invoice.due_on.strftime('%d/%m/%Y')}</strong>.</p>"
        )
    notes_block = ""
    if invoice.notes:
        notes_block = (
            '<p style="margin:16px 0 0;padding:12px;background:#f8fafc;border-radius:8px;'
            f'color:#475569;font-size:13px;">{html_lib.escape(invoice.notes)}</p>'
        )
    html = render_template(
        "invoice_to_client.html",
        company_name=html_lib.escape(company.name),
        client_name=html_lib.escape(invoice.customer_name or "client"),
        kind_label="facture d'acompte" if is_deposit else "facture",
        reference=html_lib.escape(invoice.reference),
        amount=_eur(invoice.amount),
        due_block=due_block,
        notes_block=notes_block,
    )
    title = "Votre facture d'acompte" if is_deposit else "Votre facture"
    send_email(
        to=to,
        subject=f"{title} {invoice.reference} — {company.name}",
        html=html,
        attachments=[(f"facture-{invoice.reference}.pdf", pdf, "application/pdf")],
        reply_to=reply_to,
    )
