#!/usr/bin/env python3
"""これまでの成果物をまとめて、D1 に流し込む SQL を生成する。

    python3 scripts/build_seed.py --data data/ip

入力: data/<学び>/ の syllabus.json, topics.json, questions/*.json, answer_keys.json, exam_labels.json,
      教材の世代（materials・materials_v<番号>。選び方は scripts/material_generations.py）, unit_plans/*.json,
      午後の区分を持つ学びでは pm/ の事例・解答例・出題趣旨と採点講評の要約・午後の解説・解き方の教材（午後の教材の門を通す）
出力: data/<学び>/seed.sql

契約は docs/goals/GOAL-11-run-content-pipeline/UC-027-assemble-rewritten-generation/contract.yaml の buildSeed。
標準出力に結果の JSON を 1 つ出し、人が読む報告は標準エラーに出す。

何度でも再実行できるよう UPSERT で入れる。DELETE してから INSERT すると、
学習の進捗（progress）や受験履歴（session_questions）が参照している行を消すことになり、
外部キー制約で失敗する。教材を入れ替えても進捗が飛ばないようにするため、消さずに更新する。

出典（citation）はここで組み立てて列に持たせる。IPA の利用条件で表示が必須なので、
画面側で組み立て忘れが起きないよう、データとして持っておく。
"""

import argparse
import datetime
import hashlib
import json
import re
import sys
from pathlib import Path

DIAGRAM_MARKER = re.compile(r"(箱|矢印|→|←|↑|↓|線が|分岐|合流|結合点|ノード|角丸|"
                            r"書類形|図形|ブロック図|構成図|アローダイアグラム|フロー)")

EXPLANATION_DIR = "question_explanations"


HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(Path(__file__).resolve().parent / "lib"))
from tool_refusal import CODE, tool_error
from targets import exam_names as _exam_names, exam_settings as _exam_settings, targets as _targets
from material_generations import emit_refusal, generation_counts, learning_refusal, select_materials
from learning_parts import exam_of_question_id, materials_of
EXAM_NAMES = _exam_names()
EXAM_SETTINGS = _exam_settings()

UNIT_PLAN_TABLES = ("topic_prerequisites", "unit_group_topics", "unit_groups", "unit_plans")

MODIFICATION_MARKS = (
    (re.compile(r"\^|(?<![A-Za-z])_(?=[0-9a-zA-Z])|√|log\d|¬"), "数式を平文の記法に置き換えた"),
    (re.compile(r"\d/\d"), "分数を斜線の形にした"),
    (re.compile(r"［\s*[0-9a-zA-Zａ-ｚＡ-Ｚ]\s*］"), "空欄の記号を統一した"),
    (re.compile(r"[0-9a-zA-Zａ-ｚ]：[^，]+，\s*[0-9a-zA-Zａ-ｚ]："), "選択肢の組合せ表を文字列に整形した"),
)


def content_key_of(qq: dict) -> str:
    """同一内容の問題をまとめるキー。

    定義: 本文（text）と選択肢（choices をア・イ・ウ・エの順に連結）をつなげ、
    そこから空白文字（\\s）を全部除いた文字列の sha1 の先頭 16 桁。

    IPA は同じ問題を別の回で使い回す（応用情報で 119 組 258 問）。DB には出典と
    通し受験のため全問そのまま残すが、学習側（論点詳細・練習テスト・ランダム模試）
    では 1 問にまとめて出す。そのグループ分けに使う。

    空白を除くのは、読み取り時の折り返しや全角空白の入り方が回ごとに揺れるため。
    選択肢は並びまで一致するものだけを同一とみなす（順序が違えば別の問題として扱う）。
    """
    choices = qq.get("choices") or {}
    body = qq.get("text", "") + "".join(choices.get(k, "") for k in ("ア", "イ", "ウ", "エ"))
    return hashlib.sha1(re.sub(r"\s", "", body).encode("utf-8")).hexdigest()[:16]


SEASON_RANK = {"h": 0, "o": 1, "a": 2}

TERM_REF = re.compile(r"\[\[([^\[\]\n]+)\]\]")


def exam_rank(exam: str) -> tuple[int, int]:
    """回の新旧。大きいほど新しい。"""
    head = exam[:4]
    return (int(head) if head.isdigit() else 0, SEASON_RANK.get(exam[-1:], 3))


def _unit_plan_files(d: Path) -> list[Path]:
    return sorted((d / "unit_plans").glob("*.json")) if (d / "unit_plans").is_dir() else []


def unit_plan_stops(d: Path) -> list[dict]:
    """単元の構成の門（scripts/check_unit_plans.py の gate）の止める理由。通れば空。
    判定は門の 1 か所が持つので、ここでは門を呼んで結果を読むだけにする。門が学びを断ったときも止める理由として返す。"""
    from check_unit_plans import Refused as GateRefused, gate, qualification_learning
    try:
        result, _ = gate(qualification_learning(str(d)))
    except GateRefused as e:
        return [{"kind": e.code, "where": str(d / "unit_plans"), "reason": e.reason}]
    return result["stops"]


def unit_plan_statements(files: list[Path]) -> list[str]:
    """単元の構成の表を書き直す文。全体像・まとまりの名前と説明と順・まとまりの中の学ぶ順・前提の論点。
    受け持ち（owners）は投入しない。4 表は利用者のデータを持たないので、投入のたびに消してから入れ直す。"""
    lines = [f"DELETE FROM {t};  -- 単元の構成から毎回作り直す（利用者のデータを持たない）" for t in UNIT_PLAN_TABLES]
    plans = [json.loads(f.read_text(encoding="utf-8")) for f in files]
    for p in plans:
        lines.append(f"INSERT INTO unit_plans (middle_no, overview) VALUES ({_q(p['unit_no'])}, {_q(p['overview'])});")
    for p in plans:
        for g_no, g in enumerate(p["groups"], start=1):
            lines.append(
                "INSERT INTO unit_groups (middle_no, group_no, name, description) VALUES ("
                + ", ".join(_q(x) for x in (p["unit_no"], g_no, g["name"], g["description"])) + ");"
            )
    for p in plans:
        for g_no, g in enumerate(p["groups"], start=1):
            for pos, tid in enumerate(g["topics"], start=1):
                lines.append(
                    "INSERT INTO unit_group_topics (topic_id, middle_no, group_no, position) VALUES ("
                    + ", ".join(_q(x) for x in (tid, p["unit_no"], g_no, pos)) + ");"
                )
    for p in plans:
        for key, pres in (p.get("prerequisites") or {}).items():
            for pos, pre in enumerate(pres, start=1):
                lines.append(
                    "INSERT INTO topic_prerequisites (topic_id, prerequisite_topic_id, position) VALUES ("
                    + ", ".join(_q(x) for x in (int(key), pre, pos)) + ");"
                )
    return lines


def pm_has_cases(d: Path) -> bool:
    from check_pm_cases import case_files
    return bool(case_files(d))


def pm_gate_stops(d: Path, pm: dict) -> tuple[list[dict], list[dict]]:
    """午後の教材の門（check_pm_cases.py・check_pm_explanations.py）の止める理由と、事例の門が読めた事例。
    判定は門が持つので、ここでは門を呼んで結果を読むだけにする。警告は止める理由にしない。"""
    from check_pm_cases import cases_gate
    from check_pm_explanations import explanations_gate
    cases_result, cases = cases_gate(d, pm)
    return cases_result["stops"] + explanations_gate(d)["stops"], cases


def _pm_json(d: Path, rel: str) -> dict:
    p = d / rel
    return json.loads(p.read_text(encoding="utf-8")) if p.is_file() else {}


def _upsert(table: str, row: dict, key: str) -> str:
    cols = list(row)
    return (f"INSERT INTO {table} ({', '.join(cols)}) VALUES (" + ", ".join(_q(row[c]) for c in cols) + f")"
            f" ON CONFLICT({key}) DO UPDATE SET " + ", ".join(f"{c}=excluded.{c}" for c in cols if c != key) + ";")


def _insert(table: str, row: dict) -> str:
    return f"INSERT INTO {table} ({', '.join(row)}) VALUES (" + ", ".join(_q(v) for v in row.values()) + ");"


def _json(v) -> str:
    return json.dumps(v, ensure_ascii=False)


def pm_item_rows(case_id: str, items: list[dict], answers: dict) -> list[dict]:
    """設問の木を、層と並びの順に平らにした行にする（親が子より先）。葉だけが解答例と別解と解答例の備考を持つ。"""
    rows: list[dict] = []

    def walk(nodes: list[dict], parent, level: int) -> None:
        for n in nodes:
            leaf = not n.get("children")
            answer = answers.get(n["id"]) if leaf else None
            rows.append({
                "id": n["id"], "case_id": case_id, "parent_id": parent, "level": level, "label": n["label"],
                "position": len(rows) + 1, "prompt": n.get("prompt"), "answer_form": n.get("answer_form"),
                "char_limit": n.get("char_limit"), "choices_json": _json(n["choices"]) if n.get("choices") else None,
                "choose": n.get("choose", "one"),
                "answer_example": answer["text"] if answer else None,
                "answer_alts_json": _json(answer["alternatives"]) if answer else None,
                "answer_note": answer.get("note") if answer else None, "retired": False,
            })
            walk(n.get("children") or [], n["id"], level + 1)

    walk(items, None, 1)
    return rows


def pm_statements(d: Path, cases: list[dict], labels: dict, pm: dict) -> list[str]:
    """午後の表への文。内容の表は ID ごとに上書きし、派生の表（事例の図表・午後の解説・論点との結び付き）は作り直す。
    事例と設問の行は、今の投入に在る行の retired を下ろし、今の投入に無い行だけを UPDATE で retired を立てて残す。
    設問の葉の解答例は、その事例の回の解答例のファイルの値だけを使う。利用者の午後の記録の表には触れない。"""
    from check_pm_cases import ANSWERS_DIR
    from check_pm_explanations import EXPLANATIONS_DIR, GUIDES_DIR
    lines = [f"DELETE FROM {t};" for t in ("pm_item_topics", "pm_explanations", "pm_case_figures")]
    answers: dict[str, dict] = {}
    reviews: dict[str, dict] = {}
    for exam in sorted({c["exam"] for c in cases}):
        answers[exam] = _pm_json(d, f"{ANSWERS_DIR}/{exam}.json").get("answers", {})
        reviews.update(_pm_json(d, f"pm/reviews/{exam}.json").get("reviews", {}))
    item_ids: list[str] = []
    for c in sorted(cases, key=lambda x: x["id"]):
        label = labels.get(c["exam"], c["exam"])
        citation = f"{label} {pm['examName']} 問{c['number']}"
        lines.append(_upsert("pm_cases", {
            "id": c["id"], "exam": c["exam"], "exam_label": label, "number": c["number"], "field": c["field"],
            "title": c["title"], "body": c["body"], "citation": citation, "modified": bool(c["modified"]), "retired": False,
        }, "id"))
        rows = pm_item_rows(c["id"], c["items"], answers[c["exam"]])
        item_ids += [r["id"] for r in rows]
        lines += [_upsert("pm_items", row, "id") for row in rows]
        for pos, f in enumerate(c["figures"], start=1):
            lines.append(_insert("pm_case_figures", {
                "case_id": c["id"], "id": f["id"], "label": f["label"], "position": pos,
                "image": f"/figures/{d.name}/pm/{c['id']}-{f['id']}.png" if "box" in f else None,
                "table_md": f.get("table_md"), "description": f["description"],
            }))
        r = reviews.get(c["id"])
        if r:
            lines.append(_upsert("pm_case_reviews", {
                "case_id": c["id"], "intent": r["intent"], "review": r.get("review"),
                "source": f"{citation} の出題趣旨と採点講評（要約）",
            }, "case_id"))
    for table, ids in (("pm_cases", sorted(c["id"] for c in cases)), ("pm_items", item_ids)):
        lines.append(f"UPDATE {table} SET retired=1 WHERE id NOT IN ({', '.join(_q(i) for i in ids)});")
    explanations = [kv for p in sorted((d / EXPLANATIONS_DIR).glob("*.json"))
                    for kv in sorted(json.loads(p.read_text(encoding="utf-8"))["items"].items())]
    for item_id, e in explanations:
        lines.append(_insert("pm_explanations", {
            "item_id": item_id, "where_to_read_json": _json(e["where_to_read"]), "reasoning": e["reasoning"],
            "points_json": _json(e["points"]), "pitfalls_json": _json(e["pitfalls"]),
        }))
        lines += [_insert("pm_item_topics", {"item_id": item_id, "topic_id": t, "position": pos})
                  for pos, t in enumerate(e["topics"], start=1)]
    for p in sorted((d / GUIDES_DIR).glob("*.json")):
        g = json.loads(p.read_text(encoding="utf-8"))
        lines.append(_upsert("pm_guides", {"field": g["field"], "overview": g["overview"], "body": g["body"]}, "field"))
    return lines


def read_explanations(d: Path) -> tuple[dict[str, dict], list[str]]:
    """問題ごとの解説を読む。戻り値は (content_key → 解説, 複数ファイルに重複した鍵)。

    置き場は data/<試験>/question_explanations/<バンドル名>.json。担当ごとに
    1ファイル。同じ content_key が2ファイルにあれば担当範囲がずれているので拾う。"""
    out: dict[str, dict] = {}
    duplicated: list[str] = []
    for path in sorted((d / EXPLANATION_DIR).glob("*.json")):
        data = json.loads(path.read_text(encoding="utf-8"))
        for e in data.get("explanations", []):
            ck = e.get("content_key")
            if not ck:
                continue
            if ck in out:
                duplicated.append(ck)
            e["_file"] = path.name
            out[ck] = e
    return out, duplicated


def _strip_marks(text: str) -> str:
    """用語集の brief に載せるために記法を落とす。ポップの中でポップは開けない。"""
    body = TERM_REF.sub(r"\1", text or "")
    body = re.sub(r"\*\*(.+?)\*\*", r"\1", body)
    return body.strip()


def note_brief(note: str) -> str:
    """誤答 note のうち用語集（ポップ）に使う部分＝1 文目。「〜です。〜ではありません」の 2 文目は
    その問題の正解との対比で、他の問題のポップに出ると浮くので落とす。"""
    body = note.strip()
    mo = re.search(r"^(.+?[。．])", body)
    return (mo.group(1) if mo else body).strip()


def _first_sentence(text: str) -> str:
    """教材の explanation の第1文。用語集の穴埋めに使う。"""
    body = _strip_marks(text).split("\n")[0].strip()
    mo = re.search(r"^(.+?[。．])", body)
    return (mo.group(1) if mo else body)[:140]


def _term_index(d: Path, topics: list[dict]) -> dict[str, int]:
    """論点名・別名 → 論点 ID。用語がドンピシャの論点を指すかの判定に使う。

    **完全一致だけ**を採る。部分一致で寄せると「DNS」と「DNS キャッシュポイズニング」
    のような別物が同じ論点に飛ぶ（topic_aliases.json の注記と同じ理由）。"""
    idx: dict[str, int] = {}
    for t in topics:
        idx.setdefault(t["term"], t["id"])
        for a in t.get("aliases") or []:
            idx.setdefault(a, t["id"])
    path = d / "topic_aliases.json"
    if path.exists():
        for src, dst in json.loads(path.read_text(encoding="utf-8")).items():
            if src.startswith("_") or not isinstance(dst, str):
                continue
            if dst in idx:
                idx.setdefault(src, idx[dst])
    return idx


def build_glossary(
    d: Path, explanations: dict[str, dict], materials: dict[int, dict], topics: list[dict]
) -> tuple[dict[str, dict], list[str]]:
    """用語集を解説から派生させる。戻り値は (用語 → {brief, topic_id}, 解決できなかった用語)。

    種は解説の choices[].term。同じ用語が複数の問題に出てきたら、**最も新しい問題**の
    note を代表にする（新しい回の言い回しに寄せる）。data/<試験>/glossary_overrides.json
    があればそれで上書きできる。

    topic_id は論点名・別名と**完全一致**したときだけ入れる。入っていればポップの中に
    「この論点を学ぶ →」が出る。一致しなければ説明だけを出す。

    本文中の `[[用語]]` で拾えなかったものは、その用語が指す論点の explanation の
    第1文で補う。補えなければ解決できなかった用語として返す（check_explanations.py が
    これを問題として止める。glossary に無い用語は画面で色が付かないので、
    ポップのつもりで書いた箇所が黙って素の文字になる）。"""
    to_topic = _term_index(d, topics)
    gl: dict[str, dict] = {}

    for e in explanations.values():
        rank = exam_rank(exam_of_question_id(e.get("question_id", "")))
        for c in e.get("choices", []):
            term = (c.get("term") or "").strip()
            note = _strip_marks(c.get("note") or "")
            note = re.sub(r"^正解[。．，、]?\s*", "", note).strip()
            note = note_brief(note)
            if not term or not note:
                continue
            cur = gl.get(term)
            if cur and cur["_rank"] >= rank:
                continue
            gl[term] = {"brief": note, "topic_id": to_topic.get(term), "_rank": rank}

    ov_path = d / "glossary_overrides.json"
    if ov_path.exists():
        for term, v in json.loads(ov_path.read_text(encoding="utf-8")).items():
            if term.startswith("_"):
                continue
            v = {"brief": v} if isinstance(v, str) else dict(v)
            cur = gl.setdefault(term, {"brief": "", "topic_id": to_topic.get(term), "_rank": (0, 0)})
            if v.get("brief"):
                cur["brief"] = _strip_marks(v["brief"])
            if "topic_id" in v:
                cur["topic_id"] = v["topic_id"]

    refs: set[str] = set()
    for m in materials.values():
        refs |= set(TERM_REF.findall((m.get("explanation") or "") + "\n" + (m.get("detail") or "")))
    for e in explanations.values():
        refs |= set(TERM_REF.findall(e.get("correct_reason") or ""))
        for c in e.get("choices", []):
            refs |= set(TERM_REF.findall(c.get("note") or ""))

    unresolved: list[str] = []
    for term in sorted(refs):
        if term in gl and gl[term]["brief"]:
            continue
        tid = to_topic.get(term)
        ex = (materials.get(tid) or {}).get("explanation") if tid else None
        if tid and ex:
            gl[term] = {"brief": _first_sentence(ex), "topic_id": tid, "_rank": (0, 0)}
        else:
            unresolved.append(term)

    return {k: v for k, v in gl.items() if v["brief"]}, unresolved


def is_modified(qq: dict) -> bool:
    """原文を書き換えているか。立っていれば画面に「一部改変」を併記する。"""
    body = qq.get("text", "") + " " + " ".join((qq.get("choices") or {}).values())
    return any(pat.search(body) for pat, _ in MODIFICATION_MARKS)


def _q(v) -> str:
    """SQL リテラルに変換する。"""
    if v is None:
        return "NULL"
    if isinstance(v, bool):
        return "1" if v else "0"
    if isinstance(v, (int, float)):
        return str(v)
    return "'" + str(v).replace("'", "''") + "'"


def _say(*parts) -> None:
    """人が読む報告。標準出力は結果の JSON だけにする。"""
    print(*parts, file=sys.stderr)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", default="data/ip", type=Path)
    ap.add_argument("--out", default=None, type=Path)
    ap.add_argument("--exam-name", default=None,
                    help="出典表示に入れる試験名。既定は --data から決まるので普段は不要")
    ap.add_argument("--figures", default=None, type=Path)
    args = ap.parse_args()
    d = args.data
    out = args.out or (d / "seed.sql")
    args.figures = args.figures or Path("public/figures") / d.name

    refusal = learning_refusal(d, registered=True)
    if refusal:
        return emit_refusal(refusal)
    exam_name = args.exam_name or EXAM_NAMES[d.name]

    plan_files = _unit_plan_files(d)
    if plan_files:
        stops = unit_plan_stops(d)
        if stops:
            _say(f"[停止] 単元の構成が門の止める理由に当たります（{len(stops)} 件）。投入を書き出しません:")
            for x in stops:
                _say(f"  - {x.get('where')}: {x.get('reason')}（{x.get('kind')}）")
            return emit_refusal(tool_error(CODE.CONFLICT, "単元の構成が単元の構成の門の止める理由に当たる", stops=stops))

    pm = _targets()[d.name].get("pm")
    pm_cases: list[dict] = []
    if pm and pm_has_cases(d):
        stops, pm_cases = pm_gate_stops(d, pm)
        if stops:
            _say(f"[停止] 午後の物が午後の教材の門の止める理由に当たります（{len(stops)} 件）。投入を書き出しません:")
            for x in stops:
                _say(f"  - {x['where']}: {x['reason']}（{x['kind']}）")
            return emit_refusal(tool_error(CODE.CONFLICT, "午後の物が午後の教材の門の止める理由に当たる", stops=stops))

    syllabus = json.loads((d / "syllabus.json").read_text(encoding="utf-8"))
    topics = json.loads((d / "topics.json").read_text(encoding="utf-8"))
    labels = json.loads((d / "exam_labels.json").read_text(encoding="utf-8"))
    keys = json.loads((d / "answer_keys.json").read_text(encoding="utf-8"))

    question_files = sorted((d / "questions").glob("*.json"))
    if not question_files:
        sys.exit(f"{d}/questions に問題データがありません")

    lines: list[str] = [
        "-- study-app 初期データ。scripts/build_seed.py が生成。手で編集しない。",
        "DELETE FROM topic_questions;  -- 紐付けは毎回作り直す（参照されていない）",
    ]

    for it in syllabus["items"]:
        lines.append(
            "INSERT INTO syllabus_items (id, name, field, major_no, major, middle_no, middle) VALUES ("
            + ", ".join(_q(x) for x in (
                it["number"], it["name"], it["field"],
                it["major_no"], it["major"], it["middle_no"], it["middle"],
            ))
            + ") ON CONFLICT(id) DO UPDATE SET name=excluded.name, field=excluded.field,"
            " major_no=excluded.major_no, major=excluded.major,"
            " middle_no=excluded.middle_no, middle=excluded.middle;"
        )

    question_ids: set[str] = set()
    content_keys: dict[str, list[str]] = {}
    missing_answer: list[str] = []
    missing_figure_image: list[str] = []
    for path in question_files:
        data = json.loads(path.read_text(encoding="utf-8"))
        exam = data["exam"]
        label = labels.get(exam, exam)
        key = keys.get(exam, {})
        for qq in data["questions"]:
            n = qq["number"]
            answer = key.get(str(n))
            if not answer:
                missing_answer.append(f"{exam}-q{n}")
                continue
            qid = f"{exam}-q{n}"
            question_ids.add(qid)
            content_keys.setdefault(content_key_of(qq), []).append(qid)
            citation = f"出典：{label} {exam_name} 問{n}"
            fig = args.figures / f"{qid}.png"
            figure_image = f"/figures/{d.name}/{qid}.png" if fig.exists() else None
            fd = qq.get("figure_description") or ""
            if not figure_image and DIAGRAM_MARKER.search(fd) and fd.count("|") <= 4:
                missing_figure_image.append(qid)
            lines.append(
                "INSERT INTO past_questions (id, exam, exam_label, number, text, choices, answer,"
                " has_figure, figure_description, figure_image, citation, modified,"
                " content_key) VALUES ("
                + ", ".join(_q(x) for x in (
                    qid, exam, label, n, qq["text"],
                    json.dumps(qq["choices"], ensure_ascii=False),
                    answer,
                    bool(qq.get("has_figure")),
                    qq.get("figure_description"),
                    figure_image,
                    citation,
                    is_modified(qq),
                    content_key_of(qq),
                ))
                + ") ON CONFLICT(id) DO UPDATE SET text=excluded.text, choices=excluded.choices,"
                " answer=excluded.answer, exam_label=excluded.exam_label,"
                " has_figure=excluded.has_figure,"
                " figure_description=excluded.figure_description,"
                " figure_image=excluded.figure_image, citation=excluded.citation,"
                " modified=excluded.modified, content_key=excluded.content_key;"
            )

    chosen = select_materials(d)
    materials = materials_of(chosen)
    material_mismatch: list[str] = []

    linked = 0
    orphan_links: list[str] = []
    for t in topics["topics"]:
        tid = t["id"]
        valid = [f"{qq['exam']}-q{qq['number']}" for qq in t["questions"]]
        valid = [v for v in valid if v in question_ids]
        orphan_links.extend(
            f"{qq['exam']}-q{qq['number']}" for qq in t["questions"]
            if f"{qq['exam']}-q{qq['number']}" not in question_ids
        )
        m = materials.get(tid)
        if m and m.get("term") and m["term"] != t["term"]:
            material_mismatch.append(f"id={tid} 教材『{m['term']}』 ⇔ 論点『{t['term']}』")
            m = None
        has_order = any("sort_order" in x for x in topics["topics"])
        has_round = any("round" in x for x in topics["topics"])
        extra_cols = (["sort_order"] if has_order else []) + (["round", "round_label", "tier", "subtitle"] if has_round else [])
        cols = ", ".join(["id", "term", "syllabus_item_id", "is_new", "explanation", "detail", "question_count"] + extra_cols)
        vals = [tid, t["term"], t["syllabus_item"], bool(t["is_new"]), (m or {}).get("explanation"), (m or {}).get("detail"), len(valid)]
        vals += [t.get(c) for c in extra_cols]
        lines.append(
            f"INSERT INTO topics ({cols}) VALUES ("
            + ", ".join(_q(x) for x in vals)
            + ") ON CONFLICT(id) DO UPDATE SET term=excluded.term,"
            " syllabus_item_id=excluded.syllabus_item_id, is_new=excluded.is_new,"
            " explanation=excluded.explanation, detail=excluded.detail,"
            " question_count=excluded.question_count," + "".join(f" {c}=excluded.{c}," for c in extra_cols) + " updated_at=(unixepoch());"
        )
        for qid in valid:
            lines.append(
                f"INSERT INTO topic_questions (topic_id, question_id, is_primary) VALUES ({tid}, {_q(qid)}, 1);"
            )
            linked += 1

    kept = ", ".join(str(t["id"]) for t in topics["topics"])
    lines.append(f"DELETE FROM topics WHERE id NOT IN ({kept});")

    if plan_files:
        lines.extend(unit_plan_statements(plan_files))

    explanations, expl_dup = read_explanations(d)
    expl_unknown: list[str] = []
    expl_written = 0
    for ck in sorted(explanations):
        e = explanations[ck]
        if ck not in content_keys:
            expl_unknown.append(f"{e.get('_file')}: {e.get('question_id')}（{ck}）")
            continue
        choices = [
            {"label": c.get("label"), "term": c.get("term") or None, "note": c.get("note")}
            for c in e.get("choices", [])
        ]
        lines.append(
            "INSERT INTO question_explanations (content_key, correct_reason, choices_json,"
            " updated_at) VALUES ("
            + ", ".join(_q(x) for x in (
                ck,
                e.get("correct_reason"),
                json.dumps(choices, ensure_ascii=False),
                datetime.date.today().isoformat(),
            ))
            + ") ON CONFLICT(content_key) DO UPDATE SET correct_reason=excluded.correct_reason,"
            " choices_json=excluded.choices_json, updated_at=excluded.updated_at;"
        )
        expl_written += 1

    glossary, unresolved_terms = build_glossary(d, explanations, materials, topics["topics"])
    lines.append("DELETE FROM glossary;  -- 解説から毎回派生させる（誰も参照していない）")
    for term in sorted(glossary):
        g = glossary[term]
        lines.append(
            "INSERT INTO glossary (term, brief, topic_id) VALUES ("
            + ", ".join(_q(x) for x in (term, g["brief"], g.get("topic_id")))
            + ") ON CONFLICT(term) DO UPDATE SET brief=excluded.brief, topic_id=excluded.topic_id;"
        )

    if pm_cases:
        lines.extend(pm_statements(d, pm_cases, labels, pm))

    mock_size, mock_sec = EXAM_SETTINGS[d.name]
    lines.append(
        f"INSERT INTO app_settings (id, mock_size, mock_time_limit_sec) VALUES ('default', {mock_size}, {mock_sec})"
        " ON CONFLICT(id) DO NOTHING;"
    )

    out.write_text("\n".join(lines) + "\n", encoding="utf-8")

    _say(f"→ {out}（{len(lines)} 文）")
    _say(f"  シラバス項目 : {len(syllabus['items'])}")
    _say(f"  過去問       : {len(question_ids)}")
    _say(f"  論点         : {len(topics['topics'])}")
    _say(f"  論点⇔過去問  : {linked} 件")
    written = sum(1 for t in topics["topics"] if materials.get(t["id"]))
    _say(f"  教材あり     : {written} / {len(topics['topics'])} 論点")
    v2 = sum(1 for m in materials.values() if "###" in (m.get("detail") or ""))
    _say(f"  うち v2 済み : {v2} 論点")
    _say(f"  図の画像あり : {len(list(args.figures.glob('*.png')))} 問")
    _say(f"  問題解説     : {expl_written} 本 / 用語集 {len(glossary)} 語")
    if missing_figure_image:
        _say(f"\n[警告] 図として描かれているのに画像が無い問題 {len(missing_figure_image)} 件。")
        _say("        scripts/crop_figures.py で切り出すと学習しやすくなります:")
        for x in missing_figure_image[:10]:
            _say(f"          {x}")
    if expl_unknown:
        _say(f"\n[警告] 実在しない content_key を指す解説 {len(expl_unknown)} 件（投入しません）:")
        for x in expl_unknown[:5]:
            _say(f"  {x}")
    if expl_dup:
        _say(f"[警告] 複数ファイルに重複した解説 {len(set(expl_dup))} 件（後勝ち）: {sorted(set(expl_dup))[:5]}")
    if unresolved_terms:
        _say(f"[警告] 用語集で解決できない [[用語]] {len(unresolved_terms)} 件"
              f"（画面では色が付かず素の文字になる）: {unresolved_terms[:5]}")
    if material_mismatch:
        _say(f"\n[警告] 教材と論点の対応がずれています {len(material_mismatch)} 件（該当分は投入しません）:")
        for x in material_mismatch[:5]:
            _say(f"  {x}")
    if missing_answer:
        _say(f"\n[警告] 正解表に無く投入しなかった問題 {len(missing_answer)} 件: {missing_answer[:5]}")
    if orphan_links:
        _say(f"[警告] 未投入の問題を指す紐付け {len(orphan_links)} 件（無視した）: {sorted(set(orphan_links))[:5]}")
    counts = generation_counts(chosen)
    _say(f"  選んだ世代   : {counts}")
    _say(f"  単元の構成   : {len(plan_files)} 単元")
    _say(f"  午後の事例   : {len(pm_cases)} 事例")
    print(json.dumps({"exitCode": 0, "output": out.as_posix(), "topicsByGeneration": counts,
                      "units": len(plan_files), "pmCases": len(pm_cases)}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
