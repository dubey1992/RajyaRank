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
import 'package:rajyarank_student/features/auth/presentation/login_screen.dart';
import 'package:rajyarank_student/features/explore/presentation/explore_screen.dart';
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

  testWidgets('app opens the public Explore screen when signed out', (
    tester,
  ) async {
    await tester.pumpWidget(_app());
    await tester.pump();
    await tester.pump(const Duration(seconds: 1));

    expect(find.byType(MaterialApp), findsOneWidget);
    expect(find.byType(ExploreScreen), findsOneWidget);
  });

  testWidgets('switching language rebuilds the app in Hindi and remembers it', (
    tester,
  ) async {
    await tester.pumpWidget(_app());
    await tester.pump();
    await tester.pump(const Duration(seconds: 1));
    expect(find.text('Your rank starts here.'), findsOneWidget);

    await tester.tap(find.text('हिंदी'));
    await tester.pump();
    await tester.pump();
    await tester.pump(const Duration(seconds: 1));

    expect(find.text('आपकी रैंक यहीं से शुरू होती है।'), findsOneWidget);
    expect(find.text('Your rank starts here.'), findsNothing);

    currentLanguage = AppLanguage.en;
    await loadLanguage();
    expect(currentLanguage, AppLanguage.hi);
  });

  testWidgets('the clock and battery can be read with and without an app bar', (
    tester,
  ) async {
    await tester.pumpWidget(_app());
    await tester.pump();
    await tester.pump(const Duration(seconds: 1));
    expect(
      SystemChrome.latestStyle?.statusBarIconBrightness,
      Brightness.light,
      reason: 'white on the ink app bar',
    );

    await tester.tap(find.text('Log in').last);
    await tester.pump();
    await tester.pump(const Duration(seconds: 1));
    expect(find.byType(LoginScreen), findsOneWidget);
    expect(
      SystemChrome.latestStyle?.statusBarIconBrightness,
      Brightness.dark,
      reason: 'dark on the light login page',
    );
  });
}
