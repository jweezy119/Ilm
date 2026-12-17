#!/usr/bin/env python3
"""
Derive the Yada Ilm web brand assets from the two source images.

    python3 scripts/process-brand.py

Reproducible and dependency-light: Pillow only. No ImageMagick, no tracer, no
runtime dependency is added to the web app.

Sources
-------
brand-source/ is preferred, with the canonical names from the brand brief:

    brand-source/yada-ilm-lockup-emerald.png
    brand-source/yada-ilm-calligraphic-paper.png

If those are absent, the two images checked into the repository root are used.
They are the same artwork delivered as JPEG, and the file names are recorded in
apps/web/public/brand/README.md so the mapping is never a guess.

What is derived
---------------
  apps/web/public/brand/yada-ilm-mark.png          1024 square, transparent
  apps/web/public/brand/yada-ilm-mark-512.png       512
  apps/web/public/brand/yada-ilm-mark-192.png       192
  apps/web/public/brand/yada-ilm-apple-touch.png   180
  apps/web/public/brand/yada-ilm-favicon.png        32
  apps/web/public/brand/yada-ilm-lockup-light.png  full lockup, transparent
  apps/web/public/brand/yada-ilm-seal.png           central calligraphic emblem
  apps/web/public/brand/yada-ilm-editorial.webp     paper artwork, "Made with AI" removed

Every output is printed with its size. The badge is drawn in the app's blue
(#1a73e8) rather than the emerald of the source artwork, so the mark matches
the interface; `recolour_badge_to_blue` does that after the cut-out. The script
also asserts the pill is gone by re-running the detector that found it, so a
future re-run cannot silently regress.
"""

from __future__ import annotations

import os
import sys
from collections import deque
from pathlib import Path

from PIL import Image

import colorsys

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "apps" / "web" / "public" / "brand"

# The interface accent, from the `--accent` token in globals.css (#1a73e8).
# The badge used to be emerald; it is drawn in this blue so the mark matches
# the rest of the app instead of reading green next to the blue workspace.
APP_BLUE = (26, 115, 232)
EMERALD_HUE_RANGE = (0.20, 0.55)  # 72deg..198deg, in 0..1 hue
BLUE_HUE = 215 / 360

# Canonical names first; the repository-root JPEGs are the same artwork.
LOCKUP_SOURCES = [
    ROOT / "brand-source" / "yada-ilm-lockup-emerald.png",
    ROOT / "brand-source" / "yada-ilm-lockup-emerald.jpg",
]
PAPER_SOURCES = [
    ROOT / "brand-source" / "yada-ilm-calligraphic-paper.png",
    ROOT / "brand-source" / "yada-ilm-calligraphic-paper.jpg",
]


def first_existing(paths: list[Path]) -> Path:
    for path in paths:
        if path.exists():
            return path
    raise SystemExit("missing source image; tried:\n  " + "\n  ".join(str(p) for p in paths))


# ---------------------------------------------------------------------------
# Background removal
# ---------------------------------------------------------------------------

def background_mask(rgb: Image.Image, tolerance: int = 12) -> bytearray:
    """Flood-fill near-white pixels inward from the border.

    Flood fill rather than a global white key: the badge has light strokes
    *inside* it (the book pages), and keying every white pixel would hollow them
    out. Only white reachable from the edge is background.
    """
    w, h = rgb.size
    px = rgb.load()
    seen = bytearray(w * h)
    floor = 255 - tolerance

    def is_bg(x: int, y: int) -> bool:
        r, g, b = px[x, y]
        return r >= floor and g >= floor and b >= floor

    queue: deque[tuple[int, int]] = deque()

    def push(x: int, y: int) -> None:
        i = y * w + x
        if not seen[i] and is_bg(x, y):
            seen[i] = 1
            queue.append((x, y))

    for x in range(w):
        push(x, 0)
        push(x, h - 1)
    for y in range(h):
        push(0, y)
        push(w - 1, y)

    while queue:
        x, y = queue.popleft()
        if x > 0:
            push(x - 1, y)
        if x + 1 < w:
            push(x + 1, y)
        if y > 0:
            push(x, y - 1)
        if y + 1 < h:
            push(x, y + 1)

    return seen


def cut_out_on_white(img: Image.Image, tolerance: int = 12) -> Image.Image:
    """White background to alpha, with soft edges and un-matted fringe colour."""
    rgb = img.convert("RGB")
    w, h = rgb.size
    mask = background_mask(rgb, tolerance)
    src = rgb.load()
    out = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    dst = out.load()

    for y in range(h):
        for x in range(w):
            if mask[y * w + x]:
                continue  # background
            r, g, b = src[x, y]
            # A pixel touching the background is an antialiased edge: recover
            # alpha from how far it is from white, and un-matte the colour.
            edge = (
                (x > 0 and mask[y * w + x - 1])
                or (x + 1 < w and mask[y * w + x + 1])
                or (y > 0 and mask[(y - 1) * w + x])
                or (y + 1 < h and mask[(y + 1) * w + x])
            )
            if edge:
                alpha = 255 - min(r, g, b)
                if alpha <= 0:
                    continue
                scale = 255 / alpha
                dst[x, y] = (
                    max(0, min(255, round((r - (255 - alpha)) * scale))),
                    max(0, min(255, round((g - (255 - alpha)) * scale))),
                    max(0, min(255, round((b - (255 - alpha)) * scale))),
                    alpha,
                )
            else:
                dst[x, y] = (r, g, b, 255)

    return out


def recolour_badge_to_blue(img: Image.Image) -> Image.Image:
    """Draw the badge in the app blue, leaving the artwork intact.

    The badge is a flat, saturated emerald; its pages are white and its spine a
    pale green. Saturated greens become the exact app blue; paler greens (the
    spine and anti-aliased edges) keep their lightness so the bookmark shape
    survives the swap. Everything else — dark lockup text, transparent
    background — is untouched.
    """
    img = img.convert("RGBA")
    px = img.load()
    for y in range(img.height):
        for x in range(img.width):
            r, g, b, a = px[x, y]
            if a == 0:
                continue
            h, s, v = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
            if not (EMERALD_HUE_RANGE[0] <= h <= EMERALD_HUE_RANGE[1]):
                continue
            if s > 0.6:
                px[x, y] = (*APP_BLUE, a)
                continue
            nr, ng, nb = colorsys.hsv_to_rgb(BLUE_HUE, s, v)
            px[x, y] = (round(nr * 255), round(ng * 255), round(nb * 255), a)
    return img


def square_pad(img: Image.Image, size: int, pad_ratio: float = 0.06) -> Image.Image:
    """Fit the artwork in a square canvas, transparent, without distorting it."""
    bbox = img.getbbox()
    if bbox is None:
        raise SystemExit("artwork is empty after cut-out")
    art = img.crop(bbox)
    side = max(art.size)
    canvas_side = round(side * (1 + pad_ratio * 2))
    canvas = Image.new("RGBA", (canvas_side, canvas_side), (0, 0, 0, 0))
    canvas.paste(art, ((canvas_side - art.width) // 2, (canvas_side - art.height) // 2))
    return canvas.resize((size, size), Image.LANCZOS)


# ---------------------------------------------------------------------------
# Detection
# ---------------------------------------------------------------------------

def content_columns(img: Image.Image, tolerance: int = 12) -> list[int]:
    """Per-column count of non-background pixels."""
    rgb = img.convert("RGB")
    w, h = rgb.size
    mask = background_mask(rgb, tolerance)
    return [sum(1 for y in range(h) if not mask[y * w + x]) for x in range(w)]


def badge_box(img: Image.Image) -> tuple[int, int, int, int]:
    """The left emblem: content up to the first wide empty gap after it."""
    cols = content_columns(img)
    w, h = img.size
    left = next(x for x in range(w) if cols[x] > 0)
    gap_start = None
    for x in range(left + 5, w):
        if cols[x] == 0:
            if gap_start is None:
                gap_start = x
        elif gap_start is not None:
            if x - gap_start >= 20:  # a real gap between emblem and wordmark
                right = gap_start - 1
                break
            gap_start = None
    else:
        right = w - 1

    rgb = img.convert("RGB")
    px = rgb.load()
    ys = [y for y in range(h) for x in range(left, right + 1) if sum(px[x, y]) < 3 * 245]
    return (left, min(ys), right + 1, max(ys) + 1)


def near_white_blocks(img: Image.Image, threshold: int = 236) -> list[tuple[int, int, int]]:
    """16px blocks in the top-right that are mostly near-white, i.e. a pill."""
    rgb = img.convert("RGB")
    w, h = rgb.size
    px = rgb.load()
    block = 16
    found = []
    for by in range(0, int(h * 0.3), block):
        for bx in range(int(w * 0.5), w, block):
            count = 0
            for y in range(by, min(by + block, h)):
                for x in range(bx, min(bx + block, w)):
                    r, g, b = px[x, y]
                    if min(r, g, b) > threshold and max(r, g, b) - min(r, g, b) < 22:
                        count += 1
            if count >= block * block * 0.5:
                found.append((bx, by, count))
    return found


def pill_box(img: Image.Image) -> tuple[int, int, int, int] | None:
    blocks = near_white_blocks(img)
    if not blocks:
        return None
    return (
        min(b[0] for b in blocks),
        min(b[1] for b in blocks),
        max(b[0] + 16 for b in blocks),
        max(b[1] + 16 for b in blocks),
    )


def dark_box(img: Image.Image, region: tuple[int, int, int, int], lum: int = 150) -> tuple[int, int, int, int]:
    """Bounding box of clearly dark pixels within a region."""
    rgb = img.convert("RGB")
    px = rgb.load()
    x0, y0, x1, y1 = region
    xs, ys = [], []
    for y in range(y0, y1):
        for x in range(x0, x1):
            r, g, b = px[x, y]
            if (r + g + b) / 3 < lum:
                xs.append(x)
                ys.append(y)
    if not xs:
        raise SystemExit("no calligraphic strokes found in the expected region")
    return (min(xs), min(ys), max(xs) + 1, max(ys) + 1)


# ---------------------------------------------------------------------------
# Pill removal
# ---------------------------------------------------------------------------

def remove_pill(img: Image.Image, box: tuple[int, int, int, int], margin: int = 12) -> Image.Image:
    """Replace the pill (and its shadow margin) with clean paper from below it."""
    out = img.copy()
    x0, y0, x1, y1 = box
    x0 = max(0, x0 - margin)
    y0 = max(0, y0 - margin)
    x1 = min(out.width, x1 + margin)
    y1 = min(out.height, y1 + margin)
    height = y1 - y0
    source_y = y1 + 16
    if source_y + height > out.height:
        source_y = max(0, y0 - height - 16)
    patch = out.crop((x0, source_y, x1, source_y + height))
    out.paste(patch, (x0, y0))
    return out


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------

def size_of(path: Path) -> str:
    n = path.stat().st_size
    return f"{n / 1024:.1f} KB" if n >= 1024 else f"{n} B"


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    lockup_src = first_existing(LOCKUP_SOURCES)
    paper_src = first_existing(PAPER_SOURCES)
    print(f"lockup source: {lockup_src.relative_to(ROOT)}")
    print(f"paper source:  {paper_src.relative_to(ROOT)}")

    lockup = Image.open(lockup_src)
    paper = Image.open(paper_src)

    # --- the mark: the left emblem, on transparency -------------------------
    box = badge_box(lockup)
    print(f"badge box: {box}")
    mark_crop = lockup.crop(box)
    mark = cut_out_on_white(mark_crop)
    mark = recolour_badge_to_blue(mark)
    outputs: list[Path] = []
    for name, px in [
        ("yada-ilm-mark.png", 1024),
        ("yada-ilm-mark-512.png", 512),
        ("yada-ilm-mark-192.png", 192),
        ("yada-ilm-apple-touch.png", 180),
        ("yada-ilm-favicon.png", 32),
    ]:
        target = OUT / name
        square_pad(mark, px).save(target, optimize=True)
        outputs.append(target)

    # Maskable launcher icon: full-bleed app blue with the mark inside the safe
    # zone, because Android crops to its own shape and loses anything near the edge.
    maskable = Image.new("RGBA", (512, 512), (*APP_BLUE, 255))
    inner = square_pad(mark, int(512 * 0.72), pad_ratio=0)
    maskable.alpha_composite(inner, ((512 - inner.width) // 2, (512 - inner.height) // 2))
    maskable_path = OUT / "yada-ilm-maskable-512.png"
    maskable.save(maskable_path, optimize=True)
    outputs.append(maskable_path)

    # --- the full lockup, on transparency --------------------------------
    lockup_out = cut_out_on_white(lockup)
    lockup_out = recolour_badge_to_blue(lockup_out)
    lockup_out = lockup_out.crop(lockup_out.getbbox())
    lockup_path = OUT / "yada-ilm-lockup-light.png"
    lockup_out.save(lockup_path, optimize=True)
    outputs.append(lockup_path)

    # Dark surfaces: keep the blue, lift the dark neutral text to near-white.
    # The light strokes inside the badge and the blue itself are untouched.
    dark = lockup_out.copy()
    dp = dark.load()
    for y in range(dark.height):
        for x in range(dark.width):
            r, g, b, a = dp[x, y]
            if a == 0:
                continue
            _, s, v = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
            if v < 0.62 and s < 0.5:
                dp[x, y] = (245, 245, 244, a)
    dark_path = OUT / "yada-ilm-lockup-dark.png"
    dark.save(dark_path, optimize=True)
    outputs.append(dark_path)

    # --- the editorial paper artwork, pill removed -----------------------
    paper_pill = pill_box(paper)
    print(f"pill box: {paper_pill}")
    editorial = remove_pill(paper, paper_pill) if paper_pill else paper.copy()
    editorial_path = OUT / "yada-ilm-editorial.webp"
    editorial.convert("RGB").save(editorial_path, quality=88, method=6)
    outputs.append(editorial_path)

    # The pill must be gone, checked by the same detector that found it.
    if paper_pill and pill_box(editorial):
        raise SystemExit(f"pill still detectable after removal: {pill_box(editorial)}")

    # --- the calligraphic seal, on transparency --------------------------
    pill = paper_pill or (0, 0, 0, 0)
    region = (int(paper.width * 0.15), int(paper.height * 0.08), int(paper.width * 0.85), int(paper.height * 0.85))
    seal_box = dark_box(paper, region)
    print(f"seal box: {seal_box}")
    seal_crop = paper.crop(seal_box).convert("RGB")
    seal = cut_out_on_paper(seal_crop)
    seal = seal.crop(seal.getbbox())
    seal_path = OUT / "yada-ilm-seal.png"
    seal.save(seal_path, optimize=True)
    outputs.append(seal_path)

    print("\ngenerated:")
    for path in outputs:
        with Image.open(path) as im:
            print(f"  {path.relative_to(ROOT)}  {im.size[0]}x{im.size[1]} {im.mode}  {size_of(path)}")


def cut_out_on_paper(img: Image.Image, tolerance: float = 42.0) -> Image.Image:
    """Paper background to alpha, by flood fill from the crop border.

    The paper is a textured beige rather than white, so nearness is measured as
    Euclidean distance from the median border colour.
    """
    rgb = img.convert("RGB")
    w, h = rgb.size
    px = rgb.load()
    border = [px[x, 0] for x in range(w)] + [px[x, h - 1] for x in range(w)] + [px[0, y] for y in range(h)] + [px[w - 1, y] for y in range(h)]
    mr = sorted(c[0] for c in border)[len(border) // 2]
    mg = sorted(c[1] for c in border)[len(border) // 2]
    mb = sorted(c[2] for c in border)[len(border) // 2]

    seen = bytearray(w * h)
    queue: deque[tuple[int, int]] = deque()

    def is_bg(x: int, y: int) -> bool:
        r, g, b = px[x, y]
        return ((r - mr) ** 2 + (g - mg) ** 2 + (b - mb) ** 2) ** 0.5 <= tolerance

    def push(x: int, y: int) -> None:
        i = y * w + x
        if not seen[i] and is_bg(x, y):
            seen[i] = 1
            queue.append((x, y))

    for x in range(w):
        push(x, 0)
        push(x, h - 1)
    for y in range(h):
        push(0, y)
        push(w - 1, y)
    while queue:
        x, y = queue.popleft()
        if x > 0:
            push(x - 1, y)
        if x + 1 < w:
            push(x + 1, y)
        if y > 0:
            push(x, y - 1)
        if y + 1 < h:
            push(x, y + 1)

    out = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    dst = out.load()
    for y in range(h):
        for x in range(w):
            if not seen[y * w + x]:
                r, g, b = px[x, y]
                dst[x, y] = (r, g, b, 255)
    return out


if __name__ == "__main__":
    sys.exit(main())
