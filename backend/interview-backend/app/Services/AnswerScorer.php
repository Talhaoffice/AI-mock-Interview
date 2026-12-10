<?php

namespace App\Services;

use Illuminate\Support\Facades\Http;

class AnswerScorer
{
    public function heuristic(string $question, ?string $skill, string $answer): array
    {
        $answer = trim($answer);
        $wordCount = str_word_count($answer);
        $skill = strtolower($skill ?? 'general');
        $qText = strtolower($question);
        $ansLower = strtolower($answer);
        $keywords = config('research_scoring.keywords', []);
        $domainWords = $keywords[$skill] ?? $keywords['general'];
        $matchedConcepts = [];
        foreach ($domainWords as $kw) {
            if (str_contains($ansLower, $kw)) $matchedConcepts[] = $kw;
        }

        $score = 0;
        $feedbackParts = [];
        if ($wordCount < 4) {
            $score = 2;
            return ['score' => $score, 'feedback' => 'Your answer is too brief. Provide a more detailed explanation with technical reasoning.', 'word_count' => $wordCount, 'keyword_matches' => count($matchedConcepts), 'matched_keywords' => $matchedConcepts];
        } elseif ($wordCount >= 4 && $wordCount < 15) {
            $score += 4;
            $feedbackParts[] = 'Good initial start, but elaborating with practical details will make your answer stronger.';
        } elseif ($wordCount >= 15 && $wordCount < 40) {
            $score += 6;
            $feedbackParts[] = 'Clear and concise explanation.';
        } else {
            $score += 7;
            $feedbackParts[] = 'Comprehensive and thorough response.';
        }

        $conceptMatches = count($matchedConcepts);
        if ($conceptMatches >= 3) {
            $score += 3;
            $feedbackParts[] = 'Great use of key technical concepts: ' . implode(', ', array_slice($matchedConcepts, 0, 3)) . '.';
        } elseif ($conceptMatches >= 1) {
            $score += 2;
            $feedbackParts[] = 'Accurately touched upon ' . implode(', ', $matchedConcepts) . '.';
        } else {
            $score += 1;
            $feedbackParts[] = "Try to incorporate more specific technical terminology related to {$skill}.";
        }

        $questionWords = array_filter(explode(' ', $qText), fn ($w) => strlen($w) > 4);
        $relevantMatches = 0;
        foreach ($questionWords as $qw) if (str_contains($ansLower, $qw)) $relevantMatches++;
        if ($relevantMatches > 0) $score += 1;

        return [
            'score' => max(1, min(10, $score)),
            'feedback' => implode(' ', $feedbackParts),
            'word_count' => $wordCount,
            'keyword_matches' => $conceptMatches,
            'matched_keywords' => $matchedConcepts,
        ];
    }

    public function gemini(string $question, string $skill, string $answer, ?string $key = null, ?string $model = null, ?float $temperature = null): array
    {
        $key ??= env('GEMINI_API_KEY');
        $model ??= config('research_scoring.model', 'gemini-3.5-flash-lite');
        $temperature ??= (float) env('GEMINI_TEMPERATURE', 0);
        $sendTemperature = !$this->isGemini35FlashLite($model);
        if (!$key) return ['fallback_used' => true, 'score' => 0, 'feedback' => '', 'error' => null];

        try {
            $requestBody = [
                'contents' => [['parts' => [['text' => "You are an expert technical interviewer. Evaluate this technical answer.\nQuestion: {$question}\nDomain Skill: {$skill}\nCandidate Answer: {$answer}\n\nRespond strictly in valid JSON format: {\"score\": <integer 1 to 10>, \"feedback\": \"<concise 2-sentence constructive feedback>\"}"]]]],
            ];
            if ($sendTemperature) $requestBody['generationConfig'] = ['temperature' => $temperature];
            $response = Http::withHeaders(['Content-Type' => 'application/json', 'x-goog-api-key' => $key])
                ->timeout(30)
                ->post("https://generativelanguage.googleapis.com/v1beta/models/{$model}:generateContent", [
                    ...$requestBody,
                ]);
            $payload = $response->json();
            $text = data_get($payload, 'candidates.0.content.parts.0.text', '');
            if ($response->successful() && preg_match('/\{[\s\S]*\}/', $text, $matches)) {
                $parsed = json_decode($matches[0], true);
                if (isset($parsed['score'], $parsed['feedback'])) {
                    return ['fallback_used' => false, 'score' => max(1, min(10, (int) $parsed['score'])), 'feedback' => $parsed['feedback'], 'error' => null, 'finish_reason' => data_get($payload, 'candidates.0.finishReason'), 'model' => $model, 'temperature' => $sendTemperature ? $temperature : null];
                }
            }
            $message = $response->successful() ? 'Gemini returned malformed JSON.' : 'Gemini request failed.';
            return ['fallback_used' => true, 'score' => 0, 'feedback' => '', 'error' => ['status' => $response->status(), 'message' => $message, 'retryable' => in_array($response->status(), [429, 503], true), 'retry_after' => $response->header('Retry-After')]];
        } catch (\Throwable $e) {
            return ['fallback_used' => true, 'score' => 0, 'feedback' => '', 'error' => ['status' => 0, 'message' => 'Unable to reach Gemini.', 'retryable' => true]];
        }
    }

    /** Score an answer against an explicit reference key (technical-answer-v2). */
    public function geminiWithReference(
        string $question,
        string $skill,
        string $referenceAnswer,
        string $answer,
        ?string $key = null,
        ?string $model = null,
        ?float $temperature = null
    ): array {
        $key ??= env('GEMINI_API_KEY');
        $model ??= config('research_scoring.model', 'gemini-3.5-flash-lite');
        $temperature ??= (float) env('GEMINI_TEMPERATURE', 0);
        $sendTemperature = !$this->isGemini35FlashLite($model);
        if (!$key) return ['fallback_used' => true, 'score' => 0, 'feedback' => '', 'error' => null];

        $prompt = "You are an expert technical interviewer. Evaluate this technical answer against the reference answer provided.\n"
            . "Question: {$question}\n"
            . "Domain Skill: {$skill}\n"
            . "Reference Answer: {$referenceAnswer}\n"
            . "Candidate Answer: {$answer}\n\n"
            . 'Respond strictly in valid JSON format: {"score": <integer 1 to 10>, "feedback": "<concise constructive feedback>"}';

        try {
            $response = Http::withHeaders(['Content-Type' => 'application/json', 'x-goog-api-key' => $key])
                ->timeout(30)
                ->post("https://generativelanguage.googleapis.com/v1beta/models/{$model}:generateContent", [
                    'contents' => [['parts' => [['text' => $prompt]]]],
                    'generationConfig' => [
                        ...($sendTemperature ? ['temperature' => $temperature] : []),
                        'responseMimeType' => 'application/json',
                        'responseSchema' => [
                            'type' => 'OBJECT',
                            'properties' => [
                                'score' => ['type' => 'INTEGER'],
                                'feedback' => ['type' => 'STRING'],
                            ],
                            'required' => ['score', 'feedback'],
                        ],
                    ],
                ]);
            $payload = $response->json();
            $parsed = $this->parseReferenceScore(is_array($payload) ? $payload : []);
            if ($response->successful() && $parsed !== null) {
                return [
                    'fallback_used' => false,
                    'score' => $parsed['score'],
                    'feedback' => $parsed['feedback'],
                    'error' => null,
                    'finish_reason' => data_get($payload, 'candidates.0.finishReason'),
                    'model' => $model,
                    'temperature' => $sendTemperature ? $temperature : null,
                    'prompt_version' => 'technical-answer-v2',
                ];
            }

            $providerMessage = is_array($payload) ? data_get($payload, 'error.message') : null;
            $message = $response->successful()
                ? 'Gemini returned malformed JSON.'
                : (is_string($providerMessage) && $providerMessage !== '' ? $providerMessage : 'Gemini request failed.');
            return [
                'fallback_used' => true,
                'score' => 0,
                'feedback' => '',
                'error' => [
                    'status' => $response->status(),
                    'message' => $message,
                    'retryable' => $response->successful() || in_array($response->status(), [429, 503], true),
                    'retry_after' => $response->header('Retry-After'),
                    'details' => is_array($payload) ? data_get($payload, 'error.details', []) : [],
                ],
            ];
        } catch (\Throwable $e) {
            return ['fallback_used' => true, 'score' => 0, 'feedback' => '', 'error' => ['status' => 0, 'message' => 'Unable to reach Gemini.', 'retryable' => true]];
        }
    }

    private function parseReferenceScore(array $payload): ?array
    {
        $parts = data_get($payload, 'candidates.0.content.parts', []);
        $visibleText = [];
        $allText = [];
        foreach ($parts as $part) {
            if (!is_array($part) || !isset($part['text'])) continue;
            $allText[] = (string) $part['text'];
            if (($part['thought'] ?? false) !== true) $visibleText[] = (string) $part['text'];
        }
        $text = trim(implode("\n", $visibleText ?: $allText));
        if ($text === '') return null;

        $candidates = [$text];
        if (preg_match('/```(?:json)?\s*([\s\S]*?)\s*```/i', $text, $matches)) {
            $candidates[] = trim($matches[1]);
        }
        if (preg_match('/\{[\s\S]*\}/', $text, $matches)) {
            $candidates[] = $matches[0];
        }

        foreach (array_unique($candidates) as $candidate) {
            $parsed = json_decode($candidate, true);
            if (!is_array($parsed) || !isset($parsed['score'], $parsed['feedback']) || !is_numeric($parsed['score'])) {
                continue;
            }
            $score = (float) $parsed['score'];
            if ($score < 1 || $score > 10 || floor($score) !== $score) continue;
            return ['score' => (int) $score, 'feedback' => (string) $parsed['feedback']];
        }

        return null;
    }

    private function isGemini35FlashLite(string $model): bool
    {
        return str_contains(strtolower($model), 'gemini-3.5-flash-lite');
    }

    public function evaluate(string $question, string $skill, string $answer): array
    {
        $gemini = $this->gemini($question, $skill, $answer);
        return !$gemini['fallback_used'] ? ['score' => $gemini['score'], 'feedback' => $gemini['feedback']] : $this->heuristic($question, $skill, $answer);
    }
}
