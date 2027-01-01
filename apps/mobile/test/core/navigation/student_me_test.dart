import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rajyarank_student/core/auth/auth_repository.dart';
import 'package:rajyarank_student/core/navigation/menu_problem.dart';
import 'package:rajyarank_student/core/navigation/student_me.dart';
import 'package:rajyarank_student/core/navigation/student_menu.dart';

import '../../support/api_stand_in.dart';
import '../../support/layout_check.dart';
import '../../support/student_app.dart';

StudentMenu _menu(Map<String, dynamic> me) => StudentMenu(StudentMe.fromJson(me));

Future<ProviderContainer> _open(WidgetTester tester, ApiStandIn api) async {
  await tester.pumpWidget(
    appFrame(const MenuProblem(), overrides: [api.asOverride]),
  );
  await settle(tester);
  return ProviderScope.containerOf(tester.element(find.byType(MenuProblem)));
}

int _asked(ApiStandIn api) =>
    api.asked.where((path) => path == '/auth/me').length;

void main() {
  setUp(rememberStudent);

  test('the plan and the parent’s yes are read', () {
    final me = StudentMe.fromJson({
      'displayName': 'Ankit',
      'orgName': 'Bright Academy',
      'parentConsentNeeded': true,
      'ageUnknown': true,
      'planAccess': {
        'state': 'FREE',
        'paused': false,
        'endsAt': null,
        'renews': false,
        'freeUntil': '2027-01-20T00:00:00.000Z',
      },
    });
    expect((me.name, me.instituteName), ('Ankit', 'Bright Academy'));
    expect((me.parentConsentNeeded, me.ageUnknown), (true, true));
    expect(me.planAccess?.state, 'FREE');
    expect(me.planAccess?.freeUntil, DateTime.utc(2027, 1, 20));
    expect(StudentMe.fromJson({}).planAccess, isNull);
  });

  test('an API too old to send the menu: the institute decides', () {
    expect(_menu({'orgId': 'org-1'}).tests, isTrue);
    expect(_menu({'orgId': null}).tests, isFalse);
  });

  test('before the first answer Tests and My batch are hidden', () {
    const unknown = StudentMenu(null);
    expect((unknown.tests, unknown.myBatch), (false, false));
    expect(unknown.shows('study-plan'), isTrue);
  });

  test('a switch is off when paused, or when the server doesn’t know it', () {
    expect(_menu({}).isOff('student_tutor'), isFalse);
    expect(
      _menu({
        'pausedFeatures': ['student_tutor'],
      }).isOff('student_tutor'),
      isTrue,
    );
    final older = _menu({
      'knownFeatures': ['my_subjects'],
    });
    expect(older.isOff('student_tutor'), isTrue);
    expect(older.isOff('my_subjects'), isFalse);
  });

  testWidgets('asked once, and again after five minutes away', (tester) async {
    final api = studentApi(studentMe());
    final app = await _open(tester, api);
    expect(_asked(api), 1);

    Future<void> leaveAndComeBack() async {
      for (final state in [
        AppLifecycleState.inactive,
        AppLifecycleState.hidden,
        AppLifecycleState.paused,
        AppLifecycleState.hidden,
        AppLifecycleState.inactive,
        AppLifecycleState.resumed,
      ]) {
        tester.binding.handleAppLifecycleStateChanged(state);
      }
      await settle(tester);
    }

    final start = DateTime.now();
    final profile = app.read(studentMeProvider.notifier);
    profile.clock = () => start.add(const Duration(minutes: 4));
    await leaveAndComeBack();
    expect(_asked(api), 1);
    profile.clock = () => start.add(const Duration(minutes: 6));
    await leaveAndComeBack();
    expect(_asked(api), 2);
  });

  testWidgets('no answer shows Try again; a later failure keeps the answer', (
    tester,
  ) async {
    final api = studentApi(ApiStandIn.fails);
    final app = await _open(tester, api);
    expect(app.read(studentMenuProvider).tests, isFalse);

    api.answers['/auth/me'] = studentMe(institute: true);
    await tester.tap(find.text('Try again'));
    await settle(tester);
    expect(find.text('Try again'), findsNothing);
    expect(app.read(studentMenuProvider).tests, isTrue);

    api.answers['/auth/me'] = ApiStandIn.fails;
    unawaited(app.read(studentMeProvider.notifier).refresh());
    await settle(tester);
    expect(find.text('Try again'), findsNothing);
    expect(app.read(studentMenuProvider).tests, isTrue);
  });

  testWidgets('the second student on a phone never gets the first one’s', (
    tester,
  ) async {
    final api = studentApi(studentMe(institute: true));
    final app = await _open(tester, api);
    expect(app.read(studentMenuProvider).tests, isTrue);

    // The first student's last answer is still on its way when they sign out.
    final late = Completer<Object?>();
    api.answers['/auth/me'] = late.future;
    unawaited(app.read(studentMeProvider.notifier).refresh());
    await tester.pump();
    final auth = app.read(authControllerProvider.notifier);
    unawaited(auth.logout());
    await settle(tester);
    expect(app.read(studentMeProvider).me, isNull);

    api.answers['/auth/student/otp/verify'] = {
      'accessToken': 'second',
      'refreshToken': 'second',
    };
    final second = Completer<Object?>();
    api.answers['/auth/me'] = second.future;
    unawaited(auth.verifyOtp(phone: '9000000000', code: '000000'));
    await settle(tester);
    late.complete(studentMe(institute: true));
    await settle(tester);
    expect(app.read(studentMeProvider).me, isNull);

    second.complete(studentMe());
    await settle(tester);
    expect(app.read(studentMeProvider).me, isNotNull);
    expect(app.read(studentMenuProvider).tests, isFalse);
  });

  testWidgets('the Try again line: good layout', (tester) async {
    await expectGoodLayout(
      tester,
      () => const Scaffold(body: SafeArea(child: MenuProblem())),
      overrides: [studentApi(ApiStandIn.fails).asOverride],
    );
  });
}
