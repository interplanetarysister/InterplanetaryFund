"""Regenerate the IFund favicon files from the canonical planet logo.

Source of truth: apps/web/public/icon-512.png — the bright cyan-blue ringed
planet with the thick purple ring on dark navy. Just the planet, no text,
no extra framing.

Regenerates:
  - favicon-16.png, favicon-32.png, favicon-48.png (LANCZOS downscales)
  - favicon.ico (ICO container with 16/32/48 PNG entries whose bytes are
    identical to the three disk PNGs, so the .ico and the .png links can
    never drift apart again)

Deliberately leaves alone: icon-192.png, icon-512.png,
icon-maskable-512.png (maskable framing is intentionally zoomed for the
safe zone) and apple-touch-icon.png — all already the same planet artwork.

Requires Pillow:  python3 -m pip install pillow
Run from the repository root:
  python3 apps/web/scripts/regenerate-favicons.py
"""

import io
import struct
from pathlib import Path

from PIL import Image

PUBLIC = Path(__file__).resolve().parent.parent / "public"
SOURCE = PUBLIC / "icon-512.png"
SIZES = (16, 32, 48)


def png_bytes(image: Image.Image) -> bytes:
    buffer = io.BytesIO()
    image.save(buffer, format="PNG")
    return buffer.getvalue()


def build_ico(pngs: dict[int, bytes]) -> bytes:
    """ICO with PNG-compressed 32bpp entries, in ascending-size order."""
    count = len(SIZES)
    header = struct.pack("<HHH", 0, 1, count)
    directory = b""
    offset = 6 + 16 * count
    bodies = b""
    for size in SIZES:
        blob = pngs[size]
        directory += struct.pack(
            "<BBBBHHII", size % 256, size % 256, 0, 0, 1, 32, len(blob), offset
        )
        bodies += blob
        offset += len(blob)
    return header + directory + bodies


def main() -> None:
    source = Image.open(SOURCE).convert("RGBA")
    assert source.size == (512, 512), f"unexpected source size {source.size}"
    pngs = {}
    for size in SIZES:
        resized = source.resize((size, size), Image.LANCZOS)
        blob = png_bytes(resized)
        (PUBLIC / f"favicon-{size}.png").write_bytes(blob)
        pngs[size] = blob
        print(f"favicon-{size}.png: {len(blob)} bytes")
    ico = build_ico(pngs)
    (PUBLIC / "favicon.ico").write_bytes(ico)
    print(f"favicon.ico: {len(ico)} bytes, entries {list(SIZES)}")


if __name__ == "__main__":
    main()
