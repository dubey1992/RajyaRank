import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'package:rajyarank_student/core/api/api_client.dart';
import 'package:rajyarank_student/core/auth/auth_repository.dart';
import 'package:rajyarank_student/core/i18n/i18n.dart';
import 'package:rajyarank_student/core/i18n/language_scope.dart';
import 'package:rajyarank_student/features/auth/presentation/sign_in_screen.dart';
import 'package:rajyarank_student/features/auth/presentation/welcome_screen.dart';
import 'package:rajyarank_student/main.dart';

class _OfflineAdapter implements HttpClientAdapter {
  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async => throw DioException.connectionError(
    requestOptions: options,
    reason: 'offline in tests',
  );

  @override
  void close({bool force = false}) {}
}

Widget _app() => LanguageScope(
  builder: (_) => ProviderScope(
    overrides: [
      apiClientProvider.overrideWith((ref) {
        final client = ApiClient(ref.watch(tokenStoreProvider));
        client.dio.httpClientAdapter = _OfflineAdapter();
        return client;
      }),
    ],
    child: const RajyaRankApp(),
  ),
);

void main() {
  setUp(() {
    FlutterSecureStorage.setMockInitialValues({});
    SharedPreferences.setMockInitialValues({});
    currentLanguage = AppLanguage.en;
  });
  tearDown(() => currentLanguage = AppLanguage.en);

  testWidgets('app opens the welcome when signed out', (tester) async {
    await tester.pumpWidget(_app());
    await tester.pump();
    await tester.pump(const Duration(seconds: 1));

    expect(find.byType(MaterialApp), findsOneWidget);
    expect(find.byType(WelcomeScreen), findsOneWidget);
  });

  testWidgets('switching language rebuilds the app in Hindi and remembers it', (
    tester,
  ) async {
    await tester.pumpWidget(_app());
    await tester.pump();
    await tester.pump(const Duration(seconds: 1));
    expect(find.text('Create a free account'), findsOneWidget);

    await tester.tap(find.text('हिं'));
    await tester.pump();
    await tester.pump();
    await tester.pump(const Duration(seconds: 1));

    expect(find.text('मुफ़्त खाता बनाएँ'), findsOneWidget);
    expect(find.text('Create a free account'), findsNothing);

    currentLanguage = AppLanguage.en;
    await loadLanguage();
    expect(currentLanguage, AppLanguage.hi);
  });

  testWidgets('the clock and battery can be read on every page', (
    tester,
  ) async {
    await tester.pumpWidget(_app());
    await tester.pump();
    await tester.pump(const Duration(seconds: 1));
    expect(
      SystemChrome.latestStyle?.statusBarIconBrightness,
      Brightness.light,
      reason: 'light on the dark welcome',
    );

    await tester.tap(find.text('See courses first'));
    await tester.pump();
    await tester.pump(const Duration(seconds: 1));
    expect(
      SystemChrome.latestStyle?.statusBarIconBrightness,
      Brightness.dark,
      reason: 'dark on the white app bar',
    );

    await tester.tap(find.text('Sign in').last);
    await tester.pump();
    await tester.pump(const Duration(seconds: 1));
    expect(find.byType(SignInScreen), findsOneWidget);
    expect(
      SystemChrome.latestStyle?.statusBarIconBrightness,
      Brightness.dark,
      reason: 'dark on the light login page',
    );
  });
}
