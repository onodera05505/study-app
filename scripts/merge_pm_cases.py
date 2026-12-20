#!/usr/bin/env python3
"""担当が書いた午後の読み取りの結果を、回の事例ごとのファイルにまとめる。

    python3 scripts/merge_pm_cases.py 2025r07a
    python3 scripts/merge_pm_cases.py 2025r07a --data data/ap --extracted-dir data/ap/pm/extracted --out-dir data/ap/pm/cases

読む物は `<data>/pm/extracted/<回>_pm<NN>-<MM>.json`、書き出す物は `<data>/pm/cases/<回>_pm<NN>.json`。
事例の ID は回と問番号、設問の ID は設問・小問・空欄の記号（英小文字の並びか、プログラムの空欄ではカタカナ 1 字）から作り、並び順から採らない。
成功すると標準出力に書き出した事例の ID と午後の読み取りの結果に無い問番号の JSON を 1 つ出す。
断るときは標準出力に断りの形を 1 行出し、終了の状態 1 で終え、何も書き出さない。
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import NamedTuple

sys.path.insert(0, str(Path(__file__).resolve().parent / "lib"))
from tool_refusal import CODE, Refused, tool_error_line

PM_NUMBERS = range(1, 12)
EXAM_ID = re.compile(r"^[0-9]{4}[hr][0-9]{2}[aho]$")
CASE_ID = re.compile(r"^[0-9]{4}[hr][0-9]{2}[aho]-pm(0[1-9]|1[01])$")
ITEM_ID = re.compile(r"^[0-9]{4}[hr][0-9]{2}[aho]-pm(0[1-9]|1[01])-s[0-9]+(-[0-9]+)?(-([a-z]+|[ア-ン]))?$")
FIELD_CODE = re.compile(r"^[a-z][a-z0-9_]*$")
FIGURE_ID = re.compile(r"^(fig|tbl)[0-9]+(_[0-9]+)?$")
FIGURE_LABEL = re.compile(r"^[図表][0-9]+$")
CHOICE_KEY = re.compile(r"^[ア-ン]$")
NUMBER_KEY = re.compile(r"^[0-9]+$")
BLANK_KEY = re.compile(r"^([a-z]+|[ア-ン])$")
ANSWER_FORMS = ("choice", "blank", "text", "number")
CHOOSE_RULES = ("one", "many")
CASE_FIELDS = ("number", "field", "title", "body", "figures", "modified", "notes")
ITEM_FIELDS = ("label", "prompt", "answer_form", "char_limit", "choices", "choose")


class Unreadable(ValueError):
    pass


class PmExtracted(NamedTuple):
    path: Path
    cases: list[dict]


def read_json(path: Path):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as e:
        raise Unreadable(f"JSON として読めない（{e}）")


def need(cond: bool, what: str) -> None:
    if not cond:
        raise Unreadable(what)


def is_text(v) -> bool:
    return isinstance(v, str) and v != ""


def is_int(v, low: int = 1) -> bool:
    return isinstance(v, int) and not isinstance(v, bool) and v >= low


def check_keys(obj: dict, allowed: tuple[str, ...], where: str) -> None:
    extra = sorted(set(obj) - set(allowed))
    need(not extra, f"{where} に形の外の欄 {extra} がある")


def check_figure(fig, where: str) -> None:
    need(isinstance(fig, dict), f"{where} がオブジェクトでない")
    check_keys(fig, ("id", "label", "page", "box", "table_md", "description"), where)
    need(isinstance(fig.get("id"), str) and bool(FIGURE_ID.match(fig["id"])), f"{where} の id が fign か tbln（ページをまたぐ 2 つ目以降は _2・_3 付き）でない")
    need(isinstance(fig.get("label"), str) and bool(FIGURE_LABEL.match(fig["label"])), f"{where} の label が図n か表n でない")
    need(is_int(fig.get("page")), f"{where} の page が 1 以上の整数でない")
    need(is_text(fig.get("description")), f"{where} の description が空")
    need("box" in fig or "table_md" in fig, f"{where} が box も table_md も持たない")
    if "table_md" in fig:
        need(is_text(fig["table_md"]), f"{where} の table_md が空")
    if "box" in fig:
        box = fig["box"]
        need(isinstance(box, dict) and sorted(box) == ["x0", "x1", "y0", "y1"], f"{where} の box が x0・y0・x1・y1 の形でない")
        for k in ("x0", "y0", "x1", "y1"):
            v = box[k]
            need(isinstance(v, (int, float)) and not isinstance(v, bool) and 0 <= v <= 1, f"{where} の box の {k} が 0〜1 でない")
        need(box["x0"] < box["x1"] and box["y0"] < box["y1"], f"{where} の box の範囲が空")


def check_item_fields(node: dict, where: str) -> None:
    need(is_text(node.get("label")), f"{where} の label が空")
    if "prompt" in node:
        need(is_text(node["prompt"]), f"{where} の prompt が空")
    if "answer_form" in node:
        need(node["answer_form"] in ANSWER_FORMS, f"{where} の answer_form が {'・'.join(ANSWER_FORMS)} のどれでもない")
    if "char_limit" in node:
        need(node["char_limit"] is None or is_int(node["char_limit"]), f"{where} の char_limit が 1 以上の整数か null でない")
    if "choices" in node:
        ch = node["choices"]
        need(isinstance(ch, dict) and all(CHOICE_KEY.match(k) and is_text(v) for k, v in ch.items()),
             f"{where} の choices が記号（ア〜ン）を鍵にした空でない文でない")
    if "choose" in node:
        need(node["choose"] in CHOOSE_RULES, f"{where} の choose が {'・'.join(CHOOSE_RULES)} のどれでもない")
    leaf = "children" not in node
    if leaf:
        need("answer_form" in node, f"{where} は設問の葉なのに answer_form が無い")
        if node["answer_form"] == "text":
            need("char_limit" in node, f"{where} は記述の設問の葉なのに char_limit が無い")


def segment(key: str, depth: int, where: str) -> str:
    if depth == 0:
        need(bool(NUMBER_KEY.match(key)), f"{where} の key {key!r} が設問の番号（数字）でない")
        return f"-s{int(key)}"
    need(depth <= 2, f"{where} が設問・小問・空欄より深い")
    if NUMBER_KEY.match(key):
        need(depth == 1, f"{where} の key {key!r} が空欄の記号でない（小問の下の段は空欄の記号）")
        return f"-{int(key)}"
    need(bool(BLANK_KEY.match(key)), f"{where} の key {key!r} が小問の番号か空欄の記号でない")
    return f"-{key}"


def extracted_items(nodes, prefix: str, depth: int, where: str, after_blank: bool = False) -> list[dict]:
    need(isinstance(nodes, list) and len(nodes) > 0, f"{where} の設問の並びが空")
    out: list[dict] = []
    seen: set[str] = set()
    for i, node in enumerate(nodes):
        at = f"{where}[{i}]"
        need(isinstance(node, dict), f"{at} がオブジェクトでない")
        check_keys(node, ("key",) + ITEM_FIELDS + ("children",), at)
        need(isinstance(node.get("key"), str), f"{at} に key が無い")
        need(not after_blank, f"{at} が空欄の記号の下にある")
        seg = segment(node["key"], depth, at)
        item_id = prefix + seg
        need(item_id not in seen, f"{at} の key {node['key']!r} が同じ段で重なる")
        seen.add(item_id)
        check_item_fields(node, at)
        item = {"id": item_id, **{k: node[k] for k in ITEM_FIELDS if k in node}}
        if "children" in node:
            blank = depth > 0 and not NUMBER_KEY.match(node["key"])
            item["children"] = extracted_items(node["children"], item_id, depth + 1, f"{at}.children", blank)
        out.append(item)
    return out


def check_case_fields(case: dict, where: str) -> None:
    need(is_int(case.get("number")) and case["number"] in PM_NUMBERS, f"{where} の number が 1〜11 でない")
    need(isinstance(case.get("field"), str) and bool(FIELD_CODE.match(case["field"])), f"{where} の field が分野のコードの形でない")
    need(is_text(case.get("title")), f"{where} の title が空")
    need(is_text(case.get("body")), f"{where} の body が空")
    need(isinstance(case.get("figures"), list), f"{where} の figures が並びでない")
    for j, fig in enumerate(case["figures"]):
        check_figure(fig, f"{where}.figures[{j}]")
    need(isinstance(case.get("modified"), bool), f"{where} の modified が真偽でない")
    if "notes" in case:
        need(isinstance(case["notes"], str), f"{where} の notes が文字列でない")


def case_from_extracted(exam: str, raw: dict, where: str) -> dict:
    need(isinstance(raw, dict), f"{where} がオブジェクトでない")
    check_keys(raw, CASE_FIELDS + ("items",), where)
    check_case_fields(raw, where)
    case_id = f"{exam}-pm{raw['number']:02d}"
    case = {"id": case_id, "exam": exam, **{k: raw[k] for k in CASE_FIELDS if k in raw}}
    case["items"] = extracted_items(raw.get("items"), case_id, 0, f"{where}.items")
    return case


def read_extracted(path: Path, exam: str) -> list[dict]:
    """午後の読み取りの結果 1 つを読み、事例のファイルの形にした事例の並びを返す。形として読めなければ Unreadable。"""
    raw = read_json(path)
    need(isinstance(raw, dict), "オブジェクトでない")
    check_keys(raw, ("exam", "cases"), "最上位")
    need(isinstance(raw.get("exam"), str) and bool(EXAM_ID.match(raw["exam"])), "exam が回の ID の形でない")
    need(raw["exam"] == exam, f"exam {raw['exam']} が指定した回 {exam} でない")
    need(isinstance(raw.get("cases"), list) and len(raw["cases"]) > 0, "cases が空")
    cases = [case_from_extracted(exam, c, f"cases[{i}]") for i, c in enumerate(raw["cases"])]
    numbers = [c["number"] for c in cases]
    dup = sorted({n for n in numbers if numbers.count(n) > 1})
    need(not dup, f"同じ問番号 {dup} の事例が 2 つある")
    return cases


def case_items(nodes, prefix: str, depth: int, where: str, after_blank: bool = False) -> None:
    need(isinstance(nodes, list) and len(nodes) > 0, f"{where} の設問の並びが空")
    for i, node in enumerate(nodes):
        at = f"{where}[{i}]"
        need(isinstance(node, dict), f"{at} がオブジェクトでない")
        check_keys(node, ("id",) + ITEM_FIELDS + ("children",), at)
        item_id = node.get("id")
        need(isinstance(item_id, str) and bool(ITEM_ID.match(item_id)), f"{at} の id が設問の ID の形でない")
        need(not after_blank, f"{at} が空欄の記号の下にある")
        last = item_id[len(prefix):] if item_id.startswith(prefix + "-") else ""
        need(last != "" and "-" not in last[1:], f"{at} の id {item_id} が親 {prefix} の下の 1 段でない")
        check_item_fields(node, at)
        if "children" in node:
            blank = depth > 0 and not NUMBER_KEY.match(last[1:])
            case_items(node["children"], item_id, depth + 1, f"{at}.children", blank)


def read_case(path: Path) -> dict:
    """事例のファイル 1 つを読み、形を確かめて返す。形として読めなければ Unreadable。"""
    case = read_json(path)
    need(isinstance(case, dict), "オブジェクトでない")
    check_keys(case, ("id", "exam") + CASE_FIELDS + ("items",), "最上位")
    need(isinstance(case.get("exam"), str) and bool(EXAM_ID.match(case["exam"])), "exam が回の ID の形でない")
    check_case_fields(case, "最上位")
    need(case.get("id") == f"{case['exam']}-pm{case['number']:02d}", "id が回と問番号から作った事例の ID でない")
    case_items(case.get("items"), case["id"], 0, "items")
    return case


def leaf_ids(items: list[dict]) -> list[str]:
    out: list[str] = []
    for item in items:
        if "children" in item:
            out.extend(leaf_ids(item["children"]))
        else:
            out.append(item["id"])
    return out


def case_files(cases_dir: Path, exam: str | None = None) -> list[Path]:
    pattern = f"{exam}_pm*.json" if exam else "*_pm*.json"
    return sorted(p for p in cases_dir.glob(pattern) if re.fullmatch(r"[0-9]{4}[hr][0-9]{2}[aho]_pm[0-9]{2}\.json", p.name))


def read_cases(cases_dir: Path, exam: str | None = None) -> list[dict]:
    """事例のファイルを読む。1 つも無ければ NOT_FOUND、形として読めない物があれば INVALID_INPUT で断る。"""
    files = case_files(cases_dir, exam)
    if not files:
        what = f"回 {exam} の" if exam else ""
        raise Refused(CODE.NOT_FOUND, f"{cases_dir} に{what}事例のファイル（<回>_pm<NN>.json）が無い")
    cases = []
    for path in files:
        try:
            cases.append(read_case(path))
        except Unreadable as e:
            raise Refused(CODE.INVALID_INPUT, f"事例のファイル {path} が形として読めない（{e}）")
    return cases


def merge(exam: str, extracted_dir: Path) -> tuple[list[dict], list[int]]:
    files = sorted(extracted_dir.glob(f"{exam}_pm*.json"))
    if not files:
        raise Refused(CODE.NOT_FOUND, f"{extracted_dir} に回 {exam} の午後の読み取りの結果（{exam}_pm<NN>-<MM>.json）が無い")
    found: list[PmExtracted] = []
    for path in files:
        try:
            found.append(PmExtracted(path, read_extracted(path, exam)))
        except Unreadable as e:
            raise Refused(CODE.INVALID_INPUT, f"午後の読み取りの結果 {path} が形として読めない（{e}）")
    owners: dict[int, list[Path]] = {}
    for path, cases in found:
        for case in cases:
            owners.setdefault(case["number"], []).append(path)
    clash = {n: ps for n, ps in sorted(owners.items()) if len(ps) > 1}
    if clash:
        detail = "、".join(f"問{n}（{'・'.join(str(p) for p in ps)}）" for n, ps in clash.items())
        raise Refused(CODE.CONFLICT, f"2 つ以上の午後の読み取りの結果が同じ問番号の事例を持つ: {detail}")
    merged = sorted((c for _, cases in found for c in cases), key=lambda c: c["number"])
    missing = [n for n in PM_NUMBERS if n not in owners]
    return merged, missing


def write_cases(out_dir: Path, exam: str, cases: list[dict]) -> list[str]:
    out_dir.mkdir(parents=True, exist_ok=True)
    written = []
    for case in cases:
        path = out_dir / f"{exam}_pm{case['number']:02d}.json"
        path.write_text(json.dumps(case, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        written.append(str(path))
    return written


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("exam", help="回の ID（例 2025r07a）")
    ap.add_argument("--data", type=Path, default=Path("data/ap"), help="学びの置き場")
    ap.add_argument("--extracted-dir", type=Path, default=None, help="既定は <data>/pm/extracted")
    ap.add_argument("--out-dir", type=Path, default=None, help="既定は <data>/pm/cases")
    args = ap.parse_args()
    extracted_dir = args.extracted_dir or args.data / "pm" / "extracted"
    out_dir = args.out_dir or args.data / "pm" / "cases"
    try:
        cases, missing = merge(args.exam, extracted_dir)
    except Refused as e:
        print(tool_error_line(e.code, e.reason))
        return 1
    written = write_cases(out_dir, args.exam, cases)
    for path in written:
        print(f"  {path}", file=sys.stderr)
    if missing:
        print(f"午後の読み取りの結果に無い問番号: {', '.join(str(n) for n in missing)}", file=sys.stderr)
    print(json.dumps({"cases": [c["id"] for c in cases], "missing_numbers": missing}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
