import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/auth/auth_repository.dart';

/// What the welcome may promise. An answer that didn't come leaves its line
/// out; it never becomes a guess.
class WelcomeFacts {
  const WelcomeFacts({this.freeDays, this.tutorLive = false});

  final int? freeDays;
  final bool tutorLive;
}

final welcomeFactsProvider = FutureProvider<WelcomeFacts>((ref) async {
  final dio = ref.watch(apiClientProvider).dio;
  Future<Object?> ask(String path) async {
    try {
      return (await dio.get(path)).data['data'];
    } catch (_) {
      return null;
    }
  }

  final [plans, tutor] = await Future.wait([
    ask('/self-learning/plans'),
    ask('/tutor-availability'),
  ]);
  int? freeDays;
  for (final plan in plans is List ? plans : const []) {
    if (plan is Map && plan['code'] == 'FREE') {
      freeDays = (plan['freeDays'] as num?)?.toInt();
    }
  }
  return WelcomeFacts(
    freeDays: freeDays,
    tutorLive: tutor is Map && tutor['live'] == true,
  );
});
