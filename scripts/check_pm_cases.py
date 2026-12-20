#!/usr/bin/env python3
"""資格対策の学びの午後の事例と解答例を教材の門にかける。

    python3 scripts/check_pm_cases.py --data data/ap [--exam 2025r07a]

契約は docs/goals/GOAL-10-verify-content-before-delivery/UC-049-check-pm-cases-at-gate/contract.yaml の checkPmCases。
ファイルの形の正本は docs/_shared/components.yaml の PmCase・PmAnswerExamples、置き場は UC-048 の契約。
標準出力には人が読む結果の行のあとに、契約の response の形の JSON を最後の 1 行として出し、終了コードは exitCode。
断ったときは契約の ToolError を 1 行で出して 2 で終わる。門はどのファイルも書き換えない。
午後の解説と解き方の教材の門（check_pm_explanations.py）と投入（build_seed.py）も、ここの読み方と判定を使う。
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
from targets import targets

DATA_ARG = re.compile(r"^([A-Za-z0-9._-]+/)*[a-z]+$")
EXAM_ID = re.compile(r"^[0-9]{4}[hr][0-9]{2}[aho]$")
CASE_ID = re.compile(r"^[0-9]{4}[hr][0-9]{2}[aho]-pm(0[1-9]|1[01])$")
ITEM_ID = re.compile(r"^[0-9]{4}[hr][0-9]{2}[aho]-pm(0[1-9]|1[01])-s[0-9]+(-[0-9]+)?(-([a-z]+|[ア-ン]))?$")
FIELD_CODE = re.compile(r"^[a-z][a-z0-9_]*$")
FIGURE_ID = re.compile(r"^(fig|tbl)[0-9]+(_[0-9]+)?$")
FIGURE_LABEL = re.compile(r"^[図表][0-9]+$")
CHOICE_KEY = re.compile(r"^[ア-ン]$")
ANSWER_FORMS = ("choice", "blank", "text", "number")
CHOOSE_RULES = ("one", "many")
BOX_KEYS = {"x0", "y0", "x1", "y1"}
FIGURE_KEYS = {"id", "label", "page", "box", "table_md", "description"}

BLANK_IN_BODY = re.compile(r"［\s*([a-z]+|[ア-ン])\s*］")
FIGURE_IN_BODY = re.compile(r"([図表])[ \u3000]*([0-9]+)")
HEADING_IN_BODY = re.compile(r"^〔([^〕\n]+)〕", re.M)
BLANK_OF_LEAF = re.compile(r"-([a-z]+|[ア-ン])$")
NUMBERS = range(1, 12)

CASES_DIR = "pm/cases"
ANSWERS_DIR = "pm/answers"


def finding(kind: str, where: str, reason: str) -> dict:
    return {"kind": kind, "where": where, "reason": reason}


def _text(v) -> bool:
    return isinstance(v, str) and v != ""


def _count(v, low: int, high: int | None = None) -> bool:
    return isinstance(v, int) and not isinstance(v, bool) and v >= low and (high is None or v <= high)


def _ratio(v) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool) and 0 <= v <= 1


def figure_shape(f) -> bool:
    return (isinstance(f, dict) and set(f) <= FIGURE_KEYS and ("box" in f or "table_md" in f)
            and isinstance(f.get("id"), str) and bool(FIGURE_ID.match(f["id"]))
            and isinstance(f.get("label"), str) and bool(FIGURE_LABEL.match(f["label"]))
            and _count(f.get("page"), 1) and _text(f.get("description"))
            and ("box" not in f or (isinstance(f["box"], dict) and set(f["box"]) == BOX_KEYS
                                    and all(_ratio(x) for x in f["box"].values())))
            and ("table_md" not in f or _text(f["table_md"])))


def item_shape(i) -> bool:
    if not (isinstance(i, dict) and isinstance(i.get("id"), str) and ITEM_ID.match(i["id"]) and _text(i.get("label"))):
        return False
    children = i.get("children")
    if children is not None and not (isinstance(children, list) and children and all(item_shape(c) for c in children)):
        return False
    choices = i.get("choices")
    return (("prompt" not in i or _text(i["prompt"]))
            and ("answer_form" not in i or i["answer_form"] in ANSWER_FORMS)
            and (children is not None or "answer_form" in i)
            and ("char_limit" not in i or i["char_limit"] is None or _count(i["char_limit"], 1))
            and ("choose" not in i or i["choose"] in CHOOSE_RULES)
            and (choices is None or (isinstance(choices, dict)
                                     and all(CHOICE_KEY.match(k) and _text(v) for k, v in choices.items()))))


def case_shape(c) -> bool:
    return (isinstance(c, dict)
            and isinstance(c.get("id"), str) and bool(CASE_ID.match(c["id"]))
            and isinstance(c.get("exam"), str) and bool(EXAM_ID.match(c["exam"]))
            and _count(c.get("number"), 1, 11)
            and isinstance(c.get("field"), str) and bool(FIELD_CODE.match(c["field"]))
            and _text(c.get("title")) and _text(c.get("body"))
            and isinstance(c.get("figures"), list) and all(figure_shape(f) for f in c["figures"])
            and isinstance(c.get("items"), list) and bool(c["items"]) and all(item_shape(i) for i in c["items"])
            and isinstance(c.get("modified"), bool)
            and ("notes" not in c or isinstance(c["notes"], str)))


def answers_shape(a) -> bool:
    return (isinstance(a, dict) and set(a) == {"exam", "answers"}
            and isinstance(a["exam"], str) and bool(EXAM_ID.match(a["exam"]))
            and isinstance(a["answers"], dict)
            and all(ITEM_ID.match(k) and isinstance(v, dict) and {"text", "alternatives"} <= set(v)
                    and set(v) <= {"text", "alternatives", "note"}
                    and _text(v["text"]) and isinstance(v["alternatives"], list)
                    and all(_text(x) for x in v["alternatives"])
                    and ("note" not in v or _text(v["note"]))
                    for k, v in a["answers"].items()))


def read_pm_file(d: Path, rel: str, shape) -> tuple[object | None, list[dict]]:
    """学びの置き場からの相対のパス rel を読み取り専用で読み、(中身, 止める理由) を返す。JSON でないか形に合わなければ中身は None。"""
    try:
        with (d / rel).open("r", encoding="utf-8") as f:
            value = json.load(f)
    except (OSError, ValueError):
        return None, [finding("unreadableFile", rel, f"{rel} が JSON として読めない")]
    if not shape(value):
        return None, [finding("unreadableFile", rel, f"{rel} が契約の形として読めない")]
    return value, []


def nodes_of(items: list[dict]) -> list[dict]:
    return [n for i in items for n in (i, *nodes_of(i.get("children") or []))]


def leaves_of(items: list[dict]) -> list[dict]:
    return [n for n in nodes_of(items) if not n.get("children")]


def headings_of(body: str) -> set[str]:
    return set(HEADING_IN_BODY.findall(body))


def _args(argv: list[str] | None, with_exam: bool) -> argparse.Namespace:
    class _Parser(argparse.ArgumentParser):
        def error(self, message: str):
            raise Refused(CODE.INVALID_INPUT, f"引数が契約の形の外（{message}）")

    ap = _Parser(add_help=False, allow_abbrev=False)
    ap.add_argument("--data", default="data/ap")
    if with_exam:
        ap.add_argument("--exam")
    a, unknown = ap.parse_known_args(argv)
    if unknown:
        raise Refused(CODE.INVALID_INPUT, f"知らない引数 {' '.join(unknown)}")
    if not DATA_ARG.match(a.data) or (with_exam and a.exam is not None and not EXAM_ID.match(a.exam)):
        raise Refused(CODE.INVALID_INPUT, "引数の値が契約の形の外")
    return a


def pm_learning(data: str) -> tuple[Path, dict]:
    """登録簿にあり午後の区分を持つ学びだけを通し、(学びの置き場, 登録簿の午後の区分) を返す。"""
    d = Path(data)
    entry = targets().get(d.name)
    if entry is None:
        raise Refused(CODE.INVALID_INPUT, f"登録簿に無い学び『{d.name}』")
    if not entry.get("pm"):
        raise Refused(CODE.INVALID_INPUT, f"午後の区分を持たない学び『{d.name}』")
    return d, entry["pm"]


def case_files(d: Path, exam: str | None = None) -> list[str]:
    folder = d / CASES_DIR
    names = sorted(p.name for p in folder.glob("*.json")) if folder.is_dir() else []
    return [f"{CASES_DIR}/{n}" for n in names if exam is None or n.startswith(f"{exam}_")]


def existing_case_files(d: Path, exam: str | None = None) -> list[str]:
    files = case_files(d, exam)
    if not files:
        raise Refused(CODE.NOT_FOUND, f"{d / CASES_DIR} に事例が 1 つも無い")
    return files


def read_cases(d: Path, files: list[str]) -> tuple[list[tuple[str, dict]], list[dict]]:
    """事例のファイルを読み、(読めた (パス, 事例), 止める理由) を返す。"""
    cases: list[tuple[str, dict]] = []
    stops: list[dict] = []
    for rel in files:
        c, found = read_pm_file(d, rel, case_shape)
        stops += found
        if c is not None:
            cases.append((rel, c))
    return cases, stops


def source_stops(rel: str, c: dict) -> list[dict]:
    want_id = f"{c['exam']}-pm{c['number']:02d}"
    want_name = f"{c['exam']}_pm{c['number']:02d}.json"
    out: list[dict] = []
    if c["id"] != want_id:
        out.append(finding("sourceMismatch", c["id"], f"{rel} の事例の ID {c['id']} が、回 {c['exam']} と問{c['number']} から作る {want_id} と違う"))
    if Path(rel).name != want_name:
        out.append(finding("sourceMismatch", rel, f"ファイルの名前が、事例 {c['id']} の回 {c['exam']} と問{c['number']} から作る {want_name} と違う"))
    for n in nodes_of(c["items"]):
        if not n["id"].startswith(f"{c['id']}-"):
            out.append(finding("sourceMismatch", n["id"], f"設問の ID {n['id']} が事例 {c['id']} の ID で始まらない"))
    return out


def field_stops(c: dict, pm: dict) -> list[dict]:
    codes = {f["code"] for f in pm["fields"]}
    required = {f["code"] for f in pm["fields"] if f.get("required")}
    if c["field"] not in codes:
        return [finding("fieldMismatch", c["id"], f"事例 {c['id']} の午後の分野 {c['field']} が登録簿の午後の分野に無い")]
    if c["number"] == 1 and c["field"] not in required:
        return [finding("fieldMismatch", c["id"], f"問1 の事例 {c['id']} の午後の分野 {c['field']} が必須の分野（{'・'.join(sorted(required))}）でない")]
    return []


def blank_stops(c: dict) -> list[dict]:
    texts = [c["body"]] + [f.get(k, "") for f in c["figures"] for k in ("description", "table_md")]
    in_body = {sym for t in texts for sym in BLANK_IN_BODY.findall(t)}
    filled: dict[str, list[str]] = {}
    for leaf in leaves_of(c["items"]):
        m = BLANK_OF_LEAF.search(leaf["id"])
        if m:
            filled.setdefault(m.group(1), []).append(leaf["id"])
    out: list[dict] = []
    for sym in sorted(in_body - set(filled)):
        out.append(finding("blankMismatch", c["id"], f"事例 {c['id']} の本文か事例の図表の空欄［ {sym} ］を埋める設問の葉が無い"))
    for sym in sorted(set(filled) - in_body):
        out.append(finding("blankMismatch", filled[sym][0], f"空欄 {sym} を埋める設問の葉 {filled[sym][0]} があるが、事例 {c['id']} の本文にも事例の図表にも［ {sym} ］が無い"))
    for sym in sorted(s for s, ids in filled.items() if len(ids) > 1):
        out.append(finding("blankMismatch", c["id"], f"事例 {c['id']} の空欄 {sym} を埋める設問の葉が {len(filled[sym])} つある（{'・'.join(filled[sym])}）"))
    return out


def figure_stops(c: dict) -> list[dict]:
    labels = {f["label"] for f in c["figures"]}
    return [finding("figureMissing", c["id"], f"事例 {c['id']} の本文が指す {ref} が事例の図表に無い")
            for ref in sorted({kind + num for kind, num in FIGURE_IN_BODY.findall(c["body"])} - labels)]


def char_limit_stops(c: dict) -> list[dict]:
    return [finding("charLimitUnread", leaf["id"], f"答えの形が記述の設問の葉 {leaf['id']} が字数の指定の欄（char_limit）を持たない")
            for leaf in leaves_of(c["items"]) if leaf.get("answer_form") == "text" and "char_limit" not in leaf]


def choose_stops(c: dict) -> list[dict]:
    return [finding("chooseMismatch", leaf["id"], f"2 つ以上を選べる設問の葉 {leaf['id']} の答えの形が選択でないか、解答群（choices）を持たない")
            for leaf in leaves_of(c["items"])
            if leaf.get("choose") == "many" and (leaf.get("answer_form") != "choice" or not leaf.get("choices"))]


def answer_stops(d: Path, exam: str, cases: list[dict]) -> list[dict]:
    """回の解答例のファイルの鍵が別の回の事例の ID で始まらないことと、読めた事例の設問の葉とその事例の ID で始まる鍵の
    解答例が 1 対 1 で合うことを見る。その回の取り込んでいない事例の鍵は見ない。"""
    rel = f"{ANSWERS_DIR}/{exam}.json"
    leaves = {leaf["id"] for c in cases for leaf in leaves_of(c["items"])}
    inner = {n["id"] for c in cases for n in nodes_of(c["items"])} - leaves
    if not (d / rel).is_file():
        return [finding("answerMismatch", leaf, f"{rel} が無く、設問の葉 {leaf} の解答例が無い") for leaf in sorted(leaves)]
    a, out = read_pm_file(d, rel, answers_shape)
    if a is None:
        return out
    for key in sorted(k for k in a["answers"] if k[:len(exam)] != exam):
        out.append(finding("answerMismatch", key, f"{rel} が別の回 {key[:len(exam)]} の設問 {key} の解答例を持つ"))
    imported = {c["id"] for c in cases}
    keys = {k for k in a["answers"] if k.split("-s", 1)[0] in imported}
    for leaf in sorted(leaves - keys):
        out.append(finding("answerMismatch", leaf, f"{rel} に設問の葉 {leaf} の解答例が無い"))
    for key in sorted(keys - leaves):
        what = "子を持つ設問" if key in inner else "事例のどこにも無い設問"
        out.append(finding("answerMismatch", key, f"{rel} が{what} {key} の解答例を持つ"))
    return out


def _numbers_text(missing: list[int]) -> str:
    runs: list[list[int]] = []
    for n in missing:
        if runs and runs[-1][-1] == n - 1:
            runs[-1].append(n)
        else:
            runs.append([n])
    return "・".join(f"問{r[0]}" if len(r) == 1 else f"問{r[0]}〜問{r[-1]}" for r in runs)


def round_warnings(rounds: dict[str, list[dict]]) -> list[dict]:
    out: list[dict] = []
    for exam, cases in sorted(rounds.items()):
        present = {int(c["id"][-2:]) for c in cases}
        missing = [n for n in NUMBERS if n not in present]
        if missing:
            out.append(finding("roundIncomplete", exam, f"{_numbers_text(missing)} の事例が無い"))
    return out


def cases_gate(d: Path, pm: dict, exam: str | None = None) -> tuple[dict, list[dict]]:
    """事例の門。返すのは (契約 checkPmCases の response, 読めた事例)。"""
    files = existing_case_files(d, exam)
    read, stops = read_cases(d, files)
    rounds: dict[str, list[dict]] = {}
    for rel, c in read:
        stops += source_stops(rel, c) + field_stops(c, pm) + blank_stops(c) + figure_stops(c) + char_limit_stops(c) + choose_stops(c)
        rounds.setdefault(c["id"][:8], []).append(c)
    for r, cases in sorted(rounds.items()):
        stops += answer_stops(d, r, cases)
    result = {"exitCode": 1 if stops else 0, "cases": len(files), "stops": stops, "warnings": round_warnings(rounds)}
    return result, [c for _, c in read]


def report_lines(title: str, result: dict) -> list[str]:
    lines = [title]
    for label, key in (("止める理由", "stops"), ("警告", "warnings")):
        if result.get(key):
            lines.append(f"{label} {len(result[key])} 件:")
            lines.extend(f"  - [{f['kind']}] {f['where']}: {f['reason']}" for f in result[key])
    lines.append("止める理由あり（通さない）" if result["stops"] else "止める理由なし（通す）")
    return lines


def run(gate) -> int:
    try:
        title, result = gate()
    except Refused as e:
        print(tool_error_line(e.code, e.reason))
        print(e.reason, file=sys.stderr)
        return 2
    print("\n".join(report_lines(title, result)))
    print(json.dumps(result, ensure_ascii=False))
    return result["exitCode"]


def check_pm_cases(argv: list[str] | None = None) -> tuple[str, dict]:
    a = _args(argv, with_exam=True)
    d, pm = pm_learning(a.data)
    result, _ = cases_gate(d, pm, a.exam)
    return f"午後の事例 {result['cases']} 件", result


if __name__ == "__main__":
    raise SystemExit(run(check_pm_cases))
