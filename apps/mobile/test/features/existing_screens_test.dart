import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rajyarank_student/core/i18n/i18n.dart';
import 'package:rajyarank_student/core/navigation/home_shell.dart';
import 'package:rajyarank_student/features/account/presentation/account_screen.dart';
import 'package:rajyarank_student/features/all_features/presentation/all_features_screen.dart';
import 'package:rajyarank_student/features/auth/presentation/login_screen.dart';
import 'package:rajyarank_student/features/auth/presentation/signup_screen.dart';
import 'package:rajyarank_student/features/courses/presentation/course_catalogue_screen.dart';
import 'package:rajyarank_student/features/doubts/presentation/doubts_screen.dart';
import 'package:rajyarank_student/features/explore/presentation/explore_screen.dart';
import 'package:rajyarank_student/features/my_quizzes/presentation/my_quizzes_screen.dart';
import 'package:rajyarank_student/features/study_plan/presentation/study_plan_screen.dart';
import 'package:rajyarank_student/features/tutor/presentation/tutor_screen.dart';

import '../support/api_stand_in.dart';
import '../support/layout_check.dart';
import '../support/pictures.dart';

/// The screens that haven't been redone yet still have to hold together with
/// the new fonts. Each later task replaces a line here with the full
/// `expectGoodLayout`.
void main() {
  setUp(() => FlutterSecureStorage.setMockInitialValues({}));
  tearDown(() => currentLanguage = AppLanguage.en);

  final api = ApiStandIn({
    '/auth/me': {
      'pausedFeatures': <String>[],
      'studentMenu': {'tests': true, 'myBatch': true},
    },
    '/auth/me/profile': {
      'displayName': 'Ankit',
      'fullName': 'Ankit Kumar',
      'email': 'ankit@example.com',
    },
    '/student/dashboard': {
      'greetingName': 'Ankit',
      'targetExam': {'nameEn': 'SBI PO', 'nameHi': 'SBI PO'},
      'examCountdownDays': 38,
      'studyStreakDays': 3,
      'streakWeek': [false, false, true, false, true, true, true],
      'studyTimeMinutes': 95,
      'avgTestScorePercent': 64,
      'testsAttempted': 5,
      'onboarded': true,
    },
    '/student/readiness': <String, dynamic>{},
    '/student/mistake-dna': <String, dynamic>{},
    '/student/revision': <String, dynamic>{},
    '/student/study-plan/access-status': <String, dynamic>{},
    '/app-releases/android/latest': null,
  });

  for (final (name, screen) in <(String, Widget Function())>[
    ('home', () => const HomeShell()),
    ('explore', () => const ExploreScreen()),
    ('login', () => const LoginScreen()),
    ('signup', () => const SignupScreen()),
    ('all-features', () => const AllFeaturesScreen()),
    ('account', () => const AccountScreen()),
    ('courses', () => const CourseCatalogueScreen()),
    ('doubts', () => const DoubtsScreen()),
    ('my-tests', () => const MyQuizzesScreen()),
    ('study-plan', () => const StudyPlanScreen()),
    ('tutor', () => const TutorScreen()),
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
