"""Import d'un devis depuis un fichier (PDF, DOCX ou texte).

extract_text : texte brut (cellules DOCX jointes par « | »).
parse_draft : brouillon éditable, via l'IA si configurée sinon heuristique.
"""

from __future__ import annotations

import io
import base64
from datetime import datetime
import re
from dataclasses import dataclass, field
from threading import BoundedSemaphore

_CONTACT_LINE = re.compile(r"^(?:client\b|contact\b|adresse\b|e-?mail\b|tél(?:éphone)?\b)", re.IGNORECASE)
_IMPORT_SLOTS = BoundedSemaphore(2)

# Espaces spéciaux (insécable, fine insécable) rencontrés dans les nombres FR.
_NBSP = " "
_NNBSP = " "

# ─── Unités : jetons rencontrés dans les documents → valeur canonique du front ──
_UNIT_TOKENS: dict[str, str] = {
    "m²": "m2", "m2": "m2", "m^2": "m2", "mètre carré": "m2", "metre carre": "m2",
    "ml": "ml", "mètre linéaire": "ml", "metre lineaire": "ml",
    "m³": "m3", "m3": "m3",
    "heures": "hour", "heure": "hour", "hr": "hour", "h": "hour",
    "forfait": "flat", "forf": "flat",
    "unités": "unit", "unites": "unit", "unité": "unit", "unite": "unit",
    "pièces": "unit", "pieces": "unit", "pièce": "unit", "piece": "unit",
    "pce": "unit", "jours": "unit", "jour": "unit", "ens": "unit", "u": "unit",
}
_CANON_UNITS = {"m2", "ml", "m3", "unit", "hour", "flat"}

# Lignes de synthèse ou d'en-tête à ne jamais interpréter comme un poste.
_SKIP_LINE = re.compile(
    r"^\s*(sous[- ]?total|total|net\s+(ht|ttc)|montant\s+(ht|ttc)|net\s+à\s+payer|"
    r"tva|t\.v\.a|acompte|remise|désignation|designation|description|"
    r"prix\s+unitaire|p\.?\s?u\.?|quantit[eé]|réf[ée]rence|devis\s+n|facture\s+n)\b",
    re.IGNORECASE,
)

# Mentions d'identité de l'émetteur : jamais un poste.
_LEGAL_LINE = re.compile(
    r"\b(capital|siret|siren|rcs|code\s+ape|naf|tva\s+intracom\w*|n°\s*tva|assurance|m[ée]diateur)\b",
    re.IGNORECASE,
)
_PLACEHOLDER = re.compile(r"^[\s_./\-]*$")
# Fin de la partie utile : formulaire de rétractation (adressé à l'émetteur).
_STOP_SECTION = re.compile(r"^\s*formulaire\s+de\s+r[ée]tractation\b", re.IGNORECASE | re.MULTILINE)

_EMAIL = re.compile(r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}")
_CLIENT = re.compile(
    r"^\s*(?:client|destinataire|adress[ée]\s+à|[àa]\s+l['’]attention\s+de|"
    r"nom\s+du\s+client)(?![\wàâäéèêëôöùûüç])\s*[:\-]?\s*(.*)",
    re.IGNORECASE,
)
_VAT = re.compile(r"t\.?v\.?a\.?[^0-9%]*(\d{1,2}(?:[.,]\d+)?)\s*%", re.IGNORECASE)

# Nombre : chiffres + séparateurs , . et espaces (normaux/insécables), rien d'autre.
_NUM_RE = re.compile(rf"^-?\d[\d .,{_NBSP}{_NNBSP}]*\d$|^-?\d$")
# Nombre « inline » (au sein d'une phrase), sans séparateur de milliers ambigu.
_INLINE_NUM_RE = re.compile(r"\d+(?:[.,]\d+)?")


class UnsupportedFile(ValueError):
    """Type de fichier non pris en charge (ni PDF, ni DOCX, ni texte)."""


@dataclass
class DraftLine:
    label: str
    quantity: float = 1.0
    unit_price: float = 0.0
    unit: str = "unit"


@dataclass
class Draft:
    client_name: str = ""
    client_email: str | None = None
    vat_rate: float | None = None  # None : taux par défaut de l'entreprise
    notes: str | None = None
    client_address: str | None = None
    site_address: str | None = None
    valid_until: str | None = None
    execution_delay: str | None = None
    payment_terms: str | None = None
    discount_type: str | None = None
    discount_value: float = 0.0
    lines: list[DraftLine] = field(default_factory=list)


# ─── Extraction de texte ───────────────────────────────────────────────────────

def extract_text(filename: str, content: bytes) -> str:
    """Renvoie le texte brut du fichier. Lève `UnsupportedFile` sinon."""
    ext = (filename.rsplit(".", 1)[-1] if "." in filename else "").lower()
    if ext == "pdf" or content[:5] == b"%PDF-":
        return _extract_pdf(content)
    if ext == "docx" or content[:2] == b"PK":  # docx = archive ZIP
        return _extract_docx(content)
    if ext in {"txt", "text", "md", "csv"}:
        return _decode_text(content)
    # Dernier recours : tenter un décodage texte (peut échouer proprement).
    text = _decode_text(content)
    if text.strip():
        return text
    raise UnsupportedFile("Format non pris en charge (PDF, DOCX ou texte attendu).")


def _decode_text(content: bytes) -> str:
    for enc in ("utf-8", "latin-1"):
        try:
            return content.decode(enc)
        except UnicodeDecodeError:
            continue
    return content.decode("utf-8", errors="ignore")


MAX_EXTRACTED_CHARS = 100_000
MAX_PDF_PAGES = 60
MAX_DOCX_PARTS = 256
MAX_DOCX_INFLATED_BYTES = 24 * 1024 * 1024


def _bounded_text(parts) -> str:
    result = []
    length = 0
    for part in parts:
        length += len(part) + 1
        if length > MAX_EXTRACTED_CHARS:
            raise UnsupportedFile("Document trop complexe pour l'import.")
        result.append(part)
    return "\n".join(result)


def _extract_pdf(content: bytes) -> str:
    try:
        from pypdf import PdfReader
    except ImportError as exc:  # pragma: no cover - dépendance absente
        raise UnsupportedFile("Lecture PDF indisponible sur ce serveur.") from exc
    try:
        reader = PdfReader(io.BytesIO(content))
        if reader.is_encrypted or len(reader.pages) > MAX_PDF_PAGES:
            raise UnsupportedFile("PDF protégé ou trop volumineux (60 pages maximum).")
        return _bounded_text(page.extract_text() or "" for page in reader.pages)
    except UnsupportedFile:
        raise
    except Exception as exc:
        raise UnsupportedFile("PDF illisible ou protégé.") from exc


def _extract_docx(content: bytes) -> str:
    from zipfile import ZipFile
    try:
        from docx import Document
    except ImportError as exc:  # pragma: no cover - dépendance absente
        raise UnsupportedFile("Lecture DOCX indisponible sur ce serveur.") from exc
    try:
        with ZipFile(io.BytesIO(content)) as archive:
            parts = archive.infolist()
            if (
                len(parts) > MAX_DOCX_PARTS
                or sum(part.file_size for part in parts) > MAX_DOCX_INFLATED_BYTES
                or any(part.flag_bits & 1 for part in parts)
            ):
                raise UnsupportedFile("Archive DOCX trop volumineuse ou protégée.")
        doc = Document(io.BytesIO(content))
    except UnsupportedFile:
        raise
    except Exception as exc:
        raise UnsupportedFile("DOCX illisible.") from exc

    def text_parts():
        yield from (p.text for p in doc.paragraphs if p.text.strip())
        for table in doc.tables:
            for row in table.rows:
                cells = [cell.text.strip() for cell in row.cells]
                if any(cells):
                    yield " | ".join(cells)

    return _bounded_text(text_parts())


# ─── Analyse des nombres (formats FR et EN) ────────────────────────────────────

def _to_number(raw: str) -> float | None:
    """Convertit « 1 234,56 », « 1.234,56 », « 1,234.56 », « 25,00 € »… en float."""
    s = raw.strip().replace(_NBSP, " ").replace(_NNBSP, " ")
    s = re.sub(r"[€$£]", "", s).strip()
    if not _NUM_RE.match(s):
        return None
    s = s.replace(" ", "")
    has_comma, has_dot = "," in s, "." in s
    if has_comma and has_dot:
        # Le séparateur décimal est le dernier rencontré ; l'autre = milliers.
        if s.rfind(",") > s.rfind("."):
            s = s.replace(".", "").replace(",", ".")
        else:
            s = s.replace(",", "")
    elif has_comma:
        s = s.replace(",", "") if s.count(",") > 1 else s.replace(",", ".")
    elif has_dot and s.count(".") > 1:
        s = s.replace(".", "")  # points = séparateurs de milliers
    try:
        return float(s)
    except ValueError:
        return None


def _looks_numeric(cell: str) -> bool:
    return "%" not in cell and _to_number(cell) is not None


def _split_cells(line: str) -> list[str]:
    """Découpe une ligne en cellules : « | », tabulations ou 2+ espaces."""
    if "|" in line:
        return [c.strip() for c in line.split("|")]
    if "\t" in line:
        return [c.strip() for c in line.split("\t")]
    return [c.strip() for c in re.split(r"\s{2,}", line)]


def _detect_unit(text: str) -> tuple[str, str]:
    """Repère une unité dans `text` ; renvoie (unité canonique, texte nettoyé)."""
    for token, canon in _UNIT_TOKENS.items():
        # Jeton isolé (bordé par un non-alphanumérique), insensible à la casse.
        pat = re.compile(rf"(?<![\wàâäéèêëôöùûüç]){re.escape(token)}(?![\wàâäéèêëôöùûüç])", re.IGNORECASE)
        if pat.search(text):
            cleaned = re.sub(r"\s{2,}", " ", pat.sub(" ", text, count=1)).strip(" .:-")
            return canon, cleaned
    return "unit", text


_PHONE = re.compile(r"(?:\+33\s?|0)[1-9](?:[\s.\-]?\d{2}){4}")
_LINE_NO = re.compile(r"^\s*\d+(?:[.)]\d+)*[.)]?\s+(?=\D)")
_REF_CODE = re.compile(r"^(?:r[ée]f\.?\s*)?[A-Z]{1,5}[-_.]?\d{1,6}[A-Z]?\s+(?=[^\W\d_])")
_THOUSANDS_TAIL = re.compile(r"^\d{3}(?:[.,]\d{1,2})?$")
_CURRENCY_TOKENS = {"€", "eur", "euros", "ht", "ttc", "h.t", "t.t.c", "€ht", "€ttc", "x", "×", "*", "="}

# En-tête de tableau de postes : une colonne libellé + une colonne chiffrée.
_HEADER_LABEL = re.compile(
    r"^\s*(d[ée]signation|description|libell[ée]|prestations?|articles?|ouvrages?|d[ée]tail)\b",
    re.IGNORECASE,
)
_HEADER_COLS = re.compile(r"\b(qt[ée]s?|quantit[ée]s?|p\.?\s?u\.?|prix|montant|total)\b", re.IGNORECASE)
_TABLE_END = re.compile(r"^\s*(sous[- ]?total|total|montant\s+total|net\s+[àa]\s+payer)\b", re.IGNORECASE)


def _consistent(values: list[float]) -> tuple[float, float] | None:
    """Repère qté × P.U. = total dans une suite de nombres."""
    for i in range(len(values) - 2):
        qty, price, total = values[i], values[i + 1], values[i + 2]
        if qty > 0 and price > 0 and abs(qty * price - total) <= max(0.05, total * 0.01):
            return qty, price
    return None


def _pick(values: list[float]) -> tuple[float, float]:
    """Choisit (quantité, prix unitaire) parmi les nombres d'une ligne."""
    found = _consistent(values)
    if found:
        return found
    if len(values) == 1:
        return 1.0, values[0]
    if len(values) == 2:
        return values[0], values[1]
    # Colonnes usuelles : … | Qté | P.U. | Total.
    return values[-3], values[-2]


def _tail_tokens(line: str) -> tuple[str, list[str], list[str]]:
    """Sépare le libellé des nombres/unités en fin de ligne (texte PDF à plat)."""
    tokens = line.split()
    nums: list[str] = []
    units: list[str] = []
    i = len(tokens)
    while i > 0:
        tok = tokens[i - 1]
        bare = tok.strip("€").strip()
        if tok.endswith("%"):  # colonne TVA de la ligne (« 10 % » ou « 10% »)
            if tok == "%" and i >= 2 and _to_number(tokens[i - 2]) is not None:
                i -= 1
            i -= 1
            continue
        if bare and _to_number(bare) is not None and "%" not in tok:
            nums.insert(0, bare)
        elif tok.lower().strip(".") in _CURRENCY_TOKENS:
            pass
        elif _detect_unit(tok)[0] != "unit" or tok.lower().strip(".") in _UNIT_TOKENS:
            units.insert(0, tok)
        else:
            break
        i -= 1
    return " ".join(tokens[:i]), nums, units


def _candidates(nums: list[str]) -> list[list[float]]:
    """Interprétations possibles (« 1 440,00 » = un nombre ou deux)."""
    results: list[list[float]] = []

    def walk(idx: int, acc: list[float]) -> None:
        if len(results) > 32:
            return
        if idx == len(nums):
            results.append(acc)
            return
        cur = nums[idx]
        value = _to_number(cur)
        if value is not None:
            walk(idx + 1, acc + [value])
        if (
            idx + 1 < len(nums) and re.fullmatch(r"\d{1,3}", cur)
            and _THOUSANDS_TAIL.match(nums[idx + 1])
        ):
            merged = _to_number(cur + nums[idx + 1])
            if merged is not None:
                walk(idx + 2, acc + [merged])

    walk(0, [])
    return results


def _parse_line(line: str, *, strict: bool = False, price_first: bool = False) -> DraftLine | None:
    """Tente d'extraire un poste (libellé + quantité + prix) d'une ligne.

    strict : hors d'un tableau identifié, la ligne n'est retenue que si
    qté × P.U. = total s'y vérifie (mieux vaut rater un poste qu'en inventer).
    price_first : l'en-tête annonce le P.U. avant la quantité.
    """
    if not line.strip() or _SKIP_LINE.match(line):
        return None
    # « Champ : valeur » (adresse, conditions…) ou téléphone : jamais un poste.
    if (
        re.search(r"\s:|:\s|:$", line) or _PHONE.search(line) or _EMAIL.search(line)
        or _LEGAL_LINE.search(line)
    ):
        return None

    cells = _split_cells(line)
    numeric = [c for c in cells if _looks_numeric(c)]
    text_cells = [c for c in cells if c and not _looks_numeric(c)]

    other_cells: list[str] = []
    if len(cells) > 1 and numeric and text_cells:
        values = [_to_number(c) for c in numeric]
        label_idx = max(range(len(text_cells)), key=lambda i: len(text_cells[i]))
        label = text_cells[label_idx]
        other_cells = [c for i, c in enumerate(text_cells) if i != label_idx]
        if strict and not _consistent(values):
            return None
        quantity, unit_price = _pick(values)
    else:
        # Texte à plat (PDF) : « [n°] Libellé  qté [unité]  P.U.  [total] ».
        label, nums, units = _tail_tokens(line)
        if not nums:
            return None
        options = _candidates(nums)
        if not options:
            return None
        # Priorité : qté × P.U. = total en fin de ligne, avec le moins de nombres.
        by_len = sorted(options, key=len)
        chosen = (
            next((o for o in by_len if len(o) >= 3 and _consistent(o[-3:])), None)
            or next((o for o in by_len if _consistent(o)), None)
            or (None if strict else options[0])
        )
        if chosen is None:
            return None
        quantity, unit_price = _pick(chosen)
        other_cells = units

    if price_first:
        quantity, unit_price = unit_price, quantity
    label = _LINE_NO.sub("", label).strip(" .:-")
    label = _REF_CODE.sub("", label).strip(" .:-")  # code article « PL01 », « REF-12 »
    if (
        unit_price <= 0 or unit_price > 10_000_000 or not 0 < quantity <= 100_000
        or len(re.findall(r"[^\W\d_]", label)) < 3 or _HEADER_LABEL.search(label)
    ):
        return None
    unit = _unit_from(other_cells, label, line)
    # Ne retire l'unité du libellé que si aucune colonne unité n'existe
    if unit != "unit" and not other_cells:
        cleaned_unit, cleaned_label = _detect_unit(label)
        if cleaned_unit == unit:
            label = cleaned_label
    return DraftLine(label=label or "Poste", quantity=quantity or 1.0, unit_price=unit_price, unit=unit)


def _unit_from(other_cells: list[str], label: str, line: str) -> str:
    """Déduit l'unité : colonne dédiée d'abord, puis libellé, puis ligne entière."""
    for cell in other_cells:
        unit, rest = _detect_unit(cell)
        if unit != "unit" and not rest:  # cellule = uniquement une unité
            return unit
    unit, _ = _detect_unit(label)
    if unit != "unit":
        return unit
    unit, _ = _detect_unit(line)
    return unit


_LEGAL_VAT_RATES = {0.0, 2.1, 5.5, 8.5, 10.0, 20.0}
_STREET = re.compile(r"^\d{1,4}\s*(bis|ter)?,?\s+[^\W\d_]", re.IGNORECASE)
_POSTAL = re.compile(r"^(?:F-)?\d{5}\s+[^\W\d_]", re.IGNORECASE)
_NOT_A_NAME = re.compile(
    r"\b(siret|siren|capital|tva|devis|facture|total|date|n°|réf|page|adresse|signature|"
    r"téléphone|tél|e-?mail)\b",
    re.IGNORECASE,
)


def _plausible_name(name: str, issuer: str = "") -> bool:
    """Un nom de client crédible : court, sans chiffre, distinct de l'émetteur."""
    name = name.strip()
    return bool(
        name and not _PLACEHOLDER.match(name) and len(name) <= 80
        and len(name.split()) <= 7 and not re.search(r"\d|@|https?:", name)
        and len(re.findall(r"[^\W\d_]", name)) >= 2 and not _NOT_A_NAME.search(name)
        and name.lower() != issuer and not issuer.startswith(name.lower() + " ")
    )


def _plausible_address(value: str) -> bool:
    return bool(re.search(r"\d", value) and re.search(r"[^\W\d_]{3}", value) and not _PLACEHOLDER.match(value))


def _parse_meta(text: str, draft: Draft) -> None:
    """Renseigne client / e-mail / TVA / conditions à partir du texte complet."""
    all_lines = text.splitlines()
    nonempty = [l.strip() for l in all_lines if l.strip()]
    issuer = nonempty[0].lower() if nonempty else ""
    client_idx = None
    for idx, line in enumerate(all_lines):
        m = _CLIENT.search(line)
        if not m:
            continue
        client_idx = idx
        # On écarte une éventuelle adresse e-mail capturée dans le libellé.
        name = _EMAIL.sub("", m.group(1)).strip(" ,;:-·")
        block_start = idx + 1
        if not name:  # « Adressé à » / « Client : » seul : bloc sur la ligne suivante
            nxt_idx = next((j for j in range(idx + 1, min(idx + 3, len(all_lines))) if all_lines[j].strip()), None)
            nxt = all_lines[nxt_idx].strip() if nxt_idx is not None else ""
            bits = [b.strip() for b in re.split(r"\s+[·•|]\s+", nxt) if b.strip()]
            name = bits[0] if bits else ""
            rest = [b for b in bits[1:] if not _EMAIL.search(b) and not _PHONE.fullmatch(b)]
            if _plausible_name(name, issuer) and rest and _plausible_address(" ".join(rest)):
                draft.client_address = " ".join(rest)[:255]
            block_start = (nxt_idx or idx) + 1
        else:
            name = re.split(r"\s+[·•|]\s+", name)[0]
        if _plausible_name(name, issuer):
            draft.client_name = name[:120]
            # Adresse sur les lignes suivantes : « 5 avenue Foch » puis « 69000 Lyon ».
            street = all_lines[block_start].strip() if block_start < len(all_lines) else ""
            city = all_lines[block_start + 1].strip() if block_start + 1 < len(all_lines) else ""
            if (
                not draft.client_address and _STREET.match(street) and _POSTAL.match(city)
                and len(street) < 80 and len(city) < 60
            ):
                draft.client_address = f"{street}, {city}"
        break

    # L'e-mail en tête de document est celui de l'émetteur : on ne retient
    # que celui qui suit la mention du client (bloc destinataire), et jamais
    # un e-mail déjà présent avant cette mention.
    if client_idx is not None:
        issuer_emails = {e.lower() for l in all_lines[:client_idx] for e in _EMAIL.findall(l)}
        for line in all_lines[client_idx:client_idx + 6]:
            email = _EMAIL.search(line)
            if email:
                if email.group(0).lower() not in issuer_emails:
                    draft.client_email = email.group(0)
                break

    # TVA : franchise explicite → 0 ; sinon un seul taux légal français, sinon
    # on laisse le taux par défaut de l'entreprise.
    if re.search(r"tva\s+non\s+applicable|293\s*b", text, re.IGNORECASE):
        draft.vat_rate = 0.0
    else:
        rates = {
            _to_number(m.group(1)) for m in _VAT.finditer(text)
            if not re.search(r"intracom", m.group(0), re.IGNORECASE)
        }
        rates.discard(None)
        if len(rates) == 1 and (rate := rates.pop()) in _LEGAL_VAT_RATES:
            draft.vat_rate = round(rate / 100, 4)

    for line in text.splitlines():
        match = re.match(r"\s*(?:adresse\s+(?:du\s+)?client|adresse\s+de\s+facturation)\s*[:\-]\s*(.+)", line, re.IGNORECASE)
        if match and _plausible_address(match.group(1)):
            draft.client_address = match.group(1).strip()[:255]
        match = re.match(r"\s*(?:adresse\s+du\s+chantier|lieu\s+des\s+travaux|lieu\s+d['’]ex[ée]cution(?:\s+des\s+travaux)?)\s*[:\-]\s*(.+)", line, re.IGNORECASE)
        if match and _plausible_address(match.group(1)):
            draft.site_address = match.group(1).strip()[:255]
        match = re.match(r"\s*(?:conditions\s+de\s+r[èe]glement|modalit[ée]s\s+de\s+(?:paiement|r[èe]glement))\s*[:\-]\s*(.+)", line, re.IGNORECASE)
        if match:
            draft.payment_terms = match.group(1).strip()[:255]
        match = re.match(r"\s*date\s+de\s+d[ée]but\s+et\s+dur[ée]e\s+des\s+travaux\s*[:\-]\s*(.+)", line, re.IGNORECASE)
        if match:
            draft.execution_delay = match.group(1).strip()[:255]
        match = re.match(r"\s*remise\s*(?:\((\d+(?:[.,]\d+)?)\s*%\))?\s*[−\-]?\s*([\d\s.,  ]+)\s*€?\s*$", line, re.IGNORECASE)
        if match:
            if match.group(1):
                draft.discount_type, draft.discount_value = "percent", _to_number(match.group(1)) or 0.0
            elif _to_number(match.group(2).strip()):
                draft.discount_type, draft.discount_value = "amount", _to_number(match.group(2).strip())
        match = re.match(r"\s*d[ée]lai(?:\s+d['’]ex[ée]cution|\s+de\s+r[ée]alisation|\s+des\s+travaux)?\s*[:\-]\s*(.+)", line, re.IGNORECASE)
        if match:
            draft.execution_delay = match.group(1).strip()[:255]
        match = re.search(r"(?:valable\s+jusqu['’]au|date\s+de\s+validit[ée]|validit[ée])\s*[:\-]?\s*(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2,4})", line, re.IGNORECASE)
        if match:
            day, month, year = (int(g) for g in match.groups())
            try:
                draft.valid_until = datetime(year + 2000 if year < 100 else year, month, day).date().isoformat()
            except ValueError:
                pass

    # Notes : bloc sous un titre « Notes » / « Remarques », jusqu'aux mentions légales.
    lines = text.splitlines()
    for i, line in enumerate(lines):
        if re.match(r"\s*(notes?|remarques?|observations?)\s*:?\s*$", line, re.IGNORECASE):
            block = []
            for nxt in lines[i + 1:]:
                if not nxt.strip() or re.match(
                    r"\s*(mention\s+manuscrite|assurance|m[ée]diateur|devis\s+valable|droit\s+de|fait\s+le|bon\s+pour)",
                    nxt, re.IGNORECASE,
                ):
                    break
                block.append(nxt.strip())
            if block:
                draft.notes = " ".join(block)[:500]
            break


def _heuristic_parse(text: str) -> Draft:
    text = _STOP_SECTION.split(text, maxsplit=1)[0]
    draft = Draft()
    in_table = price_first = False
    for line in text.splitlines():
        header = re.search(
            r"(d[ée]signation|description|libell[ée]|prestations?|articles?|ouvrages?)", line, re.IGNORECASE
        )
        cols = list(_HEADER_COLS.finditer(line))
        if header and cols and not re.search(r"\d[.,]\d", line):
            in_table = True
            qty = re.search(r"qt[ée]|quantit", line, re.IGNORECASE)
            price = re.search(r"p\.?\s?u\b|prix", line, re.IGNORECASE)
            price_first = bool(qty and price and price.start() < qty.start())
            continue
        if in_table and _TABLE_END.match(line):
            in_table = False
            continue
        parsed = _parse_line(line, strict=not in_table, price_first=price_first and in_table)
        if parsed:
            draft.lines.append(parsed)
    _parse_meta(text, draft)
    return draft


# ─── Extraction assistée par IA (optionnelle) ──────────────────────────────────

_LLM_SCHEMA = {
    "type": "object",
    "properties": {
        "client_name": {"type": ["string", "null"]},
        "client_email": {"type": ["string", "null"]},
        "vat_rate": {"type": ["number", "null"]},
        "notes": {"type": ["string", "null"]},
        "client_address": {"type": ["string", "null"]},
        "site_address": {"type": ["string", "null"]},
        "valid_until": {"type": ["string", "null"]},
        "execution_delay": {"type": ["string", "null"]},
        "payment_terms": {"type": ["string", "null"]},
        "discount_type": {"type": ["string", "null"], "enum": ["percent", "amount", None]},
        "discount_value": {"type": ["number", "null"]},
        "lines": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "label": {"type": "string"},
                    "quantity": {"type": "number"},
                    "unit_price": {"type": "number"},
                    "unit": {"enum": ["m2", "ml", "m3", "unit", "hour", "flat"]},
                },
                "required": ["label", "quantity", "unit_price", "unit"],
                "additionalProperties": False,
            },
        },
    },
    "required": ["client_name", "client_email", "vat_rate", "notes", "client_address", "site_address", "valid_until", "execution_delay", "payment_terms", "discount_type", "discount_value", "lines"],
    "additionalProperties": False,
}

_LLM_SYSTEM = (
    "Tu extrais un devis à partir du texte brut d'un document (devis, facture, "
    "bordereau). Rends STRICTEMENT le JSON demandé, sans rien inventer.\n"
    "- lines : un objet par poste chiffré, avec libellé, quantité, prix unitaire HT "
    "(unit_price) et unité parmi m2, ml, m3, unit, hour, flat.\n"
    "- N'inclus jamais les lignes de synthèse (sous-total, total, TVA, acompte).\n"
    "- vat_rate : taux de TVA en ratio (0.2 pour 20 %). null si absent.\n"
    "- client_address est l'adresse du destinataire, site_address celle du chantier. "
    "Ne confonds pas ces adresses avec celle de l'émetteur. "
    "- valid_until est une date ISO AAAA-MM-JJ, ou null. "
    "- discount_type vaut percent ou amount ; discount_value est le montant ou pourcentage numérique. "
    "- Si une valeur est absente, mets null (ou 1 pour une quantité manquante)."
)


def _llm_parse(text: str, *, pdf: bytes | None = None) -> Draft | None:
    """Extraction via le LLM ; renvoie None si indisponible ou en échec."""
    try:
        from app.llm.client import LLMUnavailable, _structured_call
        from app.llm.privacy import minimize_text
    except ImportError:  # pragma: no cover
        return None
    try:
        content = minimize_text(text[:12000])
        if pdf is not None:
            content = [
                {"type": "document", "source": {"type": "base64", "media_type": "application/pdf", "data": base64.b64encode(pdf).decode("ascii")}},
                {"type": "text", "text": "Lis ce devis scanné et remplis le JSON. N'invente aucune valeur."},
            ]
        data = _structured_call(
            system=_LLM_SYSTEM,
            messages=[{"role": "user", "content": content}],
            schema=_LLM_SCHEMA,
            max_tokens=4096,
        )
    except LLMUnavailable:
        return None
    except Exception:  # pragma: no cover - robustesse : jamais bloquer l'import
        return None

    lines: list[DraftLine] = []
    for item in data.get("lines") or []:
        try:
            price = float(item.get("unit_price") or 0)
        except (TypeError, ValueError):
            continue
        if price <= 0:
            continue
        try:
            quantity = float(item.get("quantity") or 1) or 1.0
        except (TypeError, ValueError):
            quantity = 1.0
        unit = item.get("unit")
        lines.append(
            DraftLine(
                label=(str(item.get("label") or "Poste").strip()[:200]) or "Poste",
                quantity=quantity,
                unit_price=price,
                unit=unit if unit in _CANON_UNITS else "unit",
            )
        )
    if not lines:
        return None

    vat = data.get("vat_rate")
    date = data.get("valid_until")
    try:
        date = datetime.strptime(date, "%Y-%m-%d").date().isoformat() if date else None
    except (TypeError, ValueError):
        date = None
    discount_type = data.get("discount_type")
    discount_value = data.get("discount_value")
    if discount_type not in ("percent", "amount") or not isinstance(discount_value, (int, float)) or discount_value < 0:
        discount_type, discount_value = None, 0.0
    return Draft(
        client_name=(data.get("client_name") or "").strip()[:120],
        client_email=(data.get("client_email") or None),
        vat_rate=float(vat) if isinstance(vat, (int, float)) and 0 <= vat <= 1 else None,
        notes=(data.get("notes") or None),
        client_address=(data.get("client_address") or None),
        site_address=(data.get("site_address") or None),
        valid_until=date,
        execution_delay=(data.get("execution_delay") or None),
        payment_terms=(data.get("payment_terms") or None),
        discount_type=discount_type,
        discount_value=float(discount_value),
        lines=lines,
    )


# ─── Point d'entrée ────────────────────────────────────────────────────────────

def parse_draft(text: str, *, use_llm: bool = True) -> Draft:
    """Analyse le texte en brouillon de devis (IA si possible, sinon heuristique)."""
    local = _heuristic_parse(text)
    if use_llm:
        name = local.client_name
        filtered = "\n".join(line for line in text.splitlines() if not _CONTACT_LINE.match(line.strip()))
        if name:
            filtered = re.sub(re.escape(name), "[client masqué]", filtered, flags=re.IGNORECASE)
        llm = _llm_parse(filtered)
        if llm is not None:
            llm.client_email = local.client_email
            llm_name = llm.client_name.replace("[client masqué]", "").strip()
            llm.client_name = local.client_name or (llm_name if _plausible_name(llm_name) else "")
            if local.vat_rate is not None:  # taux lu explicitement dans le document
                llm.vat_rate = local.vat_rate
            llm.client_address = local.client_address or llm.client_address
            llm.site_address = local.site_address or llm.site_address
            llm.payment_terms = local.payment_terms or llm.payment_terms
            return llm
    return local


def build_draft(filename: str, content: bytes, *, use_llm: bool = True) -> Draft:
    """Extrait le texte du fichier puis en déduit un brouillon de devis."""
    return parse_draft(extract_text(filename, content), use_llm=use_llm)


class ImportBusy(RuntimeError):
    """Les analyseurs locaux sont occupés."""


def extract_isolated(filename: str, content: bytes) -> str:
    import os
    import subprocess
    import sys
    from pathlib import Path

    if not _IMPORT_SLOTS.acquire(blocking=False):
        raise ImportBusy
    try:
        result = subprocess.run(
            [sys.executable, "-m", "app.services.quote_import_worker", filename],
            input=content, capture_output=True, timeout=8, check=False,
            cwd=Path(__file__).resolve().parents[2],
            env={"PATH": os.defpath, "LANG": "C.UTF-8", "PYTHONNOUSERSITE": "1"},
        )
    except (OSError, subprocess.TimeoutExpired) as exc:
        raise UnsupportedFile("Analyse du fichier indisponible ou trop longue.") from exc
    finally:
        _IMPORT_SLOTS.release()
    if result.returncode or len(result.stdout) > 4 * MAX_EXTRACTED_CHARS:
        raise UnsupportedFile("PDF, DOCX ou texte illisible, protégé ou trop complexe.")
    return result.stdout.decode("utf-8")


def parse_scanned_pdf(content: bytes) -> Draft:
    """Analyse visuelle d'un PDF image, disponible avec le fournisseur Anthropic."""
    from app.config import settings
    if settings.llm_provider != "anthropic" or not settings.anthropic_api_key:
        raise UnsupportedFile("Ce PDF scanné nécessite l'analyse visuelle IA, indisponible pour le moment.")
    draft = _llm_parse("", pdf=content)
    if draft is None:
        raise UnsupportedFile("Le scan n'a pas pu être analysé. Essayez un PDF plus net.")
    return draft
