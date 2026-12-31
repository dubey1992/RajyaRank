import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:rajyarank_student/core/api/api_client.dart';
import 'package:rajyarank_student/core/auth/auth_repository.dart';
import 'package:rajyarank_student/core/i18n/i18n.dart';
import 'package:rajyarank_student/core/navigation/home_shell.dart';
import 'package:rajyarank_student/features/all_features/presentation/all_features_screen.dart';
import 'package:rajyarank_student/features/live_classes/presentation/live_classes_screen.dart';
import 'package:rajyarank_student/features/my_quizzes/presentation/my_quizzes_screen.dart';

/// Answers the profile with [menu] and everything else with nothing yet.
class _Api implements HttpClientAdapter {
  _Api(this.menu, this.visible);
  final Map<String, bool>? menu;
  final List<String>? visible;
  final asked = <String>[];

  @override
  Future<ResponseBody> fetch(RequestOptions options, Stream<Uint8List>? requestStream, Future<void>? cancelFuture) async {
    asked.add(options.path);
    final Object? data = switch (options.path) {
      '/auth/me' => {'pausedFeatures': <String>[], 'studentMenu': ?menu, 'studentMenuVisibleKeys': ?visible},
      '/student/dashboard' => <String, dynamic>{},
      '/student/readiness' || '/student/mistake-dna' || '/student/revision' => <String, dynamic>{},
      '/app-releases/android/latest' => null,
      _ => <Object>[],
    };
    return ResponseBody.fromString(
      jsonEncode({'data': data}),
      200,
      headers: {
        Headers.contentTypeHeader: [Headers.jsonContentType],
      },
    );
  }

  @override
  void close({bool force = false}) {}
}

const _institute = {'tests': true, 'myBatch': true};
const _independent = {'tests': false, 'myBatch': false};

Future<_Api> _open(WidgetTester tester, Map<String, bool>? menu, {String at = '/dashboard', List<String>? visible}) async {
  tester.view.physicalSize = const Size(800, 2400);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  final api = _Api(menu, visible);
  final router = GoRouter(
    initialLocation: at,
    routes: [
      GoRoute(path: '/dashboard', builder: (_, _) => const HomeShell()),
      GoRoute(path: '/all-features', builder: (_, _) => const AllFeaturesScreen()),
      GoRoute(path: '/live-classes', builder: (_, _) => const LiveClassesScreen()),
      GoRoute(path: '/my-quizzes', builder: (_, _) => const MyQuizzesScreen()),
      GoRoute(path: '/courses', builder: (_, _) => const Text('the course list')),
    ],
  );
  await tester.pumpWidget(
    ProviderScope(
      overrides: [
        apiClientProvider.overrideWith((ref) {
          final client = ApiClient(ref.watch(tokenStoreProvider));
          client.dio.httpClientAdapter = api;
          return client;
        }),
      ],
      child: MaterialApp.router(routerConfig: router),
    ),
  );
  await _settle(tester);
  return api;
}

Future<void> _settle(WidgetTester tester) async {
  for (var i = 0; i < 8; i++) {
    await tester.pump(const Duration(milliseconds: 200));
  }
}

Finder _tab(String label) => find.descendant(of: find.byType(NavigationBar), matching: find.text(label));

void main() {
  setUp(() => FlutterSecureStorage.setMockInitialValues({}));
  tearDown(() => currentLanguage = AppLanguage.en);

  for (final (language, tests, plan, own, batch) in [
    (AppLanguage.en, 'Tests', 'Study Plan', 'My Practice Tests', 'My Batch'),
    (AppLanguage.hi, 'टेस्ट', 'स्टडी प्लान', 'मेरे अभ्यास टेस्ट', 'मेरा बैच'),
  ]) {
    testWidgets('an institute student has the Tests tab (${language.name})', (tester) async {
      currentLanguage = language;
      final api = await _open(tester, _institute);
      expect(_tab(tests), findsOneWidget);
      expect(find.byType(NavigationDestination), findsNWidgets(5));
      expect(api.asked, contains('/student/tests'));
      await tester.tap(_tab(tests));
      await _settle(tester);
      expect(tester.widget<IndexedStack>(find.byType(IndexedStack).first).index, 2);
    });

    testWidgets('an independent student has no Tests tab, and opens their own tests (${language.name})', (tester) async {
      currentLanguage = language;
      final api = await _open(tester, _independent);
      expect(_tab(tests), findsNothing);
      expect(find.byType(NavigationDestination), findsNWidgets(4));
      expect(api.asked, isNot(contains('/student/tests')));

      // The tabs after it still open their own page.
      await tester.tap(_tab(plan));
      await _settle(tester);
      expect(tester.widget<IndexedStack>(find.byType(IndexedStack).first).index, 3);
      expect(tester.widget<NavigationBar>(find.byType(NavigationBar)).selectedIndex, 2);

      await tester.tap(find.byType(NavigationDestination).first);
      await _settle(tester);
      await tester.tap(find.text(own));
      await _settle(tester);
      expect(find.byType(MyQuizzesScreen), findsOneWidget);
    });

    testWidgets('My Batch is listed for institute students only (${language.name})', (tester) async {
      currentLanguage = language;
      await _open(tester, _independent, at: '/all-features');
      expect(find.text(batch), findsNothing);
      expect(find.text(own), findsOneWidget);
      await tester.pumpWidget(const SizedBox());
      await _open(tester, _institute, at: '/all-features');
      expect(find.text(batch), findsOneWidget);
    });
  }

  // What the API sends for Nursery to UKG with the starting settings.
  const youngest = ['my-subjects', 'study-plan', 'my-courses', 'live-classes', 'tutor'];

  testWidgets('the age group hides tabs, and the tabs left still open their own page', (tester) async {
    final api = await _open(tester, _institute, visible: youngest);
    for (final hidden in ['Tests', 'Revision']) {
      expect(_tab(hidden), findsNothing);
    }
    expect(find.byType(NavigationDestination), findsNWidgets(3));
    expect(api.asked, isNot(contains('/student/tests')));
    expect(find.text('Current Affairs'), findsNothing);
    expect(find.text('My Practice Tests'), findsNothing);
    await tester.tap(_tab('Study Plan'));
    await _settle(tester);
    expect(tester.widget<IndexedStack>(find.byType(IndexedStack).first).index, 3);
  });

  testWidgets('the age group hides cards in All features, never Help', (tester) async {
    await _open(tester, _institute, at: '/all-features', visible: youngest);
    for (final hidden in ['My Practice Tests', 'My Papers', 'Previous Year Questions', 'Tests & Practice', 'Revision', 'Current Affairs', 'My Doubts', 'My Batch']) {
      expect(find.text(hidden), findsNothing, reason: hidden);
    }
    for (final shown in ['Study Plan', 'Live Classes', 'My Courses', 'Tutor', 'Help & Support']) {
      expect(find.text(shown), findsOneWidget, reason: shown);
    }
  });

  testWidgets('with only Home left there is no bar, and Home still opens', (tester) async {
    await _open(tester, _independent, visible: ['my-subjects']);
    expect(tester.takeException(), isNull);
    expect(find.byType(NavigationBar), findsNothing);
    expect(find.text('What should you study today?'), findsOneWidget);
  });

  testWidgets('no live classes: each student is told what happens next', (tester) async {
    await _open(tester, _institute, at: '/live-classes');
    expect(find.textContaining('Your institute hasn’t scheduled one yet'), findsOneWidget);
    expect(find.text('See courses'), findsNothing);

    await tester.pumpWidget(const SizedBox());
    await _open(tester, _independent, at: '/live-classes');
    expect(find.textContaining('Live classes come with some courses'), findsOneWidget);
    await tester.tap(find.text('See courses'));
    await _settle(tester);
    expect(find.text('the course list'), findsOneWidget);
  });

  testWidgets('with an older API nothing is hidden', (tester) async {
    await _open(tester, null);
    expect(_tab('Tests'), findsOneWidget);
  });
}
