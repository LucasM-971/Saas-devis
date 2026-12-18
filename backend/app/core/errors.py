"""Erreurs exposées au client sous forme de code numérique uniquement.

Le client ne reçoit jamais de message lisible : `{"code": 30101}`. La cause
réelle (message, chemin, exception) est journalisée côté serveur avec ce même
code, pour que l'équipe puisse retrouver l'erreur à partir de ce que voit
l'utilisateur.

Plages de codes :
  10xxx  authentification / session
  11xxx  droits et rôles
  12xxx  abonnement et quotas
  20xxx  entreprises, métiers, zones
  21xxx  membres et invitations
  30xxx  devis
  31xxx  prospects et conversations
  40xxx  chat / IA
  50xxx  services serveur (PDF, e-mail)
  90xxx  génériques (selon le statut HTTP)
"""

from __future__ import annotations

import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

logger = logging.getLogger("app.errors")

# Préfixe du message interne → code. Les préfixes couvrent les messages
# construits dynamiquement (f-strings). Chaque code est unique.
CATALOG: list[tuple[str, int]] = [
    # 10xxx authentification
    ("Authentification requise", 10001),
    ("Token invalide ou expiré", 10002),
    ("Utilisateur introuvable", 10003),
    ("Identifiants invalides", 10004),
    ("Cet email est déjà utilisé", 10005),
    ("Lien invalide ou expiré", 10006),
    ("Compte introuvable", 10007),
    ("Mot de passe incorrect pour ce compte existant", 10008),
    ("Vous devez accepter les conditions générales", 10009),
    ("Compte temporairement bloqué", 10010),
    ("Vous êtes seul propriétaire", 10011),
    ("Confirmation invalide", 10012),
    ("Mot de passe trop court", 10013),
    ("Vérifiez votre adresse e-mail", 10014),
    ("Code expiré", 10015),
    ("Code incorrect", 10016),
    ("Mot de passe incorrect", 10017),
    ("Envoi du code impossible", 10018),
    ("L’activation est indisponible", 10019),
    ("Confirmez votre mot de passe", 10020),
    ("Quota assistant atteint", 31429),
    ("Limite IA mensuelle atteinte", 12429),
    ("Trop de requêtes", 10429),
    # 11xxx droits
    ("Aucune entreprise active", 11001),
    ("Action réservée aux administrateurs", 11002),
    ("Votre rôle (lecteur)", 11003),
    ("Seul un propriétaire ou un admin peut modifier la configuration", 11004),
    ("Seul le propriétaire peut changer d'abonnement", 11005),
    ("Seul un propriétaire peut modifier un propriétaire", 11006),
    ("Seul un propriétaire peut retirer un propriétaire", 11007),
    ("Compte de démonstration en lecture seule", 11008),
    ("Opération réservée au propriétaire", 11009),
    # 12xxx abonnement
    ("Quota atteint", 12001),
    ("Fonctionnalité non incluse : passez à l'offre Essentiel pour personnaliser", 12002),
    ("Fonctionnalité non incluse : passez à l'offre Pro pour gérer plusieurs", 12003),
    ("Plan inconnu", 12004),
    ("Limite quotidienne d'envois atteinte", 12005),
    ("Abonnement requis", 12006),
    ("Assistant indisponible", 12007),
    ("Limite d'utilisateurs atteinte", 12008),
    ("Limite de zones atteinte", 12009),
    # 20xxx entreprises
    ("Entreprise introuvable", 20001),
    ("Métier inconnu", 20002),
    ("Code postal invalide", 20003),
    # 21xxx membres / invitations
    ("Membre introuvable", 21001),
    ("Invitation introuvable", 21002),
    ("L'entreprise doit conserver au moins un propriétaire", 21003),
    ("Rôle non attribuable", 21004),
    ("Cette personne fait déjà partie de l'équipe", 21005),
    ("Une invitation est déjà en attente", 21006),
    ("Cette invitation n'est plus en attente", 21007),
    ("Invitation invalide, expirée ou déjà utilisée", 21008),
    # 30xxx devis
    ("Devis introuvable", 30001),
    ("Fichier vide", 30002),
    ("Fichier trop volumineux", 30003),
    ("Ce devis a été envoyé ou clôturé", 30004),
    ("Renseignez l'e-mail du client", 30005),
    ("Le devis doit être validé", 30006),
    ("Seul un brouillon peut être supprimé", 30007),
    ("Mentions obligatoires manquantes", 30008),
    ("Code de devis incorrect ou expiré", 30009),
    ("Renseignez votre", 30010),
    ("Cette version du devis n'est pas archivée", 30011),
    ("Validez le devis avant de partager", 30012),
    ("L’original de cette facture doit être archivé", 32001),
    ("Cette facture est déjà archivée", 32002),
    ("Fournissez le PDF original de la facture", 32003),
    ("Cet envoi est déjà pris en charge", 32004),
    ("Paiement par carte indisponible", 32005),
    ("Paiement par carte momentanément indisponible", 32006),
    ("Cette facture n'est plus à régler", 32007),
    ("Lien de paiement invalide", 32008),
    ("Période invalide", 32009),
    ("Facture récurrente introuvable", 32010),
    ("La fin précède la prochaine émission", 32011),
    ("L'envoi automatique demande l'e-mail du client", 32012),
    ("La première émission ne peut pas être passée", 32013),
    ("Cette facture récurrente est en pause", 32014),
    ("Session de chat invalide ou expirée", 40009),
    ("Limite de messages de cette conversation atteinte", 40010),
    ("Résiliez l’abonnement Stripe avant la suppression", 12010),
    ("Le changement d'offre est indisponible", 12011),
    ("Souscription Stripe en cours", 12012),
    ("Stripe Connect n'est pas activé sur la plateforme", 12013),
    ("Stripe a refusé l'inscription", 12014),
    ("Stripe indisponible", 12015),
    ("Réservé au propriétaire de l'entreprise", 12016),
    ("Aucun compte Stripe relié", 12017),
    ("Paiement en ligne non configuré", 12018),
    ("Paiement indisponible", 12019),
    # 31xxx prospects / conversations
    ("Prospect introuvable", 31001),
    ("Prospect déjà converti", 31002),
    ("Conversation introuvable", 31003),
    # 50xxx services serveur
    ("Génération du PDF indisponible", 50001),
    ("Envoi d'e-mails non configuré", 50002),
    ("L'envoi de l'e-mail a échoué", 50003),
]

# Repli par statut quand le message n'est pas catalogué (ex. str(exc)).
# 503 → 40503 : seuls les appels IA lèvent un 503 non catalogué.
STATUS_FALLBACK: dict[int, int] = {503: 40503}

VALIDATION_CODE = 90422
INTERNAL_CODE = 90500


def code_for(status_code: int, detail: object) -> int:
    if isinstance(detail, str):
        for prefix, code in CATALOG:
            if detail.startswith(prefix):
                return code
    return STATUS_FALLBACK.get(status_code, 90000 + status_code)


def _response(status_code: int, code: int, headers: dict[str, str] | None = None) -> JSONResponse:
    return JSONResponse(status_code=status_code, content={"code": code}, headers=headers)


def request_route(request: Request) -> str:
    return getattr(request.scope.get("route"), "path", "<sans-route>")


def install_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(StarletteHTTPException)
    async def _http_error(request: Request, exc: StarletteHTTPException) -> JSONResponse:
        code = code_for(exc.status_code, exc.detail)
        logger.warning(
            "error code=%s status=%s %s %s",
            code, exc.status_code, request.method, request_route(request),
        )
        response = _response(exc.status_code, code, getattr(exc, "headers", None))
        # Mentions manquantes : la liste (libellés fixes, sans donnée saisie) est renvoyée
        # pour que l'utilisateur sache quoi compléter.
        if code == 30008 and isinstance(exc.detail, str) and " : " in exc.detail:
            missing = [m.strip() for m in exc.detail.split(" : ", 1)[1].rstrip(".").split(",")]
            response = JSONResponse(
                status_code=exc.status_code,
                content={"code": code, "missing": [m for m in missing if m]},
                headers=getattr(exc, "headers", None),
            )
        return response

    @app.exception_handler(RequestValidationError)
    async def _validation_error(request: Request, exc: RequestValidationError) -> JSONResponse:
        logger.info(
            "error code=%s status=422 %s %s",
            VALIDATION_CODE, request.method, request_route(request),
        )
        return _response(422, VALIDATION_CODE)

    @app.exception_handler(Exception)
    async def _internal_error(request: Request, exc: Exception) -> JSONResponse:
        logger.error(
            "error code=%s status=500 %s %s type=%s",
            INTERNAL_CODE, request.method, request_route(request), type(exc).__name__,
        )
        return _response(500, INTERNAL_CODE)
