import json
from typing import Any, Literal, Optional

from app.core.template_image import template_image
from pydantic import BaseModel, Field, model_validator

# Logo ≈ 1,5 Mo et fond A4 ≈ 4 Mo une fois encodés en base64 ; total borné.
MAX_TEMPLATE_CHARS = 10_000_000


class QuoteTemplateOut(BaseModel):
    accentColor: str
    logoDataUrl: Optional[str] = None
    logoPosition: str
    showReference: bool
    showDate: bool
    showClientEmail: bool
    showCompanyDetails: bool = True
    showLegal: bool = True
    footerText: str
    conditionsTitle: str = "Conditions"
    conditionsText: str = ""
    # Design importé (papier à en-tête / modèle) posé en fond de page.
    backgroundImageUrl: Optional[str] = None
    canvasLayout: Optional[list[Any]] = None


class QuoteTemplateIn(BaseModel):
    accentColor: str = Field(default="#4f46e5", pattern=r"^#(?:[0-9a-fA-F]{3}){1,2}$")
    logoDataUrl: Optional[str] = Field(default=None, max_length=2_000_000)
    logoPosition: Literal["left", "center", "right"] = "left"
    showReference: bool = True
    showDate: bool = True
    showClientEmail: bool = True
    showCompanyDetails: bool = True
    showLegal: bool = True
    footerText: str = Field(
        default="Devis valable 30 jours à compter de sa date d'émission.", max_length=500
    )
    conditionsTitle: str = Field(default="Conditions", max_length=60)
    conditionsText: str = Field(default="", max_length=2000)
    backgroundImageUrl: Optional[str] = Field(default=None, max_length=6_000_000)
    canvasLayout: Optional[list[Any]] = Field(default=None, max_length=200)

    @model_validator(mode="after")
    def _taille_totale(self) -> "QuoteTemplateIn":
        for value in (self.logoDataUrl, self.backgroundImageUrl):
            if value is not None and template_image(value) is None:
                raise ValueError("Image invalide ou dimensions excessives")
        if len(json.dumps(self.model_dump(), ensure_ascii=False)) > MAX_TEMPLATE_CHARS:
            raise ValueError("Modèle de devis trop volumineux")
        return self
