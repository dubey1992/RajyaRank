import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:rajyarank_student/core/api/api_client.dart';
import 'package:rajyarank_student/core/auth/auth_repository.dart';

/// Answers each path in [answers], and any other path with an empty list.
class ApiStandIn implements HttpClientAdapter {
  ApiStandIn(this.answers);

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
    final data = answers.containsKey(options.path)
        ? answers[options.path]
        : <Object>[];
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
