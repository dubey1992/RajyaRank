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
      data: {'chatId': ?chatId, 'message': message},
    );
    return TutorChatResult.fromJson(response.data['data'] as Map<String, dynamic>);
  }
}

final tutorRepositoryProvider = Provider<TutorRepository>(
  (ref) => ApiTutorRepository(ref),
);
