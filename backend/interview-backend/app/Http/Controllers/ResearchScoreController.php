<?php

namespace App\Http\Controllers;

use App\Services\AnswerScorer;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Http;

class ResearchScoreController extends Controller
{
    public function __construct(private AnswerScorer $scorer) {}

    public function scoreOne(Request $request)
    {
        $data = $request->validate([
            'mode' => 'required|in:heuristic,gemini,both',
            'q_code' => 'required|string|max:100',
            'question' => 'required|string|max:2000',
            'answer' => 'required|string|max:6000',
            'skill' => 'nullable|string|max:100',
            'model' => ['nullable','string','regex:/^[A-Za-z0-9._-]+$/'],
            'temperature' => 'nullable|numeric|min:0|max:2',
        ]);
        $skill = $data['skill'] ?? config('research_scoring.skills.' . $data['q_code'], 'General');
        $heuristic = in_array($data['mode'], ['heuristic', 'both'], true)
            ? $this->scorer->heuristic($data['question'], $skill, $data['answer']) : null;
        $gemini = null;
        $error = null;
        if (in_array($data['mode'], ['gemini', 'both'], true)) {
            $key = $request->header('X-Gemini-Key');
            if (!$key) return response()->json(['message' => 'X-Gemini-Key header is required for Gemini scoring.'], 422);
            $result = $this->scorer->gemini(
                $data['question'], $skill, $data['answer'], $key,
                $data['model'] ?? config('research_scoring.model'),
                isset($data['temperature']) ? (float) $data['temperature'] : (float) config('research_scoring.temperature')
            );
            if ($result['fallback_used']) {
                $error = $result['error'] ?? ['status' => 0, 'message' => 'Gemini scoring failed.', 'retryable' => false];
            } else {
                $gemini = ['score' => $result['score'], 'feedback' => $result['feedback'], 'model' => $result['model'] ?? ($data['model'] ?? config('research_scoring.model')), 'temperature' => $result['temperature'] ?? null, 'finish_reason' => $result['finish_reason'] ?? null];
            }
        }
        return response()->json(['heuristic' => $heuristic, 'gemini' => $gemini, 'gemini_error' => $error]);
    }

    public function testKey(Request $request)
    {
        $data = $request->validate(['model' => ['required','string','regex:/^[A-Za-z0-9._-]+$/']]);
        $key = $request->header('X-Gemini-Key');
        if (!$key) return response()->json(['ok' => false, 'message' => 'Enter a Gemini API key first.'], 422);
        try {
            $response = Http::withHeaders(['x-goog-api-key' => $key])->timeout(15)
                ->get('https://generativelanguage.googleapis.com/v1beta/models/' . $data['model']);
            if ($response->successful()) return response()->json(['ok' => true, 'message' => 'Key is valid and this model is available.']);
            $code = data_get($response->json(), 'error.status');
            $googleMessage = strtolower((string) data_get($response->json(), 'error.message', ''));
            if ($response->status() === 401) $message = 'The API key is invalid.';
            elseif ($response->status() === 403 && (str_contains($googleMessage, 'permission') || str_contains($googleMessage, 'access'))) $message = 'This account cannot access this model. Google may restrict Gemini 2.5 access to accounts that have used it before.';
            elseif ($response->status() === 403) $message = 'The API key is valid but is not allowed to use Gemini API.';
            elseif ($response->status() === 404) $message = 'This model name is unknown or unavailable.';
            elseif (in_array($response->status(), [400, 429], true) && (str_contains($googleMessage, 'permission') || str_contains($googleMessage, 'access'))) $message = 'This account cannot access this model. Google may restrict Gemini 2.5 access to accounts that have used it before.';
            else $message = 'Google rejected the key/model check' . ($code ? " ({$code})" : '') . '.';
            return response()->json(['ok' => false, 'message' => $message]);
        } catch (\Throwable $e) {
            return response()->json(['ok' => false, 'message' => 'Could not reach Google to check the key and model.']);
        }
    }
}
