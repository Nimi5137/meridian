#!/usr/bin/env python3
"""Round-6 mutation tests: verify that the validator catches incorrect
scenario composition and source-identity mutations.

Each mutation is applied to a temporary copy of the CSV and/or documents, and
`validate_round6.run_validation` is invoked against the mutated inputs. A mutation
is considered caught if validation returns ok == False (at least one FAIL).

Mutations:
  A. Remove an ID (drop a source row).
  B. Add an unexpected ID (insert a new source row).
  C. Duplicate an ID (duplicate a source row).
  D. Alter the documented Scenario 1 composition.
  E. Alter the documented Scenario 2 composition.

The baseline (unmutated) validation must PASS; every mutation must FAIL.
"""
import csv
import os
import shutil
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from validate_round6 import run_validation, DOC_NAMES

REAL_CSV = "docs/mission12/SOURCE-ACQUISITION-INVENTORY.csv"
REAL_DOCS_DIR = "docs/mission12"


def copy_docs(dest_dir):
    for name in DOC_NAMES:
        shutil.copy(os.path.join(REAL_DOCS_DIR, name), os.path.join(dest_dir, name))


def read_rows(path):
    with open(path, newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f)), list(csv.reader(f))


def write_csv(path, rows, header):
    with open(path, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=header)
        w.writeheader()
        for r in rows:
            w.writerow(r)


def run_case(name, mutate_csv=None, mutate_docs=None):
    tmp = tempfile.mkdtemp(prefix="mission12_r6_")
    try:
        csv_path = os.path.join(tmp, "inventory.csv")
        docs_dir = os.path.join(tmp, "docs")
        os.makedirs(docs_dir)
        # Copy the real CSV and docs, then apply mutations.
        rows, raw = read_rows(REAL_CSV)
        header = list(rows[0].keys())
        if mutate_csv is not None:
            rows = mutate_csv(rows)
        write_csv(csv_path, rows, header)
        copy_docs(docs_dir)
        if mutate_docs is not None:
            mutate_docs(docs_dir)
        ok, lines = run_validation(csv_path, docs_dir)
        fails = [l for l in lines if l.startswith("[FAIL]")]
        print(f"[{'CAUGHT' if not ok else 'NOT-CAUGHT'}] {name}")
        for fl in fails:
            print(f"       {fl}")
        return not ok  # True if the mutation was caught (validation failed)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def main():
    all_caught = True

    # Baseline: unmutated must PASS.
    ok, lines = run_validation(REAL_CSV, REAL_DOCS_DIR)
    print(f"[{'PASS' if ok else 'FAIL'}] baseline (unmutated) validation")
    if not ok:
        for l in lines:
            if l.startswith("[FAIL]"):
                print(f"       {l}")
        all_caught = False
    print()

    # Mutation A: remove an ID (drop the 'apify' row).
    def remove_id(rows):
        return [r for r in rows if r["source_id"] != "apify"]
    all_caught &= run_case("Mutation A: remove an ID (apify)", mutate_csv=remove_id)
    print()

    # Mutation B: add an unexpected ID.
    def add_id(rows):
        new = dict(rows[0])
        new["source_id"] = "fake_unexpected_source"
        return rows + [new]
    all_caught &= run_case("Mutation B: add an unexpected ID", mutate_csv=add_id)
    print()

    # Mutation C: duplicate an ID.
    def dup_id(rows):
        dup = dict(rows[0])
        return rows + [dup]
    all_caught &= run_case("Mutation C: duplicate an ID", mutate_csv=dup_id)
    print()

    # Mutation D: alter documented Scenario 1 composition
    # (swap norway_nav for finland_jmf -> wrong set and a non-Category-A source).
    def mutate_s1(docs_dir):
        p = os.path.join(docs_dir, "GLOBAL-COVERAGE-MODEL.md")
        t = open(p, encoding="utf-8").read()
        t = t.replace("`usajobs`, `sweden_jobtech`, `norway_nav` (3 sources)",
                      "`usajobs`, `sweden_jobtech`, `finland_jmf` (3 sources)")
        open(p, "w", encoding="utf-8").write(t)
    all_caught &= run_case("Mutation D: alter documented Scenario 1 composition",
                           mutate_docs=mutate_s1)
    print()

    # Mutation E: alter documented Scenario 2 composition
    # (replace cleanjobdata with indeed -> wrong set and a Category C source).
    def mutate_s2(docs_dir):
        p = os.path.join(docs_dir, "GLOBAL-COVERAGE-MODEL.md")
        t = open(p, encoding="utf-8").read()
        t = t.replace("`cleanjobdata` (9 sources)", "`indeed` (9 sources)")
        open(p, "w", encoding="utf-8").write(t)
    all_caught &= run_case("Mutation E: alter documented Scenario 2 composition",
                           mutate_docs=mutate_s2)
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
