<?php

namespace App\Http\Controllers;

use App\Models\Answer;
use App\Models\Question;
use App\Models\Attempt;
use App\Services\AnswerScorer;
use Illuminate\Http\Request;

class AnswerController extends Controller
{
    /**
     * Start a new interview attempt session
     */
    public function startAttempt(Request $request)
    {
        $attempt = Attempt::create([
            'user_role' => $request->input('user_role', 'user'),
            'candidate_name' => $request->input('candidate_name', 'Candidate'),
            'score' => 0,
            'total_questions' => $request->input('total_questions', 0),
        ]);

        return response()->json([
            'message' => 'Interview session started',
            'attempt_id' => $attempt->id,
            'attempt' => $attempt,
        ]);
    }

    /**
     * Submit and evaluate an answer
     */
    public function submit(Request $request)
    {
        $request->validate([
            'question_id' => 'required|exists:questions,id',
            'answer' => 'required|string',
        ]);

        $question = Question::find($request->question_id);
        $userAnswer = trim($request->answer);
        $attemptId = $request->input('attempt_id');

        // Perform intelligent evaluation (AI or robust heuristic engine)
        $evaluation = $this->evaluateAnswer($question, $userAnswer);

        // Record Answer with score and constructive feedback
        $answerRecord = Answer::create([
            'question_id' => $question->id,
            'attempt_id' => $attemptId,
            'user_role' => $request->input('user_role', 'user'),
            'answer' => $userAnswer,
            'score' => $evaluation['score'],
            'feedback' => $evaluation['feedback'],
        ]);

        return response()->json([
            'message' => 'Answer submitted and evaluated successfully',
            'score' => $evaluation['score'],
            'feedback' => $evaluation['feedback'],
            'data' => $answerRecord,
        ]);
    }

    /**
     * Get interview results scoped to an attempt
     */
    public function result(Request $request)
    {
        $attemptId = $request->query('attempt_id');

        // If no attempt_id provided, look up the latest attempt
        if (!$attemptId) {
            $latestAttempt = Attempt::latest()->first();
            $attemptId = $latestAttempt ? $latestAttempt->id : null;
        }

        $query = Answer::join('questions', 'answers.question_id', '=', 'questions.id')
            ->select(
                'answers.id as answer_id',
                'answers.answer',
                'answers.score',
                'answers.feedback',
                'answers.attempt_id',
                'questions.id as question_id',
                'questions.question',
                'questions.skill'
            );

        if ($attemptId) {
            $query->where('answers.attempt_id', $attemptId);
        }

        $results = $query->get();

        // Skill-wise breakdown
        $skillBreakdown = [];
        $totalScore = 0;

        foreach ($results as $item) {
            $skill = $item->skill ?? 'General';
            if (!isset($skillBreakdown[$skill])) {
                $skillBreakdown[$skill] = [
                    'skill' => $skill,
                    'total_score' => 0,
                    'count' => 0,
                    'average' => 0,
                ];
            }
            $skillBreakdown[$skill]['total_score'] += $item->score;
            $skillBreakdown[$skill]['count'] += 1;
            $totalScore += $item->score;
        }

        foreach ($skillBreakdown as $skill => $data) {
            $skillBreakdown[$skill]['average'] = $data['count'] > 0
                ? round($data['total_score'] / $data['count'], 1)
                : 0;
        }

        return response()->json([
            'attempt_id' => $attemptId,
            'total_score' => $totalScore,
            'skill_breakdown' => array_values($skillBreakdown),
            'detailed_answers' => $results,
        ]);
    }

    /**
     * Save the final completed attempt
     */
    public function saveAttempt(Request $request)
    {
        $request->validate([
            'score' => 'required|numeric',
        ]);

        $attemptId = $request->input('attempt_id');
        $attempt = null;

        if ($attemptId) {
            $attempt = Attempt::find($attemptId);
            if ($attempt) {
                $attempt->update([
                    'score' => $request->score,
                    'total_questions' => $request->input('total_questions', $attempt->total_questions),
                ]);
            }
        }

        if (!$attempt) {
            $attempt = Attempt::create([
                'user_role' => $request->input('user_role', 'user'),
                'candidate_name' => $request->input('candidate_name', 'Candidate'),
                'score' => $request->score,
                'total_questions' => $request->input('total_questions', 0),
            ]);
        }

        return response()->json([
            'message' => 'Attempt saved successfully',
            'data' => $attempt,
        ]);
    }

    /**
     * Intelligent answer evaluator with AI support & heuristic NLP fallback
     */
    private function evaluateAnswer(Question $question, string $answer): array
    {
        return app(AnswerScorer::class)->evaluate($question->question, $question->skill, $answer);
    }
}
