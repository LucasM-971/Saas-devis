"""E-mails transactionnels du compte : bienvenue, sécurité, A2F, journal d'activité.

Chaque fonction construit le message à partir du gabarit commun `notification.html`.
Les valeurs venant des utilisateurs sont échappées (noms, cibles du journal…).
"""

import html
import logging
import smtplib
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime

from app.config import settings
from app.email.sender import EmailNotConfigured, render_template, send_email

logger = logging.getLogger("devis_ai.email")

# Envois hors requête (alerte de connexion, journal) : la réponse HTTP n'attend pas le SMTP.
_executor = ThreadPoolExecutor(max_workers=2, thread_name_prefix="email")

_P = '<p style="margin:0 0 16px;">{}</p>'
_MUTED = "color:#64748b;font-size:13px;"


def _button(url: str, label: str) -> str:
    return (
        '<p style="margin:0 0 8px;"><a href="{}" style="display:inline-block;background:#ea580c;'
        'color:#ffffff;text-decoration:none;padding:10px 20px;border-radius:8px;font-weight:bold;">'
        "{}</a></p>"
    ).format(html.escape(url, quote=True), html.escape(label))


def _render(title: str, paragraphs: list[str], *, cta: str = "", footer: str = "") -> str:
    return render_template(
        "notification.html",
        title=html.escape(title),
        body="".join(paragraphs),
        cta=cta,
        footer=footer or "Cet e-mail vous est envoyé automatiquement par Quottra.",
    )


def _greeting(first_name: str | None) -> str:
    return _P.format(f"Bonjour {html.escape(first_name)}," if first_name else "Bonjour,")


def _fmt_date(when: datetime) -> str:
    return when.strftime("%d/%m/%Y à %H:%M") + " (UTC)"


# Envoi qui ne fait jamais échouer l'appelant : l'erreur est journalisée.
def safe_send(*, to: str, subject: str, html: str) -> bool:
    try:
        send_email(to=to, subject=subject, html=html)
        return True
    except (EmailNotConfigured, smtplib.SMTPException, OSError):
        logger.warning("notification: échec SMTP")
        return False


def send_in_background(*, to: str, subject: str, html: str) -> None:
    _executor.submit(safe_send, to=to, subject=subject, html=html)


# --- Compte -----------------------------------------------------------------

def welcome_email(*, first_name: str | None, company_name: str, verify_url: str) -> tuple[str, str]:
    body = _render(
        "Bienvenue sur Quottra",
        [
            _greeting(first_name),
            _P.format(
                f"Votre compte et l'espace <strong>{html.escape(company_name)}</strong> sont prêts. "
                "Vous profitez de 14 jours d'essai gratuit pour configurer vos tarifs, "
                "installer le widget et envoyer vos premiers devis."
            ),
            _P.format("Pour commencer, confirmez votre adresse e-mail :"),
        ],
        cta=_button(verify_url, "Confirmer mon adresse"),
        footer="Si vous n'êtes pas à l'origine de cette inscription, ignorez cet e-mail.",
    )
    return "Bienvenue sur Quottra — confirmez votre adresse", body


def account_exists_email(*, first_name: str | None, reset_url: str) -> tuple[str, str]:
    body = _render(
        "Vous avez déjà un compte",
        [
            _greeting(first_name),
            _P.format(
                "Une inscription vient d'être demandée avec cette adresse, qui a déjà un compte "
                "Quottra. Connectez-vous, ou réinitialisez votre mot de passe si vous l'avez oublié."
            ),
        ],
        cta=_button(reset_url, "Réinitialiser mon mot de passe"),
        footer="Si vous n'êtes pas à l'origine de cette demande, ignorez cet e-mail.",
    )
    return "Vous avez déjà un compte Quottra", body


def password_changed_email(*, first_name: str | None, when: datetime) -> tuple[str, str]:
    body = _render(
        "Votre mot de passe a été modifié",
        [
            _greeting(first_name),
            _P.format(
                f"Le mot de passe de votre compte Quottra a été changé le {_fmt_date(when)}. "
                "Toutes vos sessions ouvertes ont été déconnectées."
            ),
            _P.format(
                "Si vous n'êtes pas à l'origine de ce changement, réinitialisez immédiatement "
                "votre mot de passe :"
            ),
        ],
        cta=_button(f"{settings.frontend_url}/forgot-password", "Sécuriser mon compte"),
    )
    return "Mot de passe modifié — Quottra", body


def account_deleted_email(*, first_name: str | None, when: datetime) -> tuple[str, str]:
    body = _render(
        "Votre compte a été supprimé",
        [
            _greeting(first_name),
            _P.format(
                f"Votre compte Quottra a été supprimé le {_fmt_date(when)}, "
                "ainsi que les données personnelles qui y étaient associées."
            ),
            _P.format(
                "Si vous n'êtes pas à l'origine de cette suppression, répondez à cet e-mail "
                "pour nous prévenir."
            ),
        ],
    )
    return "Compte supprimé — Quottra", body


def login_alert_email(
    *, first_name: str | None, when: datetime, ip: str, user_agent: str
) -> tuple[str, str]:
    details = (
        f'<ul style="margin:0 0 16px;padding-left:18px;">'
        f"<li>Date : {_fmt_date(when)}</li>"
        f"<li>Adresse IP : {html.escape(ip)}</li>"
        f"<li>Appareil : {html.escape(user_agent[:200] or 'inconnu')}</li></ul>"
    )
    body = _render(
        "Nouvelle connexion à votre compte",
        [
            _greeting(first_name),
            _P.format("Une connexion à votre compte Quottra vient d'avoir lieu :"),
            details,
            _P.format(
                "C'était vous ? Rien à faire. Sinon, changez votre mot de passe puis utilisez "
                "« Déconnecter partout » dans Réglages › Données."
            ),
        ],
        cta=_button(f"{settings.frontend_url}/forgot-password", "Ce n'était pas moi"),
        footer="Vous pouvez désactiver ces alertes dans Réglages › Notifications.",
    )
    return "Nouvelle connexion à votre compte — Quottra", body


# --- Double authentification -------------------------------------------------

def two_factor_code_email(*, first_name: str | None, code: str, purpose: str) -> tuple[str, str]:
    intro = {
        "login": "Voici votre code de connexion :",
        "change_email": "Voici le code pour confirmer votre nouvelle adresse e-mail :",
    }.get(purpose, "Voici le code pour activer la double authentification :")
    code_html = (
        '<p style="margin:0 0 16px;font-size:28px;font-weight:bold;letter-spacing:6px;'
        f'font-family:Menlo,Consolas,monospace;">{html.escape(code)}</p>'
    )
    body = _render(
        "Votre code de vérification",
        [_greeting(first_name), _P.format(intro), code_html,
         _P.format("Ce code est valable 10 minutes. Ne le communiquez à personne.")],
        footer="Si vous n'avez rien demandé, quelqu'un connaît peut-être votre mot de passe : "
        "changez-le.",
    )
    return "Votre code Quottra", body


def two_factor_status_email(*, first_name: str | None, enabled: bool) -> tuple[str, str]:
    state = "activée" if enabled else "désactivée"
    body = _render(
        f"Double authentification {state}",
        [
            _greeting(first_name),
            _P.format(
                f"La double authentification par e-mail est désormais <strong>{state}</strong> "
                "sur votre compte Quottra."
                + (" Un code vous sera demandé à chaque connexion." if enabled else "")
            ),
            _P.format(
                f'<span style="{_MUTED}">Si vous n\'êtes pas à l\'origine de ce changement, '
                "changez votre mot de passe immédiatement.</span>"
            ),
        ],
    )
    return f"Double authentification {state} — Quottra", body


def email_changed_email(*, first_name: str | None, new_email: str) -> tuple[str, str]:
    body = _render(
        "Adresse e-mail modifiée",
        [
            _greeting(first_name),
            _P.format(
                "L'adresse e-mail de connexion de votre compte Quottra a été remplacée par "
                f"<strong>{html.escape(new_email)}</strong>. Cette adresse ne recevra plus nos e-mails."
            ),
            _P.format(
                f'<span style="{_MUTED}">Si vous n\'êtes pas à l\'origine de ce changement, '
                "contactez-nous immédiatement.</span>"
            ),
        ],
    )
    return "Adresse e-mail modifiée — Quottra", body


# --- Journal d'activité -----------------------------------------------------

def activity_email(
    *, company_name: str, actor: str, action: str, target: str
) -> tuple[str, str]:
    body = _render(
        f"Activité sur {company_name}",
        [
            _P.format(
                f"<strong>{html.escape(actor)}</strong> {html.escape(action)} "
                f"<strong>{html.escape(target)}</strong>."
            ),
        ],
        cta=_button(f"{settings.frontend_url}/dashboard/audit", "Voir le journal d'activité"),
        footer="Vous recevez cet e-mail car les notifications du journal d'activité sont "
        "activées dans Réglages › Notifications.",
    )
    return "Activité de votre équipe — Quottra", body


# --- Support -----------------------------------------------------------------

_CONTACT_TOPICS = {
    "question": "Question",
    "bug": "Problème technique",
    "facturation": "Facturation",
    "suggestion": "Suggestion",
    "autre": "Autre",
}


def contact_email(
    *, user_id: int, user_email: str, first_name: str | None, topic: str, subject: str, message: str
) -> tuple[str, str]:
    label = _CONTACT_TOPICS.get(topic, "Autre")
    sender = f"{first_name} <{user_email}>" if first_name else user_email
    body_html = "<br>".join(html.escape(line) for line in message.splitlines())
    body = _render(
        f"[{label}] {subject}",
        [
            _P.format(f"<strong>De :</strong> {html.escape(sender)} (utilisateur n° {user_id})"),
            _P.format(f"<strong>Sujet :</strong> {html.escape(label)}"),
            _P.format(body_html),
        ],
        footer="Message envoyé depuis le formulaire de contact du dashboard. Répondez directement à cet e-mail.",
    )
    return "Demande de contact — Quottra", body
