"""CLI entry point for the Python AstraPath pipeline.

Usage:
    python main.py --scenario dense_market --seconds 60 --report out/report.json
"""

from __future__ import annotations

import argparse
import os

try:
    from .ada.scenarios import SCENARIOS          # python -m python.main
    from .ada.simulator import save_report, simulate
except ImportError:
    from ada.scenarios import SCENARIOS           # python main.py (cwd=python/)
    from ada.simulator import save_report, simulate


def main() -> None:
    parser = argparse.ArgumentParser(description="AstraPath Python simulation")
    parser.add_argument("--scenario", default="village_road", help="scenario id (default: village_road)")
    parser.add_argument("--seconds", type=float, default=60.0, help="max simulation seconds (default: 60)")
    parser.add_argument("--report", default=None, help="optional JSON report path")
    parser.add_argument("--list", action="store_true", help="list available scenarios and exit")
    parser.add_argument("--quiet", action="store_true", help="suppress per-tick console output")
    args = parser.parse_args()

    if args.list:
        print("Available scenarios:")
        for s in SCENARIOS:
            print(f"  {s.id:<28} {s.difficulty:<8} {s.corridor_length:>3}m  {s.name}")
        return

    metrics = simulate(args.scenario, max_seconds=args.seconds, quiet=args.quiet)
    print("\n===== RUN SUMMARY =====")
    print(f"  scenario        : {args.scenario}")
    print(f"  completion_time : {metrics.completion_time:.1f}s")
    print(f"  collisions      : {metrics.collisions}")
    print(f"  min TTC         : {metrics.min_ttc if metrics.min_ttc != float('inf') else 'inf'}")
    print(f"  min clearance   : {metrics.min_clearance:.2f} m")
    print(f"  replans         : {metrics.replan_count}")
    print(f"  safety score    : {metrics.safety_score:.1f} / 100")

    if args.report:
        scenario = next((s for s in SCENARIOS if s.id == args.scenario), SCENARIOS[0])
        os.makedirs(os.path.dirname(args.report) or ".", exist_ok=True)
        save_report(scenario, metrics, args.report)
        print(f"  report written  : {args.report}")


if __name__ == "__main__":
    main()