import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';

import '../../support/layout_check.dart';
import '../../support/pictures.dart';
import '../../support/student_app.dart';

void main() {
  setUp(forgetStudent);

  testWidgets('welcome: good layout', (tester) async {
    final api = studentApi(studentMe())
      ..answers.addAll({
        '/self-learning/plans': [
          {'code': 'FREE', 'freeDays': 30},
        ],
        '/tutor-availability': {'live': true},
      });
    Widget screen() => const StudentApp();
    await expectGoodLayout(tester, screen, overrides: [api.asOverride]);
    await savePictures(
      tester,
      'ap03-welcome',
      screen,
      overrides: [api.asOverride],
    );
  });
}
