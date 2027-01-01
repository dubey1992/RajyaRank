import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:rajyarank_student/core/auth/auth_repository.dart';
import 'package:rajyarank_student/core/i18n/i18n.dart';
import 'package:rajyarank_student/core/navigation/home_place.dart';
import 'package:rajyarank_student/core/navigation/home_shell.dart';
import 'package:rajyarank_student/core/navigation/menu_drawer.dart';
import 'package:rajyarank_student/core/navigation/student_me.dart';
import 'package:rajyarank_student/core/router/app_router.dart';
import 'package:rajyarank_student/core/widgets/app_tab_strip.dart';
import 'package:rajyarank_student/features/account/presentation/account_screen.dart';
import 'package:rajyarank_student/features/all_features/presentation/all_features_screen.dart';
import 'package:rajyarank_student/features/courses/presentation/my_courses_screen.dart';
import 'package:rajyarank_student/features/dashboard/presentation/dashboard_screen.dart';
import 'package:rajyarank_student/features/explore/presentation/explore_screen.dart';
import 'package:rajyarank_student/features/my_papers/presentation/my_papers_screen.dart';
import 'package:rajyarank_student/features/my_quizzes/presentation/my_quizzes_screen.dart';
import 'package:rajyarank_student/features/notifications/presentation/notifications_screen.dart';
import 'package:rajyarank_student/features/pyq/presentation/pyq_screen.dart';
import 'package:rajyarank_student/features/revision/presentation/revision_screen.dart';
import 'package:rajyarank_student/features/search/presentation/search_screen.dart';
import 'package:rajyarank_student/features/study_plan/presentation/custom_topics_screen.dart';
import 'package:rajyarank_student/features/study_plan/presentation/study_plan_screen.dart';
import 'package:rajyarank_student/features/tests/presentation/test_catalogue_screen.dart';
import 'package:rajyarank_student/features/tutor/presentation/tutor_screen.dart';

import '../../support/api_stand_in.dart';
import '../../support/student_app.dart';

Finder _inBar(String label) =>
    find.descendant(of: find.byType(NavigationBar), matching: find.text(label));
Finder _inStrip(String label) => find.descendant(
  of: find.byType(AppTabStrip<HomePlace>),
  matching: find.text(label),
);
Finder _inMenu(String label) =>
    find.descendant(of: find.byType(MenuDrawer), matching: find.text(label));

Future<void> _tap(WidgetTester tester, Finder finder) async {
  await tester.tap(finder);
  await settle(tester);
}

Future<void> _openMenu(WidgetTester tester) =>
    _tap(tester, find.byTooltip(tr('Menu')));

/// Android's Back. True when the app did something with it.
Future<bool> _back(WidgetTester tester) async {
  final handled = await tester.binding.handlePopRoute();
  await settle(tester);
  return handled;
}

const _unread = {
  'id': 'n1',
  'category': 'PLAN',
  'titleEn': 'Your plan is ready',
  'titleHi': 'आपका प्लान तैयार है',
  'read': false,
};

void main() {
  setUp(rememberStudent);
  tearDown(() => currentLanguage = AppLanguage.en);

  for (final language in AppLanguage.values) {
    testWidgets('five tabs, the strips and the menu (${language.name})', (
      tester,
    ) async {
      currentLanguage = language;
      await openStudentApp(tester, studentApi(studentMe(institute: true)));
      for (final tab in ['Home', 'Learn', 'Tutor', 'Practice', 'Me']) {
        expect(_inBar(tr(tab)), findsOneWidget, reason: tab);
      }
      expect(find.byType(AppTabStrip<HomePlace>), findsNothing);

      await _tap(tester, _inBar(tr('Learn')));
      for (final page in ['My subjects', 'Study plan', 'Courses']) {
        expect(_inStrip(tr(page)), findsOneWidget, reason: page);
      }
      await _tap(tester, _inBar(tr('Practice')));
      for (final page in ['My tests', 'Revision', 'Past papers', 'Tests']) {
        expect(_inStrip(tr(page)), findsOneWidget, reason: page);
      }
      await _openMenu(tester);
      expect(_inMenu(tr('Institute')), findsNWidgets(2));
      await _tap(tester, _inMenu(tr('Revision')));
      expect(find.byType(MenuDrawer), findsNothing);
      expect(find.byType(RevisionScreen), findsOneWidget);
    });
  }

  testWidgets('the four Practice tabs fit without scrolling', (tester) async {
    for (final language in AppLanguage.values) {
      currentLanguage = language;
      final api = studentApi(studentMe(institute: true));
      await openStudentApp(tester, api, at: '/tests');
      final strip = tester.state<ScrollableState>(
        find.descendant(
          of: find.byType(AppTabStrip<HomePlace>),
          matching: find.byType(Scrollable),
        ),
      );
      expect(strip.position.maxScrollExtent, 0, reason: language.name);
    }
  });

  testWidgets('an independent student never sees Tests or My batch', (
    tester,
  ) async {
    final api = studentApi(studentMe());
    await openStudentApp(tester, api);
    await _openMenu(tester);
    expect(_inMenu('Tests'), findsNothing);
    expect(_inMenu('My batch'), findsNothing);
    await _tap(tester, find.byTooltip('Close menu'));

    await _tap(tester, _inBar('Practice'));
    expect(_inStrip('My tests'), findsOneWidget);
    expect(_inStrip('Tests'), findsNothing);

    await _tap(tester, find.byTooltip('Search'));
    expect(find.byType(SearchScreen), findsOneWidget);
    expect(find.text('Tests'), findsNothing);
    expect(find.text('My batch'), findsNothing);

    await openStudentApp(tester, api, at: '/all-features');
    expect(find.byType(AllFeaturesScreen), findsOneWidget);
    expect(find.text('Tests & Practice'), findsNothing);
    expect(find.text('My Batch'), findsNothing);

    // Not even by an old link.
    await openStudentApp(tester, api, at: '/tests');
    expect(find.byType(MyQuizzesScreen), findsOneWidget);
    expect(find.byType(TestCatalogueScreen), findsNothing);
    expect(api.asked, isNot(contains('/student/tests')));
  });

  testWidgets('joining and leaving an institute change the menu at once', (
    tester,
  ) async {
    final api = studentApi(studentMe());
    final app = await openStudentApp(tester, api, at: '/my-quizzes');
    expect(_inStrip('Tests'), findsNothing);

    api.answers['/auth/me'] = studentMe(institute: true);
    unawaited(app.read(studentMeProvider.notifier).refresh());
    await settle(tester);
    expect(_inStrip('Tests'), findsOneWidget);
    await _tap(tester, _inStrip('Tests'));
    expect(find.byType(TestCatalogueScreen), findsOneWidget);

    // Leaving while on that very page.
    api.answers['/auth/me'] = studentMe();
    unawaited(app.read(studentMeProvider.notifier).refresh());
    await settle(tester);
    expect(_inStrip('Tests'), findsNothing);
    expect(find.byType(TestCatalogueScreen), findsNothing);
    expect(find.byType(MyQuizzesScreen), findsOneWidget);
  });

  testWidgets('the join button on Me asks for the menu again', (tester) async {
    final api = studentApi(studentMe());
    await openStudentApp(tester, api, at: '/account');
    api.answers['/auth/me'] = studentMe(institute: true);
    await tester.enterText(find.byType(TextField), 'BRIGHT1');
    await _tap(tester, find.text('Join'));
    await _openMenu(tester);
    expect(_inMenu('Tests'), findsOneWidget);
    expect(_inMenu('My batch'), findsOneWidget);
  });

  testWidgets('the second student on a phone never sees the first one’s menu', (
    tester,
  ) async {
    final api = studentApi(studentMe(institute: true));
    final app = await openStudentApp(tester, api, at: '/tests');
    expect(find.byType(TestCatalogueScreen), findsOneWidget);

    // The first student's last answer is still on its way when they sign out.
    final late = Completer<Object?>();
    api.answers['/auth/me'] = late.future;
    unawaited(app.read(studentMeProvider.notifier).refresh());
    await tester.pump();
    unawaited(app.read(authControllerProvider.notifier).logout());
    await settle(tester);
    expect(find.byType(ExploreScreen), findsOneWidget);
    expect(app.read(studentMeProvider).me, isNull);

    api.answers['/auth/student/otp/verify'] = {
      'accessToken': 'second',
      'refreshToken': 'second',
    };
    final second = Completer<Object?>();
    api.answers['/auth/me'] = second.future;
    unawaited(
      app
          .read(authControllerProvider.notifier)
          .verifyOtp(phone: '9000000000', code: '000000'),
    );
    await settle(tester);
    app.read(appRouterProvider).go('/my-quizzes');
    await settle(tester);
    expect(_inStrip('Tests'), findsNothing);

    late.complete(studentMe(institute: true));
    await settle(tester);
    expect(_inStrip('Tests'), findsNothing, reason: 'the first one’s answer');

    second.complete(studentMe());
    await settle(tester);
    expect(app.read(studentMeProvider).me, isNotNull);
    expect(_inStrip('Tests'), findsNothing);
  });

  testWidgets('no answer: Tests and My batch wait for Try again', (
    tester,
  ) async {
    final api = studentApi(ApiStandIn.fails);
    final app = await openStudentApp(tester, api, at: '/my-quizzes');
    expect(_inStrip('Tests'), findsNothing);
    expect(find.text('Your menu couldn’t be loaded.'), findsOneWidget);

    api.answers['/auth/me'] = studentMe(institute: true);
    await _tap(tester, find.text('Try again'));
    expect(find.text('Your menu couldn’t be loaded.'), findsNothing);
    expect(_inStrip('Tests'), findsOneWidget);

    // A later failure keeps the last answer, and says nothing.
    api.answers['/auth/me'] = ApiStandIn.fails;
    unawaited(app.read(studentMeProvider.notifier).refresh());
    await settle(tester);
    expect(_inStrip('Tests'), findsOneWidget);
    expect(find.text('Your menu couldn’t be loaded.'), findsNothing);
  });

  testWidgets('moving between tabs asks for the profile once', (tester) async {
    final api = studentApi(studentMe());
    await openStudentApp(tester, api);
    for (final tab in ['Learn', 'Practice', 'Me']) {
      await _tap(tester, _inBar(tab));
    }
    expect(api.asked.where((path) => path == '/auth/me'), hasLength(1));
  });

  testWidgets('the age group hides a tab, and its page still opens by a link', (
    tester,
  ) async {
    final api = studentApi(studentMe(visible: ['my-subjects', 'study-plan']));
    final app = await openStudentApp(tester, api);
    expect(find.byType(NavigationDestination), findsNWidgets(3));
    for (final hidden in ['Tutor', 'Practice']) {
      expect(_inBar(hidden), findsNothing);
    }
    app.read(appRouterProvider).go('/pyq');
    await settle(tester);
    expect(find.byType(PyqScreen), findsOneWidget);
    await _tap(tester, _inBar('Learn'));
    expect(find.byType(CustomTopicsScreen), findsOneWidget);
    expect(_inBar('Practice'), findsNothing);
  });

  testWidgets('tutor switched off: no menu item, and the tab says so', (
    tester,
  ) async {
    await openStudentApp(
      tester,
      studentApi(studentMe(paused: ['student_tutor'])),
      at: '/tutor',
    );
    expect(find.text('The tutor is paused right now'), findsOneWidget);
    expect(find.byType(TextField), findsNothing);
    await _openMenu(tester);
    expect(_inMenu('RajyaRank AI Tutor'), findsNothing);
  });

  testWidgets('every old link opens its page', (tester) async {
    final api = studentApi(studentMe(institute: true));
    for (final (path, page) in [
      ('/dashboard', DashboardScreen),
      ('/my-subjects', CustomTopicsScreen),
      ('/study-plan', StudyPlanScreen),
      ('/my-courses', MyCoursesScreen),
      ('/tutor', TutorScreen),
      ('/my-quizzes', MyQuizzesScreen),
      ('/revision', RevisionScreen),
      ('/pyq', PyqScreen),
      ('/tests', TestCatalogueScreen),
      ('/account', AccountScreen),
      ('/my-papers', MyPapersScreen),
      ('/all-features', AllFeaturesScreen),
      ('/notifications', NotificationsScreen),
    ]) {
      await openStudentApp(tester, api, at: path);
      expect(find.byType(page), findsOneWidget, reason: path);
      expect(
        find.byType(HomeShell),
        HomePlace.at(path) == null ? findsNothing : findsOneWidget,
        reason: path,
      );
    }
  });

  testWidgets('View study plan opens Learn on Study plan', (tester) async {
    await openStudentApp(tester, studentApi(studentMe()));
    await _tap(tester, find.text('View study plan'));
    expect(find.byType(StudyPlanScreen), findsOneWidget);
    expect(_inStrip('Study plan'), findsOneWidget);

    // The tab remembers it.
    await _tap(tester, _inBar('Home'));
    await _tap(tester, _inBar('Learn'));
    expect(find.byType(StudyPlanScreen), findsOneWidget);
  });

  testWidgets('Back closes the menu, goes Home, then leaves the app', (
    tester,
  ) async {
    await openStudentApp(tester, studentApi(studentMe()), at: '/pyq');
    await _openMenu(tester);
    expect(await _back(tester), isTrue);
    expect(find.byType(MenuDrawer), findsNothing);
    expect(find.byType(PyqScreen), findsOneWidget);

    expect(await _back(tester), isTrue);
    expect(find.byType(DashboardScreen), findsOneWidget);
    expect(await _back(tester), isFalse, reason: 'Android closes the app');
  });

  testWidgets('a page on top closes first, and keeps what was typed below', (
    tester,
  ) async {
    await openStudentApp(tester, studentApi(studentMe()), at: '/tutor');
    await tester.enterText(find.byType(TextField), 'half a question');
    await _tap(tester, find.byTooltip('Search'));
    expect(await _back(tester), isTrue);
    await _tap(tester, _inBar('Me'));
    await _tap(tester, _inBar('Tutor'));
    expect(find.text('half a question'), findsOneWidget);

    // A tab's page opened from a page on top: Back still goes Home.
    await _openMenu(tester);
    await _tap(tester, _inMenu('Help'));
    await _back(tester);
    expect(find.text('half a question'), findsOneWidget);
  });

  testWidgets('a link pushed over a tab goes back to it', (tester) async {
    await openStudentApp(tester, studentApi(studentMe()), at: '/revision');
    tester.element(find.byType(RevisionScreen)).push('/account');
    await settle(tester);
    expect(find.byType(AccountScreen), findsOneWidget);
    expect(await _back(tester), isTrue);
    expect(find.byType(RevisionScreen), findsOneWidget);
  });

  testWidgets('the bell has a dot for an unread notification only', (
    tester,
  ) async {
    final api = studentApi(studentMe());
    api.answers['/student/notifications'] = [
      {..._unread, 'read': true},
    ];
    await openStudentApp(tester, api);
    expect(find.byTooltip('Notifications'), findsOneWidget);

    api.answers['/student/notifications'] = [_unread];
    await openStudentApp(tester, api);
    await _tap(tester, find.byTooltip('New notifications'));
    expect(find.byType(NotificationsScreen), findsOneWidget);
  });

  testWidgets('sign out, account and language are not in the top bar', (
    tester,
  ) async {
    await openStudentApp(tester, studentApi(studentMe()));
    final bar = find.byType(AppBar);
    expect(
      find.descendant(of: bar, matching: find.byType(IconButton)),
      findsNWidgets(3),
    );
    await _tap(tester, _inBar('Me'));
    expect(find.text('Sign out'), findsOneWidget);
    expect(find.text('Language'), findsOneWidget);
  });

  testWidgets('the clock can be read on the top bar and on the menu', (
    tester,
  ) async {
    await openStudentApp(tester, studentApi(studentMe()));
    Brightness? clock() => SystemChrome.latestStyle?.statusBarIconBrightness;
    expect(clock(), Brightness.dark);
    await _openMenu(tester);
    expect(clock(), Brightness.light);
    await _back(tester);
    expect(clock(), Brightness.dark);
  });
}
