import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/auth/auth_repository.dart';
import 'batch_models.dart';

/// GET student/batches/mine (apps/api/src/batches) — every batch the student
/// is an ACTIVE member of. A student can be in 0, 1, or several batches.
final myBatchesProvider = FutureProvider.autoDispose<List<BatchView>>((ref) async {
  final api = ref.watch(apiClientProvider);
  final response = await api.dio.get('/student/batches/mine');
  return (response.data['data'] as List)
      .cast<Map<String, dynamic>>()
      .map(BatchView.fromJson)
      .toList();
});

/// GET student/batches/:id/attendance — this student's own status per
/// session over a trailing ~98-day window, plus their overall percentPresent.
/// Keyed by batchId so switching the selected batch re-fetches independently.
final batchAttendanceProvider = FutureProvider.autoDispose
    .family<StudentBatchAttendanceView, String>((ref, batchId) async {
      final api = ref.watch(apiClientProvider);
      final response = await api.dio.get('/student/batches/$batchId/attendance');
      return StudentBatchAttendanceView.fromJson(
        response.data['data'] as Map<String, dynamic>,
      );
    });

/// POST student/batches/join — joins (or waitlists, server-decided by
/// batch capacity) by the 6-character code a teacher/institute shares.
Future<BatchMembershipView> joinBatchByCode(WidgetRef ref, String joinCode) async {
  final api = ref.read(apiClientProvider);
  final response = await api.dio.post(
    '/student/batches/join',
    data: {'joinCode': joinCode},
  );
  return BatchMembershipView.fromJson(response.data['data'] as Map<String, dynamic>);
}
