import glob
import json
import os
import sys
import tempfile

from coverage import Coverage, CoverageData


def main():
    root, raw, out, accepted_path = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4]
    with open(accepted_path, encoding="utf-8") as f:
        accepted = json.load(f)
    lines = {}
    skipped = 0
    for f in sorted(glob.glob(os.path.join(raw, ".coverage*"))):
        try:
            data = CoverageData(basename=f)
            data.read()
            measured = {name: data.lines(name) or [] for name in data.measured_files()}
        except Exception:
            skipped += 1
            continue
        sources = accepted.get(os.path.basename(f), {})
        for name, ls in measured.items():
            source = sources.get(name)
            if source is None:
                continue
            lines.setdefault(source, set()).update(ls)
    if lines:
        with tempfile.TemporaryDirectory() as tmp:
            merged = CoverageData(basename=os.path.join(tmp, "merged"))
            merged.add_lines({k: sorted(v) for k, v in lines.items()})
            merged.write()
            cov = Coverage(data_file=os.path.join(tmp, "merged"), config_file=False)
            cov.load()
            os.chdir(root)
            cov.lcov_report(outfile=out, ignore_errors=True)
    else:
        open(out, "w").close()
    print(skipped)


if __name__ == "__main__":
    main()
