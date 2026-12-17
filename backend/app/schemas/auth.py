from pydantic import BaseModel, EmailStr, Field, field_validator

from app.core.content_guard import check_company_name

from app.core.password_policy import NewPassword
from app.schemas.company import CompanyDetailOut


# Longueurs alignées sur les colonnes
class RegisterIn(BaseModel):
    email: EmailStr = Field(max_length=255)
    password: NewPassword
    company_name: str = Field(min_length=1, max_length=150)
    first_name: str | None = Field(default=None, max_length=100)
    last_name: str | None = Field(default=None, max_length=100)
    # Case « J'accepte les CGU/CGV » : doit valoir True, tracée avec sa version.
    accept_terms: bool = False

    _company_name = field_validator("company_name")(check_company_name)


class LoginIn(BaseModel):
    email: EmailStr
    password: str


class TokenOut(BaseModel):
    # Absent quand la double authentification demande encore un code.
    access_token: str | None = None
    token_type: str = "bearer"
    two_factor_required: bool = False
    challenge_token: str | None = None


class MembershipOut(BaseModel):
    company: CompanyDetailOut
    role: str


class UserOut(BaseModel):
    id: int
    email: str
    first_name: str | None = None
    last_name: str | None = None
    email_verified: bool = False
    two_factor_enabled: bool = False
    is_superadmin: bool = False
    notification_prefs: dict[str, bool] = {}
    memberships: list[MembershipOut] = []


class ProfileUpdateIn(BaseModel):
    first_name: str | None = Field(default=None, max_length=100)
    last_name: str | None = Field(default=None, max_length=100)
    notification_prefs: dict[str, bool] | None = None
