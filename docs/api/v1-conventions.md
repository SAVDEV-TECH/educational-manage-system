# API v1 Conventions

Base path: `/api/v1`

## Response Envelopes

### Success
```json
{
  "success": true,
  "data": {},
  "meta": {}
}
```

### Error
```json
{
  "success": false,
  "error": {
    "code": "TENANT_ACCESS_DENIED",
    "message": "Access to requested tenant denied",
    "requestId": "req-123"
  }
}
```

## Authentication & Tenant Headers
- **Web sessions:** HTTP-only cookies `edu_access` and `edu_refresh` (SameSite=Lax, Secure in production).
- **API / Mobile clients:** `Authorization: Bearer <accessToken>`.
- **Tenant Context:** `X-Tenant-Slug: <slug>` or `X-Tenant-Id: <uuid>`. Server validates membership before any tenant-scoped handler executes.

## Phase 1 Endpoints
- `POST /api/v1/auth/register`
- `POST /api/v1/auth/login`
- `POST /api/v1/auth/refresh`
- `POST /api/v1/auth/logout`
- `GET /api/v1/auth/me`
- `POST /api/v1/auth/mfa/setup`
- `POST /api/v1/auth/mfa/verify`
- `POST /api/v1/tenants`
- `GET /api/v1/tenants/mine`
- `GET /api/v1/tenants/current`
- `PATCH /api/v1/tenants/current`
- `POST /api/v1/tenants/:id/status` (Platform `SUPER_ADMIN`)
- `GET /api/v1/users`
- `POST /api/v1/users/invitations`
- `POST /api/v1/users/invitations/accept`
- `PATCH /api/v1/users/:id/roles`
- `POST /api/v1/users/guardian-links`
- `GET /api/v1/users/me/children`
- `GET /api/v1/courses`
- `POST /api/v1/courses`
- `GET /api/v1/courses/:id`
- `POST /api/v1/courses/:id/assignments`
- `GET /api/v1/audit-logs` (supports `action`, `resourceType`, `actorUserId`, `search`, `page`, `pageSize`)
- `GET /api/v1/platform/audit-logs` (supports `tenantId` plus same filters & pagination)

## Phase 2 Endpoints (Tenant Admin & Platform Operations)
- `GET /api/v1/tenants/current/overview`
- `PATCH /api/v1/tenants/current` (now includes `allowMinorSelfSignup`, nullable `supportEmail`, and `branding`: `logoUrl`, `primaryColor`, `accentColor`, `tagline`)
- `PATCH /api/v1/users/:id/status` (`ACTIVE` / `SUSPENDED`, protects last active owner)
- `GET /api/v1/users/invitations`
- `DELETE /api/v1/users/invitations/:id` (revoke pending invitation)
- `GET /api/v1/users/guardian-links`
- `DELETE /api/v1/users/guardian-links/:id`
- `GET /api/v1/platform/overview` (Platform `SUPER_ADMIN` / `SUPPORT_AGENT`)
- `GET /api/v1/platform/tenants` (paginated + `status` / `search` filters)
- `GET /api/v1/platform/tenants/:id`
- `POST /api/v1/tenants/:id/status` (now supports optional `gracePeriodDays`)

## Phase 3 Endpoints (Course & Curriculum Management)
- `GET /api/v1/courses` (supports `status`, `category`, `search` filters; scoped to assigned courses for teachers/TAs)
- `PATCH /api/v1/courses/:id` (edit course metadata, category, level, thumbnail, duration)
- `POST /api/v1/courses/:id/status` (lifecycle transitions: `DRAFT` / `SCHEDULED` / `PUBLISHED` / `ARCHIVED` / `WITHDRAWN`; requires `courses.publish` and >= 1 module + >= 1 lesson to publish/schedule)
- `GET /api/v1/courses/:id/curriculum` (full nested tree: course, ordered modules, ordered lessons, attachments, assignments)
- `GET /api/v1/courses/:id/assignments`
- `DELETE /api/v1/courses/:id/assignments/:userId`
- `POST /api/v1/courses/:id/modules`
- `PATCH /api/v1/courses/:id/modules/:moduleId`
- `DELETE /api/v1/courses/:id/modules/:moduleId`
- `PUT /api/v1/courses/:id/modules/reorder`
- `POST /api/v1/courses/:id/modules/:moduleId/lessons`
- `PATCH /api/v1/courses/:id/lessons/:lessonId`
- `DELETE /api/v1/courses/:id/lessons/:lessonId`
- `PUT /api/v1/courses/:id/modules/:moduleId/lessons/reorder`
- `POST /api/v1/courses/:id/media/upload-intent` (tenant-scoped Cloudflare R2 / Stream upload ticket)
- `POST /api/v1/courses/:id/lessons/:lessonId/attachments`
- `DELETE /api/v1/courses/:id/lessons/:lessonId/attachments/:attachmentId`

## Phase 4 Endpoints (Commercial Engine)
- `GET /api/v1/packages` (active packages for learners; all packages for `packages.manage`)
- `GET /api/v1/packages/:id`
- `POST /api/v1/packages` (NGN kobo pricing, `ROLLING_DAYS` or `FIXED_COHORT`, mapped to tenant courses)
- `PATCH /api/v1/packages/:id`
- `GET /api/v1/payments` (`payments.read`, filterable by `status`, `method`, `studentUserId`)
- `GET /api/v1/payments/mine`
- `POST /api/v1/payments/checkout/paystack` (computes platform split + subaccount code, creates pending payment)
- `POST /api/v1/payments/offline/receipt-upload-intent` (tenant-scoped R2 `tenants/{tenantId}/receipts/...` upload intent)
- `POST /api/v1/payments/offline` (bank transfer or cash submission with reference & receipt key)
- `POST /api/v1/payments/:id/approve` (single-step or two-step maker-checker based on `requireOfflineMakerChecker`)
- `POST /api/v1/payments/:id/reject`
- `POST /api/v1/payments/:id/refund` (immediate entitlement & course enrolment revocation)
- `POST /api/v1/webhooks/paystack` (HMAC-SHA512 verified, idempotent `charge.success`, `refund.processed`, `charge.dispute.*`)
- `GET /api/v1/entitlements` (`payments.read` / `packages.manage`)
- `GET /api/v1/entitlements/mine`
- `GET /api/v1/enrolments/mine`
- `POST /api/v1/entitlements/sweep-expired`
- `POST /api/v1/platform/entitlements/sweep-expired` (`SUPER_ADMIN`)

## Phase 5 Endpoints (Student Learning & Guardian Oversight)
- `GET /api/v1/learning/dashboard` (enrolled courses with progress/next lesson + published catalog)
- `GET /api/v1/learning/courses/:courseId` (entitlement-gated syllabus; free preview lessons unlocked, paid lessons locked without active enrolment)
- `POST /api/v1/learning/courses/:courseId/lessons/:lessonId/playback` (15-min HMAC-signed Cloudflare Stream playback token + signed R2 attachment URLs)
- `PUT /api/v1/learning/courses/:courseId/lessons/:lessonId/progress` (update watch time, resume position, completion; continues working during `SOFT_FROZEN`)
- `GET /api/v1/learning/guardian/children/:childUserId/overview` (strictly linked-child entitlements, course progress, and recent activity)

## Phase 6 Endpoints (Assessments, Grading, Certificates, Analytics & Notifications)
- `GET /api/v1/courses/:courseId/assessments` (staff get full assessments + answer keys; active enrolled learners get published assessments without answer keys)
- `POST /api/v1/courses/:courseId/assessments`
- `PATCH /api/v1/courses/:courseId/assessments/:assessmentId`
- `POST /api/v1/courses/:courseId/assessments/:assessmentId/questions`
- `DELETE /api/v1/courses/:courseId/assessments/:assessmentId/questions/:questionId`
- `POST /api/v1/assessments/:assessmentId/attempts` (starts timed/max-attempt gated attempt)
- `POST /api/v1/assessments/:assessmentId/attempts/:attemptId/submit` (auto-grades MCQ/True-False; queues Short-Answer for manual grading)
- `GET /api/v1/assessments/:assessmentId/attempts`
- `POST /api/v1/assessments/:assessmentId/attempts/:attemptId/grade` (teacher/admin manual grading)
- `POST /api/v1/learning/courses/:courseId/certificate` (verifies 100% lessons completed + all published assessments passed; issues verifiable certificate)
- `GET /api/v1/certificates/mine`
- `GET /api/v1/certificates` (tenant admin/staff view)
- `GET /api/v1/certificates/verify/:code` (public verification endpoint; reflects `ISSUED` vs `REVOKED` after refund/chargeback)
- `GET /api/v1/analytics/overview` (tenant revenue, engagement, assessment pass rates, per-course performance)
- `GET /api/v1/notifications`
- `POST /api/v1/notifications/:id/read`
- `POST /api/v1/notifications/read-all`
