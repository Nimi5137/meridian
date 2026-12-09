#!/usr/bin/env python3
"""Round-7 mutation tests.

Preserves the five Round-6 mutations (remove ID, add unexpected ID, duplicate
ID, alter documented Scenario 1, alter documented Scenario 2) and ADDS mutation
tests that alter the golden fixture itself, confirming the independent-reference
(provenance) comparison fails. The original reference register is never modified:
fixture mutations are applied in-memory to the fixture set passed to the
comparison function, and the reference artifact is left immutable.
"""
import csv
import os
import shutil
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from validate_round7 import run_validation_round7, provenance_checks, load_ids
from validate_round6 import DOC_NAMES
from golden_fixture import ALL_SOURCE_IDS

REAL_CSV = "docs/mission12/SOURCE-ACQUISITION-INVENTORY.csv"
REAL_DOCS_DIR = "docs/mission12"
REF_CSV = os.path.join(HERE, "original-source-register-round1.csv")


# ---------- helpers for CSV/doc mutations (Round-6 style) ----------
def copy_docs(dest_dir):
    for name in DOC_NAMES:
        shutil.copy(os.path.join(REAL_DOCS_DIR, name), os.path.join(dest_dir, name))


def read_rows(path):
    with open(path, newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def write_csv(path, rows, header):
    with open(path, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=header)
        w.writeheader()
        for r in rows:
            w.writerow(r)


def run_csv_case(name, mutate_csv=None, mutate_docs=None):
    tmp = tempfile.mkdtemp(prefix="mission12_r7_")
    try:
        csv_path = os.path.join(tmp, "inventory.csv")
        docs_dir = os.path.join(tmp, "docs")
        os.makedirs(docs_dir)
        rows = read_rows(REAL_CSV)
        header = list(rows[0].keys())
        if mutate_csv is not None:
            rows = mutate_csv(rows)
        write_csv(csv_path, rows, header)
        copy_docs(docs_dir)
        if mutate_docs is not None:
            mutate_docs(docs_dir)
        ok, lines = run_validation_round7(csv_path, docs_dir, REF_CSV)
        fails = [l for l in lines if l.startswith("[FAIL]")]
        print(f"[{'CAUGHT' if not ok else 'NOT-CAUGHT'}] {name}")
        for fl in fails:
            print(f"       {fl}")
        return not ok
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


# ---------- provenance (fixture) mutation tests ----------
def run_provenance_case(name, mutate_fixture):
    ref_ids, _ = load_ids(REF_CSV)
    csv_ids, _ = load_ids(REAL_CSV)
    fixture_ids = set(ALL_SOURCE_IDS)
    mutated = mutate_fixture(fixture_ids)
    ok, lines = provenance_checks(ref_ids, mutated, csv_ids)
    fails = [l for l in lines if l.startswith("[FAIL]")]
    print(f"[{'CAUGHT' if not ok else 'NOT-CAUGHT'}] {name}")
    for fl in fails:
        print(f"       {fl}")
    return not ok


def main():
    all_caught = True

    # Baseline: unmutated full validation (Round-6 + provenance) must PASS.
    ok, lines = run_validation_round7(REAL_CSV, REAL_DOCS_DIR, REF_CSV)
    print(f"[{'PASS' if ok else 'FAIL'}] baseline (unmutated) validation")
    if not ok:
        for l in lines:
            if l.startswith("[FAIL]"):
                print(f"       {l}")
        all_caught = False
    print()

    # ---- Round-6 mutations (preserved) ----
    def remove_id(rows):
        return [r for r in rows if r["source_id"] != "apify"]
    all_caught &= run_csv_case("Mutation A: remove an ID (apify)", mutate_csv=remove_id)
    print()

    def add_id(rows):
        new = dict(rows[0])
        new["source_id"] = "fake_unexpected_source"
        return rows + [new]
    all_caught &= run_csv_case("Mutation B: add an unexpected ID", mutate_csv=add_id)
    print()

    def dup_id(rows):
        dup = dict(rows[0])
        return rows + [dup]
    all_caught &= run_csv_case("Mutation C: duplicate an ID", mutate_csv=dup_id)
    print()

    def mutate_s1(docs_dir):
        p = os.path.join(docs_dir, "GLOBAL-COVERAGE-MODEL.md")
        t = open(p, encoding="utf-8").read()
        t = t.replace("`usajobs`, `sweden_jobtech`, `norway_nav` (3 sources)",
                      "`usajobs`, `sweden_jobtech`, `finland_jmf` (3 sources)")
        open(p, "w", encoding="utf-8").write(t)
    all_caught &= run_csv_case("Mutation D: alter documented Scenario 1 composition",
                               mutate_docs=mutate_s1)
    print()

    def mutate_s2(docs_dir):
        p = os.path.join(docs_dir, "GLOBAL-COVERAGE-MODEL.md")
        t = open(p, encoding="utf-8").read()
        t = t.replace("`cleanjobdata` (9 sources)", "`indeed` (9 sources)")
        open(p, "w", encoding="utf-8").write(t)
    all_caught &= run_csv_case("Mutation E: alter documented Scenario 2 composition",
                               mutate_docs=mutate_s2)
    print()

    # ---- Round-7: fixture mutations (provenance must fail) ----
    def fx_remove(s):
        s = set(s); s.discard("apify"); return s
    all_caught &= run_provenance_case("Mutation F: fixture remove an ID (apify)",
                                     mutate_fixture=fx_remove)
    print()

    def fx_add(s):
        s = set(s); s.add("fake_fixture_id"); return s
    all_caught &= run_provenance_case("Mutation G: fixture add an unexpected ID",
                                     mutate_fixture=fx_add)
    print()

    def fx_dup(s):
        # Duplicate an ID by returning a list with a repeated element while
        # keeping the set equal — this must still be caught as a duplicate.
        return sorted(s) + [sorted(s)[0]]
    all_caught &= run_provenance_case("Mutation H: fixture duplicate an ID",
                                     mutate_fixture=fx_dup)
    print()

    def ref_mutate(s):
        # In-memory reference mutation (artifact NOT touched) — must fail.
        return s
    # Test reference mutation by mutating the reference side instead.
    ref_ids, _ = load_ids(REF_CSV)
    csv_ids, _ = load_ids(REAL_CSV)
    mutated_ref = [i for i in ref_ids if i != "apify"]
    ok_r, lines_r = provenance_checks(mutated_ref, set(ALL_SOURCE_IDS), csv_ids)
    fails_r = [l for l in lines_r if l.startswith("[FAIL]")]
    print(f"[{'CAUGHT' if not ok_r else 'NOT-CAUGHT'}] Mutation I: reference remove an ID (in-memory; artifact immutable)")
    for fl in fails_r:
        print(f"       {fl}")
    all_caught &= (not ok_r)
    print()

    print("=== MUTATION TEST RESULT ===")
    if all_caught:
        print("ALL MUTATIONS CAUGHT (baseline passes, every mutation fails)")
        sys.exit(0)
    else:
        print("SOME MUTATIONS NOT CAUGHT OR BASELINE FAILED")
        sys.exit(1)


if __name__ == "__main__":
    main()
