/// A batch the student is an ACTIVE member of (apps/api/src/batches,
/// BatchView). Bilingual fields are collapsed to English at parse time, same
/// convention as test_models.dart — this app doesn't branch UI language.
class BatchView {
  BatchView({
    required this.id,
    required this.courseId,
    required this.courseTitle,
    required this.code,
    required this.name,
    required this.mode,
    required this.capacity,
    required this.room,
    required this.status,
    required this.joinCode,
    required this.studentCount,
  });

  factory BatchView.fromJson(Map<String, dynamic> json) {
    return BatchView(
      id: json['id'] as String,
      courseId: json['courseId'] as String,
      courseTitle:
          json['courseTitleEn'] as String? ??
          json['courseTitleHi'] as String? ??
          '',
      code: json['code'] as String,
      name: json['nameEn'] as String? ?? json['nameHi'] as String? ?? '',
      mode: json['mode'] as String? ?? 'OFFLINE',
      capacity: json['capacity'] as int?,
      room: json['room'] as String?,
      status: json['status'] as String? ?? 'RUNNING',
      joinCode: json['joinCode'] as String?,
      studentCount: json['studentCount'] as int? ?? 0,
    );
  }

  final String id;
  final String courseId;
  final String courseTitle;
  final String code;
  final String name;
  final String mode; // OFFLINE | ONLINE | HYBRID
  final int? capacity;
  final String? room;
  final String status; // DRAFT | ADMISSIONS_OPEN | RUNNING | COMPLETED | ARCHIVED
  final String? joinCode;
  final int studentCount;
}

/// Response of POST student/batches/join — only `batchId` is actually used
/// (to know which batch to select after joining); the rest is read by the
/// server but not displayed here.
class BatchMembershipView {
  BatchMembershipView({required this.id, required this.batchId, required this.status});

  factory BatchMembershipView.fromJson(Map<String, dynamic> json) {
    return BatchMembershipView(
      id: json['id'] as String,
      batchId: json['batchId'] as String,
      status: json['status'] as String? ?? 'ACTIVE',
    );
  }

  final String id;
  final String batchId;
  final String status; // ACTIVE | WAITLISTED | REMOVED
}

/// One session in the student's own attendance heatmap. `status` is null
/// when the session hasn't happened yet, or has happened but isn't marked
/// yet — check `derivedStatus` first (always derived at read time, never
/// stored server-side, see BatchSession's own schema comment).
class StudentAttendanceDay {
  StudentAttendanceDay({
    required this.sessionId,
    required this.startsAt,
    required this.status,
    required this.derivedStatus,
  });

  factory StudentAttendanceDay.fromJson(Map<String, dynamic> json) {
    return StudentAttendanceDay(
      sessionId: json['sessionId'] as String,
      startsAt: DateTime.parse(json['startsAt'] as String),
      status: json['status'] as String?,
      derivedStatus: json['derivedStatus'] as String? ?? 'SCHEDULED',
    );
  }

  final String sessionId;
  final DateTime startsAt;
  final String? status; // PRESENT | ABSENT | LATE | LEAVE | null
  final String derivedStatus; // SCHEDULED | NOT_MARKED | LOCKED | CANCELLED
}

class StudentBatchAttendanceView {
  StudentBatchAttendanceView({
    required this.batchId,
    required this.presentCount,
    required this.totalSessions,
    required this.percentPresent,
    required this.days,
  });

  factory StudentBatchAttendanceView.fromJson(Map<String, dynamic> json) {
    return StudentBatchAttendanceView(
      batchId: json['batchId'] as String,
      presentCount: json['presentCount'] as int? ?? 0,
      totalSessions: json['totalSessions'] as int? ?? 0,
      percentPresent: json['percentPresent'] as int? ?? 0,
      days: (json['days'] as List)
          .cast<Map<String, dynamic>>()
          .map(StudentAttendanceDay.fromJson)
          .toList(),
    );
  }

  final String batchId;
  final int presentCount;
  final int totalSessions;
  final int percentPresent;
  final List<StudentAttendanceDay> days;
}
