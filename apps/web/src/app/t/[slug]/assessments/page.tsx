"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { ApiClientError } from "@edu/api-client";
import {
  ASSESSMENT_KINDS,
  QUESTION_TYPES,
  type AssessmentAttemptView,
  type AssessmentKind,
  type AssessmentQuestionView,
  type AssessmentView,
  type QuestionType,
  type TenantView,
} from "@edu/types";
import { Alert, Badge, Button, Card, EmptyState, Input, Select, Textarea } from "@edu/ui";
import { createApiClient } from "@/lib/api";
import { TenantShell } from "@/components/TenantShell";

interface CourseChoice {
  id: string;
  title: string;
}

export default function TenantAssessmentsPage() {
  const params = useParams<{ slug: string }>();
  const slug = params.slug;

  const [tenant, setTenant] = useState<TenantView | null>(null);
  const [courses, setCourses] = useState<CourseChoice[]>([]);
  const [selectedCourseId, setSelectedCourseId] = useState("");
  const [canManage, setCanManage] = useState(false);
  const [assessments, setAssessments] = useState<AssessmentView[]>([]);
  const [attemptsByAssessment, setAttemptsByAssessment] = useState<
    Record<string, AssessmentAttemptView[]>
  >({});
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Active quiz runner state
  const [activeAttempt, setActiveAttempt] = useState<{
    assessmentId: string;
    attempt: AssessmentAttemptView;
    questions: AssessmentQuestionView[];
  } | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});

  // Create assessment form
  const [newTitle, setNewTitle] = useState("");
  const [newKind, setNewKind] = useState<AssessmentKind>("QUIZ");
  const [newPassScore, setNewPassScore] = useState("70");
  const [newTimeLimit, setNewTimeLimit] = useState("30");

  // Add question form
  const [addingQuestionTo, setAddingQuestionTo] = useState<string | null>(null);
  const [qType, setQType] = useState<QuestionType>("MCQ");
  const [qPrompt, setQPrompt] = useState("");
  const [qOptionsCsv, setQOptionsCsv] = useState("Option A, Option B, Option C");
  const [qCorrect, setQCorrect] = useState("Option A");
  const [qPoints, setQPoints] = useState("10");

  const loadAssessments = useCallback(
    async (courseId: string) => {
      if (!courseId) return;
      const client = createApiClient(slug);
      setError(null);
      try {
        const list = await client.listCourseAssessments(courseId, slug);
        setAssessments(list);
        const attemptsMap: Record<string, AssessmentAttemptView[]> = {};
        for (const a of list) {
          try {
            attemptsMap[a.id] = await client.listAssessmentAttempts(a.id, slug);
          } catch {
            attemptsMap[a.id] = [];
          }
        }
        setAttemptsByAssessment(attemptsMap);
      } catch (err) {
        setAssessments([]);
        setError(
          err instanceof ApiClientError
            ? `${err.code}: ${err.message}`
            : "Unable to load assessments for this course",
        );
      }
    },
    [slug],
  );

  useEffect(() => {
    let active = true;
    const client = createApiClient(slug);

    async function init() {
      try {
        const t = await client.getCurrentTenant(slug);
        if (!active) return;
        setTenant(t);

        let choices: CourseChoice[] = [];
        try {
          const staffCourses = await client.listCourses(slug);
          choices = staffCourses.map((c) => ({ id: c.id, title: c.title }));
          if (active) setCanManage(true);
        } catch {
          const dash = await client.getLearningDashboard(slug);
          choices = dash.enrolledCourses.map((c) => ({ id: c.courseId, title: c.courseTitle }));
          if (active) setCanManage(false);
        }
        if (!active) return;
        setCourses(choices);
        if (choices[0]) {
          setSelectedCourseId(choices[0].id);
          await loadAssessments(choices[0].id);
        }
      } catch (err) {
        if (!active) return;
        setError(
          err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Failed to initialize",
        );
      }
    }

    void init();
    return () => {
      active = false;
    };
  }, [slug, loadAssessments]);

  async function handleCreateAssessment(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedCourseId) return;
    setError(null);
    setNotice(null);
    try {
      await createApiClient(slug).createCourseAssessment(
        selectedCourseId,
        {
          title: newTitle,
          kind: newKind,
          passScorePercent: Number(newPassScore),
          timeLimitMinutes: newTimeLimit ? Number(newTimeLimit) : null,
          maxAttempts: 3,
          isPublished: false,
        },
        slug,
      );
      setNewTitle("");
      setNotice("Assessment created in draft. Add questions and publish when ready.");
      await loadAssessments(selectedCourseId);
    } catch (err) {
      setError(err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Create failed");
    }
  }

  async function handleAddQuestion(e: React.FormEvent, assessmentId: string) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      const options =
        qType === "MCQ"
          ? qOptionsCsv
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean)
          : qType === "TRUE_FALSE"
            ? ["true", "false"]
            : [];
      await createApiClient(slug).addAssessmentQuestion(
        selectedCourseId,
        assessmentId,
        {
          questionType: qType,
          prompt: qPrompt,
          options,
          correctAnswer: qType === "SHORT_ANSWER" ? null : qCorrect.trim(),
          points: Number(qPoints),
        },
        slug,
      );
      setQPrompt("");
      setAddingQuestionTo(null);
      setNotice("Question added.");
      await loadAssessments(selectedCourseId);
    } catch (err) {
      setError(err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Add question failed");
    }
  }

  async function handlePublishToggle(assessment: AssessmentView) {
    setError(null);
    setNotice(null);
    try {
      await createApiClient(slug).updateCourseAssessment(
        selectedCourseId,
        assessment.id,
        { isPublished: !assessment.isPublished },
        slug,
      );
      setNotice(assessment.isPublished ? "Assessment moved to draft." : "Assessment published.");
      await loadAssessments(selectedCourseId);
    } catch (err) {
      setError(err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Update failed");
    }
  }

  async function handleStartAttempt(assessmentId: string) {
    setError(null);
    setNotice(null);
    try {
      const res = await createApiClient(slug).startAssessmentAttempt(assessmentId, slug);
      setActiveAttempt({ assessmentId, attempt: res.attempt, questions: res.questions });
      setAnswers({});
    } catch (err) {
      setError(err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Cannot start attempt");
    }
  }

  async function handleSubmitAttempt(e: React.FormEvent) {
    e.preventDefault();
    if (!activeAttempt) return;
    setError(null);
    setNotice(null);
    try {
      const submitted = await createApiClient(slug).submitAssessmentAttempt(
        activeAttempt.assessmentId,
        activeAttempt.attempt.id,
        { answers },
        slug,
      );
      setActiveAttempt(null);
      setNotice(
        submitted.status === "GRADED"
          ? `Graded immediately: ${submitted.scorePercent}% (${submitted.passed ? "PASSED" : "FAILED"}).`
          : "Submitted! Short-answer responses are queued for teacher grading.",
      );
      await loadAssessments(selectedCourseId);
    } catch (err) {
      setError(err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Submit failed");
    }
  }

  async function handleQuickFullMarksGrade(
    assessment: AssessmentView,
    attempt: AssessmentAttemptView,
  ) {
    setError(null);
    setNotice(null);
    try {
      const scores: Record<string, number> = { ...attempt.questionScores };
      for (const q of assessment.questions) {
        if (q.questionType === "SHORT_ANSWER") {
          scores[q.id] = q.points;
        }
      }
      const graded = await createApiClient(slug).gradeAssessmentAttempt(
        assessment.id,
        attempt.id,
        { questionScores: scores, feedback: "Well explained! Full marks awarded." },
        slug,
      );
      setNotice(`Attempt graded: ${graded.scorePercent}% (${graded.passed ? "Passed" : "Failed"}).`);
      await loadAssessments(selectedCourseId);
    } catch (err) {
      setError(err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Grading failed");
    }
  }

  return (
    <TenantShell slug={slug} tenant={tenant}>
      <div className="space-y-6">
        {error && <Alert tone="danger">{error}</Alert>}
        {notice && <Alert tone="success">{notice}</Alert>}

        <Card title="Course Assessments & Grading" description="Select a course to author quizzes, take attempts, or grade submissions.">
          {courses.length === 0 ? (
            <EmptyState title="No courses available" />
          ) : (
            <div className="max-w-md">
              <Select
                value={selectedCourseId}
                onChange={(e) => {
                  const id = e.target.value;
                  setSelectedCourseId(id);
                  setActiveAttempt(null);
                  void loadAssessments(id);
                }}
              >
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </Select>
            </div>
          )}
        </Card>

        {activeAttempt && (
          <Card
            title={`Active Attempt #${activeAttempt.attempt.attemptNumber}: ${activeAttempt.attempt.assessmentTitle}`}
            description={
              activeAttempt.attempt.expiresAt
                ? `Complete before ${new Date(activeAttempt.attempt.expiresAt).toLocaleTimeString()}`
                : "Untimed attempt"
            }
          >
            <form onSubmit={handleSubmitAttempt} className="space-y-4">
              {activeAttempt.questions.map((q, idx) => (
                <div key={q.id} className="rounded-lg border border-slate-200 p-4">
                  <div className="flex items-center justify-between text-sm font-medium text-slate-900">
                    <span>
                      {idx + 1}. {q.prompt}
                    </span>
                    <Badge>{q.points} pts</Badge>
                  </div>
                  <div className="mt-3">
                    {q.questionType === "SHORT_ANSWER" ? (
                      <Textarea
                        rows={2}
                        required
                        placeholder="Type your response..."
                        value={answers[q.id] ?? ""}
                        onChange={(e) => setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
                      />
                    ) : (
                      <div className="space-y-1.5">
                        {q.options.map((opt) => (
                          <label key={opt} className="flex items-center gap-2 text-sm text-slate-700">
                            <input
                              type="radio"
                              name={q.id}
                              value={opt}
                              checked={answers[q.id] === opt}
                              onChange={() => setAnswers((prev) => ({ ...prev, [q.id]: opt }))}
                              required
                            />
                            {opt}
                          </label>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ))}
              <div className="flex gap-2">
                <Button type="submit">Submit Assessment</Button>
                <Button type="button" variant="secondary" onClick={() => setActiveAttempt(null)}>
                  Cancel
                </Button>
              </div>
            </form>
          </Card>
        )}

        {canManage && selectedCourseId && (
          <Card title="Create Assessment" description="Add a quiz, exam, or short-answer assignment to this course.">
            <form onSubmit={handleCreateAssessment} className="grid gap-3 md:grid-cols-5">
              <Input
                required
                placeholder="Assessment title"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                className="md:col-span-2"
              />
              <Select
                value={newKind}
                onChange={(e) => setNewKind(e.target.value as AssessmentKind)}
              >
                {ASSESSMENT_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </Select>
              <Input
                type="number"
                min={1}
                max={100}
                value={newPassScore}
                onChange={(e) => setNewPassScore(e.target.value)}
                placeholder="Pass %"
              />
              <div className="flex gap-2">
                <Input
                  type="number"
                  min={1}
                  max={300}
                  value={newTimeLimit}
                  onChange={(e) => setNewTimeLimit(e.target.value)}
                  placeholder="Mins"
                />
                <Button type="submit" disabled={tenant?.status === "SOFT_FROZEN"}>
                  Create
                </Button>
              </div>
            </form>
          </Card>
        )}

        <div className="space-y-4">
          {assessments.length === 0 ? (
            <Card>
              <EmptyState title="No assessments in this course yet" />
            </Card>
          ) : (
            assessments.map((a) => {
              const attList = attemptsByAssessment[a.id] ?? [];
              return (
                <Card
                  key={a.id}
                  title={a.title}
                  description={`${a.kind} · Pass mark: ${a.passScorePercent}% · ${a.questionCount} question(s) (${a.totalPoints} pts) · Max attempts: ${a.maxAttempts}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Badge tone={a.isPublished ? "success" : "warning"}>
                      {a.isPublished ? "PUBLISHED" : "DRAFT"}
                    </Badge>
                    <div className="flex flex-wrap gap-2">
                      {a.isPublished && a.questionCount > 0 && (
                        <Button
                          type="button"
                          onClick={() => void handleStartAttempt(a.id)}
                          className="px-3 py-1.5 text-xs"
                        >
                          Take Assessment
                        </Button>
                      )}
                      {canManage && (
                        <>
                          <Button
                            type="button"
                            variant="secondary"
                            onClick={() =>
                              setAddingQuestionTo(addingQuestionTo === a.id ? null : a.id)
                            }
                            className="px-3 py-1.5 text-xs"
                          >
                            + Question
                          </Button>
                          <Button
                            type="button"
                            variant="secondary"
                            onClick={() => void handlePublishToggle(a)}
                            className="px-3 py-1.5 text-xs"
                          >
                            {a.isPublished ? "Unpublish" : "Publish"}
                          </Button>
                        </>
                      )}
                    </div>
                  </div>

                  {addingQuestionTo === a.id && (
                    <form
                      onSubmit={(e) => void handleAddQuestion(e, a.id)}
                      className="mt-4 space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3"
                    >
                      <div className="grid gap-2 sm:grid-cols-3">
                        <Select
                          value={qType}
                          onChange={(e) => {
                            const next = e.target.value as QuestionType;
                            setQType(next);
                            if (next === "TRUE_FALSE") setQCorrect("true");
                          }}
                        >
                          {QUESTION_TYPES.map((t) => (
                            <option key={t} value={t}>
                              {t}
                            </option>
                          ))}
                        </Select>
                        <Input
                          type="number"
                          min={1}
                          max={100}
                          value={qPoints}
                          onChange={(e) => setQPoints(e.target.value)}
                          placeholder="Points"
                        />
                        {qType !== "SHORT_ANSWER" && (
                          <Input
                            required
                            placeholder={qType === "TRUE_FALSE" ? "true or false" : "Exact correct option"}
                            value={qCorrect}
                            onChange={(e) => setQCorrect(e.target.value)}
                          />
                        )}
                      </div>
                      <Input
                        required
                        placeholder="Question prompt..."
                        value={qPrompt}
                        onChange={(e) => setQPrompt(e.target.value)}
                      />
                      {qType === "MCQ" && (
                        <Input
                          required
                          placeholder="Comma-separated options (e.g. 9.8 m/s^2, 12 m/s^2, 5 m/s^2)"
                          value={qOptionsCsv}
                          onChange={(e) => setQOptionsCsv(e.target.value)}
                        />
                      )}
                      <Button type="submit" className="px-3 py-1.5 text-xs">
                        Save Question
                      </Button>
                    </form>
                  )}

                  {attList.length > 0 && (
                    <div className="mt-4 border-t border-slate-100 pt-3">
                      <h5 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                        Attempts ({attList.length})
                      </h5>
                      <div className="space-y-2">
                        {attList.map((att) => (
                          <div
                            key={att.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 px-3 py-2 text-xs"
                          >
                            <div>
                              <span className="font-medium text-slate-900">
                                {att.userFullName} — Attempt #{att.attemptNumber}
                              </span>
                              <span className="ml-2 text-slate-500">
                                {att.earnedPoints}/{att.totalPoints} pts ({att.scorePercent}%)
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <Badge
                                tone={
                                  att.status === "GRADED"
                                    ? att.passed
                                      ? "success"
                                      : "danger"
                                    : "warning"
                                }
                              >
                                {att.status === "GRADED"
                                  ? att.passed
                                    ? "PASSED"
                                    : "FAILED"
                                  : att.status}
                              </Badge>
                              {canManage && att.status === "SUBMITTED_PENDING_GRADE" && (
                                <Button
                                  type="button"
                                  onClick={() => void handleQuickFullMarksGrade(a, att)}
                                  className="px-2.5 py-1 text-xs"
                                >
                                  Award Full Marks &amp; Grade
                                </Button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </Card>
              );
            })
          )}
        </div>
      </div>
    </TenantShell>
  );
}
