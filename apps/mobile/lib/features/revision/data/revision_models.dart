import '../../../core/i18n/i18n.dart';

/// Hand-ported from `WeakTopic` (packages/contracts/src/test.ts) and the
/// `/student/revision` response (student.service.ts revision()).
class WeakTopic {
  WeakTopic({
    required this.id,
    required this.kind,
    required this.name,
    required this.accuracy,
  });

  factory WeakTopic.fromJson(Map<String, dynamic> json) {
    return WeakTopic(
      id: json['id'] as String,
      kind: json['kind'] as String? ?? 'topic',
      name: localized(json, 'name') ?? '',
      accuracy: (json['accuracy'] as num?)?.round() ?? 0,
    );
  }

  final String id;
  final String kind;
  final String name;

  /// Right answers out of 100, already a percentage.
  final int accuracy;
}

class RevisionLessonRef {
  RevisionLessonRef({
    required this.lessonId,
    required this.title,
    this.percentComplete,
  });

  factory RevisionLessonRef.fromJson(Map<String, dynamic> json) {
    return RevisionLessonRef(
      lessonId: json['lessonId'] as String,
      title: localized(json, 'title') ?? '',
      percentComplete: (json['percentComplete'] as num?)?.toInt(),
    );
  }

  final String lessonId;
  final String title;
  final int? percentComplete;
}

class RevisionData {
  RevisionData({required this.bookmarked, required this.inProgress});

  factory RevisionData.fromJson(Map<String, dynamic> json) {
    final bookmarkedJson = (json['bookmarked'] as List<dynamic>?) ?? const [];
    final inProgressJson = (json['inProgress'] as List<dynamic>?) ?? const [];
    return RevisionData(
      bookmarked: bookmarkedJson
          .cast<Map<String, dynamic>>()
          .map(RevisionLessonRef.fromJson)
          .toList(),
      inProgress: inProgressJson
          .cast<Map<String, dynamic>>()
          .map(RevisionLessonRef.fromJson)
          .toList(),
    );
  }

  final List<RevisionLessonRef> bookmarked;
  final List<RevisionLessonRef> inProgress;
}

/// Hand-ported from `ReadinessView`/`ReadinessBreakdown` in
/// packages/contracts/src/concepts.ts.
class ReadinessData {
  ReadinessData({
    required this.available,
    required this.score,
    required this.breakdown,
    required this.reason,
  });

  factory ReadinessData.fromJson(Map<String, dynamic> json) {
    final available = json['available'] as bool? ?? false;
    final breakdownJson = json['breakdown'] as Map<String, dynamic>?;
    return ReadinessData(
      available: available,
      score: (json['score'] as num?)?.toInt() ?? 0,
      breakdown: breakdownJson == null
          ? null
          : ReadinessBreakdown(
              conceptMastery: (breakdownJson['conceptMastery'] as num?)?.toInt() ?? 0,
              syllabusCoverage: (breakdownJson['syllabusCoverage'] as num?)?.toInt() ?? 0,
              revisionRetention: (breakdownJson['revisionRetention'] as num?)?.toInt() ?? 0,
              testEfficiency: (breakdownJson['testEfficiency'] as num?)?.toInt() ?? 0,
              consistency: (breakdownJson['consistency'] as num?)?.toInt() ?? 0,
            ),
      reason: json['reason'] as String?,
    );
  }

  final bool available;
  final int score;
  final ReadinessBreakdown? breakdown;
  final String? reason;
}

class ReadinessBreakdown {
  ReadinessBreakdown({
    required this.conceptMastery,
    required this.syllabusCoverage,
    required this.revisionRetention,
    required this.testEfficiency,
    required this.consistency,
  });

  final int conceptMastery;
  final int syllabusCoverage;
  final int revisionRetention;
  final int testEfficiency;
  final int consistency;
}

/// Hand-ported from `MistakeDnaView` in packages/contracts/src/test.ts.
class MistakeDnaData {
  MistakeDnaData({
    required this.available,
    required this.windowDays,
    required this.totalWrong,
    required this.byType,
  });

  factory MistakeDnaData.fromJson(Map<String, dynamic> json) {
    final byTypeJson = (json['byType'] as List<dynamic>?) ?? const [];
    return MistakeDnaData(
      available: json['available'] as bool? ?? false,
      windowDays: (json['windowDays'] as num?)?.toInt() ?? 0,
      totalWrong: (json['totalWrong'] as num?)?.toInt() ?? 0,
      byType: byTypeJson
          .cast<Map<String, dynamic>>()
          .map(
            (item) => MistakeTypeCount(
              type: item['type'] as String? ?? '',
              count: (item['count'] as num?)?.toInt() ?? 0,
              percent: (item['percent'] as num?)?.toInt() ?? 0,
            ),
          )
          .toList(),
    );
  }

  final bool available;
  final int windowDays;
  final int totalWrong;
  final List<MistakeTypeCount> byType;
}

class MistakeTypeCount {
  MistakeTypeCount({
    required this.type,
    required this.count,
    required this.percent,
  });

  final String type;
  final int count;
  final int percent;

  String get label => mistakeTypeLabel(type);
}

String mistakeTypeLabel(String type) => switch (type) {
  'CONCEPT_GAP' => tr('Concept gap'),
  'SLOW_CALCULATION' => tr('Slow calculation'),
  'GUESSING' => tr('Guessing'),
  'MISREAD' => tr('Misread question'),
  _ => type,
};
