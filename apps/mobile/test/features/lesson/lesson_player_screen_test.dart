import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rajyarank_student/core/i18n/i18n.dart';
import 'package:rajyarank_student/core/theme/app_theme.dart';
import 'package:rajyarank_student/features/lesson/presentation/lesson_player_screen.dart';

import '../../support/api_stand_in.dart';
import '../../support/layout_check.dart';

void main() {
  setUp(() {
    FlutterSecureStorage.setMockInitialValues({});
    currentLanguage = AppLanguage.en;
  });

  testWidgets('the button that opens a lesson can be seen on the dark panel', (
    tester,
  ) async {
    final api = ApiStandIn({
      '/student/lessons/l1': {
        'lessonId': 'l1',
        'lessonType': 'VIDEO',
        'title': {'en': 'Percentages', 'hi': 'प्रतिशत'},
        'accessible': true,
      },
    });
    await tester.pumpWidget(
      appFrame(
        const LessonPlayerScreen(lessonId: 'l1'),
        overrides: [api.asOverride],
      ),
    );
    for (var i = 0; i < 6; i++) {
      await tester.pump(const Duration(milliseconds: 100));
    }

    final button = find.widgetWithText(ElevatedButton, 'Load lesson');
    final fill = tester
        .widget<Material>(
          find.descendant(of: button, matching: find.byType(Material)).first,
        )
        .color!;
    final contrast =
        (fill.computeLuminance() + 0.05) /
        (AppColors.ink.computeLuminance() + 0.05);
    expect(contrast, greaterThan(3));
  });
}
