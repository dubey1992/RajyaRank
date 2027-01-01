import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rajyarank_student/core/i18n/i18n.dart';
import 'package:rajyarank_student/features/all_features/presentation/all_features_screen.dart';
import 'package:rajyarank_student/features/auth/presentation/login_screen.dart';
import 'package:rajyarank_student/features/auth/presentation/signup_screen.dart';
import 'package:rajyarank_student/features/courses/presentation/course_catalogue_screen.dart';
import 'package:rajyarank_student/features/doubts/presentation/doubts_screen.dart';
import 'package:rajyarank_student/features/explore/presentation/explore_screen.dart';

import '../support/layout_check.dart';
import '../support/pictures.dart';
import '../support/student_app.dart';

/// The screens that haven't been redone yet still have to hold together with
/// the new fonts. Those in a tab are in home_shell_layout_test.dart. Each later task replaces a line here with the full
/// `expectGoodLayout`.
void main() {
  setUp(rememberStudent);
  tearDown(() => currentLanguage = AppLanguage.en);

  final api = studentApi(studentMe(institute: true));

  for (final (name, screen) in <(String, Widget Function())>[
    ('home', () => const StudentApp()),
    ('explore', () => const ExploreScreen()),
    ('login', () => const LoginScreen()),
    ('signup', () => const SignupScreen()),
    ('all-features', () => const AllFeaturesScreen()),
    ('courses', () => const CourseCatalogueScreen()),
    ('doubts', () => const DoubtsScreen()),
  ]) {
    testWidgets('$name still fits', (tester) async {
      addTearDown(tester.view.reset);
      tester.view.devicePixelRatio = 1;
      for (final language in AppLanguage.values) {
        for (final width in [360.0, 390.0]) {
          currentLanguage = language;
          tester.view.physicalSize = Size(width, 844);
          await tester.pumpWidget(const SizedBox());
          await tester.pumpWidget(
            appFrame(screen(), overrides: [api.asOverride]),
          );
          for (var i = 0; i < 6; i++) {
            await tester.pump(const Duration(milliseconds: 200));
          }
          expect(
            tester.takeException(),
            isNull,
            reason: '${language.name}, $width wide',
          );
          expect(cutOffText(tester), isEmpty);
        }
      }
      await savePictures(
        tester,
        'screen-$name',
        screen,
        overrides: [api.asOverride],
      );
    });
  }
}
