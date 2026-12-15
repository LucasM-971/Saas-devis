"""Contrôle du compte et de la base sur la connexion qui exécutera le DDL."""
import os
import re


def require_disposable(connection, purpose):
    name = {"test": "quottratest", "demo": "quottrademo"}[purpose]
    if os.getenv("ENVIRONMENT") != purpose or os.getenv("DISPOSABLE_DATABASE") != name:
        raise RuntimeError("Environnement éphémère non confirmé")
    database, account, roles = connection.exec_driver_sql(
        "SELECT DATABASE(), CURRENT_USER(), CURRENT_ROLE()"
    ).one()
    if database != name or account.split("@")[0] != name or roles != "NONE":
        raise RuntimeError("Base ou compte non autorisé")
    scoped = False
    for grant in connection.exec_driver_sql("SHOW GRANTS").scalars():
        if grant.startswith("GRANT USAGE ON *.* TO ") and "WITH GRANT OPTION" not in grant:
            continue
        if not re.fullmatch(rf"GRANT [A-Z, ]+ ON `{name}`\.\* TO `{name}`@`[^`]+`", grant):
            raise RuntimeError("Privilèges SQL non autorisés")
        scoped = True
    if not scoped:
        raise RuntimeError("Compte sans droits dédiés")
