#!/usr/bin/env python3
"""Round-7 validator: golden-fixture provenance validation.

Preserves every Round-6 check (exact permission/onboarding Counters, 49-ID
comparison, Scenario 1/2 documented-composition parsing, Scenario 3 all-49,
mutation coverage, arithmetic, sensitivity labels, NAV AI exclusion,
cross-document checks) and ADDS provenance validation.

Provenance validation compares THREE independently-sourced sets:
  1. the original independent reference register (earliest preserved 49-ID
     list, preserved immutably as `original-source-register-round1.csv`),
  2. the golden fixture (`golden_fixture.py`), and
  3. the CSV under test.
It asserts exact equality across all three, 49 unique IDs, no missing, no
unexpected, and no duplicates. The original reference is never modified.
"""
import csv
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from validate_round6 import run_validation, DOC_NAMES  # preserved Round-6 checks
from golden_fixture import ALL_SOURCE_IDS  # default fixture set


def load_ids(path):
    rows = list(csv.DictReader(open(path, newline="", encoding="utf-8")))
    return [r["source_id"].strip() for r in rows], rows


def provenance_checks(ref_ids, fixture_ids, csv_ids):
    """Three-way provenance comparison. Returns (ok, lines).

    ref_ids      : original independent reference register IDs (immutable).
    fixture_ids  : the golden-fixture ID set under test.
    csv_ids      : the CSV-under-test ID list.
    """
    ok = True
    lines = []

    def check(label, cond, detail=""):
        nonlocal ok
        if not cond:
            ok = False
        lines.append(f"[{'PASS' if cond else 'FAIL'}] {label}" + (f" — {detail}" if detail else ""))

    lines.append("=== PROVENANCE: three-way independent comparison ===")

    ref_set = set(ref_ids)
    fx_set = set(fixture_ids)
    csv_set = set(csv_ids)

    # Reference register sanity.
    check("original reference has exactly 49 IDs", len(ref_ids) == 49, f"got {len(ref_ids)}")
    check("original reference has 49 unique IDs", len(ref_set) == 49, f"got {len(ref_set)}")
    check("original reference has no duplicates",
          len(ref_ids) == len(ref_set), str([i for i in ref_ids if ref_ids.count(i) > 1]))

    # Golden fixture sanity.
    check("golden fixture has exactly 49 IDs", len(fixture_ids) == 49, f"got {len(fixture_ids)}")
    check("golden fixture has 49 unique IDs", len(fx_set) == 49, f"got {len(fx_set)}")

    # CSV under test sanity.
    check("CSV under test has exactly 49 IDs", len(csv_ids) == 49, f"got {len(csv_ids)}")
    check("CSV under test has 49 unique IDs", len(csv_set) == 49, f"got {len(csv_set)}")

    # Three-way exact equality.
    check("reference == golden fixture (exact)", ref_set == fx_set,
          f"ref-fixture missing={sorted(ref_set - fx_set)} "
          f"unexpected={sorted(fx_set - ref_set)}")
    check("reference == CSV under test (exact)", ref_set == csv_set,
          f"ref-csv missing={sorted(ref_set - csv_set)} "
          f"unexpected={sorted(csv_set - ref_set)}")
    check("golden fixture == CSV under test (exact)", fx_set == csv_set,
          f"fx-csv missing={sorted(fx_set - csv_set)} "
          f"unexpected={sorted(csv_set - fx_set)}")

    # No missing / no unexpected / no duplicates (reference as the anchor).
    check("no ID missing from golden fixture", ref_set.issubset(fx_set),
          f"missing={sorted(ref_set - fx_set)}")
    check("no unexpected ID in golden fixture", fx_set.issubset(ref_set),
          f"unexpected={sorted(fx_set - ref_set)}")
    check("no ID missing from CSV under test", ref_set.issubset(csv_set),
          f"missing={sorted(ref_set - csv_set)}")
    check("no unexpected ID in CSV under test", csv_set.issubset(ref_set),
          f"unexpected={sorted(csv_set - ref_set)}")
    check("no duplicate IDs in reference", len(ref_ids) == len(ref_set))
    check("no duplicate IDs in golden fixture", len(fixture_ids) == len(fx_set))
    check("no duplicate IDs in CSV under test", len(csv_ids) == len(csv_set))

    return ok, lines


def run_validation_round7(csv_path, docs_dir, ref_path, fixture_ids=None):
    if fixture_ids is None:
        fixture_ids = set(ALL_SOURCE_IDS)

    # 1. Preserve all Round-6 checks.
    ok6, lines6 = run_validation(csv_path, docs_dir)

    # 2. Provenance validation (three-way).
    csv_ids, _ = load_ids(csv_path)
    ref_ids, _ = load_ids(ref_path)
    ok_prov, lines_prov = provenance_checks(ref_ids, fixture_ids, csv_ids)

    lines = lines6 + [""] + lines_prov
    ok = ok6 and ok_prov
    return ok, lines


def main():
    csv_path = "docs/mission12/SOURCE-ACQUISITION-INVENTORY.csv"
    docs_dir = "docs/mission12"
    ref_path = os.path.join(os.path.dirname(os.path.abspath(__file__)),
                            "original-source-register-round1.csv")
    if "--csv" in sys.argv:
        csv_path = sys.argv[sys.argv.index("--csv") + 1]
    if "--docs-dir" in sys.argv:
        docs_dir = sys.argv[sys.argv.index("--docs-dir") + 1]
    if "--ref" in sys.argv:
        ref_path = sys.argv[sys.argv.index("--ref") + 1]
    ok, lines = run_validation_round7(csv_path, docs_dir, ref_path)
    for l in lines:
        print(l)
    print("\n=== RESULT ===")
    print("ALL CHECKS PASSED" if ok else "SOME CHECKS FAILED")
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
