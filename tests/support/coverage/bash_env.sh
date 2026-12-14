if [ -n "${TEST_RECORD_SH:-}" ]; then
  __test_record_start="$PWD"
  __test_record_sources="${TEST_RECORD_SH%/*}/sources"
  __test_record_nl=$'\n'
  __test_record_tab=$'\t'
  __test_record_copies="$__test_record_nl"
  set -o functrace
  trap '{ __test_record_line="$LINENO" __test_record_fn="${FUNCNAME[0]:-}" __test_record_file="${BASH_SOURCE[0]:-}" __test_record_copy=""; if [ -n "$__test_record_file" ]; then case "$__test_record_file" in /*) __test_record_at="$__test_record_file" ;; *) __test_record_at="$__test_record_start/$__test_record_file" ;; esac; case "$__test_record_copies" in *"$__test_record_nl$__test_record_at$__test_record_tab"*) __test_record_copy="${__test_record_copies#*"$__test_record_nl$__test_record_at$__test_record_tab"}"; __test_record_copy="${__test_record_copy%%"$__test_record_nl"*}" ;; *) __test_record_copy=$(mktemp "$__test_record_sources/XXXXXXXX" 2>/dev/null || :); if [ -n "$__test_record_copy" ] && ! cp -- "$__test_record_at" "$__test_record_copy"; then __test_record_copy=""; fi; __test_record_copies="$__test_record_copies$__test_record_at$__test_record_tab$__test_record_copy$__test_record_nl" ;; esac; fi; printf "%s\t%s\t%s\t%s\t%s\n" "$__test_record_start" "$__test_record_file" "$__test_record_line" "$__test_record_fn" "$__test_record_copy" >> "$TEST_RECORD_SH"; } 2>/dev/null || :' DEBUG
fi
