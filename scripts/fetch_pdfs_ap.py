#!/usr/bin/env python3
"""応用情報（午前）と基本情報（科目A＝旧午前）の過去問 PDF をダウンロードする。

    python3 scripts/fetch_pdfs_ap.py --recent 5
    python3 scripts/fetch_pdfs_ap.py --exams 2025r07a 2025r07h
    python3 scripts/fetch_pdfs_ap.py --exam fe --exams 2019r01a 2019h31h
    python3 scripts/fetch_pdfs_ap.py --recent 1 --origin http://127.0.0.1:8795   # 取りに行く先を差し替える（既定は IPA の公開の場所）

IT パスポートとは配布場所も命名も違うので、`fetch_pdfs.py` とは別にしてある。

- IT パスポート … CBT の公開問題ページ。回ごとに固定の URL
- 応用情報・基本情報 … 年度別ページの添付。添付ディレクトリ名が年度ごとに変わる
                  （例: nl10bi0000009lh8-att）ので、URL を組み立てられない。
                  **年度ページを読んでリンクを拾う**必要がある。

    python3 scripts/fetch_pdfs_ap.py --part pm --recent 3                # 応用情報の午後（data/ap/pm/pdfs）

ファイル名は `<年度><期>_<試験>_<時間区分>_<種別>.pdf`。`<試験>` は `--exam` の値（ap / fe）、
時間区分は `--part` の値（am / pm。既定は am）、期は h=春期 / a=秋期、
種別は qs=問題冊子 / ans=解答例 / cmnt=採点講評（午後だけ）。
午後を持つのは応用情報だけで、基本情報に午後を指定すると何も取りに行かずに断る。
採点講評がまだ年度ページに無い回は、問題冊子と解答例だけを取り、無い採点講評のファイルを名指す。

応用情報の午前は高度試験の午前Iと共通問題なので、これを潰すと IT ストラテジスト
などの午前I対策も兼ねる。基本情報の科目A は令和元年度秋期までが公開で、
令和2年度以降は CBT のため非公開（docs/基本情報を追加する.md）。

出典表示が必要な点は IT パスポートと同じ。docs/rules/BR-027.md を参照。
"""

import argparse
import re
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent / "lib"))
from tool_refusal import CODE, tool_error_line

ORIGIN = "https://www.ipa.go.jp"
INDEX_PATH = "/shiken/mondai-kaiotu/index.html"
KINDS = {"am": ("qs", "ans"), "pm": ("qs", "ans", "cmnt")}
EXAMS_WITH_PM = ("ap",)
UA = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/125.0 Safari/537.36"
)


def get(url: str) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req) as res:
        return res.read().decode("utf-8", errors="replace")


def list_year_pages(origin: str) -> list[str]:
    """年度別ページの URL を新しい順に返す。"""
    html = get(origin + INDEX_PATH)
    paths = re.findall(r'href="(/shiken/mondai-kaiotu/(\d{4}[hr]\d{2})\.html)"', html)
    seen: dict[str, str] = {}
    for path, year in paths:
        seen.setdefault(year, origin + path)
    return [seen[y] for y in sorted(seen, reverse=True)]


def list_part_pdfs(year_url: str, exam: str, origin: str, part: str) -> list[tuple[str, str]]:
    """年度ページから、その試験のその時間区分の PDF を拾う。戻り値は (ファイル名, URL)。

    ファイル名の頭が `2025r07a` のような、期まで含んだ試験ID。
    """
    html = get(year_url)
    found: dict[str, str] = {}
    pattern = r'"(/shiken/mondai-kaiotu/[^"]*?_%s_%s_(?:%s)\.pdf)"' % (re.escape(exam), part, "|".join(KINDS[part]))
    for path in re.findall(pattern, html):
        name = path.rsplit("/", 1)[-1]
        found[name] = origin + path
    return sorted(found.items())


def exam_id(filename: str) -> str:
    """`2025r07a_ap_am_qs.pdf` → `2025r07a`"""
    return filename.split("_", 1)[0]


def missing_kinds(wanted: list[tuple[str, str]], exams: list[str], exam: str, part: str) -> list[str]:
    """選んだ回のうち、年度ページに無かった種別のファイル名。"""
    have = {name for name, _ in wanted}
    return [
        f"{e}_{exam}_{part}_{kind}.pdf"
        for e in exams
        for kind in KINDS[part]
        if f"{e}_{exam}_{part}_{kind}.pdf" not in have
    ]


def download(item: tuple[str, str], out_dir: Path) -> tuple[str, str]:
    name, url = item
    dest = out_dir / name
    if dest.exists():
        return name, "skip"
    try:
        req = urllib.request.Request(url, headers={"User-Agent": UA})
        with urllib.request.urlopen(req) as res:
            body = res.read()
    except Exception as e:
        return name, f"error: {e}"
    dest.write_bytes(body)
    return name, f"{len(body) // 1024} KB"


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--exam", default="ap", help="試験コード。ap=応用情報 午前 / fe=基本情報 科目A")
    ap.add_argument("--out", type=Path, default=None, help="既定は data/<試験コード>/pdfs")
    ap.add_argument("--recent", type=int, default=5, help="新しい方から何回ぶん取るか")
    ap.add_argument("--exams", nargs="*", help="試験ID を直接指定する（例: 2025r07a）")
    ap.add_argument("--origin", default=ORIGIN, help="取りに行く先（スキーム://ホスト）。既定は IPA の公開の場所")
    ap.add_argument("--part", choices=sorted(KINDS), default="am", help="時間区分。am=午前（科目A） / pm=午後（応用情報だけ）")
    args = ap.parse_args()
    origin = args.origin.rstrip("/")
    if not re.fullmatch(r"[a-z]{2,8}", args.exam):
        print(f"--exam は英小文字の試験コード（ap / fe）: {args.exam}", file=sys.stderr)
        return 1
    if args.part == "pm" and args.exam not in EXAMS_WITH_PM:
        print(tool_error_line(CODE.INVALID_INPUT, f"試験 {args.exam} に午後は無い（午後を持つのは {', '.join(EXAMS_WITH_PM)}）"))
        return 1
    if args.out is None:
        args.out = Path(f"data/{args.exam}/pdfs") if args.part == "am" else Path(f"data/{args.exam}/pm/pdfs")
    args.out.mkdir(parents=True, exist_ok=True)

    wanted: list[tuple[str, str]] = []
    exams: list[str] = []
    for year_url in list_year_pages(origin):
        for name, url in list_part_pdfs(year_url, args.exam, origin, args.part):
            eid = exam_id(name)
            if args.exams and eid not in args.exams:
                continue
            if not args.exams and eid not in exams and len(exams) >= args.recent:
                continue
            if eid not in exams:
                exams.append(eid)
            wanted.append((name, url))
        if not args.exams and len(exams) >= args.recent:
            break

    if not wanted:
        print("対象の PDF が見つかりませんでした。")
        return 1

    print(f"{len(exams)} 回分 / {len(wanted)} ファイルを {args.out} に取得します")
    for e in exams:
        print(f"  - {e}")

    not_yet = missing_kinds(wanted, exams, args.exam, args.part) if args.part == "pm" else []
    for name in not_yet:
        print(f"  {name:<30} 年度ページにまだ無いので取らない")

    failed = []
    with ThreadPoolExecutor(max_workers=4) as pool:
        for name, status in pool.map(lambda i: download(i, args.out), wanted):
            print(f"  {name:<30} {status}")
            if status.startswith("error"):
                failed.append(name)

    if failed:
        print(f"\n{len(failed)} 件が失敗しました: {failed}", file=sys.stderr)
        return 1
    print("\n完了")
    return 0


if __name__ == "__main__":
    sys.exit(main())
