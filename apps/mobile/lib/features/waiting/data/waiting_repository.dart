import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/api/api_client.dart';
import '../../../core/auth/auth_repository.dart';

/// What a student can send before their account is open.
class WaitingRepository {
  WaitingRepository(this._apiClient);

  final ApiClient _apiClient;

  /// Only for our team to call. It never becomes a way to sign in.
  Future<void> saveNumber(String phone) =>
      _apiClient.dio.put('/auth/me/approval-contact', data: {'phone': phone});

  /// Support tickets are closed to a waiting student, so this is its own request.
  Future<void> askForDeletion() =>
      _apiClient.dio.post('/student/account-deletion-request');
}

final waitingRepositoryProvider = Provider(
  (ref) => WaitingRepository(ref.watch(apiClientProvider)),
);

/// A number as the API keeps it: 10 digits for India, "+" and the country code
/// for any other. Null when it can't be a mobile number. normalisePhone() in
/// packages/contracts has the last word.
String? numberToCall(String typed) {
  var number = typed.replaceAll(RegExp(r'[\s\-().]'), '');
  if (number.startsWith('00')) number = '+${number.substring(2)}';
  if (number.startsWith('+') && !number.startsWith('+91')) {
    return RegExp(r'^\+[1-9]\d{7,14}$').hasMatch(number) ? number : null;
  }
  number = number.replaceFirst(RegExp(r'^(\+91|0|91(?=\d{10}$))0?'), '');
  return RegExp(r'^[6-9]\d{9}$').hasMatch(number) ? number : null;
}
