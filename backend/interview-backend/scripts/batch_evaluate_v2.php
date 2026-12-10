#!/usr/bin/env php
<?php

/**
 * Run the reference-key Gemini condition five times per answer.
 *
 * Usage:
 *   php scripts/batch_evaluate_v2.php --input=answers.csv --output=reference_key_results.csv [--resume]
 *
 * Input columns: answer_id, question, skill, reference_answer, answer_text, and either
 * human_reference or both human_rater1 and human_rater2.
 * Output includes the requested fields plus gemini_score_variance and gemini_feedback.
 */

require_once __DIR__ . '/../vendor/autoload.php';
$app = require_once __DIR__ . '/../bootstrap/app.php';
$app->make('Illuminate\\Contracts\\Console\\Kernel')->bootstrap();

$inputFile = null;
$outputFile = null;
$resume = in_array('--resume', $argv, true);
foreach ($argv as $arg) {
    if (str_starts_with($arg, '--input=')) $inputFile = substr($arg, 8);
    if (str_starts_with($arg, '--output=')) $outputFile = substr($arg, 9);
}
if (!$inputFile || !$outputFile) {
    fwrite(STDERR, "Usage: php scripts/batch_evaluate_v2.php --input=<input.csv> --output=<output.csv> [--resume]\n");
    exit(1);
}
if (!is_file($inputFile)) {
    fwrite(STDERR, "Input CSV not found: {$inputFile}\n");
    exit(1);
}
if (!env('GEMINI_API_KEY')) {
    fwrite(STDERR, "GEMINI_API_KEY is not configured.\n");
    exit(1);
}

$inputHandle = fopen($inputFile, 'r');
$header = $inputHandle ? fgetcsv($inputHandle) : false;
if (!$header) {
    fwrite(STDERR, "Input CSV is empty or unreadable.\n");
    exit(1);
}
$header[0] = preg_replace('/^\\xEF\\xBB\\xBF/', '', (string) $header[0]);
$header = array_map(fn ($value) => trim((string) $value), $header);
$required = ['answer_id', 'question', 'skill', 'reference_answer', 'answer_text'];
$positions = [];
foreach ($required as $name) {
    $position = array_search($name, $header, true);
    if ($position === false) {
        fwrite(STDERR, "Required input column missing: {$name}\n");
        fclose($inputHandle);
        exit(1);
    }
    $positions[$name] = $position;
}
$hasHumanReference = array_search('human_reference', $header, true) !== false;
$hasRaterPair = array_search('human_rater1', $header, true) !== false
    && array_search('human_rater2', $header, true) !== false;
if (!$hasHumanReference && !$hasRaterPair) {
    fwrite(STDERR, "Input CSV needs human_reference or both human_rater1 and human_rater2 columns.\n");
    fclose($inputHandle);
    exit(1);
}
if ($hasHumanReference) $positions['human_reference'] = array_search('human_reference', $header, true);
if ($hasRaterPair) {
    $positions['human_rater1'] = array_search('human_rater1', $header, true);
    $positions['human_rater2'] = array_search('human_rater2', $header, true);
}

$outputDir = dirname($outputFile);
if (!is_dir($outputDir) && !mkdir($outputDir, 0777, true) && !is_dir($outputDir)) {
    fwrite(STDERR, "Could not create output directory.\n");
    fclose($inputHandle);
    exit(1);
}
$outputHeader = [
    'answer_id', 'question', 'human_reference', 'reference_answer',
    'gemini_run1', 'gemini_run2', 'gemini_run3', 'gemini_run4', 'gemini_run5',
    'gemini_mean', 'gemini_score_variance', 'gemini_feedback', 'heuristic_score',
];
$completedIds = [];
$checkpointFile = $outputFile . '.progress.json';
$checkpoint = null;
$outputExists = is_file($outputFile) && filesize($outputFile) > 0;
if ($resume) {
    if (!$outputExists) {
        fclose($inputHandle);
        fwrite(STDERR, "Cannot resume because the output CSV does not exist or is empty: {$outputFile}\n");
        exit(1);
    }
    $existingHandle = fopen($outputFile, 'r');
    $existingHeader = $existingHandle ? fgetcsv($existingHandle) : false;
    if (!$existingHeader) {
        fclose($inputHandle);
        if ($existingHandle) fclose($existingHandle);
        fwrite(STDERR, "Cannot resume because the output CSV header is missing.\n");
        exit(1);
    }
    $existingHeader[0] = preg_replace('/^\xEF\xBB\xBF/', '', (string) $existingHeader[0]);
    if (array_map('trim', $existingHeader) !== $outputHeader) {
        fclose($inputHandle);
        fclose($existingHandle);
        fwrite(STDERR, "Cannot resume because the output CSV columns do not match this batch format.\n");
        exit(1);
    }
    while (($existingRow = fgetcsv($existingHandle)) !== false) {
        if (count($existingRow) !== count($outputHeader) || trim((string) $existingRow[0]) === '') {
            fclose($inputHandle);
            fclose($existingHandle);
            fwrite(STDERR, "Cannot resume because the output CSV contains an incomplete row.\n");
            exit(1);
        }
        foreach (range(4, 8) as $scoreColumn) {
            if (!is_numeric($existingRow[$scoreColumn]) || (float) $existingRow[$scoreColumn] < 1 || (float) $existingRow[$scoreColumn] > 10) {
                fclose($inputHandle);
                fclose($existingHandle);
                fwrite(STDERR, "Cannot resume because an existing answer does not have five valid scores.\n");
                exit(1);
            }
        }
        $completedIds[trim((string) $existingRow[0])] = true;
    }
    fclose($existingHandle);
    if (is_file($checkpointFile)) {
        $checkpoint = json_decode((string) file_get_contents($checkpointFile), true);
        if (!is_array($checkpoint)
            || empty($checkpoint['answer_id'])
            || !isset($checkpoint['scores'], $checkpoint['feedback'], $checkpoint['last_call_at'])
            || !is_array($checkpoint['scores'])
            || count($checkpoint['scores']) > 5) {
            fclose($inputHandle);
            fwrite(STDERR, "Cannot resume because the progress checkpoint is invalid: {$checkpointFile}\n");
            exit(1);
        }
        foreach ($checkpoint['scores'] as $savedScore) {
            if (!is_numeric($savedScore) || (float) $savedScore < 1 || (float) $savedScore > 10) {
                fclose($inputHandle);
                fwrite(STDERR, "Cannot resume because the progress checkpoint has an invalid score.\n");
                exit(1);
            }
        }
        if (isset($completedIds[$checkpoint['answer_id']])) {
            @unlink($checkpointFile);
            $checkpoint = null;
        }
    }
}
$outputHandle = fopen($outputFile, $resume ? 'a' : 'w');
if (!$outputHandle) {
    fclose($inputHandle);
    fwrite(STDERR, "Could not open output CSV.\n");
    exit(1);
}
if (!$resume) fputcsv($outputHandle, $outputHeader);
if (!$resume && is_file($checkpointFile)) @unlink($checkpointFile);

$scorer = app(\App\Services\AnswerScorer::class);
$model = config('research_scoring.model', 'gemini-3.5-flash-lite');
$apiCallCount = 0;
$rowCount = 0;
$skippedCount = 0;
$lastCallAt = (float) ($checkpoint['last_call_at'] ?? 0);
if ($resume && $lastCallAt === 0.0 && count($completedIds) > 0) {
    // A prior process may have ended after an API call before checkpoints were available.
    $lastCallAt = microtime(true);
}
$retryWaitExtra = 0;
$saveCheckpoint = static function (string $answerId, array $scores, string $feedback, float $lastCallAt) use ($checkpointFile): void {
    $state = json_encode([
        'answer_id' => $answerId,
        'scores' => array_values($scores),
        'feedback' => $feedback,
        'last_call_at' => $lastCallAt,
    ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if ($state === false || file_put_contents($checkpointFile, $state, LOCK_EX) === false) {
        throw new RuntimeException("Could not save Gemini run progress to {$checkpointFile}.");
    }
};
try {
    echo "Using Gemini model: {$model}\n";
    while (($row = fgetcsv($inputHandle)) !== false) {
        if (count($row) === 1 && trim((string) $row[0]) === '') continue;
        $answerId = trim((string) ($row[$positions['answer_id']] ?? ''));
        if ($answerId === '') continue;
        if (isset($completedIds[$answerId])) {
            $skippedCount++;
            continue;
        }
        foreach (['question', 'skill', 'reference_answer', 'answer_text'] as $field) {
            if (!isset($row[$positions[$field]]) || trim((string) $row[$positions[$field]]) === '') {
                throw new RuntimeException("Answer {$answerId} has a blank required value in {$field}.");
            }
        }
        if ($hasHumanReference && is_numeric($row[$positions['human_reference']] ?? null)) {
            $humanReference = (float) $row[$positions['human_reference']];
        } elseif ($hasRaterPair
            && is_numeric($row[$positions['human_rater1']] ?? null)
            && is_numeric($row[$positions['human_rater2']] ?? null)) {
            $humanReference = ((float) $row[$positions['human_rater1']] + (float) $row[$positions['human_rater2']]) / 2;
        } else {
            throw new RuntimeException("Answer {$answerId} needs a numeric human_reference or two numeric human rater scores.");
        }

        $question = (string) $row[$positions['question']];
        $skill = (string) $row[$positions['skill']];
        $referenceAnswer = (string) $row[$positions['reference_answer']];
        $answerText = (string) $row[$positions['answer_text']];
        $scores = [];
        $feedback = '';
        if ($resume && is_array($checkpoint) && ($checkpoint['answer_id'] ?? null) === $answerId) {
            $scores = array_map('floatval', $checkpoint['scores']);
            $feedback = (string) $checkpoint['feedback'];
            $checkpoint = null;
        }

        for ($run = count($scores) + 1; $run <= 5; $run++) {
            $attempt = 0;
            do {
                // Keep at least 12 seconds between all Gemini requests, including row boundaries.
                if ($apiCallCount > 0) {
                    sleep(12);
                    if ($retryWaitExtra > 0) {
                        sleep($retryWaitExtra);
                        $retryWaitExtra = 0;
                    }
                } elseif ($lastCallAt > 0) {
                    $remainingWait = 12 - (microtime(true) - $lastCallAt);
                    if ($remainingWait > 0) sleep((int) ceil($remainingWait));
                }
                $result = $scorer->geminiWithReference($question, $skill, $referenceAnswer, $answerText, null, $model);
                $apiCallCount++;
                $lastCallAt = microtime(true);
                $saveCheckpoint($answerId, $scores, $feedback, $lastCallAt);

                if (!$result['fallback_used']) break;
                $status = $result['error']['status'] ?? 0;
                $message = $result['error']['message'] ?? 'Gemini scoring failed.';
                $retryableStatus = ($result['error']['retryable'] ?? false) || in_array($status, [429, 503], true);
                if ($retryableStatus && $attempt < 3) {
                    $retryAfter = $result['error']['retry_after'] ?? null;
                    $retryAfterSeconds = is_numeric($retryAfter) ? (int) ceil((float) $retryAfter) : 0;
                    if ($retryAfterSeconds === 0 && is_string($retryAfter) && ($retryTimestamp = strtotime($retryAfter)) !== false) {
                        $retryAfterSeconds = max(0, $retryTimestamp - time());
                    }
                    if ($retryAfterSeconds === 0 && preg_match('/retry in\s+([0-9]+(?:\.[0-9]+)?)\s*s/i', $message, $retryMatch)) {
                        $retryAfterSeconds = (int) ceil((float) $retryMatch[1]);
                    }
                    $retryWaitExtra = max(0, $retryAfterSeconds - 12);
                    $attempt++;
                    $retryDelay = max(12, $retryAfterSeconds);
                    echo "{$answerId}: Gemini returned HTTP {$status} ({$message}); retry {$attempt}/3 after {$retryDelay} seconds.\n";
                    continue;
                }
                throw new RuntimeException("Answer {$answerId}, run {$run}: {$message} (HTTP {$status}). Progress is saved in {$checkpointFile}.");
            } while (true);

            if ($result['fallback_used']) {
                throw new RuntimeException("Answer {$answerId}, run {$run}: Gemini scoring failed after retries.");
            }
            $scores[] = (float) $result['score'];
            if ($run === 1) $feedback = $result['feedback'];
            $saveCheckpoint($answerId, $scores, $feedback, $lastCallAt);
            echo "{$answerId}: completed Gemini run {$run}/5\n";
        }

        $mean = array_sum($scores) / count($scores);
        $squaredDeviations = array_map(fn ($score) => ($score - $mean) ** 2, $scores);
        // Sample variance (n - 1 denominator) across the five repeated runs.
        $variance = array_sum($squaredDeviations) / (count($scores) - 1);
        $heuristic = $scorer->heuristic($question, $skill, $answerText);
        $written = fputcsv($outputHandle, [
            $answerId, $question, $humanReference, $referenceAnswer,
            ...$scores, $mean, $variance, $feedback, $heuristic['score'],
        ]);
        if ($written === false) throw new RuntimeException("Could not write answer {$answerId} to the results CSV.");
        $rowCount++;
        @unlink($checkpointFile);
    }
} catch (Throwable $e) {
    fclose($inputHandle);
    fclose($outputHandle);
    fwrite(STDERR, $e->getMessage() . "\n");
    fwrite(STDERR, "Completed answers, if any, remain in: {$outputFile}\n");
    exit(1);
}

fclose($inputHandle);
fclose($outputHandle);
echo "Finished {$rowCount} answers using {$apiCallCount} Gemini calls.\n";
if ($resume) echo "Skipped {$skippedCount} answers already present in the output CSV.\n";
echo "Results: {$outputFile}\n";
