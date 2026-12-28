import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/auth/auth_repository.dart';
import 'tutor_models.dart';

/// Abstracted (rather than a bare top-level function, as most other
/// `*_repository.dart` files in this app do) so widget tests can override
/// [tutorRepositoryProvider] with a fake and drive every reply the AT-08
/// spec calls for — a normal answer, the daily-cap message, the
/// off-during-a-test message, and the "not available yet" message — without
/// a real Dio call or a mocking package.
abstract class TutorRepository {
  Future<TutorStatus> getStatus();
  Future<TutorChatResult> sendMessage({String? chatId, required String message});
  Future<SyllabusDraftView> getSyllabusDraft(String id);
  Future<SavedTopicsResult> saveSyllabusDraft(String id, List<SyllabusTopicView> topics);
  Future<BuiltPlanPreview> previewPlan({required String until, required int minutesPerDay});
  Future<void> usePlan({required String until, required int minutesPerDay});
}

class ApiTutorRepository implements TutorRepository {
  ApiTutorRepository(this._ref);
  final Ref _ref;

  @override
  Future<TutorStatus> getStatus() async {
    final api = _ref.read(apiClientProvider);
    final response = await api.dio.get('/agent/tutor-status');
    return TutorStatus.fromJson(response.data['data'] as Map<String, dynamic>);
  }

  @override
  Future<TutorChatResult> sendMessage({String? chatId, required String message}) async {
    final api = _ref.read(apiClientProvider);
    final response = await api.dio.post(
      '/agent/chat',
      // `cards: true` is always sent — the server only returns `cards` data
      // when `tutor_syllabus` is actually on, so no client-side flag check
      // is needed (mobile has no feature-flag-fetching of its own).
      data: {'chatId': ?chatId, 'message': message, 'cards': true},
    );
    return TutorChatResult.fromJson(response.data['data'] as Map<String, dynamic>);
  }

  @override
  Future<SyllabusDraftView> getSyllabusDraft(String id) async {
    final api = _ref.read(apiClientProvider);
    final response = await api.dio.get('/student/syllabus-drafts/$id');
    return SyllabusDraftView.fromJson(response.data['data'] as Map<String, dynamic>);
  }

  @override
  Future<SavedTopicsResult> saveSyllabusDraft(String id, List<SyllabusTopicView> topics) async {
    final api = _ref.read(apiClientProvider);
    final response = await api.dio.post(
      '/student/syllabus-drafts/$id/save',
      data: {
        'topics': [
          for (final t in topics) {'subject': t.subject, 'chapter': t.chapter, 'name': t.name, 'minutes': t.minutes},
        ],
      },
    );
    return SavedTopicsResult.fromJson(response.data['data'] as Map<String, dynamic>);
  }

  @override
  Future<BuiltPlanPreview> previewPlan({required String until, required int minutesPerDay}) async {
    final api = _ref.read(apiClientProvider);
    final response = await api.dio.post(
      '/student/study-plan/built/preview',
      data: {'until': until, 'minutesPerDay': minutesPerDay},
    );
    return BuiltPlanPreview.fromJson(response.data['data'] as Map<String, dynamic>);
  }

  @override
  Future<void> usePlan({required String until, required int minutesPerDay}) async {
    final api = _ref.read(apiClientProvider);
    await api.dio.post('/student/study-plan/built', data: {'until': until, 'minutesPerDay': minutesPerDay});
  }
}

final tutorRepositoryProvider = Provider<TutorRepository>(
  (ref) => ApiTutorRepository(ref),
);
