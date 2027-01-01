import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rajyarank_student/core/auth/auth_repository.dart';
import 'package:rajyarank_student/core/i18n/i18n.dart';
import 'package:rajyarank_student/core/i18n/language_scope.dart';
import 'package:rajyarank_student/core/i18n/language_switch.dart';
import 'package:rajyarank_student/core/navigation/home_shell.dart';
import 'package:rajyarank_student/core/widgets/app_buttons.dart';
import 'package:rajyarank_student/core/widgets/app_field.dart';
import 'package:rajyarank_student/features/auth/presentation/forgot_password_screen.dart';
import 'package:rajyarank_student/features/auth/presentation/sign_in_screen.dart';
import 'package:rajyarank_student/features/auth/presentation/welcome_screen.dart';
import 'package:rajyarank_student/features/explore/presentation/explore_screen.dart';

import '../../support/api_stand_in.dart';
import '../../support/layout_check.dart';
import '../../support/student_app.dart';

const _tokens = {'accessToken': 'access', 'refreshToken': 'refresh'};
const _goodPassword = 'Study@12345';

ApiStandIn _api() => studentApi(studentMe())
  ..answers.addAll({
    '/self-learning/plans': [
      {'code': 'CLASS', 'freeDays': null},
      {'code': 'FREE', 'freeDays': 21},
    ],
    '/tutor-availability': {'live': true},
  });

Finder _field(String label) => find.descendant(
  of: find.ancestor(of: find.text(label), matching: find.byType(AppField)),
  matching: find.byType(TextField),
);

Future<void> _pressMain(WidgetTester tester) async {
  await tester.tap(find.byType(MainButton));
  await settle(tester);
}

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

  group('welcome', () {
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
        ('Create a free account', SignInScreen),
        ('Sign in', SignInScreen),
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
  });

  group('sign in', () {
    testWidgets('/login and /signup open their own tab', (tester) async {
      await openStudentApp(tester, _api(), at: '/login');
      expect(find.text('Welcome back'), findsOneWidget);
      await openStudentApp(tester, _api(), at: '/signup');
      expect(find.text('Create your account'), findsOneWidget);
    });

    testWidgets('opens Home', (tester) async {
      final api = _api()..answers['/auth/student/login'] = _tokens;
      await openStudentApp(tester, api, at: '/login');
      await tester.enterText(_field('Email'), ' ankit@example.com ');
      await tester.enterText(_field('Password'), 'secret');
      await _pressMain(tester);
      expect(api.sent['/auth/student/login'], {
        'email': 'ankit@example.com',
        'password': 'secret',
        'remember': true,
      });
      expect(find.byType(HomeShell), findsOneWidget);
    });

    testWidgets('a wrong password says so, in both languages', (tester) async {
      for (final (language, message) in [
        (AppLanguage.en, 'Incorrect credentials.'),
        (AppLanguage.hi, 'ईमेल या पासवर्ड गलत है।'),
      ]) {
        currentLanguage = language;
        final api = _api()
          ..answers['/auth/student/login'] = const ApiRefusal(
            401,
            'Incorrect credentials.',
          );
        await openStudentApp(tester, api, at: '/login');
        await tester.enterText(_field(tr('Email')), 'ankit@example.com');
        await tester.enterText(_field(tr('Password')), 'wrong');
        await _pressMain(tester);
        expect(find.text(message), findsOneWidget);
        // The button works again, and the other tab doesn't show the message.
        expect(
          tester.widget<MainButton>(find.byType(MainButton)).busy,
          isFalse,
        );
        await _tap(tester, tr('Create account'));
        expect(find.text(message), findsNothing);
      }
    });

    testWidgets('an empty form asks for both and sends nothing', (
      tester,
    ) async {
      final api = _api();
      await openStudentApp(tester, api, at: '/login');
      await _pressMain(tester);
      expect(find.text('Please enter a valid email address.'), findsOneWidget);
      expect(find.text('Enter your password'), findsOneWidget);
      expect(api.asked, isNot(contains('/auth/student/login')));
    });

    testWidgets('the password can be shown', (tester) async {
      await openStudentApp(tester, _api(), at: '/login');
      bool hidden() => tester.widget<TextField>(_field('Password')).obscureText;
      expect(hidden(), isTrue);
      await tester.tap(find.byTooltip('Show password'));
      await settle(tester);
      expect(hidden(), isFalse);
    });

    testWidgets('a screen reader hears the name of each field', (tester) async {
      final semantics = tester.ensureSemantics();
      await openStudentApp(tester, _api(), at: '/login');
      for (final name in ['Email', 'Password']) {
        final node = tester.getSemantics(_field(name));
        expect(node, isSemantics(isTextField: true));
        expect(node.label, contains(name));
      }
      semantics.dispose();
    });
  });

  group('create account', () {
    Future<ApiStandIn> askForCode(WidgetTester tester) async {
      final api = _api()
        ..answers['/auth/student/signup/request'] = <String, Object?>{};
      await openStudentApp(tester, api, at: '/signup');
      await tester.enterText(_field('Email'), 'new@example.com');
      await _pressMain(tester);
      expect(api.sent['/auth/student/signup/request'], {
        'email': 'new@example.com',
      });
      expect(find.text('Code sent to new@example.com'), findsOneWidget);
      return api;
    }

    testWidgets('a wrong code, then the right one', (tester) async {
      final api = await askForCode(tester);
      api.answers['/auth/student/signup/verify'] = const ApiRefusal(
        400,
        'Invalid verification code.',
      );
      await tester.enterText(_field('Verification code'), '111111');
      await tester.enterText(_field('Create a password'), _goodPassword);
      await _pressMain(tester);
      expect(find.text('Invalid verification code.'), findsOneWidget);

      api.answers['/auth/student/signup/verify'] = _tokens;
      await tester.enterText(_field('Verification code'), '222222');
      await _pressMain(tester);
      expect(api.sent['/auth/student/signup/verify'], {
        'email': 'new@example.com',
        'code': '222222',
        'password': _goodPassword,
      });
      expect(find.byType(HomeShell), findsOneWidget);
    });

    testWidgets('a short code and a weak password are not sent', (
      tester,
    ) async {
      final api = await askForCode(tester);
      await tester.enterText(_field('Verification code'), '123');
      await tester.enterText(_field('Create a password'), 'weak');
      await _pressMain(tester);
      expect(
        find.text('Enter the 6-digit code from your email.'),
        findsOneWidget,
      );
      expect(
        find.text('Password does not meet all requirements.'),
        findsOneWidget,
      );
      expect(api.asked, isNot(contains('/auth/student/signup/verify')));
    });

    testWidgets('the keyboard offers the code, and pasted text leaves digits', (
      tester,
    ) async {
      await askForCode(tester);
      final code = tester.widget<TextField>(_field('Verification code'));
      expect(code.autofillHints, [AutofillHints.oneTimeCode]);
      await tester.enterText(
        _field('Verification code'),
        'Your code is 123 456.',
      );
      expect(code.controller!.text, '123456');
    });

    testWidgets('the email can be changed', (tester) async {
      await askForCode(tester);
      await _tap(tester, 'Change');
      expect(_field('Email'), findsOneWidget);
      expect(_field('Verification code'), findsNothing);
    });

    testWidgets('changing tab keeps what was typed', (tester) async {
      await askForCode(tester);
      await tester.enterText(_field('Verification code'), '123456');
      await _tap(tester, 'Sign in');
      expect(
        tester.widget<TextField>(_field('Email')).controller!.text,
        'new@example.com',
      );
      await _tap(tester, 'Create account');
      expect(find.text('123456'), findsOneWidget);
    });
  });

  testWidgets('forgot password: email, a wrong code, the right one, sign in', (
    tester,
  ) async {
    final api = _api()
      ..answers['/auth/student/password/forgot'] = <String, Object?>{}
      ..answers['/auth/student/password/reset'] = const ApiRefusal(
        400,
        'Verification code expired.',
      );
    await openStudentApp(tester, api, at: '/login');
    await _tap(tester, 'Forgot password?');
    expect(find.byType(ForgotPasswordScreen), findsOneWidget);

    await _pressMain(tester);
    expect(find.text('Please enter a valid email address.'), findsOneWidget);
    await tester.enterText(_field('Email'), 'ankit@example.com');
    await _pressMain(tester);
    await tester.enterText(_field('Verification code'), '111111');
    await tester.enterText(_field('New password'), _goodPassword);
    await _pressMain(tester);
    expect(find.text('Verification code expired.'), findsOneWidget);

    api.answers['/auth/student/password/reset'] = <String, Object?>{};
    await _pressMain(tester);
    expect(api.sent['/auth/student/password/reset'], {
      'email': 'ankit@example.com',
      'code': '111111',
      'password': _goodPassword,
    });
    expect(find.text('Password reset'), findsOneWidget);
    await _pressMain(tester);
    expect(find.text('Welcome back'), findsOneWidget);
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
    await _tap(tester, 'Create a free account');
    await tester.tap(find.text('हिं'));
    await settle(tester);
    expect(find.text('अपना खाता बनाएँ'), findsOneWidget);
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
