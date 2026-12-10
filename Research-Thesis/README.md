# Research Materials: The Fluency Trap

This folder contains the data and scripts for the thesis: **"The Fluency Trap: Comparing a Large Language Model Scorer and a Heuristic Scorer on Short Technical Interview Answers."**

### Files
*   `final_analysis_data.csv`: Contains the 16 evaluated answers. Profiles P01 (Strong), P02 (Partial), P03 (Confidently Wrong), and P04 (Near-Reference) were scored by two independent human raters, Gemini 2.5 Flash, and a custom keyword heuristic.
*   `analyze.py`: A pure-Python script (no external libraries required) that calculates the Spearman Rank Correlation and Mean Absolute Error for the study.

### How to Reproduce the Results
1. Ensure Python 3 is installed.
2. Run the script:
   ```bash
   python analyze.py
   ```

The script will output the exact statistical figures used in Chapter 4 of the thesis.

### Additional scorer baselines and agreement tables
To prepare the constant-score baseline, word-count-only linear baseline, and per-rater ±1 table from the completed scoring workbook, run:

```bash
pip install openpyxl
python add_analysis_tables.py --source-workbook "path/to/Two_Rater_Scoring_Workbook_Corrected_v2.xlsx"
```

The script uses the existing 138 matched responses and word counts. It writes `outputs/Scorer_Analysis_Additions.xlsx` with the two tables and row-level calculation detail, plus `outputs/extended_analysis_data.csv` for reproducibility. The word-count regression is fit and evaluated on the same 138 responses, so its MAE is in-sample.
