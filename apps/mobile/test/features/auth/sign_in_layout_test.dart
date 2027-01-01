import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rajyarank_student/core/i18n/i18n.dart';
import 'package:rajyarank_student/core/widgets/app_buttons.dart';

import '../../support/api_stand_in.dart';
import '../../support/layout_check.dart';
import '../../support/pictures.dart';
import '../../support/student_app.dart';

ApiStandIn _api() => studentApi(studentMe())
  ..answers.addAll({
    '/self-learning/plans': [
      {'code': 'FREE', 'freeDays': 30},
    ],
    '/tutor-availability': {'live': true},
    '/auth/student/login': const ApiRefusal(401, 'Incorrect credentials.'),
    '/auth/student/signup/request': <String, Object?>{},
    '/auth/student/password/forgot': <String, Object?>{},
  });

Future<void> _send(WidgetTester tester, List<String> typed) async {
  for (final (i, text) in typed.indexed) {
    await tester.enterText(find.byType(TextField).at(i), text);
  }
  await tester.ensureVisible(find.byType(MainButton));
  await tester.tap(find.byType(MainButton));
  await settle(tester);
}

/// Every step of getting in, on two phones, two languages and two text sizes.
void main() {
  setUp(forgetStudent);
  tearDown(() => currentLanguage = AppLanguage.en);

  for (final (name, at, open) in [
    ('welcome', '/', null),
    ('sign-in', '/login', null),
    (
      'wrong-password',
      '/login',
      (WidgetTester t) => _send(t, ['ankit@example.com', 'wrong']),
    ),
    ('create-account', '/signup', null),
    (
      'create-account-code',
      '/signup',
      (WidgetTester t) => _send(t, ['ankit@example.com']),
    ),
    ('forgot-password', '/forgot-password', null),
    (
      'forgot-password-code',
      '/forgot-password',
      (WidgetTester t) => _send(t, ['ankit@example.com']),
    ),
  ]) {
    testWidgets('$name: good layout', (tester) async {
      final api = _api();
      await expectGoodLayout(
        tester,
        () => StudentApp(at: at),
        overrides: [api.asOverride],
        open: open,
      );
      await savePictures(
        tester,
        'ap03-$name',
        () => StudentApp(at: at),
        overrides: [api.asOverride],
        open: open,
      );
    });
  }
}
