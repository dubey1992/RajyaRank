import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:rajyarank_student/core/api/api_client.dart';
import 'package:rajyarank_student/core/auth/auth_repository.dart';

/// Answers each path in [answers], and any other path with an empty list. A
/// [Future] answers when it completes, and [fails] is an error from the server.
class ApiStandIn implements HttpClientAdapter {
  ApiStandIn(this.answers);

  static const fails = Object();

  final Map<String, Object?> answers;
  final asked = <String>[];

  Override get asOverride => apiClientProvider.overrideWith((ref) {
    final client = ApiClient(ref.watch(tokenStoreProvider));
    client.dio.httpClientAdapter = this;
    return client;
  });

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    asked.add(options.path);
    final answer = answers.containsKey(options.path)
        ? answers[options.path]
        : <Object>[];
    final data = answer is Future ? await answer : answer;
    final failed = identical(data, fails);
    return ResponseBody.fromString(
      jsonEncode(failed ? null : {'data': data}),
      failed ? 500 : 200,
      headers: {
        Headers.contentTypeHeader: [Headers.jsonContentType],
      },
    );
  }

  @override
  void close({bool force = false}) {}
}
