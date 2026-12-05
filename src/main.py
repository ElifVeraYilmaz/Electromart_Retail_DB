"""Python test and measurement layer of the ElectroMart database (report 3.7, 3.8, 3.9).

Usage:
  python src/main.py ect         error compounding tests (3.9) and validation scenarios (3.7.4)
  python src/main.py benchmark   database size and query time with / without indexes (3.8, 3.13)
  python src/main.py all         both (default)
"""
import sys

import benchmark
import ect_tests


def main():
    what = sys.argv[1] if len(sys.argv) > 1 else "all"
    sys.argv = sys.argv[:1] + sys.argv[2:]  # remaining arguments (benchmark volumes) go to the script
    status = 0
    if what in ("ect", "all"):
        status |= ect_tests.main()
    if what in ("benchmark", "all"):
        status |= benchmark.main()
    if what not in ("ect", "benchmark", "all"):
        print(__doc__)
        return 2
    return status


if __name__ == "__main__":
    raise SystemExit(main())
