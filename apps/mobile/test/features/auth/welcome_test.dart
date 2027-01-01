import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rajyarank_student/core/auth/auth_repository.dart';
import 'package:rajyarank_student/core/i18n/i18n.dart';
import 'package:rajyarank_student/core/i18n/language_scope.dart';
import 'package:rajyarank_student/core/i18n/language_switch.dart';
import 'package:rajyarank_student/core/navigation/home_shell.dart';
import 'package:rajyarank_student/features/auth/presentation/login_screen.dart';
import 'package:rajyarank_student/features/auth/presentation/signup_screen.dart';
import 'package:rajyarank_student/features/auth/presentation/welcome_screen.dart';
import 'package:rajyarank_student/features/explore/presentation/explore_screen.dart';

import '../../support/api_stand_in.dart';
import '../../support/layout_check.dart';
import '../../support/student_app.dart';

ApiStandIn _api() => studentApi(studentMe())
  ..answers.addAll({
    '/self-learning/plans': [
      {'code': 'CLASS', 'freeDays': null},
      {'code': 'FREE', 'freeDays': 21},
    ],
    '/tutor-availability': {'live': true},
  });

Future<void> _tap(WidgetTester tester, String text) async {
  await tester.tap(find.text(text));
  await settle(tester);
}

void main() {
  setUp(forgetStudent);
  tearDown(() {
    currentLanguage = AppLanguage.en;
    pageToReopen = null;
  });

  testWidgets('is the first screen, with the free days from the API', (
    tester,
  ) async {
    await openStudentApp(tester, _api());
    expect(find.byType(WelcomeScreen), findsOneWidget);
    expect(find.text('21 free days, no card needed'), findsOneWidget);
    expect(find.text('Ask RajyaRank AI Tutor by typing'), findsOneWidget);
  });

  testWidgets('promises nothing the API did not say', (tester) async {
    final api = _api();
    api.answers['/self-learning/plans'] = ApiStandIn.fails;
    api.answers['/tutor-availability'] = {'live': false};
    await openStudentApp(tester, api);
    expect(find.text('A daily plan, in Hindi or English'), findsOneWidget);
    expect(find.textContaining('free days'), findsNothing);
    expect(find.textContaining('AI Tutor'), findsNothing);
  });

  testWidgets('each button opens its page, and Back returns', (tester) async {
    await openStudentApp(tester, _api());
    for (final (button, page) in [
      ('Create a free account', SignupScreen),
      ('Sign in', LoginScreen),
      ('See courses first', ExploreScreen),
    ]) {
      await _tap(tester, button);
      expect(find.byType(page), findsOneWidget, reason: button);
      await tester.binding.handlePopRoute();
      await settle(tester);
      expect(find.byType(WelcomeScreen), findsOneWidget, reason: button);
    }
  });

  testWidgets('a signed-in student never sees it', (tester) async {
    rememberStudent();
    for (final at in ['/', '/login', '/signup']) {
      await openStudentApp(tester, _api(), at: at);
      expect(find.byType(HomeShell), findsOneWidget, reason: at);
    }
  });

  testWidgets('a new language keeps the page, and stays after a restart', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(390, 1600);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final api = _api();
    await tester.pumpWidget(
      LanguageScope(
        builder: (_) =>
            appFrame(const StudentApp(), overrides: <Override>[api.asOverride]),
      ),
    );
    await settle(tester);
    await _tap(tester, 'See courses first');
    await _tap(tester, 'हिंदी');
    expect(find.byType(ExploreScreen), findsOneWidget);
    expect(find.text('लॉगिन'), findsWidgets);
    await tester.binding.handlePopRoute();
    await settle(tester);
    expect(find.byType(WelcomeScreen), findsOneWidget);

    currentLanguage = AppLanguage.en;
    await loadLanguage();
    expect(currentLanguage, AppLanguage.hi);
  });

  testWidgets('signing out opens the welcome', (tester) async {
    rememberStudent();
    final container = await openStudentApp(tester, _api());
    expect(find.byType(HomeShell), findsOneWidget);
    container.read(authControllerProvider.notifier).logout().ignore();
    await settle(tester);
    expect(find.byType(WelcomeScreen), findsOneWidget);
    expect(find.byType(LanguagePill), findsOneWidget);
  });
}
