<?php

namespace Tests\Feature;

use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class ResearchScoreTest extends TestCase
{
    public function test_gemini_mode_requires_request_header_key(): void
    {
        $this->postJson('/api/research/score-one', [
            'mode' => 'gemini', 'q_code' => 'C_VDOM', 'question' => 'Explain the Virtual DOM.', 'answer' => 'Virtual DOM component rendering.',
        ])->assertUnprocessable()->assertJsonPath('message', 'X-Gemini-Key header is required for Gemini scoring.');
    }

    public function test_gemini_success_returns_score_and_never_puts_key_in_url(): void
    {
        Http::fake(['generativelanguage.googleapis.com/*' => Http::response(['candidates' => [['finishReason' => 'STOP', 'content' => ['parts' => [['text' => '{"score":8,"feedback":"Good detail. Add an example."}']]]]]])]);
        $this->withHeader('X-Gemini-Key', 'test-secret')->postJson('/api/research/score-one', [
            'mode' => 'gemini', 'q_code' => 'C_VDOM', 'question' => 'Explain the Virtual DOM.', 'answer' => 'A detailed answer about virtual dom and component rendering.', 'temperature' => 0,
        ])->assertOk()->assertJsonPath('gemini.score', 8)->assertJsonPath('gemini.model', 'gemini-3.5-flash-lite');
        Http::assertSent(fn ($request) => str_contains($request->url(), ':generateContent') && !str_contains($request->url(), 'test-secret') && $request->hasHeader('x-goog-api-key', 'test-secret'));
    }

    public function test_malformed_gemini_json_is_a_soft_error_with_http_200(): void
    {
        Http::fake(['generativelanguage.googleapis.com/*' => Http::response(['candidates' => [['content' => ['parts' => [['text' => 'not json']]]]]])]);
        $this->withHeader('X-Gemini-Key', 'test-secret')->postJson('/api/research/score-one', [
            'mode' => 'both', 'q_code' => 'C_VDOM', 'question' => 'Explain the Virtual DOM.', 'answer' => 'Virtual DOM component rendering.',
        ])->assertOk()->assertJsonPath('gemini', null)->assertJsonPath('gemini_error.status', 200)->assertJsonPath('gemini_error.retryable', false)->assertJsonStructure(['heuristic' => ['score', 'word_count', 'keyword_matches']]);
    }

    public function test_rate_limit_is_a_retryable_soft_error_with_http_200(): void
    {
        Http::fake(['generativelanguage.googleapis.com/*' => Http::response(['error' => ['message' => 'Rate limited']], 429, ['Retry-After' => '5'])]);
        $this->withHeader('X-Gemini-Key', 'test-secret')->postJson('/api/research/score-one', [
            'mode' => 'gemini', 'q_code' => 'C_VDOM', 'question' => 'Explain the Virtual DOM.', 'answer' => 'Virtual DOM component rendering.',
        ])->assertOk()->assertJsonPath('gemini_error.status', 429)->assertJsonPath('gemini_error.retryable', true)->assertJsonPath('gemini_error.retry_after', '5');
    }

    public function test_pilot_csv_matches_fixed_heuristic_scores_when_provided(): void
    {
        $path = __DIR__ . '/../fixtures/pilot_answers.csv';
        if (!is_file($path)) $this->markTestSkipped('Pilot fixture not provided yet.');
        $expected = [10, 10, 9, 10, 10, 10, 9, 10, 9, 9, 9, 9, 9, 9, 8, 9];
        $handle = fopen($path, 'r');
        $headers = fgetcsv($handle);
        $headers[0] = preg_replace('/^\xEF\xBB\xBF/', '', $headers[0]);
        $index = array_flip($headers);
        $scorer = app(\App\Services\AnswerScorer::class);
        $i = 0;
        while (($row = fgetcsv($handle)) !== false) {
            $result = $scorer->heuristic($row[$index['question']], $row[$index['skill']], $row[$index['answer_text']]);
            $this->assertSame($expected[$i], $result['score'], $row[$index['answer_id']]);
            $i++;
        }
        fclose($handle);
        $this->assertSame(16, $i);
    }
}
