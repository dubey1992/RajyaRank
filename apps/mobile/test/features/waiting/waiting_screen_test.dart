import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:rajyarank_student/core/auth/auth_repository.dart';
import 'package:rajyarank_student/core/i18n/i18n.dart';
import 'package:rajyarank_student/core/i18n/language_scope.dart';
import 'package:rajyarank_student/core/i18n/language_switch.dart';
import 'package:rajyarank_student/core/navigation/home_shell.dart';
import 'package:rajyarank_student/core/notifications/fcm_service.dart';
import 'package:rajyarank_student/core/router/app_router.dart';
import 'package:rajyarank_student/features/auth/presentation/welcome_screen.dart';
import 'package:rajyarank_student/features/notifications/presentation/notifications_screen.dart';
import 'package:rajyarank_student/features/search/presentation/search_screen.dart';
import 'package:rajyarank_student/features/waiting/data/waiting_repository.dart';
import 'package:rajyarank_student/features/waiting/presentation/waiting_screen.dart';

import '../../support/api_stand_in.dart';
import '../../support/layout_check.dart';
import '../../support/pictures.dart';
import '../../support/student_app.dart';

const _contact = '/auth/me/approval-contact';
const _deletion = '/student/account-deletion-request';
Map<String, Object?> _waiting({String? number}) => studentMe(
  approval: {
    'status': 'WAITING',
    'requestedAt': '2027-01-02T05:00:00.000Z',
    'contactPhone': number,
  },
);

Map<String, Object?> _rejected() => studentMe(
  approval: {
    'status': 'REJECTED',
    'requestedAt': '2027-01-02T05:00:00.000Z',
    'contactPhone': null,
  },
);

int _asked(ApiStandIn api) =>
    api.asked.where((path) => path == '/auth/me').length;

Future<void> _tap(WidgetTester tester, Finder what) async {
  await tester.ensureVisible(what);
  await tester.tap(what);
  await settle(tester);
}

/// Every link the app gives to the phone, which answers with [opens].
List<String> _links(WidgetTester tester, {bool opens = true}) {
  const channel = MethodChannel('plugins.flutter.io/url_launcher');
  final links = <String>[];
  final phone = tester.binding.defaultBinaryMessenger;
  phone.setMockMethodCallHandler(channel, (call) async {
    if (call.method == 'launch') links.add((call.arguments as Map)['url']);
    return opens;
  });
  addTearDown(() => phone.setMockMethodCallHandler(channel, null));
  return links;
}

void _leaveAndComeBack(WidgetTester tester) {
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
}

void main() {
  setUp(() {
    rememberStudent();
    currentLanguage = AppLanguage.en;
    pageToReopen = null;
  });
  tearDown(() => currentLanguage = AppLanguage.en);

  group('who sees it', () {
    testWidgets('a waiting student, in place of the tabs', (tester) async {
      await openStudentApp(tester, studentApi(_waiting()));
      expect(find.byType(WaitingScreen), findsOneWidget);
      expect(find.byType(HomeShell), findsNothing);
      expect(find.text('Hello, Ankit'), findsOneWidget);
      expect(find.text('Your account is waiting for approval'), findsOneWidget);
      expect(find.text('Save number'), findsOneWidget);
      expect(find.text('Check again'), findsOneWidget);
      expect(find.text('Sign out'), findsOneWidget);
    });

    testWidgets('a rejected student, with no number box', (tester) async {
      await openStudentApp(tester, studentApi(_rejected()));
      expect(find.byType(WaitingScreen), findsOneWidget);
      expect(find.text('Your account hasn’t been opened'), findsOneWidget);
      expect(find.text('Call +91 92053 13831'), findsOneWidget);
      expect(find.text('Write on WhatsApp'), findsOneWidget);
      expect(find.text('Sign out'), findsOneWidget);
      expect(find.text('Save number'), findsNothing);
      expect(find.text('Check again'), findsNothing);
    });

    testWidgets('nobody else, even by its link', (tester) async {
      final older = studentMe()..remove('approval');
      for (final me in [
        studentMe(),
        studentMe(institute: true),
        older,
      ]) {
        for (final at in ['/dashboard', waitingRoute]) {
          await openStudentApp(tester, studentApi(me), at: at);
          expect(find.byType(WaitingScreen), findsNothing);
          expect(find.byType(HomeShell), findsOneWidget);
        }
      }
      // No answer at all never makes an old student wait.
      await openStudentApp(tester, studentApi(ApiStandIn.fails));
      expect(find.byType(HomeShell), findsOneWidget);
    });

    testWidgets('a signed-out student sees the welcome', (tester) async {
      forgetStudent();
      await openStudentApp(tester, studentApi(null), at: waitingRoute);
      expect(find.byType(WelcomeScreen), findsOneWidget);
    });

    testWidgets('no link leads past it', (tester) async {
      for (final at in ['/courses', '/content', '/pricing', '/login', '/']) {
        await openStudentApp(tester, studentApi(_waiting()), at: at);
        expect(find.byType(WaitingScreen), findsOneWidget, reason: at);
      }
    });
  });

  group('getting there and leaving', () {
    testWidgets('any request that is refused leads to it', (tester) async {
      for (final code in ['ACCOUNT_WAITING_APPROVAL', 'ACCOUNT_NOT_APPROVED']) {
        final api = studentApi(studentMe());
        final app = await openStudentApp(tester, api);
        final context = tester.element(find.byType(HomeShell));
        unawaited(GoRouter.of(context).push('/search'));
        await settle(tester);
        expect(find.byType(SearchScreen), findsOneWidget);

        api.answers['/auth/me'] = _waiting();
        api.answers['/any'] = ApiRefusal(403, 'No.', code: code);
        final asked = _asked(api);
        for (var i = 0; i < 3; i++) {
          unawaited(
            app
                .read(apiClientProvider)
                .dio
                .get('/any')
                .then<void>((_) {}, onError: (_) {}),
          );
        }
        await settle(tester);
        expect(find.byType(WaitingScreen), findsOneWidget, reason: code);
        expect(find.byType(SearchScreen), findsNothing);
        expect(_asked(api), asked + 1, reason: 'one question for all three');
      }
    });

    testWidgets('another 403 changes nothing', (tester) async {
      final api = studentApi(studentMe());
      final app = await openStudentApp(tester, api);
      api.answers['/any'] = const ApiRefusal(403, 'No.', code: 'FORBIDDEN');
      final asked = _asked(api);
      unawaited(
        app
            .read(apiClientProvider)
            .dio
            .get('/any')
            .then<void>((_) {}, onError: (_) {}),
      );
      await settle(tester);
      expect(_asked(api), asked);
      expect(find.byType(HomeShell), findsOneWidget);
    });

    testWidgets('coming back to the app checks at once and opens it', (
      tester,
    ) async {
      final api = studentApi(_waiting());
      await openStudentApp(tester, api);
      api.answers['/auth/me'] = studentMe();
      _leaveAndComeBack(tester);
      await settle(tester);
      expect(find.byType(WaitingScreen), findsNothing);
      expect(find.byType(HomeShell), findsOneWidget);
    });

    testWidgets('an open screen checks by itself, but not in the background', (
      tester,
    ) async {
      final api = studentApi(_waiting());
      await openStudentApp(tester, api);
      final asked = _asked(api);
      for (final state in [
        AppLifecycleState.inactive,
        AppLifecycleState.hidden,
        AppLifecycleState.paused,
      ]) {
        tester.binding.handleAppLifecycleStateChanged(state);
      }
      await tester.pump(const Duration(seconds: 61));
      expect(_asked(api), asked);

      for (final state in [
        AppLifecycleState.hidden,
        AppLifecycleState.inactive,
        AppLifecycleState.resumed,
      ]) {
        tester.binding.handleAppLifecycleStateChanged(state);
      }
      await settle(tester);
      expect(find.byType(WaitingScreen), findsOneWidget);
      api.answers['/auth/me'] = studentMe();
      await tester.pump(const Duration(seconds: 31));
      await settle(tester);
      expect(find.byType(HomeShell), findsOneWidget);
    });

    testWidgets('Check again says what it found', (tester) async {
      final api = studentApi(_waiting());
      await openStudentApp(tester, api);
      await _tap(tester, find.text('Check again'));
      expect(find.text('Still waiting for approval.'), findsOneWidget);

      api.answers['/auth/me'] = ApiStandIn.fails;
      await _tap(tester, find.text('Check again'));
      expect(find.textContaining('We couldn’t check.'), findsOneWidget);
      expect(find.byType(WaitingScreen), findsOneWidget);

      api.answers['/auth/me'] = studentMe();
      await _tap(tester, find.text('Check again'));
      expect(find.byType(HomeShell), findsOneWidget);
    });

    testWidgets('a tapped notification opens no page over it', (tester) async {
      final api = studentApi(_waiting());
      final app = await openStudentApp(tester, api);
      openNotifications(app.read(appRouterProvider));
      await settle(tester);
      expect(find.byType(WaitingScreen), findsOneWidget);
      expect(find.byType(NotificationsScreen), findsNothing);

      // The same tap, before the app knows that the student is waiting.
      final answer = Completer<Object?>();
      final cold = studentApi(answer.future);
      final started = await openStudentApp(tester, cold);
      final router = started.read(appRouterProvider);
      openNotifications(router);
      await settle(tester);
      expect(find.byType(NotificationsScreen), findsOneWidget);
      answer.complete(_waiting());
      await settle(tester);
      expect(
        find.byType(WaitingScreen, skipOffstage: false),
        findsOneWidget,
      );
      expect(router.canPop(), isFalse);

      // Everyone else still gets their notifications, over Home.
      final open = await openStudentApp(tester, studentApi(studentMe()));
      openNotifications(open.read(appRouterProvider));
      await settle(tester);
      expect(find.byType(NotificationsScreen), findsOneWidget);
      expect(open.read(appRouterProvider).canPop(), isTrue);
    });

    testWidgets('changing the language stays on it', (tester) async {
      final api = studentApi(_waiting());
      tester.view.physicalSize = const Size(390, 1600);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      await tester.pumpWidget(
        LanguageScope(
          builder: (_) =>
              appFrame(const StudentApp(), overrides: [api.asOverride]),
        ),
      );
      await settle(tester);
      final again = Completer<Object?>();
      api.answers['/auth/me'] = again.future;
      await _tap(
        tester,
        find.descendant(
          of: find.byType(LanguagePill),
          matching: find.text('हिं'),
        ),
      );
      // Until the answer comes, neither the tabs nor an error.
      expect(find.byType(HomeShell), findsNothing);
      expect(find.byType(CircularProgressIndicator), findsOneWidget);
      again.complete(_waiting());
      await settle(tester);
      expect(find.text('आपका खाता अप्रूवल में है'), findsOneWidget);
      expect(find.text('कॉल करें +91 92053 13831'), findsOneWidget);
    });

    testWidgets('no answer after a language change can be tried again', (
      tester,
    ) async {
      pageToReopen = waitingRoute;
      final api = studentApi(ApiStandIn.fails);
      await openStudentApp(tester, api);
      expect(find.textContaining('We couldn’t check.'), findsOneWidget);
      expect(find.text('Sign out'), findsOneWidget);
      api.answers['/auth/me'] = _waiting();
      await _tap(tester, find.text('Check again'));
      expect(find.text('Your account is waiting for approval'), findsOneWidget);
    });

    testWidgets('Sign out goes to the welcome', (tester) async {
      await openStudentApp(tester, studentApi(_waiting()));
      await _tap(tester, find.text('Sign out'));
      await _tap(tester, find.text('Okay'));
      expect(find.byType(WelcomeScreen), findsOneWidget);
    });
  });

  group('call and WhatsApp', () {
    testWidgets('open the dialler and a message with the name', (tester) async {
      final links = _links(tester);
      await openStudentApp(tester, studentApi(_waiting()));
      await _tap(tester, find.text('Call +91 92053 13831'));
      await _tap(tester, find.text('Write on WhatsApp'));
      expect(links.first, 'tel:+919205313831');
      final whatsApp = Uri.parse(links.last);
      expect((whatsApp.host, whatsApp.path), ('wa.me', '/919205313831'));
      expect(
        whatsApp.queryParameters['text'],
        'Hello RajyaRank! I have made an account on RajyaRank. '
        'My name is Ankit.',
      );
      expect(find.byType(SnackBar), findsNothing);
    });

    testWidgets('a student with no name sends none', (tester) async {
      final links = _links(tester);
      await openStudentApp(
        tester,
        studentApi(_waiting()..['displayName'] = null),
      );
      expect(find.textContaining('Hello'), findsNothing);
      await _tap(tester, find.text('Write on WhatsApp'));
      expect(
        Uri.parse(links.single).queryParameters['text'],
        'Hello RajyaRank! I have made an account on RajyaRank.',
      );
    });

    testWidgets('a phone that can’t open them shows the number', (
      tester,
    ) async {
      _links(tester, opens: false);
      await openStudentApp(tester, studentApi(_waiting()));
      await _tap(tester, find.text('Write on WhatsApp'));
      expect(
        find.text('This didn’t open. Our number is +91 92053 13831.'),
        findsOneWidget,
      );
    });
  });

  group('the number', () {
    test('is read the way people write it', () {
      for (final typed in [
        '9876543210',
        '98765 43210',
        '+91 98765-43210',
        '+91 09876543210',
        '919876543210',
        '09876543210',
        '00919876543210',
      ]) {
        expect(numberToCall(typed), '9876543210', reason: typed);
      }
      // An Indian number may itself start with 91.
      expect(numberToCall('9198765432'), '9198765432');
      expect(numberToCall('+971 50 123 4567'), '+971501234567');
      for (final typed in ['', '12345', '5876543210', '98765432101', '+12']) {
        expect(numberToCall(typed), isNull, reason: typed);
      }
    });

    testWidgets('is saved, and can be changed', (tester) async {
      final api = studentApi(_waiting());
      await openStudentApp(tester, api);
      await tester.enterText(find.byType(TextField), '12345');
      await _tap(tester, find.text('Save number'));
      expect(find.textContaining('Enter a 10-digit'), findsOneWidget);
      expect(api.asked, isNot(contains(_contact)));

      await tester.enterText(find.byType(TextField), '+91 98765 43210');
      await _tap(tester, find.text('Save number'));
      expect(api.sent[_contact], {'phone': '9876543210'});
      expect(find.text('Number saved. We’ll call you on it.'), findsOneWidget);
      expect(find.textContaining('Enter a 10-digit'), findsNothing);
      expect(find.text('Save number'), findsNothing);

      await tester.enterText(find.byType(TextField), '9876543211');
      await settle(tester);
      expect(find.text('Save number'), findsOneWidget);
    });

    testWidgets('is read aloud apart from its messages', (tester) async {
      final semantics = tester.ensureSemantics();
      await openStudentApp(tester, studentApi(_waiting()));
      await _tap(tester, find.text('Save number'));
      expect(find.bySemanticsLabel(RegExp('^Enter a 10-digit')), findsOneWidget);
      await tester.enterText(find.byType(TextField), '9876543210');
      await _tap(tester, find.text('Save number'));
      expect(
        find.bySemanticsLabel('Number saved. We’ll call you on it.'),
        findsOneWidget,
      );
      expect(find.bySemanticsLabel('Mobile number'), findsOneWidget);
      semantics.dispose();
    });

    testWidgets('left before is shown', (tester) async {
      await openStudentApp(
        tester,
        studentApi(_waiting(number: '+971501234567')),
      );
      expect(find.text('+971501234567'), findsOneWidget);
      expect(find.text('Number saved. We’ll call you on it.'), findsOneWidget);
    });

    testWidgets('not saved says so and stays typed', (tester) async {
      final api = studentApi(_waiting())
        ..answers[_contact] = const ApiRefusal(429, 'Slow down.');
      await openStudentApp(tester, api);
      await tester.enterText(find.byType(TextField), '9876543210');
      await _tap(tester, find.text('Save number'));
      expect(
        find.text('The number wasn’t saved. Try again in a minute.'),
        findsOneWidget,
      );
      expect(find.text('9876543210'), findsOneWidget);

      api.answers[_contact] = const ApiRefusal(
        422,
        'Validation failed.',
        code: 'VALIDATION_FAILED',
      );
      await _tap(tester, find.text('Save number'));
      expect(find.textContaining('Enter a 10-digit'), findsOneWidget);
    });
  });

  testWidgets('a waiting student can ask to be deleted', (tester) async {
    final api = studentApi(_waiting())..answers[_deletion] = ApiStandIn.fails;
    await openStudentApp(tester, api);
    await _tap(tester, find.text('Delete my account'));
    await _tap(tester, find.text('Cancel'));
    expect(api.asked, isNot(contains(_deletion)));

    Future<void> ask() async {
      await _tap(tester, find.text('Delete my account'));
      await _tap(tester, find.text('Delete my account').last);
    }

    await ask();
    expect(
      find.text('Something went wrong. Please try again.'),
      findsOneWidget,
    );
    await tester.pump(const Duration(seconds: 5));
    await settle(tester);

    api.answers[_deletion] = <String, Object?>{};
    await ask();
    expect(find.textContaining('Request received'), findsOneWidget);
    expect(find.text('Delete my account'), findsNothing);
  });

  group('looks', () {
    Widget screen() => const WaitingScreen();
    final states = <String, Object?>{
      'waiting': _waiting(),
      'number': _waiting(number: '9876543210'),
      'rejected': _rejected(),
      'no-answer': ApiStandIn.fails,
    };
    for (final MapEntry(key: name, value: me) in states.entries) {
      testWidgets('good layout: $name', (tester) async {
        await expectGoodLayout(
          tester,
          screen,
          overrides: [studentApi(me).asOverride],
        );
        await savePictures(
          tester,
          'waiting-$name',
          screen,
          overrides: [studentApi(me).asOverride],
        );
      });
    }

    testWidgets('good layout: a wrong number', (tester) async {
      await expectGoodLayout(
        tester,
        screen,
        overrides: [studentApi(_waiting()).asOverride],
        open: (tester) async {
          final save = find.text(tr('Save number'));
          await tester.ensureVisible(save);
          await tester.tap(save);
        },
      );
    });
  });
}
