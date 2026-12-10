#!/usr/bin/env python3
"""Analyze reference-key Gemini runs against human and heuristic scores."""

import argparse
import csv
import math
import statistics
from pathlib import Path


def average_ranks(values):
    ordered = sorted(enumerate(values), key=lambda item: item[1])
    ranks = [0.0] * len(values)
    start = 0
    while start < len(ordered):
        end = start + 1
        while end < len(ordered) and ordered[end][1] == ordered[start][1]:
            end += 1
        average_rank = ((start + 1) + end) / 2
        for original_index, _ in ordered[start:end]:
            ranks[original_index] = average_rank
        start = end
    return ranks


def spearman(x, y):
    if len(x) != len(y) or len(x) < 2:
        raise ValueError("Spearman correlation requires at least two paired values.")
    rank_x, rank_y = average_ranks(x), average_ranks(y)
    mean_x, mean_y = statistics.mean(rank_x), statistics.mean(rank_y)
    numerator = sum((a - mean_x) * (b - mean_y) for a, b in zip(rank_x, rank_y))
    denominator = math.sqrt(
        sum((a - mean_x) ** 2 for a in rank_x)
        * sum((b - mean_y) ** 2 for b in rank_y)
    )
    if denominator == 0:
        return float("nan")
    return numerator / denominator


def mae(actual, predicted):
    return statistics.mean(abs(a - p) for a, p in zip(actual, predicted))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input_csv", nargs="?", type=Path,
                        default=Path(__file__).with_name("reference_key_results.csv"))
    args = parser.parse_args()

    required = [
        "human_reference", "gemini_mean", "heuristic_score", "gemini_score_variance",
    ]
    with args.input_csv.open("r", newline="", encoding="utf-8-sig") as handle:
        reader = csv.DictReader(handle)
        missing = [name for name in required if name not in (reader.fieldnames or [])]
        if missing:
            raise SystemExit(f"CSV is missing required columns: {', '.join(missing)}")
        rows = list(reader)

    if not rows:
        raise SystemExit("The input CSV has no scored rows.")
    try:
        human = [float(row["human_reference"]) for row in rows]
        gemini = [float(row["gemini_mean"]) for row in rows]
        heuristic = [float(row["heuristic_score"]) for row in rows]
        variances = [float(row["gemini_score_variance"]) for row in rows]
    except (TypeError, ValueError) as error:
        raise SystemExit(f"All analyzed rows need numeric scores and variance: {error}") from error

    print(f"Scored answers: {len(rows)}")
    print("Scorer vs human_reference")
    print(f"Gemini mean:   Spearman rho = {spearman(gemini, human):.3f}, MAE = {mae(human, gemini):.3f}")
    print(f"Heuristic:     Spearman rho = {spearman(heuristic, human):.3f}, MAE = {mae(human, heuristic):.3f}")
    print(f"Average sample variance across Gemini's five runs: {statistics.mean(variances):.4f}")


if __name__ == "__main__":
    main()
