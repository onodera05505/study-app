# 実行の記録の足場（ADR-0015）: bash が起動のたびに読むファイル（BASH_ENV）。
# 標準出力・標準エラーには何も足さない（書けないときも黙る）。記録のファイルは TEST_RECORD_SH（run.mjs が worker の中で渡す）。
# 書き込みが失敗しても trap を失敗で終えない（`|| :`）。DEBUG の trap の失敗は、`set -e` の道具を次の命令の前で黙って終了の状態 1 で終えさせる。
# 記録を取る間だけ、bash の特殊変数 $_ の値が変わる。自分で DEBUG の trap を張る道具は記録できない。
if [ -n "${TEST_RECORD_SH:-}" ]; then
  __test_record_start="$PWD"
  __test_record_sources="${TEST_RECORD_SH%/*}/sources"
  __test_record_nl=$'\n'
  __test_record_tab=$'\t'
  __test_record_copies="$__test_record_nl"
  set -o functrace
  trap '{ __test_record_line="$LINENO" __test_record_fn="${FUNCNAME[0]:-}" __test_record_file="${BASH_SOURCE[0]:-}" __test_record_copy=""; if [ -n "$__test_record_file" ]; then case "$__test_record_file" in /*) __test_record_at="$__test_record_file" ;; *) __test_record_at="$__test_record_start/$__test_record_file" ;; esac; case "$__test_record_copies" in *"$__test_record_nl$__test_record_at$__test_record_tab"*) __test_record_copy="${__test_record_copies#*"$__test_record_nl$__test_record_at$__test_record_tab"}"; __test_record_copy="${__test_record_copy%%"$__test_record_nl"*}" ;; *) __test_record_copy=$(mktemp "$__test_record_sources/XXXXXXXX" 2>/dev/null || :); if [ -n "$__test_record_copy" ] && ! cp -- "$__test_record_at" "$__test_record_copy"; then __test_record_copy=""; fi; __test_record_copies="$__test_record_copies$__test_record_at$__test_record_tab$__test_record_copy$__test_record_nl" ;; esac; fi; printf "%s\t%s\t%s\t%s\t%s\n" "$__test_record_start" "$__test_record_file" "$__test_record_line" "$__test_record_fn" "$__test_record_copy" >> "$TEST_RECORD_SH"; } 2>/dev/null || :' DEBUG
fi
