"""E-mail d'envoi du devis : message court + PDF joint."""

import html as html_lib
from decimal import Decimal

from app.email.sender import _html_to_text, render_template, send_email
from app.models import Company, Quote


def _eur(value: Decimal | float) -> str:
    return f"{Decimal(value):.2f}".replace(".", ",") + " €"


def send_quote_email(
    quote: Quote,
    company: Company,
    pdf: bytes,
    *,
    reply_to: str | None = None,
    respond_url: str | None = None,
) -> str:
    assert quote.customer_email, "e-mail client requis"
    client_name = " ".join(
        p for p in [quote.customer_first_name, quote.customer_last_name] if p
    ) or "client"

    notes_block = ""
    if quote.notes:
        notes_block = (
            '<p style="margin:16px 0 0;padding:12px;background:#f8fafc;border-radius:8px;'
            f'color:#475569;font-size:13px;">{html_lib.escape(quote.notes)}</p>'
        )

    respond_block = ""
    if respond_url:
        safe_url = html_lib.escape(respond_url, quote=True)
        respond_block = (
            '<p style="margin:24px 0 0;">'
            f'<a href="{safe_url}" style="display:inline-block;background:#16a34a;color:#ffffff;'
            'text-decoration:none;padding:12px 22px;border-radius:8px;font-weight:bold;'
            'margin:0 8px 8px 0;">Accepter le devis</a>'
            f'<a href="{safe_url}" style="display:inline-block;background:#ffffff;color:#0f172a;'
            'text-decoration:none;padding:11px 21px;border-radius:8px;font-weight:bold;'
            'border:1px solid #cbd5e1;margin:0 0 8px;">Refuser</a></p>'
        )

    html = render_template(
        "quote_to_client.html",
        company_name=html_lib.escape(company.name),
        client_name=html_lib.escape(client_name),
        reference=quote.reference,
        total=_eur(quote.total) + (" pour la formule Standard (trois formules au choix)" if quote.offers else ""),
        notes_block=notes_block,
        respond_block=respond_block,
    )
    send_email(
        to=quote.customer_email,
        subject=f"Votre devis {quote.reference} — {company.name}",
        html=html,
        attachments=[(f"devis-{quote.reference}.pdf", pdf, "application/pdf")],
        reply_to=reply_to,
        from_name=f"{company.name} via Quottra",
    )
    # La version texte ne contient pas les URL privées des boutons.
    return _html_to_text(html)
