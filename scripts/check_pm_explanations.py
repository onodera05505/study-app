#!/usr/bin/env python3
"""資格対策の学びの午後の解説と解き方の教材を教材の門にかける。

    python3 scripts/check_pm_explanations.py --data data/ap

契約は docs/goals/GOAL-10-verify-content-before-delivery/UC-049-check-pm-cases-at-gate/contract.yaml の checkPmExplanations。
ファイルの形の正本は docs/_shared/components.yaml の PmExplanations・PmGuide、論点の一覧は学びの置き場の topics.json。
午後の解説のファイルの名前は <事例の ID>.json。
出力と終了コードと断り方は事例の門（check_pm_cases.py）と同じ。門はどのファイルも書き換えない。
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from check_pm_cases import (
    CASE_ID, FIELD_CODE, FIGURE_LABEL, ITEM_ID, _args, _count, _text, existing_case_files, finding,
    headings_of, leaves_of, nodes_of, pm_learning, read_cases, read_pm_file, run,
)

LIMITS = {"quoteLength": 30}
EXPLANATIONS_DIR = "pm/explanations"
GUIDES_DIR = "pm/guides"
TOPICS = "topics.json"
EXPLANATION_KEYS = {"where_to_read", "reasoning", "points", "pitfalls", "topics"}
POINT_ID = re.compile(r"^p[0-9]+$")


def _where_shape(w) -> bool:
    return (isinstance(w, dict) and len(w) == 1
            and (_text(w.get("heading")) or (isinstance(w.get("figure"), str) and bool(FIGURE_LABEL.match(w["figure"])))))


def _explanation_shape(e) -> bool:
    return (isinstance(e, dict) and set(e) == EXPLANATION_KEYS
            and isinstance(e["where_to_read"], list) and bool(e["where_to_read"]) and all(_where_shape(w) for w in e["where_to_read"])
            and _text(e["reasoning"])
            and isinstance(e["points"], list) and bool(e["points"])
            and all(isinstance(p, dict) and set(p) == {"id", "text"} and isinstance(p["id"], str) and POINT_ID.match(p["id"]) and _text(p["text"])
                    for p in e["points"])
            and isinstance(e["pitfalls"], list) and all(_text(x) for x in e["pitfalls"])
            and isinstance(e["topics"], list) and all(_count(t, 1) for t in e["topics"]))


def explanations_shape(x) -> bool:
    return (isinstance(x, dict) and set(x) == {"case_id", "items"}
            and isinstance(x["case_id"], str) and bool(CASE_ID.match(x["case_id"]))
            and isinstance(x["items"], dict)
            and all(ITEM_ID.match(k) and _explanation_shape(v) for k, v in x["items"].items()))


def guide_shape(g) -> bool:
    return (isinstance(g, dict) and set(g) == {"field", "overview", "body"}
            and isinstance(g["field"], str) and bool(FIELD_CODE.match(g["field"]))
            and _text(g["overview"]) and _text(g["body"]))


def topics_shape(t) -> bool:
    return (isinstance(t, dict) and isinstance(t.get("topics"), list)
            and all(isinstance(x, dict) and _count(x.get("id"), 1) for x in t["topics"]))


def _files(d: Path, folder: str) -> list[str]:
    return [f"{folder}/{p.name}" for p in sorted((d / folder).glob("*.json"))]


def explanation_stops(rel: str, x: dict, cases: dict[str, dict], topic_ids: set[int]) -> list[dict]:
    out: list[dict] = []
    if Path(rel).name != f"{x['case_id']}.json":
        out.append(finding("sourceMismatch", rel, f"ファイルの名前が、中の事例の ID {x['case_id']} に .json を付けた {x['case_id']}.json と違う"))
    c = cases.get(x["case_id"])
    if c is None:
        return out + [finding("targetMissing", x["case_id"], f"{rel} の事例 {x['case_id']} が午後の置き場に無い")]
    leaves = {leaf["id"] for leaf in leaves_of(c["items"])}
    headings = headings_of(c["body"])
    labels = {f["label"] for f in c["figures"]}
    for key, e in sorted(x["items"].items()):
        if key not in leaves:
            out.append(finding("targetMissing", key, f"{rel} の鍵 {key} が事例 {c['id']} の設問の葉でない"))
            continue
        for w in e["where_to_read"]:
            if "heading" in w and w["heading"] not in headings:
                out.append(finding("whereMissing", key, f"{rel} の読む所の見出し〔{w['heading']}〕が事例 {c['id']} の本文に無い"))
            if "figure" in w and w["figure"] not in labels:
                out.append(finding("whereMissing", key, f"{rel} の読む所の {w['figure']} が事例 {c['id']} の図表に無い"))
        for t in e["topics"]:
            if t not in topic_ids:
                out.append(finding("topicUnknown", key, f"{rel} の論点の ID {t} が論点の一覧（{TOPICS}）に無い"))
    return out


def case_runs(cases: list[dict]) -> dict[str, str]:
    """事例の本文と設問の問いの文の、引用の閾値の字数の切れ端 → その出所。"""
    n = LIMITS["quoteLength"]
    runs: dict[str, str] = {}
    for c in cases:
        texts = [(c["body"], f"事例 {c['id']} の本文")]
        texts += [(i["prompt"], f"設問 {i['id']} の問いの文") for i in nodes_of(c["items"]) if i.get("prompt")]
        for text, origin in texts:
            for i in range(len(text) - n + 1):
                runs.setdefault(text[i:i + n], origin)
    return runs


def quote_stops(rel: str, g: dict, runs: dict[str, str]) -> list[dict]:
    n = LIMITS["quoteLength"]
    out: list[dict] = []
    for part, label in (("overview", "概要"), ("body", "本文")):
        text = g[part]
        hits = [i for i in range(len(text) - n + 1) if text[i:i + n] in runs]
        spans: list[list[int]] = []
        for i in hits:
            if spans and spans[-1][1] == i - 1:
                spans[-1][1] = i
            else:
                spans.append([i, i])
        for start, last in spans:
            copied = text[start:last + n]
            out.append(finding("caseQuote", rel, f"{rel} の{label}の「{copied}」が{runs[text[start:start + n]]}と {len(copied)} 字続けて一致する"))
    return out


def explanations_gate(d: Path) -> dict:
    """午後の解説と解き方の教材の門。契約 checkPmExplanations の response を返す。"""
    read, stops = read_cases(d, existing_case_files(d))
    cases = {c["id"]: c for _, c in read}
    topics, found = read_pm_file(d, TOPICS, topics_shape)
    stops += found
    topic_ids = {t["id"] for t in (topics or {"topics": []})["topics"]}
    explanations = _files(d, EXPLANATIONS_DIR)
    for rel in explanations:
        x, found = read_pm_file(d, rel, explanations_shape)
        stops += found
        if x is not None:
            stops += explanation_stops(rel, x, cases, topic_ids)
    guides = _files(d, GUIDES_DIR)
    runs = case_runs(list(cases.values()))
    for rel in guides:
        g, found = read_pm_file(d, rel, guide_shape)
        stops += found
        if g is not None:
            stops += quote_stops(rel, g, runs)
    return {"exitCode": 1 if stops else 0, "explanations": len(explanations), "guides": len(guides),
            "stops": stops, "limits": LIMITS}


def check_pm_explanations(argv: list[str] | None = None) -> tuple[str, dict]:
    a = _args(argv, with_exam=False)
    d, _ = pm_learning(a.data)
    result = explanations_gate(d)
    return f"午後の解説 {result['explanations']} 件・解き方の教材 {result['guides']} 件", result


if __name__ == "__main__":
    raise SystemExit(run(check_pm_explanations))
