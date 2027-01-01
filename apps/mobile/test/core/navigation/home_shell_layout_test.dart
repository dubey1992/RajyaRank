import 'dart:async';

import 'package:flutter_test/flutter_test.dart';
import 'package:rajyarank_student/core/i18n/i18n.dart';

import '../../support/api_stand_in.dart';
import '../../support/layout_check.dart';
import '../../support/pictures.dart';
import '../../support/student_app.dart';

const _unread = {
  'id': 'n1',
  'category': 'PLAN',
  'titleEn': 'Your plan is ready',
  'titleHi': 'आपका प्लान तैयार है',
  'read': false,
};

/// Every page with the bottom bar, and the menu.
void main() {
  setUp(rememberStudent);

  for (final (name, at, menu) in [
    ('home', '/dashboard', false),
    ('menu', '/dashboard', true),
    ('learn', '/my-subjects', false),
    ('study-plan', '/study-plan', false),
    ('courses', '/my-courses', false),
    ('practice', '/my-quizzes', false),
    ('revision', '/revision', false),
    ('past-papers', '/pyq', false),
    ('tests', '/tests', false),
    ('tutor', '/tutor', false),
    ('me', '/account', false),
  ]) {
    Future<void> open(WidgetTester tester) async {
      if (menu) await tester.tap(find.byTooltip(tr('Menu')));
    }

    testWidgets('$name: good layout', (tester) async {
      final api = studentApi(studentMe(institute: true));
      api.answers['/student/notifications'] = [_unread];
      // AP-04 redoes what is on Home, so only its frame is checked here.
      final home = api.answers['/student/dashboard'];
      api.answers['/student/dashboard'] = Completer<Object?>().future;
      await expectGoodLayout(
        tester,
        () => StudentApp(at: at),
        overrides: [api.asOverride],
        open: open,
      );
      api.answers['/student/dashboard'] = home;
      await savePictures(
        tester,
        'ap02-$name',
        () => StudentApp(at: at),
        overrides: [api.asOverride],
        open: open,
      );
    });
  }

  testWidgets('the problem line: good layout', (tester) async {
    await expectGoodLayout(
      tester,
      () => const StudentApp(at: '/my-quizzes'),
      overrides: [studentApi(ApiStandIn.fails).asOverride],
    );
  });
}
