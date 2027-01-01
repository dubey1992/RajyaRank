import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rajyarank_student/core/speech/speech_input.dart';
import 'package:rajyarank_student/features/study_plan/data/study_plan_models.dart';
import 'package:rajyarank_student/features/study_plan/data/study_plan_repository.dart';
import 'package:rajyarank_student/features/study_plan/presentation/custom_topics_screen.dart';

class _FakeRepository implements StudyPlanRepository {
  final saved = <({List<String> names, String? subject, bool spoken})>[];
  final oldWay = <String>[];

  @override
  Future<({int added, int skipped})> addMyTopics({
    required List<String> names,
    String? subject,
    String? chapter,
    required bool spoken,
  }) async {
    saved.add((names: names, subject: subject, spoken: spoken));
    return (added: names.length, skipped: 0);
  }

  @override
  Future<CustomTopicView> createCustomTopic({
    required String name,
    String? moduleName,
    String? noteText,
    String? resourceUrl,
    String? resourceLabel,
    int? estimatedMinutes,
  }) async {
    oldWay.add(name);
    return CustomTopicView.fromJson({'id': 't1', 'name': name});
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

/// Hears [words], or fails with [problem].
class _FakeSpeech implements SpeechInput {
  _FakeSpeech({this.words, this.problem});
  final String? words;
  final SpeechProblem? problem;

  @override
  Future<void> listen({
    required bool hindi,
    required void Function(String text) onText,
    required void Function(SpeechProblem problem) onProblem,
    required void Function() onEnd,
  }) async {
    words == null ? onProblem(problem!) : onText(words!);
    onEnd();
  }

  @override
  Future<void> stop() async {}

  @override
  void cancel() {}
}

Future<_FakeRepository> _open(WidgetTester tester, {required TopicFeatures features, SpeechInput? speech}) async {
  final repository = _FakeRepository();
  await tester.pumpWidget(
    ProviderScope(
      overrides: [
        studyPlanRepositoryProvider.overrideWithValue(repository),
        topicFeaturesProvider.overrideWith((ref) async => features),
        customTopicsProvider.overrideWith((ref) async => <CustomTopicView>[]),
        studyPlanAccessStatusProvider.overrideWith(
          (ref) async => StudyPlanAccessStatus(hasActiveSubscription: true, freeTopicLimit: 3, customTopicCount: 0),
        ),
        speechInputProvider.overrideWithValue(speech ?? _FakeSpeech(words: '')),
      ],
      child: const MaterialApp(home: Scaffold(body: CustomTopicsScreen())),
    ),
  );
  await tester.pumpAndSettle();
  await tester.tap(find.text('Add topic'));
  await tester.pumpAndSettle();
  return repository;
}

void main() {
  testWidgets('a spoken topic waits in the box, and is saved only when the student adds it', (tester) async {
    final repository = await _open(
      tester,
      features: (mySubjects: true, voice: true),
      speech: _FakeSpeech(words: 'Fractions'),
    );

    await tester.enterText(find.widgetWithText(TextField, 'Subject (optional)'), 'Maths');
    await tester.tap(find.text('Say a topic'));
    await tester.pumpAndSettle();
    expect(find.widgetWithText(TextField, 'Fractions'), findsOneWidget);
    expect(repository.saved, isEmpty);

    await tester.tap(find.widgetWithText(ElevatedButton, 'Add topic'));
    await tester.pumpAndSettle();
    expect(repository.saved.single.names, ['Fractions']);
    expect(repository.saved.single.subject, 'Maths');
    expect(repository.saved.single.spoken, isTrue);
    expect(find.text('1 added.'), findsOneWidget);
  });

  testWidgets('a blocked microphone says what to do, and typing still works', (tester) async {
    final repository = await _open(
      tester,
      features: (mySubjects: true, voice: true),
      speech: _FakeSpeech(problem: SpeechProblem.unavailable),
    );

    await tester.tap(find.text('Say a topic'));
    await tester.pumpAndSettle();
    expect(find.textContaining('Allow the microphone'), findsOneWidget);

    await tester.enterText(find.widgetWithText(TextField, 'Topic name'), 'Decimals');
    await tester.tap(find.widgetWithText(ElevatedButton, 'Add topic'));
    await tester.pumpAndSettle();
    expect(repository.saved.single.names, ['Decimals']);
    expect(repository.saved.single.spoken, isFalse);
  });

  testWidgets('with My subjects off the screen is as it was', (tester) async {
    final repository = await _open(tester, features: (mySubjects: false, voice: false));

    expect(find.text('Say a topic'), findsNothing);
    expect(find.widgetWithText(TextField, 'Subject (optional)'), findsNothing);
    await tester.enterText(find.widgetWithText(TextField, 'Topic name'), 'Decimals');
    await tester.tap(find.widgetWithText(ElevatedButton, 'Add topic'));
    await tester.pumpAndSettle();
    expect(repository.oldWay, ['Decimals']);
    expect(repository.saved, isEmpty);
  });
}
