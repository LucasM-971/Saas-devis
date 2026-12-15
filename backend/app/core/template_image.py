import base64
import io

from PIL import Image


def template_image(value: object) -> str | None:
    if not isinstance(value, str) or len(value) > 6_000_000:
        return None
    prefix, _, data = value.partition(",")
    formats = {f"data:image/{fmt};base64": fmt.upper() for fmt in ("png", "jpeg", "gif", "webp")}
    formats["data:image/jpg;base64"] = "JPEG"
    if prefix not in formats:
        return None
    try:
        raw = base64.b64decode(data, validate=True)
        with Image.open(io.BytesIO(raw), formats=[formats[prefix]]) as image:
            if max(image.size) > 6000 or image.width * image.height > 16_000_000:
                return None
            if getattr(image, "is_animated", False):
                return None
            image.load()
    except (ValueError, SyntaxError, OSError, Image.DecompressionBombError):
        return None
    return value
