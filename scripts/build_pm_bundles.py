#!/usr/bin/env python3
"""担当に渡す午後の解説の束（事例ごと）か、解き方の教材の束（午後の分野ごと）を作る。

    python3 scripts/build_pm_bundles.py explanations --exam 2025r07a     # 午後の解説の束（回を省くとすべての回）
    python3 scripts/build_pm_bundles.py guides                          # 解き方の教材の束
    python3 scripts/build_pm_bundles.py explanations --data data/ap --out data/ap/pm/explanation_bundles

午後の解説の束は、事例・その事例の設問の葉の解答例（pm/answers/<回>.json）・出題趣旨と採点講評の要約
（pm/reviews/<回>.json。無い回と、そのファイルに無い事例は null）・論点の ID と表示用の名前の一覧（topics.json の term）を
`<out>/<事例の ID>.json` に書き出す。解き方の教材の束は、午後の分野ごとに、午後の解説（pm/explanations/<事例の ID>.json）
のある事例とその午後の解説を `<out>/<分野のコード>.json` に書き出し、午後の解説のある事例が無い分野は書き出さない。
成功すると標準出力に書き出した束の数の JSON を 1 つ出す。
断るときは標準出力に断りの形を 1 行出し、終了の状態 1 で終え、何も書き出さない。
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.path.insert(0, str(Path(__file__).resolve().parent / "lib"))
from tool_refusal import CODE, Refused, tool_error_line
from merge_pm_cases import (
    CASE_ID, EXAM_ID, ITEM_ID, Unreadable, case_files, check_keys, is_int, is_text, leaf_ids, need, read_cases, read_json,
)

POINT_ID = re.compile(r"^p[0-9]+$")
WHERE_FIGURE = re.compile(r"^[図表][0-9]+$")


def readable(path: Path, what: str, check):
    try:
        return check(path)
    except Unreadable as e:
        raise Refused(CODE.INVALID_INPUT, f"{what} {path} が形として読めない（{e}）")


def answers_file(path: Path) -> dict:
    raw = read_json(path)
    need(isinstance(raw, dict), "オブジェクトでない")
    check_keys(raw, ("exam", "answers"), "最上位")
    need(isinstance(raw.get("exam"), str) and bool(EXAM_ID.match(raw["exam"])), "exam が回の ID の形でない")
    need(isinstance(raw.get("answers"), dict), "answers がオブジェクトでない")
    for item_id, ex in raw["answers"].items():
        need(bool(ITEM_ID.match(item_id)), f"鍵 {item_id} が設問の ID の形でない")
        need(isinstance(ex, dict), f"{item_id} がオブジェクトでない")
        check_keys(ex, ("text", "alternatives", "note"), item_id)
        need(is_text(ex.get("text")), f"{item_id} の text が空")
        if "note" in ex:
            need(is_text(ex["note"]), f"{item_id} の note が空")
        need(isinstance(ex.get("alternatives"), list) and all(is_text(a) for a in ex["alternatives"]),
             f"{item_id} の alternatives が空でない文の並びでない")
    return raw["answers"]


def reviews_file(path: Path) -> dict:
    raw = read_json(path)
    need(isinstance(raw, dict), "オブジェクトでない")
    check_keys(raw, ("exam", "reviews"), "最上位")
    need(isinstance(raw.get("exam"), str) and bool(EXAM_ID.match(raw["exam"])), "exam が回の ID の形でない")
    need(isinstance(raw.get("reviews"), dict), "reviews がオブジェクトでない")
    for case_id, r in raw["reviews"].items():
        need(bool(CASE_ID.match(case_id)), f"鍵 {case_id} が事例の ID の形でない")
        need(isinstance(r, dict), f"{case_id} がオブジェクトでない")
        check_keys(r, ("intent", "review", "form"), case_id)
        need(is_text(r.get("intent")), f"{case_id} の intent が空")
        need("review" in r and (r["review"] is None or is_text(r["review"])), f"{case_id} の review が空でない文か null でない")
        need(r.get("form") == "summary", f"{case_id} の form が summary でない")
    return raw["reviews"]


def topics_file(path: Path) -> list[dict]:
    raw = read_json(path)
    need(isinstance(raw, dict) and isinstance(raw.get("topics"), list) and len(raw["topics"]) > 0, "topics が空でない論点の並びでない")
    out = []
    for i, t in enumerate(raw["topics"]):
        need(isinstance(t, dict) and is_int(t.get("id")) and is_text(t.get("term")), f"topics[{i}] が 1 以上の整数の id と空でない term を持たない")
        out.append({"id": t["id"], "term": t["term"]})
    ids = [t["id"] for t in out]
    need(len(set(ids)) == len(ids), "同じ id の論点が 2 つある")
    return sorted(out, key=lambda t: t["id"])


def explanations_file(path: Path) -> dict:
    raw = read_json(path)
    need(isinstance(raw, dict), "オブジェクトでない")
    check_keys(raw, ("case_id", "items"), "最上位")
    need(isinstance(raw.get("case_id"), str) and bool(CASE_ID.match(raw["case_id"])), "case_id が事例の ID の形でない")
    need(path.stem == raw["case_id"], f"case_id {raw['case_id']} がファイルの名前と違う")
    need(isinstance(raw.get("items"), dict), "items がオブジェクトでない")
    for item_id, e in raw["items"].items():
        need(bool(ITEM_ID.match(item_id)), f"鍵 {item_id} が設問の ID の形でない")
        need(isinstance(e, dict), f"{item_id} がオブジェクトでない")
        check_keys(e, ("where_to_read", "reasoning", "points", "pitfalls", "topics"), item_id)
        w = e.get("where_to_read")
        need(isinstance(w, list) and len(w) > 0, f"{item_id} の where_to_read が空")
        for x in w:
            need(isinstance(x, dict) and len(x) == 1 and (
                is_text(x.get("heading")) or (isinstance(x.get("figure"), str) and bool(WHERE_FIGURE.match(x["figure"])))
            ), f"{item_id} の where_to_read に heading か figure の 1 つだけを持たない物がある")
        need(is_text(e.get("reasoning")), f"{item_id} の reasoning が空")
        p = e.get("points")
        need(isinstance(p, list) and len(p) > 0, f"{item_id} の points が空")
        for pt in p:
            need(isinstance(pt, dict) and sorted(pt) == ["id", "text"] and isinstance(pt["id"], str)
                 and bool(POINT_ID.match(pt["id"])) and is_text(pt["text"]), f"{item_id} の points に id と text の形でない物がある")
        need(isinstance(e.get("pitfalls"), list) and all(is_text(s) for s in e["pitfalls"]), f"{item_id} の pitfalls が空でない文の並びでない")
        need(isinstance(e.get("topics"), list) and all(is_int(t) for t in e["topics"]), f"{item_id} の topics が 1 以上の整数の並びでない")
    return raw


def explanation_bundles(d: Path, exam: str | None) -> list[tuple[str, dict]]:
    pm = d / "pm"
    topics_path = d / "topics.json"
    if case_files(pm / "cases", exam) and not topics_path.is_file():
        raise Refused(CODE.NOT_FOUND, f"論点の一覧 {topics_path} が無い")
    cases = read_cases(pm / "cases", exam)
    answers: dict[str, dict] = {}
    reviews: dict[str, dict] = {}
    for e in sorted({c["exam"] for c in cases}):
        if (pm / "answers" / f"{e}.json").is_file():
            answers.update(readable(pm / "answers" / f"{e}.json", "解答例のファイル", answers_file))
        if (pm / "reviews" / f"{e}.json").is_file():
            reviews.update(readable(pm / "reviews" / f"{e}.json", "出題趣旨と採点講評の要約のファイル", reviews_file))
    topics = readable(topics_path, "論点の一覧", topics_file)
    files = []
    for case in cases:
        leaves = leaf_ids(case["items"])
        files.append((f"{case['id']}.json", {
            "case": case,
            "answers": {i: answers[i] for i in leaves if i in answers},
            "review": reviews.get(case["id"]),
            "topics": topics,
        }))
    return files


def guide_bundles(d: Path, fields: list[str]) -> list[tuple[str, dict]]:
    cases = read_cases(d / "pm" / "cases")
    by_field: dict[str, list[dict]] = {}
    for case in cases:
        path = d / "pm" / "explanations" / f"{case['id']}.json"
        if not path.is_file():
            continue
        explanations = readable(path, "午後の解説", explanations_file)
        by_field.setdefault(case["field"], []).append({"case": case, "explanations": explanations})
    order = fields + sorted(f for f in by_field if f not in fields)
    return [(f"{f}.json", {"field": f, "cases": by_field[f]}) for f in order if f in by_field]


def registry_fields(name: str) -> list[str]:
    path = Path(__file__).resolve().parent.parent / "src" / "shared" / "targets.json"
    target = json.loads(path.read_text(encoding="utf-8")).get(name, {})
    return [f["code"] for f in target.get("pm", {}).get("fields", [])]


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("kind", choices=["explanations", "guides"], help="explanations=午後の解説の束 / guides=解き方の教材の束")
    ap.add_argument("--exam", default=None, help="午後の解説の束を作る回の ID。省くとすべての回")
    ap.add_argument("--data", type=Path, default=Path("data/ap"), help="学びの置き場")
    ap.add_argument("--out", type=Path, default=None, help="既定は <data>/pm/explanation_bundles か <data>/pm/guide_bundles")
    args = ap.parse_args()
    if args.kind == "explanations":
        out = args.out or args.data / "pm" / "explanation_bundles"
    else:
        out = args.out or args.data / "pm" / "guide_bundles"
    try:
        if args.kind == "explanations":
            files = explanation_bundles(args.data, args.exam)
        else:
            files = guide_bundles(args.data, registry_fields(args.data.name))
    except Refused as e:
        print(tool_error_line(e.code, e.reason))
        return 1
    out.mkdir(parents=True, exist_ok=True)
    for name, body in files:
        (out / name).write_text(json.dumps(body, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        print(f"  {out / name}", file=sys.stderr)
    print(json.dumps({"bundles": len(files)}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
