"""Extraction locale d'un fichier dans un processus à budget limité."""

import resource
import sys

from app.services.quote_import import MAX_EXTRACTED_CHARS, UnsupportedFile, extract_text


def main() -> int:
    resource.setrlimit(resource.RLIMIT_CPU, (4, 5))
    if sys.platform.startswith("linux"):
        memory = 256 * 1024 * 1024
        resource.setrlimit(resource.RLIMIT_AS, (memory, memory))
    limit = 5 * 1024 * 1024
    data = sys.stdin.buffer.read(limit + 1)
    if len(data) > limit:
        return 2
    try:
        text = extract_text(sys.argv[1], data)
        if len(text) > MAX_EXTRACTED_CHARS:
            return 2
        sys.stdout.buffer.write(text.encode("utf-8"))
    except UnsupportedFile:
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
