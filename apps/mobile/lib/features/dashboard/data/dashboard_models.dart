import '../../../core/i18n/i18n.dart';

/// Hand-ported from `DashboardResponse` in packages/contracts/src/student.ts
/// — that Zod/TS file remains the source of truth; keep this in sync by hand
/// until a codegen pass is worth setting up.
class DashboardData {
  DashboardData({
    required this.greetingName,
    required this.targetExamName,
    required this.examCountdownDays,
    required this.examDate,
    required this.studyStreakDays,
    required this.streakWeek,
    required this.studyTimeMinutes,
    required this.avgTestScorePercent,
    required this.testsAttempted,
    required this.weeklyGoalTargetMinutes,
    required this.weeklyGoalDoneMinutes,
    required this.coursePercent,
    required this.lessonsCompleted,
    required this.lessonsTotal,
    required this.onboarded,
    required this.hasActivePlan,
    required this.todayPlan,
    required this.continueWatching,
  });

  factory DashboardData.fromJson(Map<String, dynamic> json) {
    final targetExam = json['targetExam'] as Map<String, dynamic>?;
    final stats = json['stats'] as Map<String, dynamic>? ?? const {};
    final weeklyGoal = json['weeklyGoal'] as Map<String, dynamic>? ?? const {};
    final todayPlanJson = (json['todayPlan'] as List<dynamic>?) ?? const [];
    final continueWatchingJson =
        (json['continueWatching'] as List<dynamic>?) ?? const [];
    final streakWeekJson = (json['streakWeek'] as List<dynamic>?) ?? const [];
    final examDateRaw = json['examDate'] as String?;
    return DashboardData(
      greetingName: json['greetingName'] as String?,
      targetExamName: targetExam == null ? null : localized(targetExam, 'name'),
      examCountdownDays: json['examCountdownDays'] as int?,
      examDate: examDateRaw == null ? null : DateTime.tryParse(examDateRaw),
      studyStreakDays: (json['studyStreakDays'] as num?)?.toInt() ?? 0,
      streakWeek: streakWeekJson.cast<bool>(),
      studyTimeMinutes: (json['studyTimeMinutes'] as num?)?.toInt() ?? 0,
      avgTestScorePercent: (json['avgTestScorePercent'] as num?)?.toInt(),
      testsAttempted: (json['testsAttempted'] as num?)?.toInt() ?? 0,
      weeklyGoalTargetMinutes:
          (weeklyGoal['targetMinutes'] as num?)?.toInt() ?? 0,
      weeklyGoalDoneMinutes: (weeklyGoal['doneMinutes'] as num?)?.toInt() ?? 0,
      coursePercent: (stats['coursePercent'] as num?)?.toInt() ?? 0,
      lessonsCompleted: (stats['lessonsCompleted'] as num?)?.toInt() ?? 0,
      lessonsTotal: (stats['lessonsTotal'] as num?)?.toInt() ?? 0,
      onboarded: json['onboarded'] as bool? ?? true,
      hasActivePlan: json['hasActivePlan'] as bool? ?? false,
      todayPlan: todayPlanJson
          .cast<Map<String, dynamic>>()
          .map(
            (item) => TodayPlanItem(
              lessonId: item['lessonId'] as String?,
              title: localized(item, 'title') ?? '',
              kind: item['kind'] as String? ?? '',
              freePreview: item['freePreview'] as bool? ?? false,
            ),
          )
          .toList(),
      continueWatching: continueWatchingJson
          .cast<Map<String, dynamic>>()
          .map(
            (item) => ContinueWatchingItem(
              lessonId: item['lessonId'] as String? ?? '',
              title: localized(item, 'title') ?? '',
              percentComplete: (item['percentComplete'] as num?)?.toInt() ?? 0,
            ),
          )
          .toList(),
    );
  }

  final String? greetingName;
  final String? targetExamName;
  final int? examCountdownDays;
  final DateTime? examDate;
  final int studyStreakDays;
  /// Last 7 days, oldest first (index 6 = today) — see `DashboardResponse`.
  final List<bool> streakWeek;
  final int studyTimeMinutes;
  final int? avgTestScorePercent;
  final int testsAttempted;
  final int weeklyGoalTargetMinutes;
  final int weeklyGoalDoneMinutes;
  final int coursePercent;
  final int lessonsCompleted;
  final int lessonsTotal;
  final bool onboarded;
  final bool hasActivePlan;
  final List<TodayPlanItem> todayPlan;
  final List<ContinueWatchingItem> continueWatching;

  double get weeklyGoalPercent => weeklyGoalTargetMinutes == 0
      ? 0
      : (weeklyGoalDoneMinutes / weeklyGoalTargetMinutes).clamp(0, 1);

  /// Mirrors web's `resumeLesson` pick (dashboard/page.tsx:49): the most
  /// recent in-progress lesson, else the first item in today's plan.
  String? get resumeLessonId {
    if (continueWatching.isNotEmpty) return continueWatching.first.lessonId;
    if (todayPlan.isNotEmpty) return todayPlan.first.lessonId;
    return null;
  }
}

class TodayPlanItem {
  TodayPlanItem({
    required this.lessonId,
    required this.title,
    required this.kind,
    required this.freePreview,
  });

  final String? lessonId;
  final String title;
  final String kind;
  final bool freePreview;
}

class ContinueWatchingItem {
  ContinueWatchingItem({
    required this.lessonId,
    required this.title,
    required this.percentComplete,
  });

  final String lessonId;
  final String title;
  final int percentComplete;
}
