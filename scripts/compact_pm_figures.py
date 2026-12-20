#!/usr/bin/env python3
"""既に切り出した事例の図表の画像を、切り出しをやり直さずに色の数を絞って書き直す。

    python3 scripts/compact_pm_figures.py
    python3 scripts/compact_pm_figures.py --data data/ap --dir public/figures/ap/pm

読む物は `<dir>` の直下の PNG だけ（既定の dir は public/figures/<data の名前>/pm）。事例のファイルと問題冊子は読まない。
縦横の画素数を変えずに PNG のまま、すべての画素が灰色なら GRAY_LEVELS 以下の灰色に、色を含むなら COLORS 以下の色に絞る。
絞った画像と元の画像の画素ごとの色の成分の差の最大が MAX_DIFF を越えるか、ファイルが元より小さくならなければ元のまま残す。
切り出し（crop_pm_figures.py）も書き出す画像に同じ決まり（compacted）を当てる。
成功すると標準出力に軽くした数と元のまま残した数の JSON を 1 つ出す。
断るときは標準出力に断りの形を 1 行出し、終了の状態 1 で終え、どの画像も書き直さない。
"""
from __future__ import annotations

import argparse
import io
import json
import sys
from pathlib import Path

from PIL import Image, ImageChops

sys.path.insert(0, str(Path(__file__).resolve().parent / "lib"))
from tool_refusal import CODE, Refused, tool_error_line

GRAY_LEVELS = 16
COLORS = 256
MAX_DIFF = 16


def gray_levels(histogram: list[int], count: int) -> list[int]:
    present = [v for v in range(256) if histogram[v]]

    def groups(width: int) -> list[list[int]]:
        out: list[list[int]] = []
        for v in present:
            if not out or v > out[-1][0] + width:
                out.append([])
            out[-1].append(v)
        return out

    width = 0
    while len(groups(width)) > count:
        width += 1
    return [
        min(max(max(group, key=lambda v: histogram[v]), group[-1] - MAX_DIFF), group[0] + MAX_DIFF)
        for group in groups(width)
    ]


def indexed(index: Image.Image, colors: list[tuple[int, int, int]]) -> Image.Image:
    out = Image.frombytes("P", index.size, index.tobytes())
    out.putpalette([c for color in colors for c in color])
    return out


def reduced(rgb: Image.Image) -> Image.Image:
    r, g, b = rgb.split()
    if ImageChops.difference(r, g).getbbox() is None and ImageChops.difference(g, b).getbbox() is None:
        levels = gray_levels(r.histogram(), GRAY_LEVELS)
        lut = [min(range(len(levels)), key=lambda i: abs(levels[i] - v)) for v in range(256)]
        return indexed(r.point(lut), [(v, v, v) for v in levels])
    quantized = rgb.quantize(colors=COLORS, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
    palette = quantized.getpalette()
    used = [i for _, i in quantized.getcolors(256)]
    color_of = {i: tuple(palette[i * 3:i * 3 + 3]) for i in used}
    colors = sorted(set(color_of.values()))
    lut = [colors.index(color_of[i]) if i in color_of else 0 for i in range(256)]
    return indexed(Image.frombytes("L", quantized.size, quantized.tobytes()).point(lut), colors)


def compacted(png: bytes) -> bytes:
    rgb = Image.open(io.BytesIO(png)).convert("RGB")
    out = reduced(rgb)
    diff = max(high for _, high in ImageChops.difference(rgb, out.convert("RGB")).getextrema())
    buf = io.BytesIO()
    out.save(buf, "PNG", optimize=True)
    small = buf.getvalue()
    return small if diff <= MAX_DIFF and len(small) < len(png) else png


def readable(path: Path) -> None:
    try:
        with Image.open(path) as im:
            im.load()
    except (OSError, SyntaxError, ValueError) as e:
        raise Refused(CODE.INVALID_INPUT, f"{path} を画像として読めない（{e}）") from e


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", type=Path, default=Path("data/ap"), help="学びの置き場")
    ap.add_argument("--dir", type=Path, default=None, help="画像の置き場。既定は public/figures/<data の名前>/pm")
    args = ap.parse_args()
    folder = args.dir or Path("public/figures") / args.data.name / "pm"
    try:
        if not folder.is_dir():
            raise Refused(CODE.NOT_FOUND, f"画像の置き場 {folder} が無い")
        files = sorted(p for p in folder.iterdir() if p.suffix == ".png" and p.is_file())
        if not files:
            raise Refused(CODE.NOT_FOUND, f"画像の置き場 {folder} に PNG の画像が無い")
        for path in files:
            readable(path)
    except Refused as e:
        print(tool_error_line(e.code, e.reason))
        return 1
    compacted_count = 0
    for path in files:
        png = path.read_bytes()
        small = compacted(png)
        if small is not png:
            path.write_bytes(small)
            compacted_count += 1
            print(f"  {path}  {len(png)} -> {len(small)}", file=sys.stderr)
    print(json.dumps({"compacted": compacted_count, "kept": len(files) - compacted_count}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
