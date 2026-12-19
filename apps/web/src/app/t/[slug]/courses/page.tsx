"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { ApiClientError } from "@edu/api-client";
import {
  COURSE_LEVELS,
  COURSE_STATUSES,
  type CourseLevel,
  type CourseStatus,
  type CourseView,
  type TenantView,
} from "@edu/types";
import { Alert, Badge, Button, Card, EmptyState, Input, Select, Textarea } from "@edu/ui";
import { createApiClient } from "@/lib/api";
import { TenantShell } from "@/components/TenantShell";

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

function statusTone(status: CourseStatus) {
  if (status === "PUBLISHED") return "success" as const;
  if (status === "SCHEDULED") return "brand" as const;
  if (status === "DRAFT") return "warning" as const;
  if (status === "WITHDRAWN") return "danger" as const;
  return "neutral" as const;
}

export default function TenantCoursesPage() {
  const params = useParams<{ slug: string }>();
  const slug = params.slug;

  const [tenant, setTenant] = useState<TenantView | null>(null);
  const [courses, setCourses] = useState<CourseView[]>([]);
  const [statusFilter, setStatusFilter] = useState<CourseStatus | "">("");
  const [search, setSearch] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Create course form
  const [title, setTitle] = useState("");
  const [courseSlug, setCourseSlug] = useState("");
  const [category, setCategory] = useState("");
  const [level, setLevel] = useState<CourseLevel>("ALL_LEVELS");
  const [description, setDescription] = useState("");
  const [creating, setCreating] = useState(false);

  const loadCourses = useCallback(async () => {
    const client = createApiClient(slug);
    try {
      const [t, list] = await Promise.all([
        client.getCurrentTenant(slug),
        client.listCourses(slug, {
          ...(statusFilter ? { status: statusFilter } : {}),
          ...(search.trim() ? { search: search.trim() } : {}),
        }),
      ]);
      setTenant(t);
      setCourses(list);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Failed to load courses",
      );
    }
  }, [slug, statusFilter, search]);

  useEffect(() => {
    void loadCourses();
  }, [loadCourses]);

  async function handleCreateCourse(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setCreating(true);
    try {
      const created = await createApiClient(slug).createCourse(
        {
          title,
          slug: courseSlug || slugify(title),
          level,
          ...(category.trim() ? { category: category.trim() } : {}),
          ...(description.trim() ? { description: description.trim() } : {}),
        },
        slug,
      );
      setNotice(`Course "${created.title}" created in DRAFT status.`);
      setTitle("");
      setCourseSlug("");
      setCategory("");
      setDescription("");
      await loadCourses();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Failed to create course",
      );
    } finally {
      setCreating(false);
    }
  }

  return (
    <TenantShell slug={slug} tenant={tenant}>
      <div className="space-y-6">
        {error && <Alert tone="danger">{error}</Alert>}
        {notice && <Alert tone="success">{notice}</Alert>}

        <Card
          title="Create New Course"
          description="Starts in DRAFT until modules, lessons, and publishing approval are complete."
        >
          <form onSubmit={handleCreateCourse} className="space-y-3">
            <div className="grid gap-3 md:grid-cols-4">
              <Input
                required
                placeholder="Course title (e.g. WAEC Physics)"
                value={title}
                onChange={(e) => {
                  const next = e.target.value;
                  setTitle(next);
                  if (!courseSlug || courseSlug === slugify(title)) {
                    setCourseSlug(slugify(next));
                  }
                }}
              />
              <Input
                required
                placeholder="url-slug"
                value={courseSlug}
                onChange={(e) => setCourseSlug(e.target.value)}
              />
              <Input
                placeholder="Category (e.g. WAEC, STEM)"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              />
              <Select
                value={level}
                onChange={(e) => setLevel(e.target.value as CourseLevel)}
              >
                {COURSE_LEVELS.map((lv) => (
                  <option key={lv} value={lv}>
                    {lv}
                  </option>
                ))}
              </Select>
            </div>
            <div className="flex flex-col gap-3 md:flex-row">
              <Textarea
                rows={2}
                placeholder="Short syllabus overview..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="flex-1"
              />
              <div className="flex items-end">
                <Button
                  type="submit"
                  disabled={creating || tenant?.status === "SOFT_FROZEN"}
                >
                  {creating ? "Creating..." : "Create Course"}
                </Button>
              </div>
            </div>
          </form>
        </Card>

        <Card
          title="Courses"
          description="Admins see all institution courses; Teachers and TAs see only assigned courses."
        >
          <div className="mb-4 grid gap-3 sm:grid-cols-3">
            <Input
              placeholder="Search title, slug, or category..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <Select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as CourseStatus | "")}
            >
              <option value="">All statuses</option>
              {COURSE_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </Select>
            <Button type="button" variant="secondary" onClick={() => void loadCourses()}>
              Refresh
            </Button>
          </div>

          {courses.length === 0 ? (
            <EmptyState
              title="No courses found"
              description="Create your first course above or adjust the search filters."
            />
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {courses.map((c) => (
                <div
                  key={c.id}
                  className="flex flex-col justify-between rounded-xl border border-slate-200 p-4 transition hover:border-slate-300"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h4 className="font-semibold text-slate-900">{c.title}</h4>
                        <p className="text-xs text-slate-500">
                          <code>{c.slug}</code>
                          {c.category ? ` · ${c.category}` : ""} · {c.level}
                        </p>
                      </div>
                      <Badge tone={statusTone(c.status)}>{c.status}</Badge>
                    </div>
                    {c.description && (
                      <p className="mt-2 line-clamp-2 text-sm text-slate-600">{c.description}</p>
                    )}
                  </div>

                  <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
                    <span className="text-xs text-slate-500">
                      {c.moduleCount} module(s) · {c.lessonCount} lesson(s)
                    </span>
                    <Link
                      href={`/t/${slug}/courses/${c.id}`}
                      className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
                    >
                      Open Curriculum Studio
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </TenantShell>
  );
}
