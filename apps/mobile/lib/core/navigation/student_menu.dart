import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'student_me.dart';

/// What this student's menu shows. It decides what is shown, never what the
/// API allows.
class StudentMenu {
  const StudentMenu(this._me);
  final StudentMe? _me;

  /// For an institute's students only, so hidden until we know.
  bool get tests => (_me?.tests ?? false) && shows('tests');
  bool get myBatch => (_me?.myBatch ?? false) && shows('my-batch');

  /// Whether the student's age group sees [key], a StudentMenuItemKey from
  /// packages/contracts.
  bool shows(String key) => _me?.visibleKeys?.contains(key) ?? true;

  bool isOff(String feature) => _me?.isOff(feature) ?? false;
}

final studentMenuProvider = Provider<StudentMenu>(
  (ref) => StudentMenu(ref.watch(studentMeProvider.select((s) => s.me))),
);
