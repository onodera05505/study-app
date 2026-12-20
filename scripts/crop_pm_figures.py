#!/usr/bin/env python3
"""回の事例のファイルの事例の図表を、午後の問題冊子のページから切り出す。

    python3 scripts/crop_pm_figures.py 2025r07a
    python3 scripts/crop_pm_figures.py 2025r07a --data data/ap --pdf-dir data/ap/pm/pdfs --out public/figures/ap/pm --dpi 200

読む物は `<data>/pm/cases/<回>_pm<NN>.json` と `<pdf-dir>/<回>_<data の名前>_pm_qs.pdf`、
書き出す物は `<out>/<事例の ID>-<事例の図表の ID>.png`（既定の out は public/figures/<data の名前>/pm）。
切り出す範囲（box）を持つ事例の図表だけを画像にし、文字の表だけを持つ物は画像にしない。
書き出す画像には軽くする道具（compact_pm_figures.py）と同じ色の数の絞り方を当てる。
成功すると標準出力に書き出した画像の名前の JSON を 1 つ出す。
断るときは標準出力に断りの形を 1 行出し、終了の状態 1 で終え、何も書き出さない。
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.path.insert(0, str(Path(__file__).resolve().parent / "lib"))
from tool_refusal import CODE, Refused, tool_error_line
from merge_pm_cases import case_files, read_cases
from compact_pm_figures import compacted

try:
    import fitz
except ImportError:
    sys.exit("PyMuPDF が必要です:  pip install pymupdf")

MARGIN = 0.01


def clips(cases: list[dict], doc, booklet: Path) -> list[tuple[str, int, tuple[float, float, float, float]]]:
    out = []
    for case in cases:
        for fig in case["figures"]:
            if "box" not in fig:
                continue
            name = f"{case['id']}-{fig['id']}"
            if not 1 <= fig["page"] <= doc.page_count:
                raise Refused(CODE.INVALID_INPUT, f"{name} のページ {fig['page']} が問題冊子 {booklet}（{doc.page_count} ページ）に無い")
            box = fig["box"]
            out.append((name, fig["page"] - 1, (
                max(0.0, box["x0"] - MARGIN), max(0.0, box["y0"] - MARGIN),
                min(1.0, box["x1"] + MARGIN), min(1.0, box["y1"] + MARGIN),
            )))
    return out


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("exam", help="回の ID（例 2025r07a）")
    ap.add_argument("--data", type=Path, default=Path("data/ap"), help="学びの置き場")
    ap.add_argument("--pdf-dir", type=Path, default=None, help="既定は <data>/pm/pdfs")
    ap.add_argument("--out", type=Path, default=None, help="既定は public/figures/<data の名前>/pm")
    ap.add_argument("--dpi", type=int, default=200)
    args = ap.parse_args()
    cases_dir = args.data / "pm" / "cases"
    pdf_dir = args.pdf_dir or args.data / "pm" / "pdfs"
    out = args.out or Path("public/figures") / args.data.name / "pm"
    booklet = pdf_dir / f"{args.exam}_{args.data.name}_pm_qs.pdf"
    try:
        if not case_files(cases_dir, args.exam):
            raise Refused(CODE.NOT_FOUND, f"{cases_dir} に回 {args.exam} の事例のファイル（{args.exam}_pm<NN>.json）が無い")
        if not booklet.is_file():
            raise Refused(CODE.NOT_FOUND, f"回 {args.exam} の午後の問題冊子 {booklet} が無い")
        cases = read_cases(cases_dir, args.exam)
        doc = fitz.open(booklet)
        wanted = clips(cases, doc, booklet)
    except Refused as e:
        print(tool_error_line(e.code, e.reason))
        return 1
    out.mkdir(parents=True, exist_ok=True)
    written = []
    for name, pno, (x0, y0, x1, y1) in wanted:
        page = doc[pno]
        r = page.rect
        clip = fitz.Rect(r.width * x0, r.height * y0, r.width * x1, r.height * y1)
        dest = out / f"{name}.png"
        dest.write_bytes(compacted(page.get_pixmap(clip=clip, dpi=args.dpi).tobytes("png")))
        written.append(dest.name)
        print(f"  {dest}", file=sys.stderr)
    print(json.dumps({"figures": written}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
