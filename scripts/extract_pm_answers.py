#!/usr/bin/env python3
"""午後の解答例の PDF から、設問の葉の ID を鍵にした回の解答例のファイルを作る。

    python3 scripts/extract_pm_answers.py 2025r07a
    python3 scripts/extract_pm_answers.py 2025r07a --data data/ap --pdf-dir data/ap/pm/pdfs --out data/ap/pm/answers/2025r07a.json

読む物は `<pdf-dir>/<回>_<data の名前>_pm_ans.pdf`（文字の層を読む）、書き出す物は `<data>/pm/answers/<回>.json`。
設問の ID は事例のファイルと同じく、問番号・設問・小問・空欄の記号から作る。
空欄の記号は英小文字の並びと、答えを添えたカタカナ 1 字（プログラムの空欄）。回のすべての問番号の解答例を書き出す。
解答例の欄に「・」で並べた答えと「又は」でつないだ答えは、1 つ目を解答例、残りを別解にする。
備考の欄の文（順不同など）は、縦に重なる行の設問の葉の note にする。
空欄の記号でない呼び名（通過前・(L1)・① など）で分けた答えは、親の設問の葉に「呼び名：答え」を並べた 1 つの答えにまとめ、
文字の無い答え（図で描かれた答え）は書き出さず、どちらも標準出力の JSON に挙げる。
断るときは標準出力に断りの形を 1 行出し、終了の状態 1 で終え、何も書き出さない。
"""
from __future__ import annotations

import argparse
import json
import re
import sys
import unicodedata
from pathlib import Path
from typing import NamedTuple

sys.path.insert(0, str(Path(__file__).resolve().parent / "lib"))
from tool_refusal import CODE, Refused, tool_error_line

try:
    import fitz
except ImportError:
    sys.exit("PyMuPDF が必要です:  pip install pymupdf")

ROW_TOLERANCE = 3
CELL_GAP = 4
REMARK_SLACK = 35
SUPERSCRIPT = str.maketrans("0123456789", "⁰¹²³⁴⁵⁶⁷⁸⁹")
PROBLEM = re.compile(r"^問\s*([0-9]{1,2})$")
QUESTION = re.compile(r"^設問\s*([0-9]+)\s*")
SUB = re.compile(r"^[(]([0-9]+)[)]\s*")
BLANK = re.compile(r"^[a-z]{1,2}$")
KANA_BLANK = re.compile(r"^[ア-ン]$")
INLINE_BLANK = re.compile(r"^([a-z]{1,2})\s+(\S.*)$")
OR = re.compile(r"\s+又は\s+")
SKIP = (
    re.compile(r"^[0-9]+/[0-9]+$"),
    re.compile(r"^©"),
    re.compile(r"試験\s*解答例$"),
    re.compile(r"^午後試験$"),
    re.compile(r"^出題趣旨$"),
)


def nfkc_head(text: str) -> str:
    m = re.match(r"^[設問問\s0-9０-９(（)）]*", text)
    head = m.group(0) if m else ""
    return unicodedata.normalize("NFKC", head) + text[len(head):]


class Row(NamedTuple):
    y0: float
    y1: float
    cells: list[str]


class Remark(NamedTuple):
    y0: float
    y1: float
    text: str


def page_rows(page) -> tuple[list[Row], list[Remark]]:
    spans = []
    for block in page.get_text("dict")["blocks"]:
        for line in block.get("lines", []):
            for s in line["spans"]:
                if s["text"].strip():
                    spans.append((s["bbox"], s["size"], s["text"].strip()))
    spans.sort(key=lambda s: (round(s[0][1]), s[0][0]))
    rows: list[list[tuple]] = []
    for span in spans:
        if rows and abs(rows[-1][0][0][1] - span[0][1]) <= ROW_TOLERANCE:
            rows[-1].append(span)
        else:
            rows.append([span])
    remark_x = None
    out: list[Row] = []
    remarks: list[Remark] = []
    for row in rows:
        row.sort(key=lambda s: s[0][0])
        size = max(s[1] for s in row)
        cells: list[list] = []
        for bbox, sz, text in row:
            sup = sz < size * 0.8
            if sup and text.isdigit():
                text = text.translate(SUPERSCRIPT)
            elif sup:
                text = "^" + text
            if cells and (sup or bbox[0] - cells[-1][2] <= CELL_GAP):
                cells[-1][1] += text
                cells[-1][2] = bbox[2]
            else:
                cells.append([bbox[0], text, bbox[2]])
        texts = [c[1] for c in cells]
        if "設問" in texts and "備考" in texts:
            remark_x = cells[texts.index("備考")][0]
            continue
        y0 = min(s[0][1] for s in row)
        y1 = max(s[0][3] for s in row)
        body = []
        for x, text, _ in cells:
            if remark_x is not None and x >= remark_x - REMARK_SLACK:
                remarks.append(Remark(y0, y1, text))
            else:
                body.append(text)
        if body:
            out.append(Row(y0, y1, body))
    return out, remarks


class Leaf:
    def __init__(self, item_id: str):
        self.item_id = item_id
        self.answers: list[str] = []
        self.parts: list[tuple[str, list[str]]] = []
        self.notes: list[str] = []

    def target(self) -> list[str]:
        return self.parts[-1][1] if self.parts else self.answers

    def add(self, text: str) -> None:
        target = self.target()
        if text.startswith("・"):
            target.append(text[1:].strip())
        elif target:
            target[-1] += text
        else:
            target.append(text)

    def note(self, text: str) -> None:
        if text not in self.notes:
            self.notes.append(text)

    def example(self) -> dict | None:
        example = self.texts()
        if example is not None and self.notes:
            example["note"] = "　".join(self.notes)
        return example

    def texts(self) -> dict | None:
        if self.parts:
            heads = [(label, split_or(texts)) for label, texts in self.parts]
            if any(not alts for _, alts in heads):
                return None
            first = "　".join(f"{label}：{alts[0]}" for label, alts in heads)
            others = []
            for i, (label, alts) in enumerate(heads):
                for alt in alts[1:]:
                    others.append("　".join(f"{lb}：{alt if j == i else a[0]}" for j, (lb, a) in enumerate(heads)))
            return {"text": first, "alternatives": others}
        alts = split_or(self.answers)
        if not alts:
            return None
        return {"text": alts[0], "alternatives": alts[1:]}


def join_cells(cells: list[str]) -> str:
    return "".join(f" {c} " if c == "又は" else c for c in cells)


def split_or(texts: list[str]) -> list[str]:
    out: list[str] = []
    for t in texts:
        out.extend(p.strip() for p in OR.split(t) if p.strip())
    return out


class Reader:
    def __init__(self, exam: str):
        self.exam = exam
        self.leaves: dict[str, Leaf] = {}
        self.problem: int | None = None
        self.question: int | None = None
        self.sub: int | None = None
        self.leaf: Leaf | None = None

    def item_id(self, blank: str | None) -> str:
        parts = [f"{self.exam}-pm{self.problem:02d}", f"s{self.question}"]
        if self.sub is not None:
            parts.append(str(self.sub))
        if blank:
            parts.append(blank)
        return "-".join(parts)

    def open_leaf(self, blank: str | None) -> Leaf:
        item_id = self.item_id(blank)
        self.leaf = self.leaves.setdefault(item_id, Leaf(item_id))
        return self.leaf

    def row(self, cells: list[str]) -> None:
        if len(cells) == 1 and PROBLEM.match(nfkc_head(cells[0])):
            self.problem = int(PROBLEM.match(nfkc_head(cells[0])).group(1))
            self.question = self.sub = None
            self.leaf = None
            return
        if self.problem is None:
            return
        cells = list(cells)
        prefixed = False
        while cells:
            head = nfkc_head(cells[0])
            m = QUESTION.match(head) or SUB.match(head)
            if not m:
                break
            if m.re is QUESTION:
                self.question, self.sub = int(m.group(1)), None
            else:
                self.sub = int(m.group(1))
            prefixed = True
            rest = head[m.end():].strip()
            cells = [rest] + cells[1:] if rest else cells[1:]
        if self.question is None:
            return
        if len(cells) == 1 and INLINE_BLANK.match(cells[0]):
            m = INLINE_BLANK.match(cells[0])
            cells = [m.group(1), m.group(2)]
        if len(cells) >= 2 or (len(cells) == 1 and BLANK.match(cells[0])):
            label, answer = cells[0], join_cells(cells[1:])
            if BLANK.match(label) or (answer and KANA_BLANK.match(label)):
                leaf = self.open_leaf(label)
            else:
                leaf = self.leaf if (self.leaf and not prefixed and self.leaf.parts) else self.open_leaf(None)
                leaf.parts.append((label, []))
            if answer:
                leaf.add(answer)
            return
        if prefixed:
            leaf = self.open_leaf(None)
            if cells:
                leaf.add(cells[0])
            return
        if cells and self.leaf is not None:
            self.leaf.add(cells[0])


def read_answers(pdf: Path, exam: str) -> tuple[dict, list[str], list[str]]:
    doc = fitz.open(pdf)
    if not any(page.get_text().strip() for page in doc):
        raise Refused(CODE.INVALID_INPUT, f"解答例の PDF {pdf} に文字の層が無い（担当がページ画像から同じ形で書く）")
    reader = Reader(exam)
    for page in doc:
        rows, remarks = page_rows(page)
        for row in rows:
            if any(p.search(row.cells[0]) for p in SKIP):
                continue
            reader.row(row.cells)
            if reader.leaf is None:
                continue
            for remark in remarks:
                if remark.y0 < row.y1 and row.y0 < remark.y1:
                    reader.leaf.note(remark.text)
    answers: dict[str, dict] = {}
    combined: list[str] = []
    no_text: list[str] = []
    for item_id, leaf in reader.leaves.items():
        example = leaf.example()
        if example is None:
            no_text.append(item_id)
            continue
        answers[item_id] = example
        if leaf.parts:
            combined.append(item_id)
    if not answers:
        raise Refused(CODE.INVALID_INPUT, f"解答例の PDF {pdf} から設問ごとの解答例が 1 つも読めない")
    return answers, combined, no_text


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("exam", help="回の ID（例 2025r07a）")
    ap.add_argument("--data", type=Path, default=Path("data/ap"), help="学びの置き場")
    ap.add_argument("--pdf-dir", type=Path, default=None, help="既定は <data>/pm/pdfs")
    ap.add_argument("--out", type=Path, default=None, help="既定は <data>/pm/answers/<回>.json")
    args = ap.parse_args()
    pdf_dir = args.pdf_dir or args.data / "pm" / "pdfs"
    out = args.out or args.data / "pm" / "answers" / f"{args.exam}.json"
    pdf = pdf_dir / f"{args.exam}_{args.data.name}_pm_ans.pdf"
    try:
        if not pdf.is_file():
            raise Refused(CODE.NOT_FOUND, f"回 {args.exam} の解答例の PDF {pdf} が無い")
        answers, combined, no_text = read_answers(pdf, args.exam)
    except Refused as e:
        print(tool_error_line(e.code, e.reason))
        return 1
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps({"exam": args.exam, "answers": answers}, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"{len(answers)} 個の設問の葉の解答例を {out} に書き出しました", file=sys.stderr)
    print(json.dumps({"answers": len(answers), "combined": combined, "no_text": no_text}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
