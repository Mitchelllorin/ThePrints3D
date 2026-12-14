"""
Turn real, corrected prints into training pairs for the wall reader.

WHY THIS EXISTS
---------------
The shipped wall model was trained once, on synthetic plans from `synth.py`, and
never sees a real print. Meanwhile the app keeps, on the phone, every print it
has read and the walls the user ended up with after fixing it (`corpus.ts`,
the `truth` field). That pairing is a labelled example: these pixels, these
walls. This script turns those examples into the same layout `synth.py` writes,
so `train.py` can fine-tune the shipped model on real prints mixed with
synthetic ones.

WHERE THE INPUT COMES FROM
--------------------------
The app's "Export for training, with pictures" button (Settings, the panel that
shows what the phone keeps) saves a JSON file with each print's picture and its
corrected walls. Today that is your own phone's prints. Once opt-in sharing is
switched on, the same format arrives from users who chose to send it.

WHAT IT KEEPS OUT
-----------------
A print the user never touched is skipped: its "truth" would be the detector's
own guess, and training a model on its own output teaches it nothing. File
names and any text read off the sheet are never written anywhere.

Usage::

    python ops/train/corpus_import.py export1.json [export2.json ...] \\
        --out data/synth --repeat 20

    # then fine-tune the shipped model on synthetic + real:
    python ops/train/train.py --data data/synth --init checkpoints/best.pth \\
        --epochs 10 --out checkpoints/field/

`--out` can be an existing `synth.py` corpus: real pairs are added next to the
synthetic ones with a `real_` prefix, so one train command uses both.
`--repeat` writes each real print several times with a different crop and
rotation, because a handful of real prints next to thousands of synthetic ones
would otherwise barely register.
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import io
import json
import math
import random
import sys
from pathlib import Path
from typing import Iterable, List, Optional, Sequence, Tuple

from PIL import Image, ImageDraw

# Walls thinner than this on the stored picture still get a visible line in
# the mask, or the model is taught that faint walls are not walls.
MIN_MASK_STROKE = 2.0


def _decode_data_url(url: str) -> Optional[Image.Image]:
    if not url or not url.startswith('data:') or ',' not in url:
        return None
    try:
        raw = base64.b64decode(url.split(',', 1)[1])
        return Image.open(io.BytesIO(raw)).convert('RGB')
    except Exception:
        return None


def _num(v) -> Optional[float]:
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return f if math.isfinite(f) else None


def walls_from_truth(walls: Iterable) -> List[Tuple[float, float, float, float, float]]:
    """(x1, y1, x2, y2, thickness) for every usable wall, in sheet space."""
    out = []
    for w in walls or []:
        if not isinstance(w, dict):
            continue
        x1, y1, x2, y2 = (_num(w.get(k)) for k in ('x1', 'y1', 'x2', 'y2'))
        if None in (x1, y1, x2, y2):
            continue
        if math.hypot(x2 - x1, y2 - y1) < 1:
            continue
        t = _num(w.get('thickness')) or 0.0
        out.append((x1, y1, x2, y2, t))
    return out


def render_mask(
    size: Tuple[int, int],
    walls: Sequence[Tuple[float, float, float, float, float]],
    sx: float,
    sy: float,
) -> Image.Image:
    """Walls 255 on 0, the encoding `synth.py` writes and the model outputs."""
    mask = Image.new('L', size, 0)
    draw = ImageDraw.Draw(mask)
    s = (sx + sy) / 2
    for x1, y1, x2, y2, t in walls:
        width = max(MIN_MASK_STROKE, t * s)
        draw.line([(x1 * sx, y1 * sy), (x2 * sx, y2 * sy)], fill=255, width=int(round(width)))
        # Round the ends so corners meet instead of leaving notches.
        r = width / 2
        for (px, py) in ((x1 * sx, y1 * sy), (x2 * sx, y2 * sy)):
            draw.ellipse([px - r, py - r, px + r, py + r], fill=255)
    return mask


def variants(
    img: Image.Image, mask: Image.Image, n: int, seed: int,
) -> List[Tuple[Image.Image, Image.Image]]:
    """The print as-is, then n-1 crops and quarter turns of it."""
    out = [(img, mask)]
    rng = random.Random(seed)
    w, h = img.size
    for _ in range(max(0, n - 1)):
        a, b = img, mask
        # A crop between 60% and 100% of each side: the app reads whole sheets,
        # but a closer look at part of one still teaches what a wall looks like.
        f = rng.uniform(0.6, 1.0)
        cw, ch = max(8, int(w * f)), max(8, int(h * f))
        ox, oy = rng.randint(0, w - cw), rng.randint(0, h - ch)
        a, b = a.crop((ox, oy, ox + cw, oy + ch)), b.crop((ox, oy, ox + cw, oy + ch))
        turns = rng.randint(0, 3)
        if turns:
            a = a.rotate(90 * turns, expand=True, fillcolor=(255, 255, 255))
            b = b.rotate(90 * turns, expand=True, fillcolor=0)
        out.append((a, b))
    return out


def import_export(
    path: Path,
    out: Path,
    size: int,
    repeat: int,
    val_share: float,
) -> Tuple[int, int]:
    """Write every usable sheet in one export. Returns (sheets used, sheets skipped)."""
    data = json.loads(path.read_text(encoding='utf-8'))
    used = skipped = 0
    for sheet in data.get('sheets', []):
        truth = sheet.get('truth') or {}
        if not truth.get('userWallCount'):
            skipped += 1
            continue
        img = _decode_data_url(sheet.get('rasterDataUrl') or '')
        walls = walls_from_truth(truth.get('walls'))
        sw, sh = _num(sheet.get('width')), _num(sheet.get('height'))
        if img is None or not walls or not sw or not sh:
            skipped += 1
            continue

        mask = render_mask(img.size, walls, img.size[0] / sw, img.size[1] / sh)

        sheet_id = str(sheet.get('id') or hashlib.sha1(img.tobytes()).hexdigest())
        # Split by print, never by variant: a crop of a validation print in the
        # training set would make validation measure memory, not reading.
        digest = int(hashlib.sha1(sheet_id.encode()).hexdigest()[:8], 16)
        bucket = digest / 0xFFFFFFFF
        split = 'val' if bucket < val_share else 'train'
        (out / split / 'images').mkdir(parents=True, exist_ok=True)
        (out / split / 'masks').mkdir(parents=True, exist_ok=True)

        n = repeat if split == 'train' else 1
        for k, (a, b) in enumerate(variants(img, mask, n, seed=digest)):
            name = f'real_{sheet_id[:16]}_{k:03d}.png'
            a.convert('L').resize((size, size), Image.BILINEAR).save(out / split / 'images' / name)
            b.resize((size, size), Image.NEAREST).save(out / split / 'masks' / name)
        used += 1
    return used, skipped


def main(argv: Optional[Sequence[str]] = None) -> int:
    p = argparse.ArgumentParser(description='Real corrected prints -> wall training pairs')
    p.add_argument('exports', nargs='+', help='JSON files from "Export for training, with pictures"')
    p.add_argument('--out', required=True, help='Dataset root (a synth.py corpus, or a new folder)')
    p.add_argument('--size', type=int, default=512, help='Side of the saved square images')
    p.add_argument('--repeat', type=int, default=20, help='Variants written per training print')
    p.add_argument('--val-share', type=float, default=0.15, dest='val_share')
    args = p.parse_args(argv)

    out = Path(args.out)
    total_used = total_skipped = 0
    for e in args.exports:
        used, skipped = import_export(Path(e), out, args.size, args.repeat, args.val_share)
        print(f'{e}: {used} prints used, {skipped} skipped (untouched or no picture)')
        total_used += used
        total_skipped += skipped
    print(f'Total: {total_used} real prints written to {out}')
    return 0 if total_used else 1


if __name__ == '__main__':
    sys.exit(main())
