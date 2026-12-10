"""Build the scorer-baseline and per-rater agreement tables from an existing workbook."""

import argparse
import csv
import math
import statistics
from pathlib import Path

from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter


FIELDS = [
    "answer_id",
    "rater1_overall",
    "rater2_overall",
    "human_mean",
    "heuristic_score",
    "gemini_score",
    "word_count",
]


def normalize_question(text):
    text = str(text or "").strip()
    if text[:1].isdigit() and ". " in text:
        return text.split(". ", 1)[1]
    return text


def load_source_rows(workbook_path):
    source = load_workbook(workbook_path, read_only=True, data_only=True)
    comparison = source["Score Comparison"]
    iterator = comparison.iter_rows(min_row=13, values_only=True)
    headers = next(iterator)
    positions = {header: index for index, header in enumerate(headers) if header}
    required = [
        "Answer ID",
        "Rater 1 overall",
        "Rater 2 overall",
        "Heuristic score",
        "Gemini score (run 1)",
        "Human mean overall",
    ]
    missing = [header for header in required if header not in positions]
    if missing:
        raise ValueError(f"Score Comparison is missing columns: {', '.join(missing)}")

    research_scores = source["Research Scores"]
    research_iterator = research_scores.iter_rows(values_only=True)
    research_headers = next(research_iterator)
    research_positions = {header: index for index, header in enumerate(research_headers)}
    words_by_id = {
        row[research_positions["answer_id"]]: row[research_positions["heuristic_word_count"]]
        for row in research_iterator
        if row[research_positions["answer_id"]]
        and row[research_positions["heuristic_word_count"]] not in (None, "")
    }

    rows = []
    for row in iterator:
        answer_id = row[positions["Answer ID"]]
        if not answer_id or answer_id not in words_by_id:
            continue
        if row[positions["Gemini score (run 1)"]] in (None, ""):
            continue
        rows.append({
            "answer_id": str(answer_id),
            "rater1_overall": float(row[positions["Rater 1 overall"]]),
            "rater2_overall": float(row[positions["Rater 2 overall"]]),
            "human_mean": float(row[positions["Human mean overall"]]),
            "heuristic_score": float(row[positions["Heuristic score"]]),
            "gemini_score": float(row[positions["Gemini score (run 1)"]]),
            "word_count": float(words_by_id[answer_id]),
        })
    source.close()
    if len(rows) != 138:
        raise ValueError(f"Expected 138 matched scored answers, found {len(rows)}")
    return rows


def average_ranks(values):
    ordered = sorted(values)
    rank_for_value = {}
    start = 0
    while start < len(ordered):
        end = start + 1
        while end < len(ordered) and ordered[end] == ordered[start]:
            end += 1
        rank_for_value[ordered[start]] = (start + 1 + end) / 2
        start = end
    return [rank_for_value[value] for value in values]


def spearman(x, y):
    rank_x, rank_y = average_ranks(x), average_ranks(y)
    mean_x, mean_y = statistics.mean(rank_x), statistics.mean(rank_y)
    covariance = sum((a - mean_x) * (b - mean_y) for a, b in zip(rank_x, rank_y))
    denominator = math.sqrt(
        sum((a - mean_x) ** 2 for a in rank_x)
        * sum((b - mean_y) ** 2 for b in rank_y)
    )
    return covariance / denominator if denominator else None


def mae(actual, predicted):
    return statistics.mean(abs(a - p) for a, p in zip(actual, predicted))


def analyze(rows):
    human = [row["human_mean"] for row in rows]
    heuristic = [row["heuristic_score"] for row in rows]
    gemini = [row["gemini_score"] for row in rows]
    words = [row["word_count"] for row in rows]

    actual_human_mean = statistics.mean(human)
    mean_words = statistics.mean(words)
    covariance = sum((x - mean_words) * (y - actual_human_mean) for x, y in zip(words, human))
    variance = sum((x - mean_words) ** 2 for x in words)
    slope = covariance / variance
    intercept = actual_human_mean - slope * mean_words
    word_predictions = [max(1, min(10, intercept + slope * count)) for count in words]

    scores = {
        "heuristic": {"rho": spearman(heuristic, human), "mae": mae(human, heuristic)},
        "gemini": {"rho": spearman(gemini, human), "mae": mae(human, gemini)},
        "constant": {"rho": None, "mae": mae(human, [actual_human_mean] * len(human))},
        "word_count": {"rho": spearman(word_predictions, human), "mae": mae(human, word_predictions)},
    }

    agreement = []
    for label, first, second in [
        ("Gemini vs Rater 1", gemini, [row["rater1_overall"] for row in rows]),
        ("Gemini vs Rater 2", gemini, [row["rater2_overall"] for row in rows]),
        ("Rater 1 vs Rater 2", [row["rater1_overall"] for row in rows], [row["rater2_overall"] for row in rows]),
    ]:
        count = sum(abs(a - b) <= 1 for a, b in zip(first, second))
        agreement.append({"comparison": label, "within_1_count": count, "n": len(rows), "rate": count / len(rows)})

    return {"rows": rows, "scores": scores, "agreement": agreement,
            "human_mean": actual_human_mean, "slope": slope, "intercept": intercept,
            "word_predictions": word_predictions}


def write_data_csv(rows, path):
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="", encoding="utf-8-sig") as handle:
        writer = csv.DictWriter(handle, fieldnames=FIELDS, lineterminator="\r\n")
        writer.writeheader()
        writer.writerows(rows)


def create_workbook(result, path):
    workbook = Workbook()
    sheet = workbook.active
    sheet.title = "Scorer Additions"
    sheet.sheet_view.showGridLines = False

    navy = "2F5597"
    pale_blue = "D9EAF7"
    white = "FFFFFF"
    dark = "202020"
    light_gray = "D9E1F2"
    thin_gray = Side(style="thin", color="D9D9D9")
    header_fill = PatternFill("solid", fgColor=navy)
    section_fill = PatternFill("solid", fgColor=pale_blue)
    header_font = Font(name="Calibri", size=11, bold=True, color=white)
    body_font = Font(name="Calibri", size=11, color=dark)
    title_font = Font(name="Calibri", size=16, bold=True, color=navy)

    sheet["B2"] = "Scorer Baselines and Rater Agreement"
    sheet["B2"].font = title_font
    sheet["B3"] = sheet.title
    sheet["B3"].font = Font(name="Calibri", size=10, color="666666")
    for cell in sheet[2][1:5]:
        cell.border = Border(bottom=Side(style="thin", color=light_gray))
    sheet["B5"] = "Table 4.2. Scorer performance against the human mean (n = 138)"
    sheet["B5"].font = Font(name="Calibri", size=11, bold=True, color=navy)
    headers = ["Scoring method", "Spearman ρ", "MAE", "Method note"]
    for col, value in enumerate(headers, start=2):
        cell = sheet.cell(6, col, value)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)

    score_rows = [
        ("Heuristic", result["scores"]["heuristic"]["rho"], result["scores"]["heuristic"]["mae"], "Existing keyword heuristic"),
        ("Gemini", result["scores"]["gemini"]["rho"], result["scores"]["gemini"]["mae"], "Gemini run 1"),
        ("Constant (mean = 6.40)", None, result["scores"]["constant"]["mae"], "Constant score equals the sample human mean"),
        ("Word-count linear baseline", result["scores"]["word_count"]["rho"], result["scores"]["word_count"]["mae"], "OLS fit and evaluation use the same 138 responses; in-sample"),
    ]
    for row_index, values in enumerate(score_rows, start=7):
        for col_index, value in enumerate(values, start=2):
            cell = sheet.cell(row_index, col_index, value if value is not None else "n.a.")
            cell.font = body_font
            cell.alignment = Alignment(vertical="top", wrap_text=True)
            cell.border = Border(bottom=thin_gray)
            if col_index in (3, 4) and isinstance(value, (int, float)):
                cell.number_format = "0.000"
        if row_index % 2 == 0:
            for col_index in range(2, 6):
                sheet.cell(row_index, col_index).fill = PatternFill("solid", fgColor="F4F7FB")

    regression_note = (
        "Word-count model: predicted score = "
        f"{result['intercept']:.5f} + {result['slope']:.5f} × word count, bounded to 1–10. "
        "Spearman ρ compares predicted word-count scores with the human mean."
    )
    sheet["B12"] = regression_note
    sheet["B12"].font = Font(name="Calibri", size=10, italic=True, color="404040")
    sheet["B12"].alignment = Alignment(wrap_text=True, vertical="top")
    sheet.merge_cells("B12:E12")

    sheet["B14"] = "Within ±1 point (n = 138)"
    sheet["B14"].font = Font(name="Calibri", size=11, bold=True, color=navy)
    agreement_headers = ["Comparison", "Within ±1", "n", "Rate"]
    for col, value in enumerate(agreement_headers, start=2):
        cell = sheet.cell(15, col, value)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal="center", vertical="center")
    for row_index, item in enumerate(result["agreement"], start=16):
        values = [item["comparison"], item["within_1_count"], item["n"], item["rate"]]
        for col_index, value in enumerate(values, start=2):
            cell = sheet.cell(row_index, col_index, value)
            cell.font = body_font
            cell.border = Border(bottom=thin_gray)
        sheet.cell(row_index, 5).number_format = "0.0%"

    sheet["B20"] = "Calculation detail"
    sheet["B20"].font = Font(name="Calibri", size=11, bold=True, color=navy)
    detail_headers = ["Answer ID", "Rater 1", "Rater 2", "Human mean", "Heuristic", "Gemini", "Word count", "Word-count prediction"]
    for col, value in enumerate(detail_headers, start=2):
        cell = sheet.cell(21, col, value)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
    for row_index, (row, prediction) in enumerate(zip(result["rows"], result["word_predictions"]), start=22):
        values = [row["answer_id"], row["rater1_overall"], row["rater2_overall"], row["human_mean"],
                  row["heuristic_score"], row["gemini_score"], row["word_count"], prediction]
        for col_index, value in enumerate(values, start=2):
            cell = sheet.cell(row_index, col_index, value)
            cell.font = body_font
            cell.border = Border(bottom=Side(style="hair", color="E6E6E6"))
            if col_index > 2:
                cell.number_format = "0.00" if col_index in (5, 9) else "0"

    widths = {"B": 32, "C": 16, "D": 16, "E": 18, "F": 72, "G": 12, "H": 12, "I": 16}
    for column, width in widths.items():
        sheet.column_dimensions[column].width = width
    sheet.row_dimensions[2].height = 24
    sheet.row_dimensions[6].height = 30
    sheet.row_dimensions[21].height = 30
    sheet.freeze_panes = "C22"
    sheet.auto_filter.ref = f"B21:I{21 + len(result['rows'])}"
    path.parent.mkdir(parents=True, exist_ok=True)
    workbook.save(path)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source-workbook", required=True, type=Path,
                        help="Corrected workbook containing the 138 score comparisons")
    parser.add_argument("--output-dir", type=Path, default=Path(__file__).resolve().parent / "outputs")
    args = parser.parse_args()

    rows = load_source_rows(args.source_workbook)
    result = analyze(rows)
    args.output_dir.mkdir(parents=True, exist_ok=True)
    data_csv = args.output_dir / "extended_analysis_data.csv"
    output_xlsx = args.output_dir / "Scorer_Analysis_Additions.xlsx"
    write_data_csv(rows, data_csv)
    create_workbook(result, output_xlsx)

    print(f"Matched answers: {len(rows)}")
    print(f"Mean human reference: {result['human_mean']:.3f}")
    print("Scorer performance: method | Spearman rho | MAE")
    for label, key in [("Heuristic", "heuristic"), ("Gemini", "gemini"),
                       ("Constant (mean = 6.40)", "constant"), ("Word-count linear baseline", "word_count")]:
        values = result["scores"][key]
        rho = f"{values['rho']:.3f}" if values["rho"] is not None else "n.a."
        print(f"{label} | {rho} | {values['mae']:.3f}")
    print("Within +/-1: comparison | count | n | percent")
    for item in result["agreement"]:
        print(f"{item['comparison']} | {item['within_1_count']} | {item['n']} | {item['rate']:.1%}")
    print(f"Word-count equation: {result['intercept']:.5f} + {result['slope']:.5f} * words, bounded to 1-10")
    print(f"Saved {data_csv}")
    print(f"Saved {output_xlsx}")


if __name__ == "__main__":
    main()
