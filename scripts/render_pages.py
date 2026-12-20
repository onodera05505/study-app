#!/usr/bin/env python3
"""問題冊子 PDF のページを PNG 画像に書き出す。

問題冊子はスキャン画像のみでテキストを持たないため、読み取りはページ画像を
ビジョンモデルに渡す形で行う。その前段としてページを画像化する。

    python3 scripts/render_pages.py 2024r06                      # IT パスポート（data/ip）
    python3 scripts/render_pages.py --data data/fe 2019r01a       # 基本情報 科目A
    python3 scripts/render_pages.py 2024r06 --dpi 200 --out data/pages

    python3 scripts/render_pages.py --data data/ap --part pm 2025r07a   # 応用情報の午後

読む PDF は `<data>/pdfs`、書き出す先は `<data>/pages/<回>/pNNN.png`。
`--part pm` では、読む PDF は `<data>/pm/pdfs/<回>_<data の名前>_pm_qs.pdf`、書き出す先は `<data>/pm/pages/<回>/pNNN.png`。

埋め込み画像の実寸は 1432x2026px（≒175dpi 相当）なので、dpi を上げても
情報量は増えない。既定の 200dpi は元画像をわずかに上回る程度で、文字の
輪郭が潰れないようにするためのマージン。
"""

import argparse
import sys
from pathlib import Path

try:
    import fitz
except ImportError:
    sys.exit("PyMuPDF が必要です:  pip install pymupdf")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("exam", help="回の識別子。例: 2024r06, 2019h31h, 2025r07a")
    ap.add_argument("--data", default="data/ip", type=Path, help="対象のデータ置き場。応用情報は data/ap、基本情報は data/fe")
    ap.add_argument("--pdf-dir", default=None, type=Path, help="既定は <data>/pdfs")
    ap.add_argument("--out", default=None, type=Path, help="既定は <data>/pages")
    ap.add_argument("--dpi", type=int, default=200)
    ap.add_argument("--part", choices=["am", "pm"], default="am", help="時間区分。pm は午後の問題冊子を読み、午後の置き場に書き出す")
    args = ap.parse_args()
    part_root = args.data if args.part == "am" else args.data / "pm"
    args.pdf_dir = args.pdf_dir or part_root / "pdfs"
    args.out = args.out or part_root / "pages"

    if args.part == "pm":
        candidates = [f"{args.exam}_{args.data.name}_pm_qs.pdf"]
    else:
        code = args.pdf_dir.parent.name
        candidates = [f"{args.exam}_{code}_qs.pdf", f"{args.exam}_{code}_am_qs.pdf"]
    pdf_path = next((args.pdf_dir / n for n in candidates if (args.pdf_dir / n).exists()), None)
    if pdf_path is None:
        sys.exit(
            f"{args.pdf_dir} に {' / '.join(candidates)} がありません。"
            "先に fetch_pdfs.py（または fetch_pdfs_ap.py）を実行してください"
        )

    out_dir = args.out / args.exam
    out_dir.mkdir(parents=True, exist_ok=True)

    doc = fitz.open(pdf_path)
    for i, page in enumerate(doc, start=1):
        dest = out_dir / f"p{i:03d}.png"
        page.get_pixmap(dpi=args.dpi).save(dest)

    total = sum(f.stat().st_size for f in out_dir.glob("*.png"))
    print(f"{doc.page_count} 頁を {out_dir} に書き出しました ({total // 1024 // 1024} MB)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
