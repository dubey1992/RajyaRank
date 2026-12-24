import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:rajyarank_student/core/api/api_client.dart';
import 'package:rajyarank_student/core/auth/auth_repository.dart';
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

void main() {
  testWidgets('app opens the public Explore screen when signed out', (
    tester,
  ) async {
    FlutterSecureStorage.setMockInitialValues({});
    await tester.pumpWidget(
      ProviderScope(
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
    await tester.pump();
    await tester.pump(const Duration(seconds: 1));

    expect(find.byType(MaterialApp), findsOneWidget);
    expect(find.byType(ExploreScreen), findsOneWidget);
  });
}
