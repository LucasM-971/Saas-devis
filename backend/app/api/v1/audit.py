import csv
import io
from datetime import UTC, date

from fastapi import APIRouter, Query
from fastapi.responses import Response
from sqlalchemy import select

from fastapi import Depends
from app.api.deps import require_recent_auth, ActiveMembership, DbSession
from app.models import AuditLog
from app.schemas.audit import AuditOut
from app.services.export_cells import safe_cell as _safe_cell
from app.services.permissions import require_admin

router = APIRouter(prefix="/api/v1/audit", tags=["audit"])

# Le journal grossit indéfiniment : la lecture est paginée.
DEFAULT_LIMIT = 100
MAX_LIMIT = 200
# L'export lit tout le journal d'un coup : plafond de sécurité.
EXPORT_MAX_ROWS = 50_000

EXPORT_TYPES = {"quote", "ai", "pricing", "lead", "member"}
TYPE_LABELS = {
    "quote": "Devis",
    "ai": "IA",
    "pricing": "Tarifs",
    "lead": "Prospects",
    "member": "Équipe",
}


def _display(log: AuditLog) -> dict[str, str]:
    meta = log.meta or {}
    return {
        "type": meta.get("type", "quote"),
        "actor": meta.get("actor", "Système"),
        "action": meta.get("action", log.action),
        "target": meta.get("target", ""),
    }


def _company_logs(membership: ActiveMembership):
    return (
        select(AuditLog)
        .where(AuditLog.company_id == membership.company_id)
        .order_by(AuditLog.created_at.desc(), AuditLog.id.desc())
    )


# Les libellés d'affichage (type/actor/action/target) sont stockés dans meta.
@router.get("", response_model=list[AuditOut])
def list_audit(
    db: DbSession,
    membership: ActiveMembership,
    limit: int = Query(default=DEFAULT_LIMIT, ge=1, le=MAX_LIMIT),
    offset: int = Query(default=0, ge=0),
) -> list[AuditOut]:
    require_admin(membership)
    logs = db.scalars(_company_logs(membership).limit(limit).offset(offset)).all()
    return [
        AuditOut(id=str(log.id), createdAt=log.created_at.replace(tzinfo=UTC).isoformat(), **_display(log))
        for log in logs
    ]


# Export CSV (séparateur « ; » et BOM UTF-8 : s'ouvre tel quel dans Excel en français).
# Mêmes filtres que la page : type d'événement et recherche plein texte.
@router.get("/export", dependencies=[Depends(require_recent_auth)])
def export_audit(
    db: DbSession,
    membership: ActiveMembership,
    type: str | None = Query(default=None),
    q: str | None = Query(default=None, max_length=200),
) -> Response:
    require_admin(membership)
    type_filter = type if type in EXPORT_TYPES else None
    needle = (q or "").strip().lower()

    buffer = io.StringIO()
    writer = csv.writer(buffer, delimiter=";", lineterminator="\r\n")
    writer.writerow(["Date et heure (UTC)", "Catégorie", "Auteur", "Action", "Cible"])
    for log in db.scalars(_company_logs(membership).limit(EXPORT_MAX_ROWS)):
        row = _display(log)
        if type_filter and row["type"] != type_filter:
            continue
        if needle and not any(needle in row[k].lower() for k in ("actor", "action", "target")):
            continue
        writer.writerow(
            [
                log.created_at.strftime("%Y-%m-%d %H:%M:%S"),
                TYPE_LABELS.get(row["type"], row["type"]),
                _safe_cell(row["actor"]),
                _safe_cell(row["action"]),
                _safe_cell(row["target"]),
            ]
        )

    filename = f"journal-activite-{date.today().isoformat()}.csv"
    return Response(
        content="﻿" + buffer.getvalue(),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
