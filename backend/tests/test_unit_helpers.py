"""Tests unitaires des petits utilitaires purs (sans base de données)."""

import base64
import io
from datetime import date
from decimal import Decimal

import pytest
from PIL import Image
from pydantic import BaseModel, ValidationError

from app.config import settings
from app.core import field_crypto
from app.core.password_policy import PASSWORD_MIN_LENGTH, NewPassword, password_problem
from app.core.template_image import template_image
from app.services.eligibility import check_eligibility
from app.services.export_cells import fec_cell, safe_cell
from app.services.late_penalties import RECOVERY_FEE, late_penalty, penalty_rate
from app.services.quote_status import EN_TO_FR, FR_TO_EN, to_en, to_fr
from app.services.slugs import slugify
from app.services.widget_kb import kb_from_config


# --- Politique de mot de passe -------------------------------------------------

class _Form(BaseModel):
    password: NewPassword


def test_mot_de_passe_trop_court():
    assert password_problem("a!" * 3) == "Mot de passe trop court"


def test_mot_de_passe_sans_caractere_special():
    assert "spécial" in password_problem("a" * PASSWORD_MIN_LENGTH)


def test_espace_ne_compte_pas_comme_special():
    assert password_problem("abc def ghi jkl mno") is not None


def test_mot_de_passe_valide():
    assert password_problem("correct-horse-battery") is None


def test_validateur_pydantic():
    assert _Form(password="correct-horse-battery").password == "correct-horse-battery"
    with pytest.raises(ValidationError):
        _Form(password="court!")
    with pytest.raises(ValidationError):
        _Form(password="x!" * 70)  # > 128 caractères


# --- Statuts de devis ------------------------------------------------------------

def test_statuts_aller_retour():
    for en, fr in EN_TO_FR.items():
        assert to_fr(en) == fr
        assert to_en(fr) == en
    assert len(FR_TO_EN) == len(EN_TO_FR)


def test_statut_inconnu():
    with pytest.raises(KeyError):
        to_fr("inconnu")


# --- Éligibilité ----------------------------------------------------------------

@pytest.mark.parametrize(
    "slug, cp, attendu",
    [
        ("peinture", "75001", (True, None)),
        ("plomberie", "75001", (False, "unsupported_service")),
        (None, "75001", (False, "unsupported_service")),
        ("peinture", "13001", (False, "out_of_zone")),
        ("peinture", None, (False, "out_of_zone")),
    ],
)
def test_eligibilite(slug, cp, attendu):
    assert check_eligibility(
        service_slug=slug, postal_code=cp,
        supported_services=["peinture"], served_postal_codes=iter(["75001"]),
    ) == attendu


# --- Cellules d'export ---------------------------------------------------------

@pytest.mark.parametrize("valeur", ["=SUM(A1)", "+1", "-2", "@cmd", "  =x", "\tx", "\nx"])
def test_safe_cell_neutralise_les_formules(valeur):
    assert safe_cell(valeur) == "'" + valeur


def test_safe_cell_laisse_le_texte_normal():
    assert safe_cell("Dupont 12 €") == "Dupont 12 €"


def test_fec_cell_retire_les_separateurs():
    assert fec_cell("a\tb\rc\nd") == "a b c d"


# --- Pénalités de retard -------------------------------------------------------

def test_penalite_none_si_pas_en_retard():
    jour = date(2026, 1, 10)
    assert late_penalty(Decimal("100"), None, jour) is None
    assert late_penalty(Decimal("0"), date(2026, 1, 1), jour) is None
    assert late_penalty(Decimal("100"), jour, jour) is None


def test_penalite_calcul(monkeypatch):
    monkeypatch.setattr(settings, "ecb_refi_rate", 2.15)
    p = late_penalty(Decimal("1000"), date(2026, 1, 1), date(2026, 1, 31))
    assert p.days == 30
    assert p.rate == Decimal("12.15")
    # 1000 × 12.15 % × 30 / 365 = 9.986… → 9.99
    assert p.interest == Decimal("9.99")
    assert p.recovery_fee == RECOVERY_FEE == Decimal("40.00")


def test_taux_penalite_suit_la_bce(monkeypatch):
    monkeypatch.setattr(settings, "ecb_refi_rate", 0)
    assert penalty_rate() == Decimal(10)


# --- Slugs --------------------------------------------------------------------

@pytest.mark.parametrize(
    "nom, slug",
    [("Peinture Dupont & Fils", "peinture-dupont-fils"), ("  --  ", "entreprise"), ("ABC", "abc")],
)
def test_slugify(nom, slug):
    assert slugify(nom) == slug


# --- Base de connaissances du widget ---------------------------------------------

def test_kb_vide():
    kb = kb_from_config(None)
    assert kb.qas == [] and kb.blocs == [] and kb.tarifs_m2 == []
    assert kb.prix_m2 is None


def test_kb_prix_vide_devient_none():
    assert kb_from_config({"prix_m2": ""}).prix_m2 is None
    assert kb_from_config({"prix_m2": "25"}).prix_m2 == "25"


# --- Images de modèle ----------------------------------------------------------

def _data_url(fmt="PNG", size=(4, 4), prefix="png"):
    buf = io.BytesIO()
    Image.new("RGB", size, "white").save(buf, format=fmt)
    return f"data:image/{prefix};base64," + base64.b64encode(buf.getvalue()).decode()


def test_image_valide_acceptee():
    url = _data_url()
    assert template_image(url) == url
    jpg = _data_url("JPEG", prefix="jpg")
    assert template_image(jpg) == jpg


@pytest.mark.parametrize(
    "valeur",
    [
        None,
        42,
        "pas une image",
        "data:image/svg+xml;base64,PHN2Zz4=",
        "data:image/png;base64,@@@",
        "data:image/png;base64," + base64.b64encode(b"pas un png").decode(),
    ],
)
def test_image_invalide_refusee(valeur):
    assert template_image(valeur) is None


def test_image_format_annonce_different_refuse():
    jpeg_annonce_png = _data_url("JPEG", prefix="png")
    assert template_image(jpeg_annonce_png) is None


def test_image_trop_grande_refusee():
    assert template_image(_data_url(size=(6001, 1))) is None


# --- Chiffrement des champs ------------------------------------------------------

@pytest.fixture
def fernet_neuf():
    field_crypto._fernet.cache_clear()
    yield
    field_crypto._fernet.cache_clear()


def test_chiffrement_aller_retour(fernet_neuf):
    chiffre = field_crypto.encrypt_value("FR7630006000011234567890189")
    assert chiffre.startswith(field_crypto.PREFIX)
    assert "FR76" not in chiffre
    assert field_crypto.decrypt_value(chiffre) == "FR7630006000011234567890189"


def test_chiffrement_idempotent_et_none(fernet_neuf):
    chiffre = field_crypto.encrypt_value("x")
    assert field_crypto.encrypt_value(chiffre) == chiffre
    assert field_crypto.encrypt_value(None) is None
    assert field_crypto.decrypt_value(None) is None


def test_clair_herite_relu_tel_quel(fernet_neuf):
    assert field_crypto.decrypt_value("FR76 en clair") == "FR76 en clair"


def test_cle_changee_erreur_explicite(fernet_neuf, monkeypatch):
    chiffre = field_crypto.encrypt_value("secret")
    monkeypatch.setattr(settings, "secret_key", "une-autre-cle-de-test-tout-aussi-longue-hs256")
    field_crypto._fernet.cache_clear()
    with pytest.raises(RuntimeError):
        field_crypto.decrypt_value(chiffre)


def test_rotation_de_cle_relit_l_ancien(fernet_neuf, monkeypatch):
    from cryptography.fernet import Fernet

    ancien = field_crypto.encrypt_value("secret")
    monkeypatch.setattr(settings, "field_encryption_key", Fernet.generate_key().decode())
    field_crypto._fernet.cache_clear()
    assert field_crypto.decrypt_value(ancien) == "secret"
