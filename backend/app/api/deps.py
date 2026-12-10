from typing import Annotated

from fastapi import Depends, Header, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import settings
from app.core.security import decode_token, token_version
from app.database import get_db
from app.models import Company, Membership, User
from app.services.access import has_access

bearer_scheme = HTTPBearer(auto_error=False)

DbSession = Annotated[Session, Depends(get_db)]

SAFE_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})

# Écritures permises sans abonnement : souscrire, et supprimer ses données ou ses accès.
_WRITES_WITHOUT_ACCESS: tuple[tuple[str, str], ...] = (
    ("*", "/api/v1/billing/"),
    ("DELETE", "/api/v1/companies/current"),
    ("DELETE", "/api/v1/members/"),
)


def _allowed_without_access(request: Request) -> bool:
    path = request.url.path
    return any(
        method in ("*", request.method) and path.startswith(prefix)
        for method, prefix in _WRITES_WITHOUT_ACCESS
    )


# Compte démo public : ses identifiants sont publiés, il ne doit rien pouvoir modifier.
def is_demo_account(user: User) -> bool:
    demo_email = settings.demo_account_email.strip().lower()
    return bool(demo_email) and (user.email or "").strip().lower() == demo_email


# Récupère l'utilisateur authentifié à partir du token Bearer.
def get_current_user(
    request: Request,
    db: DbSession,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer_scheme)],
) -> User:
    if credentials is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Authentification requise")
    user_id = decode_token(credentials.credentials)
    if user_id is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Token invalide ou expiré")
    try:
        user_pk = int(user_id)
    except (TypeError, ValueError):
        # `sub` non numérique : token forgé ou d'un autre système → 401, pas 500.
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Token invalide ou expiré") from None
    user = db.get(User, user_pk)
    if user is None or not user.is_active:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Utilisateur introuvable")
    if token_version(credentials.credentials) != (user.token_version or 0):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Token invalide ou expiré")
    # Lecture seule quel que soit le rôle : ni création d'entreprise, ni suppression
    # du compte, ni déconnexion globale, ni envoi d'e-mail, ni appel à l'IA.
    if request.method not in SAFE_METHODS and is_demo_account(user):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Compte de démonstration en lecture seule")
    return user


CurrentUser = Annotated[User, Depends(get_current_user)]


# Entreprise active : en-tête X-Company-Id, sinon la première de l'utilisateur.
# Essai terminé sans abonnement : lecture seule, sauf les écritures listées plus haut.
def get_active_membership(
    request: Request,
    db: DbSession,
    current_user: CurrentUser,
    x_company_id: Annotated[int | None, Header()] = None,
) -> Membership:
    stmt = select(Membership).where(Membership.user_id == current_user.id)
    if x_company_id is not None:
        stmt = stmt.where(Membership.company_id == x_company_id)
    membership = db.scalars(stmt.order_by(Membership.id)).first()
    if membership is None:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Aucune entreprise active")
    if request.method not in SAFE_METHODS and not _allowed_without_access(request):
        company = db.get(Company, membership.company_id)
        if company is not None and not has_access(db, company):
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Abonnement requis")
    return membership


ActiveMembership = Annotated[Membership, Depends(get_active_membership)]


# Réservé aux owners et admins de l'entreprise active.
def require_manager(membership: ActiveMembership) -> Membership:
    if membership.role not in ("owner", "admin"):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN, "Action réservée aux administrateurs de l'entreprise"
        )
    return membership


ManagerMembership = Annotated[Membership, Depends(require_manager)]
