from collections.abc import Iterator

from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.config import settings

engine = create_engine(settings.database_url, pool_pre_ping=True, hide_parameters=True)
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)
# Les quotas valident leurs réservations indépendamment des transactions métier.
LimitSession = sessionmaker(bind=create_engine(settings.database_url, pool_pre_ping=True, hide_parameters=True))


class Base(DeclarativeBase):
    pass


# Dépendance FastAPI : fournit une session DB par requête.
def get_db() -> Iterator[Session]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
