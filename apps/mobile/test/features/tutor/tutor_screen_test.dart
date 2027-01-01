import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rajyarank_student/core/navigation/student_menu.dart';
import 'package:rajyarank_student/features/tutor/data/tutor_models.dart';
import 'package:rajyarank_student/features/tutor/data/tutor_repository.dart';
import 'package:rajyarank_student/features/tutor/presentation/tutor_screen.dart';

/// Builds the same `{ error: { message } }` envelope
/// apps/api/src/common/filters/all-exceptions.filter.ts sends, so
/// [apiErrorMessage] (core/auth/auth_repository.dart) extracts exactly what
/// a real failed call would surface — the point of these tests is that the
/// app shows the server's own wording verbatim, same as the web client.
DioException _serverError(String message) {
  final options = RequestOptions(path: '/agent/chat');
  return DioException(
    requestOptions: options,
    response: Response(
      requestOptions: options,
      statusCode: 409,
      data: {
        'error': {'message': message},
      },
    ),
  );
}

class _FakeTutorRepository implements TutorRepository {
  _FakeTutorRepository({this.status, this.chatError, this.chatResult});

  final TutorStatus? status;
  final DioException? chatError;
  final TutorChatResult? chatResult;

  @override
  Future<TutorStatus> getStatus() async {
    final s = status;
    if (s == null) throw _serverError('unused');
    return s;
  }

  @override
  Future<TutorChatResult> sendMessage({String? chatId, required String message}) async {
    final error = chatError;
    if (error != null) throw error;
    return chatResult!;
  }

  @override
  Future<SyllabusDraftView> getSyllabusDraft(String id) => throw UnimplementedError();

  @override
  Future<SavedTopicsResult> saveSyllabusDraft(String id, List<SyllabusTopicView> topics) =>
      throw UnimplementedError();

  @override
  Future<BuiltPlanPreview> previewPlan({required String until, required int minutesPerDay}) =>
      throw UnimplementedError();

  @override
  Future<void> usePlan({required String until, required int minutesPerDay}) => throw UnimplementedError();
}

Future<void> _pumpTutorScreen(WidgetTester tester, TutorRepository repository) async {
  await tester.pumpWidget(
    ProviderScope(
      overrides: [
        tutorRepositoryProvider.overrideWithValue(repository),
        studentMenuProvider.overrideWithValue(const StudentMenu(null)),
      ],
      child: const MaterialApp(home: Scaffold(body: TutorScreen())),
    ),
  );
  await tester.pumpAndSettle();
}

Future<void> _askQuestion(WidgetTester tester, String question) async {
  await tester.enterText(find.byType(TextField), question);
  await tester.tap(find.byIcon(Icons.send));
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('answer: shows the tutor reply and the daily-cap banner', (tester) async {
    await _pumpTutorScreen(
      tester,
      _FakeTutorRepository(
        status: TutorStatus(dailyCap: 5, usedToday: 1, remainingToday: 4),
        chatResult: TutorChatResult(chatId: 'c1', reply: 'Right to Equality means...', cards: const []),
      ),
    );

    expect(find.text('4 of 5 questions left today'), findsOneWidget);

    await _askQuestion(tester, 'What is Right to Equality?');

    expect(find.text('What is Right to Equality?'), findsOneWidget);
    expect(find.text('Right to Equality means...'), findsOneWidget);
  });

  testWidgets('cap reached: shows the fixed "resting until tomorrow" message', (tester) async {
    await _pumpTutorScreen(
      tester,
      _FakeTutorRepository(
        status: TutorStatus(dailyCap: 5, usedToday: 5, remainingToday: 0),
        chatError: _serverError("You've used today's tutor questions. The coach is resting until tomorrow."),
      ),
    );

    await _askQuestion(tester, 'One more question?');

    expect(
      find.text("You've used today's tutor questions. The coach is resting until tomorrow."),
      findsOneWidget,
    );
  });

  testWidgets('off during a timed test: shows the fixed conflict message', (tester) async {
    await _pumpTutorScreen(
      tester,
      _FakeTutorRepository(
        chatError: _serverError('The coach is off while a timed test is running.'),
      ),
    );

    await _askQuestion(tester, 'Help with this question');

    expect(find.text('The coach is off while a timed test is running.'), findsOneWidget);
  });

  testWidgets('key missing: shows the "not available yet" message', (tester) async {
    await _pumpTutorScreen(
      tester,
      _FakeTutorRepository(
        chatError: _serverError('The AI assistant is not available yet.'),
      ),
    );

    await _askQuestion(tester, 'Hello?');

    expect(find.text('The AI assistant is not available yet.'), findsOneWidget);
  });

  testWidgets('a web link in a reply can be tapped, and the words stay as sent', (tester) async {
    const reply = 'See this.\n\nSources:\n- BPSC: https://bpsc.bihar.gov.in/n.pdf (read on 25 Dec 2026)';
    await _pumpTutorScreen(
      tester,
      _FakeTutorRepository(
        status: TutorStatus(dailyCap: 5, usedToday: 1, remainingToday: 4),
        chatResult: TutorChatResult(chatId: 'c1', reply: reply, cards: const []),
      ),
    );
    await _askQuestion(tester, 'BPSC fee?');

    expect(find.text(reply), findsOneWidget);
    final links = <String>[];
    tester.widget<Text>(find.text(reply)).textSpan!.visitChildren((span) {
      if (span is TextSpan && span.recognizer != null) links.add(span.text!);
      return true;
    });
    expect(links, ['https://bpsc.bihar.gov.in/n.pdf']);
  });
}
