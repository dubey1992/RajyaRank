import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rajyarank_student/core/i18n/i18n.dart';
import 'package:rajyarank_student/core/widgets/app_buttons.dart';
import 'package:rajyarank_student/features/dashboard/presentation/dashboard_screen.dart';
import 'package:rajyarank_student/features/onboarding/presentation/onboarding_screen.dart';

import '../../support/api_stand_in.dart';
import '../../support/layout_check.dart';
import '../../support/pictures.dart';
import '../../support/student_app.dart';

Map<String, Object?> _named(String id, String en, String hi) => {
  'id': id,
  'nameEn': en,
  'nameHi': hi,
};

ApiStandIn _api() => studentApi(studentMe())
  ..answers.addAll({
    '/states': [
      _named('s1', 'Bihar', 'बिहार'),
      _named(
        's2',
        'Dadra and Nagar Haveli and Daman and Diu',
        'दादरा और नगर हवेली और दमन और दीव',
      ),
      _named('s3', 'Kerala', 'केरल'),
      _named('s4', 'Tamil Nadu', 'तमिलनाडु'),
    ],
    '/exams': [
      _named('e1', 'SBI PO', 'SBI PO'),
      _named('e2', 'SSC CGL', 'SSC CGL'),
      _named('e3', 'Railways', 'रेलवे'),
    ],
    '/student/onboarding': <String, Object?>{},
    '/student/onboarding/skip': <String, Object?>{},
    '/student/institution/join': <String, Object?>{},
  });

Future<void> _press(WidgetTester tester, String text) async {
  await tester.ensureVisible(find.text(text));
  await tester.tap(find.text(text));
  await settle(tester);
}

/// Answers the questions before [step], counted from 0.
Future<void> _goTo(WidgetTester tester, int step) async {
  await settle(tester);
  final answers = [isHindi ? 'बिहार' : 'Bihar', 'SBI PO', tr('Graduate'), null];
  for (final answer in answers.take(step)) {
    if (answer != null) await _press(tester, answer);
    await _press(tester, tr('Continue'));
  }
}

bool _canContinue(WidgetTester tester) =>
    tester.widget<MainButton>(find.byType(MainButton)).onPressed != null;

void main() {
  setUp(rememberStudent);
  tearDown(() => currentLanguage = AppLanguage.en);

  testWidgets('the five answers are sent, and Home opens', (tester) async {
    final api = _api();
    await openStudentApp(tester, api, at: '/onboarding');
    expect(_canContinue(tester), isFalse);
    await _goTo(tester, 4);
    await _press(tester, 'Finish');
    expect(api.sent['/student/onboarding'], {
      'stateId': 's1',
      'targetExamId': 'e1',
      'qualification': 'GRADUATE',
      'dailyStudyMinutes': 60,
    });
    expect(api.asked, isNot(contains('/student/institution/join')));
    expect(find.byType(DashboardScreen), findsOneWidget);
  });

  testWidgets('Skip sends no answers and opens Home', (tester) async {
    final api = _api();
    await openStudentApp(tester, api, at: '/onboarding');
    await _press(tester, 'Skip for now');
    expect(api.asked, contains('/student/onboarding/skip'));
    expect(api.asked, isNot(contains('/student/onboarding')));
    expect(find.byType(DashboardScreen), findsOneWidget);
  });

  testWidgets('a failed Skip or Finish says why and can be pressed again', (
    tester,
  ) async {
    final api = _api()
      ..answers['/student/onboarding/skip'] = const ApiRefusal(503, 'Busy.')
      ..answers['/student/onboarding'] = const ApiRefusal(503, 'Not saved.');
    await openStudentApp(tester, api, at: '/onboarding');
    await _press(tester, 'Skip for now');
    expect(find.text('Busy.'), findsOneWidget);

    await _goTo(tester, 4);
    expect(find.text('Busy.'), findsNothing);
    await _press(tester, 'Finish');
    expect(find.text('Not saved.'), findsOneWidget);

    api.answers['/student/onboarding'] = <String, Object?>{};
    await _press(tester, 'Finish');
    expect(find.byType(DashboardScreen), findsOneWidget);
  });

  testWidgets('a wrong institute code is explained, and Home still opens', (
    tester,
  ) async {
    final api = _api()
      ..answers['/student/institution/join'] = const ApiRefusal(
        404,
        'This code is not valid.',
      );
    await openStudentApp(tester, api, at: '/onboarding');
    await _goTo(tester, 4);
    await tester.enterText(find.byType(TextField), ' ABC123 ');
    await _press(tester, 'Finish');
    expect(api.sent['/student/institution/join'], {'accessCode': 'ABC123'});
    expect(find.text('This code is not valid.'), findsOneWidget);
    await _press(tester, 'Continue');
    expect(find.byType(DashboardScreen), findsOneWidget);
  });

  testWidgets('states that fail to load can be tried again', (tester) async {
    final api = _api();
    final states = api.answers['/states'];
    api.answers['/states'] = ApiStandIn.fails;
    await openStudentApp(tester, api, at: '/onboarding');
    api.answers['/states'] = states;
    await _press(tester, 'Try again');
    expect(find.text('Bihar'), findsOneWidget);
  });

  testWidgets('with nothing to choose, Skip is offered', (tester) async {
    await openStudentApp(
      tester,
      _api()..answers['/states'] = <Object>[],
      at: '/onboarding',
    );
    expect(
      find.text('Nothing to choose from yet. You can skip this for now.'),
      findsOneWidget,
    );
  });

  testWidgets('both Backs go one question back and keep the answers', (
    tester,
  ) async {
    await openStudentApp(tester, _api(), at: '/onboarding');
    await _goTo(tester, 2);
    await _press(tester, 'Back');
    expect(find.text('Which exam are you targeting?'), findsOneWidget);
    expect(_canContinue(tester), isTrue);
    await tester.binding.handlePopRoute();
    await settle(tester);
    expect(find.text('Where are you preparing from?'), findsOneWidget);
    expect(_canContinue(tester), isTrue);
    expect(find.byType(OnboardingScreen), findsOneWidget);
  });

  testWidgets('the study time can be changed', (tester) async {
    final api = _api();
    await openStudentApp(tester, api, at: '/onboarding');
    await _goTo(tester, 3);
    expect(find.text('1h / day'), findsOneWidget);
    await tester.drag(find.byType(Slider), const Offset(-400, 0));
    await settle(tester);
    expect(find.text('15m / day'), findsOneWidget);
    await _press(tester, 'Continue');
    await _press(tester, 'Finish');
    expect((api.sent['/student/onboarding']! as Map)['dailyStudyMinutes'], 15);
  });

  final wrongCode = _api()
    ..answers['/student/institution/join'] = const ApiRefusal(
      404,
      'This code is not valid.',
    );
  for (final (name, api, open) in [
    for (final (step, name) in [
      'state',
      'exam',
      'qualification',
      'time',
      'institute',
    ].indexed)
      (
        name,
        _api(),
        (WidgetTester t) async {
          await _goTo(t, step);
          if (step == 1) await _press(t, 'SBI PO');
        },
      ),
    (
      'states-failed',
      _api()..answers['/states'] = ApiStandIn.fails,
      (WidgetTester t) => settle(t),
    ),
    (
      'wrong-code',
      wrongCode,
      (WidgetTester t) async {
        await _goTo(t, 4);
        await t.enterText(find.byType(TextField), 'ABC123');
        await _press(t, tr('Finish'));
      },
    ),
  ]) {
    testWidgets('$name: good layout', (tester) async {
      await expectGoodLayout(
        tester,
        () => const StudentApp(at: '/onboarding'),
        overrides: [api.asOverride],
        open: open,
      );
      await savePictures(
        tester,
        'ap03-onboarding-$name',
        () => const StudentApp(at: '/onboarding'),
        overrides: [api.asOverride],
        open: open,
      );
    });
  }
}
