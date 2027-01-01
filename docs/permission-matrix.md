# Permission Matrix

Authorization = **role capability + assignment scope + ownership + content status + account status +
session assurance**, evaluated by the central engine (`packages/auth/src/policy.engine.ts`). Role
name alone never grants access. `✓ = granted`, `own = only owned + editable status`, `AAL2 = requires MFA-verified session`, `—  = denied`.

| Permission | Teacher | Question Setter | Reviewer | Content Admin | Support | Super Admin |
|---|---|---|---|---|---|---|
| content.create | ✓ (scope) | — | — | ✓ | — | ✓ |
| content.edit_own | own | own | — | — | — | ✓ |
| content.edit_all | — | — | — | ✓ | — | ✓ |
| content.submit_review | ✓ | — | — | ✓ | — | ✓ |
| content.review | — | — | ✓ | ✓ | — | ✓ |
| content.approve | — | — | ✓ | ✓ | — | ✓ |
| content.publish | — | — | — | ✓ (AAL2) | — | ✓ (AAL2) |
| content.unpublish | — | — | — | ✓ (AAL2) | — | ✓ (AAL2) |
| content.archive | — | — | — | ✓ (AAL2) | — | ✓ (AAL2) |
| question.create | ✓ | ✓ | — | ✓ | — | ✓ |
| question.import | — | ✓ | — | ✓ | — | ✓ |
| test.create | ✓ | ✓ | — | ✓ | — | ✓ |
| course.manage | — | — | — | ✓ | — | ✓ |
| assignment.manage | — | — | — | ✓ (AAL2) | — | ✓ (AAL2) |
| user.invite | — | — | — | ✓ | — | ✓ |
| user.disable | — | — | — | — | — | ✓ (AAL2) |
| user.manage | — | — | — | — | — | ✓ |
| role.manage | — | — | — | — | — | ✓ |
| payment.status_view | — | — | — | — | ✓ | ✓ |
| payment.manage | — | — | — | — | — | ✓ (AAL2) |
| support.manage | — | — | — | — | ✓ | ✓ |
| audit.view | — | — | — | — | — | ✓ |
| reports.view | — | — | — | — | — | ✓ |
| oversight.view | — | — | — | — | — | ✓ (role checked too) |

**Scope rule (broader covers narrower):** a `STATE` assignment covers any resource in that state; a
`SUBJECT` assignment must match state+exam+course+subject. Global endpoints (e.g. `user.invite`) have
no resource scope and depend only on the permission code.

**Content-status gate** (data-driven, `STATUS_ALLOWS` in the engine; filled out in Phase 3):
`edit_own` → DRAFT/CORRECTION_REQUIRED · `review` → SUBMITTED/UNDER_REVIEW · `approve` → UNDER_REVIEW
· `publish` → APPROVED/READY_TO_PUBLISH/SCHEDULED · `unpublish` → PUBLISHED.

**Enforcement:** `@RequirePermission(code, { assurance })` + `@ResourceFrom(resolver)` on controllers;
the `PermissionsGuard` calls the engine and, on denial, writes `AuditLog(result=DENIED,
reasonCode=PERMISSION_DENIED)` and returns HTTP 403. Frontend hints (`apps/admin/lib/permissions.ts`)
are UX only.

**Note:** this table predates the `ACADEMIC_HEAD` role (per-institution admin) and is missing several
real codes (`org.manage`, `marketing.manage`, `app.manage`, `doubt.respond`) — the actual source of
truth is `packages/auth/src/permissions.ts`'s `ROLE_PERMISSIONS`. For the row just added:
`reports.view` (Student & Institution Performance Reports) is held by `SUPER_ADMIN` (platform-wide,
all institutions) and `ACADEMIC_HEAD` (their own institution's students only, org-scoped) — not by
any other role.

`syllabus.moderate` (view/check/remove a kept AI-drafted syllabus at Content → Syllabus Coverage) is
held by `CONTENT_ADMIN` and `SUPER_ADMIN` — deliberately its own code, not folded into `course.manage`,
because the kept syllabus rows (`SyllabusLibrary`, OL-12) are never institute-scoped and Super Admin's
permission set otherwise excludes all course/content management on purpose (see the `SUPER_ADMIN`
comment in `permissions.ts`). An environment whose `SUPER_ADMIN` role already has `RolePermission` rows
(any already-deployed staging/production) won't pick this up from a re-seed — `role.manage` lets a
Super Admin grant it to their own role from Roles & Permissions.

`oversight.view` (the All Students and All Tests pages, every institute, view only) is held by
`SUPER_ADMIN` alone. Its routes (`/admin/oversight/*`) also check the role itself, so a role given the
code on Roles & Permissions still gets HTTP 403. They answer only while the `super_admin_oversight`
switch is on, and there are only `GET` routes: editing and publishing stay with the institute. No
existing check changed, so an Academic Head or teacher still sees only their own institute. Opening a
student or a test, and downloading either list, writes `oversight.student_opened`,
`oversight.test_opened`, `oversight.students_exported` or `oversight.tests_exported` to the audit log.
Migration `20270118090000_oversight_view_permission` gives the code to existing databases.

**RajyaRank's shared courses** (`Course.orgId` is null, so every institute can use them). These are
rules, with no switch. Holding `course.manage`, a `content.*` or a pricing permission is not enough for
staff who belong to an institute:

| On a shared course | Institute staff | RajyaRank staff (no institute) |
|---|---|---|
| Open, preview, run batches and live classes | ✓ | ✓ |
| Add a lesson, submit it, start a new version | ✓, for review | ✓ |
| Review, approve, publish, schedule, unpublish or archive a lesson | — | ✓ (by role) |
| Edit or delete the course, its subjects, chapters, topics or lessons | — | ✓ |
| Set a price, coupon or pack | — | ✓ |

So RajyaRank needs an Academic Reviewer of its own (one with no institute) to publish lessons there. A
course that students have bought can't be deleted by anyone (HTTP 409): a paid or part-refunded order
for the course, one of its lessons, or a pack containing one. A fully refunded or free order doesn't count.

With the `shared_course_changes` switch on (off by default), institute staff who hold `course.manage`
can suggest new text or send a message from Course Studio. RajyaRank's own staff who hold
`course.manage` for that course answer at Content → Course Suggestions. Only approving changes the
course. Both sides are told, and each step is in the audit log (`course.change_suggested`,
`course.change_approved`, `course.change_declined`).

**Batches and live classes** belong to the institute that runs them (`Batch.orgId`, `LiveClass.orgId`),
on RajyaRank's shared courses too. Institute staff reach only their own institute's; any other answers
HTTP 404. That covers the roster, timetable, attendance, class notes, leave requests, smart rules and
parent consent. One with no institute is RajyaRank's own and closed to institutes, except that a teacher
can always reach a session they teach. Smart rules on an institute's batch match only its own students.
RajyaRank's staff are held to their course scope, as before. Migration
`20270121090000_batches_belong_to_institute` fills in older rows from the course, the person who made
the batch, its teachers, then its students.

**Who a live class is for** (`LiveClass.audience`). Every student needs the course. *Internal*
(`INSTITUTE`) is also limited to students of the class's own institute and active members of the
class's batch; while that institute is suspended, its own students can't join. *Internal + External*
(`PUBLIC`) is for every student with the course. The same people get its reminders and updates, and
anyone else gets HTTP 404. Unless chosen, an institute's class is Internal on RajyaRank's shared courses
and Internal + External on its own. With the `live_class_audience` switch on (off by default), institute
staff choose for each class. RajyaRank's own classes are always for everyone with the course. A
recording published as a lesson follows the lesson's rules, not the class's. Migration
`20270122090000_live_class_audience` makes institutes' existing classes on shared courses Internal.
