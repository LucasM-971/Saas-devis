"""Une pièce non analysée ne devient jamais un original consultable."""
import io
import subprocess

from fastapi import HTTPException
from pypdf import PdfReader


def check_archive(data: bytes):
    try:
        reader = PdfReader(io.BytesIO(data), strict=True)
        if reader.is_encrypted or not 1 <= len(reader.pages) <= 200:
            raise ValueError
        for page in reader.pages:
            _ = page.mediabox
    except Exception:
        raise HTTPException(422, "PDF invalide") from None
    try:
        result = subprocess.run(
            ["clamdscan", "--stream", "-"], input=data, timeout=20,
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
    except (OSError, subprocess.TimeoutExpired):
        raise HTTPException(503, "Analyse du document indisponible") from None
    if result.returncode == 1:
        raise HTTPException(422, "Document refusé")
    if result.returncode != 0:
        raise HTTPException(503, "Analyse du document indisponible")
