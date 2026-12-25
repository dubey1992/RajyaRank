import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/auth/auth_repository.dart';
import 'study_plan_models.dart';

final studyPlanWeekProvider = FutureProvider.autoDispose<List<StudyPlanDay>>((
  ref,
) async {
  final api = ref.watch(apiClientProvider);
  final response = await api.dio.get('/student/study-plan/week');
  return (response.data['data'] as List)
      .cast<Map<String, dynamic>>()
      .map(StudyPlanDay.fromJson)
      .toList();
});

final customTopicsProvider = FutureProvider.autoDispose<List<CustomTopicView>>((
  ref,
) async {
  final api = ref.watch(apiClientProvider);
  final response = await api.dio.get('/student/study-plan/custom-topics');
  return (response.data['data'] as List)
      .cast<Map<String, dynamic>>()
      .map(CustomTopicView.fromJson)
      .toList();
});

typedef TopicFeatures = ({bool mySubjects, bool voice});

/// What this student can use on the topics screen. Both are off on any error
/// or an older API, which leaves the screen as it was before My subjects.
final topicFeaturesProvider = FutureProvider.autoDispose<TopicFeatures>((ref) async {
  try {
    final dio = ref.watch(apiClientProvider).dio;
    // Refused while My subjects is off.
    await dio.get('/student/my-subjects');
    final me = await dio.get('/auth/me');
    final paused = (me.data['data'] as Map<String, dynamic>)['pausedFeatures'];
    return (mySubjects: true, voice: paused is List && !paused.contains('voice_typing'));
  } catch (_) {
    return (mySubjects: false, voice: false);
  }
});

final studyPlanAccessStatusProvider = FutureProvider.autoDispose<StudyPlanAccessStatus>((
  ref,
) async {
  final api = ref.watch(apiClientProvider);
  final response = await api.dio.get('/student/study-plan/access-status');
  return StudyPlanAccessStatus.fromJson(response.data['data'] as Map<String, dynamic>);
});

class StudyPlanRepository {
  StudyPlanRepository(this._ref);
  final Ref _ref;

  Future<void> markStatus(String itemId, String status) async {
    final api = _ref.read(apiClientProvider);
    await api.dio.patch(
      '/student/study-plan/items/$itemId',
      data: {'status': status},
    );
  }

  Future<CustomTopicView> createCustomTopic({
    required String name,
    String? moduleName,
    String? noteText,
    String? resourceUrl,
    String? resourceLabel,
    int? estimatedMinutes,
  }) async {
    final api = _ref.read(apiClientProvider);
    final response = await api.dio.post(
      '/student/study-plan/custom-topics',
      data: {
        'name': name,
        'moduleName': ?moduleName,
        'noteText': ?noteText,
        'resourceUrl': ?resourceUrl,
        'resourceLabel': ?resourceLabel,
        'estimatedMinutes': ?estimatedMinutes,
      },
    );
    return CustomTopicView.fromJson(response.data['data'] as Map<String, dynamic>);
  }

  /// One topic per non-blank line, all sharing the same optional module name.
  Future<List<CustomTopicView>> bulkCreateCustomTopics({
    required List<String> names,
    String? moduleName,
  }) async {
    final api = _ref.read(apiClientProvider);
    final response = await api.dio.post(
      '/student/study-plan/custom-topics/bulk',
      data: {'names': names, 'moduleName': ?moduleName},
    );
    return (response.data['data'] as List)
        .cast<Map<String, dynamic>>()
        .map(CustomTopicView.fromJson)
        .toList();
  }

  /// My subjects: no topic limit, and topics already in the list are skipped.
  Future<({int added, int skipped})> addMyTopics({
    required List<String> names,
    String? subject,
    String? chapter,
    required bool spoken,
  }) async {
    final api = _ref.read(apiClientProvider);
    final response = await api.dio.post(
      '/student/my-subjects/topics',
      data: {
        'source': spoken ? 'VOICE' : 'TYPED',
        'topics': [
          for (final name in names) {'name': name, 'subject': ?subject, 'chapter': ?chapter},
        ],
      },
    );
    final data = response.data['data'] as Map<String, dynamic>;
    return (added: (data['added'] as num).toInt(), skipped: (data['skipped'] as num).toInt());
  }

  Future<void> deleteCustomTopic(String id) async {
    final api = _ref.read(apiClientProvider);
    await api.dio.delete('/student/study-plan/custom-topics/$id');
  }

  /// `toDate` must be a full ISO-8601 UTC datetime string (zod's
  /// `.datetime()` on `planItemRescheduleSchema` rejects a bare date like
  /// "2026-08-25" with a 422) — callers should pass something like
  /// `DateTime.utc(y, m, d).toIso8601String()`.
  Future<void> reschedule(String itemId, String toDate) async {
    final api = _ref.read(apiClientProvider);
    await api.dio.post(
      '/student/study-plan/items/$itemId/reschedule',
      data: {'toDate': toDate},
    );
  }

  Future<void> regenerate() async {
    final api = _ref.read(apiClientProvider);
    await api.dio.post('/student/study-plan/regenerate');
  }
}

final studyPlanRepositoryProvider = Provider((ref) => StudyPlanRepository(ref));
