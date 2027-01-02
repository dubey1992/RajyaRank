import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:rajyarank_student/core/api/api_client.dart';
import 'package:rajyarank_student/core/auth/auth_repository.dart';

/// What the server says no with: `{ error: { message, code } }`.
class ApiRefusal {
  const ApiRefusal(this.status, this.message, {this.code});

  final int status;
  final String message;
  final String? code;
}

/// Answers each path in [answers], and any other path with an empty list. A
/// [Future] answers when it completes, and [fails] is an error from the server.
class ApiStandIn implements HttpClientAdapter {
  ApiStandIn(this.answers);

  static const fails = Object();

  final Map<String, Object?> answers;
  final asked = <String>[];

  /// The last thing sent to each path.
  final sent = <String, Object?>{};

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
    sent[options.path] = options.data;
    final answer = answers.containsKey(options.path)
        ? answers[options.path]
        : <Object>[];
    final data = answer is Future ? await answer : answer;
    final (status, body) = switch (data) {
      ApiRefusal(:final status, :final message, :final code) => (
        status,
        {
          'error': {'message': message, 'code': ?code},
        },
      ),
      _ when identical(data, fails) => (500, null),
      _ => (200, {'data': data}),
    };
    return ResponseBody.fromString(
      jsonEncode(body),
      status,
      headers: {
        Headers.contentTypeHeader: [Headers.jsonContentType],
      },
    );
  }

  @override
  void close({bool force = false}) {}
}
