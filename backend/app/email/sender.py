"""Envoi d'e-mails : SMTP en prod, console en dev."""

import html as html_lib
import logging
import re
import smtplib
import ssl
from email.mime.application import MIMEApplication
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from email.utils import formataddr, formatdate, make_msgid, parseaddr
from pathlib import Path

from app.config import settings

# Une pièce jointe : (nom de fichier, contenu, type MIME complet).
Attachment = tuple[str, bytes, str]

logger = logging.getLogger("devis_ai.email")
# Handler dédié pour rester visible sous uvicorn
if not logger.handlers:
    _handler = logging.StreamHandler()
    _handler.setFormatter(logging.Formatter("%(levelname)s %(name)s | %(message)s"))
    logger.addHandler(_handler)
    logger.setLevel(logging.INFO)
    logger.propagate = False

_TEMPLATES_DIR = Path(__file__).parent / "templates"


class EmailNotConfigured(RuntimeError):
    """Mode SMTP demandé mais serveur non configuré."""


def render_template(name: str, **context: str) -> str:
    html = (_TEMPLATES_DIR / name).read_text(encoding="utf-8")
    return html.format(**context)


# Supprime les retours à la ligne (injection d'en-têtes).
def _header_value(value: str) -> str:
    return " ".join(str(value).splitlines())


# Version texte du message : les filtres anti-spam pénalisent le HTML seul.
def _html_to_text(html: str) -> str:
    text = re.sub(r"(?is)<(script|style)\b.*?</\1>", "", html)
    text = re.sub(r"(?i)<br\s*/?>|</(p|div|tr|li|h[1-6])>", "\n", text)
    text = html_lib.unescape(re.sub(r"<[^>]+>", "", text))
    lines = (" ".join(line.split()) for line in text.splitlines())
    return "\n".join(line for line in lines if line)


def send_email(
    *,
    to: str,
    subject: str,
    html: str,
    attachments: list[Attachment] | None = None,
    reply_to: str | None = None,
    in_reply_to: str | None = None,
    from_name: str | None = None,
) -> None:
    to = _header_value(to)
    subject = _header_value(subject)
    reply_to = _header_value(reply_to).strip() if reply_to else None
    if reply_to and "@" not in parseaddr(reply_to)[1]:
        reply_to = None
    if settings.email_mode == "console":
        logger.info("Envoi simulé (console)")
        return

    if not settings.smtp_host:
        raise EmailNotConfigured("SMTP_HOST manquant (email_mode=smtp)")

    message = MIMEMultipart("mixed")
    from_header = settings.email_from
    if from_name:
        # Nom affiché « Entreprise via Quottra », adresse inchangée (SPF/DKIM).
        from_header = formataddr((_header_value(from_name).strip()[:120], parseaddr(settings.email_from)[1]))
    message["From"] = from_header
    message["To"] = to
    message["Subject"] = subject
    message["Date"] = formatdate(usegmt=True)
    sender_domain = parseaddr(settings.email_from)[1].rpartition("@")[2] or None
    message["Message-ID"] = make_msgid(domain=sender_domain)
    if in_reply_to:
        message["In-Reply-To"] = _header_value(in_reply_to)
        message["References"] = _header_value(in_reply_to)
    if reply_to:
        message["Reply-To"] = reply_to
    body = MIMEMultipart("alternative")
    body.attach(MIMEText(_html_to_text(html), "plain", "utf-8"))
    body.attach(MIMEText(html, "html", "utf-8"))
    message.attach(body)
    # Seul le PDF passe ici
    for name, content, mimetype in attachments or []:
        subtype = mimetype.partition("/")[2] or "octet-stream"
        part = MIMEApplication(content, _subtype=subtype)
        part.add_header("Content-Disposition", "attachment", filename=_header_value(name))
        message.attach(part)

    # Timeout court : envoi synchrone dans la requête
    with smtplib.SMTP(
        settings.smtp_host, settings.smtp_port, timeout=settings.smtp_timeout_seconds
    ) as server:
        # Certificat du serveur SMTP vérifié (sans contexte, Python ne le vérifie pas).
        server.starttls(context=ssl.create_default_context())
        if settings.smtp_user:
            server.login(settings.smtp_user, settings.smtp_password)
        server.sendmail(settings.email_from, [to], message.as_string())
