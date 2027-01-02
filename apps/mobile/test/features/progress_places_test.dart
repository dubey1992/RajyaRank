import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rajyarank_student/core/i18n/i18n.dart';
import 'package:rajyarank_student/core/widgets/empty_state.dart';
import 'package:rajyarank_student/features/live_classes/presentation/widgets/live_class_banner.dart';
import 'package:rajyarank_student/features/revision/presentation/widgets/mistakes_card.dart';
import 'package:rajyarank_student/features/revision/presentation/widgets/readiness_card.dart';
import 'package:rajyarank_student/features/study_plan/presentation/widgets/study_numbers.dart';

import '../support/api_stand_in.dart';
import '../support/layout_check.dart';
import '../support/pictures.dart';
import '../support/student_app.dart';

Map<String, Object?> _item(String id, String kind, String en, String hi) => {
  'id': id,
  'kind': kind,
  'status': 'PENDING',
  'titleEn': en,
  'titleHi': hi,
  'estimatedMinutes': 15,
};

final _drill = {
  ..._item('p2', 'MISTAKE_DRILL', 'Seating arrangement', 'बैठक व्यवस्था'),
  'triggerMistakeType': 'GUESSING',
};

/// A student with something in every block that was on Home.
ApiStandIn _busyStudent() {
  final api = studentApi(studentMe(institute: true));
  api.answers['/student/dashboard'] = {
    ...api.answers['/student/dashboard']! as Map<String, Object?>,
    'weeklyGoal': {'targetMinutes': 300, 'doneMinutes': 95},
    'stats': {'coursePercent': 40, 'lessonsCompleted': 12, 'lessonsTotal': 30},
  };
  api.answers.addAll({
    '/student/readiness': {
      'available': true,
      'score': 62,
      'breakdown': {
        'conceptMastery': 70,
        'syllabusCoverage': 45,
        'revisionRetention': 60,
        'testEfficiency': 64,
        'consistency': 57,
      },
    },
    '/student/mistake-dna': {
      'available': true,
      'windowDays': 14,
      'totalWrong': 10,
      'byType': [
        {'type': 'CONCEPT_GAP', 'count': 6, 'percent': 60},
        {'type': 'GUESSING', 'count': 4, 'percent': 40},
      ],
    },
    '/student/weak-topics': [
      {
        'id': 't1',
        'kind': 'topic',
        'nameEn': 'Percentage',
        'nameHi': 'प्रतिशत',
        'correct': 2,
        'total': 5,
        'accuracy': 40,
      },
    ],
    '/student/study-plan/week': <Object>[
      for (var day = 1; day <= 7; day++)
        {
          'date': '2027-01-0$day',
          'items': [
            if (day == 1) ...[
              _item('p1', 'CUSTOM', 'Profit and loss', 'लाभ और हानि'),
              _drill,
            ],
          ],
        },
    ],
    '/student/courses': [
      {
        'courseId': 'c1',
        'titleEn': 'SBI PO: complete course',
        'titleHi': 'SBI PO: पूरा कोर्स',
        'lessonsCompleted': 12,
        'lessonsTotal': 30,
        'percentComplete': 40,
      },
    ],
    '/student/live-classes/upcoming': [
      {
        'id': 'l1',
        'courseTitleEn': 'SBI PO',
        'courseTitleHi': 'SBI PO',
        'titleEn': 'Data interpretation',
        'titleHi': 'डेटा इंटरप्रिटेशन',
        'startsAt': '2027-01-01T12:00:00.000Z',
        'durationMinutes': 60,
        'phase': 'LIVE_NOW',
      },
    ],
  });
  return api;
}

void main() {
  setUp(rememberStudent);
  tearDown(() => currentLanguage = AppLanguage.en);

  Future<void> press(WidgetTester tester, String text) async {
    final button = find.text(tr(text));
    await tester.dragUntilVisible(
      button,
      find.byType(ListView).hitTestable().last,
      const Offset(0, -150),
    );
    await tester.ensureVisible(button);
    await tester.pump();
    await tester.tap(button);
  }

  for (final (name, at, sheet) in [
    ('revision', '/revision', null),
    ('readiness-sheet', '/revision', 'How is this calculated?'),
    ('coach-sheet', '/revision', '3-day Mistake Coach →'),
    ('study-plan', '/study-plan', null),
    ('courses', '/my-courses', null),
  ]) {
    testWidgets('$name with data: good layout', (tester) async {
      final overrides = <Override>[_busyStudent().asOverride];
      Future<void> open(WidgetTester tester) async {
        if (sheet != null) await press(tester, sheet);
      }

      await expectGoodLayout(
        tester,
        () => StudentApp(at: at),
        overrides: overrides,
        open: open,
      );
      await savePictures(
        tester,
        'ap04-$name',
        () => StudentApp(at: at),
        overrides: overrides,
        open: open,
      );
      // The moved blocks are below the first 844 on some phones.
      if (sheet == null) {
        await savePictures(
          tester,
          'ap04-$name-end',
          () => StudentApp(at: at),
          overrides: overrides,
          open: (tester) => tester.drag(
            find.byType(ListView).hitTestable().last,
            const Offset(0, -2000),
          ),
        );
      }
    });
  }

  testWidgets('each block that left Home has its new place', (tester) async {
    await openStudentApp(tester, _busyStudent());
    expect(find.byType(ReadinessCard), findsNothing);
    expect(find.byType(MistakesCard), findsNothing);
    expect(find.byType(StudyNumbers), findsNothing);

    await openStudentApp(tester, _busyStudent(), at: '/revision');
    expect(find.text('Am I ready?'), findsOneWidget);
    expect(find.text('62%'), findsOneWidget);
    expect(find.text('6 · 60%'), findsOneWidget);

    await openStudentApp(tester, _busyStudent(), at: '/study-plan');
    expect(find.text('95 of 300 min'), findsOneWidget);
    expect(find.text('3-day streak'), findsOneWidget);
    expect(find.text('95 min'), findsOneWidget);
    expect(find.text('64%'), findsOneWidget);

    await openStudentApp(tester, _busyStudent(), at: '/my-courses');
    expect(find.byType(LiveClassBanner), findsOneWidget);
    expect(find.text('Data interpretation'), findsOneWidget);
  });

  testWidgets('a weak topic shows the accuracy the server sent', (
    tester,
  ) async {
    await openStudentApp(tester, _busyStudent(), at: '/revision');
    expect(find.text('40% accuracy'), findsOneWidget);
  });

  testWidgets('Revision: a failed block leaves no empty card', (tester) async {
    final api = _busyStudent();
    api.answers['/student/readiness'] = ApiStandIn.fails;
    await openStudentApp(tester, api, at: '/revision');
    expect(find.text('Exam readiness'), findsNothing);
    expect(find.text('Mistake DNA'), findsOneWidget);
    expect(find.text('Percentage'), findsOneWidget);
  });

  testWidgets('Study plan: the plan and the numbers fail apart', (
    tester,
  ) async {
    var api = _busyStudent();
    api.answers['/student/dashboard'] = ApiStandIn.fails;
    await openStudentApp(tester, api, at: '/study-plan');
    expect(find.text('Profit and loss'), findsOneWidget);
    expect(find.text('Your progress'), findsNothing);

    api = _busyStudent();
    final week = api.answers['/student/study-plan/week'];
    api.answers['/student/study-plan/week'] = ApiStandIn.fails;
    await openStudentApp(tester, api, at: '/study-plan');
    expect(find.byType(ErrorState), findsOneWidget);
    expect(find.text('3-day streak'), findsOneWidget);

    api.answers['/student/study-plan/week'] = week;
    await tester.tap(find.text('Try again'));
    await settle(tester);
    expect(find.text('Profit and loss'), findsOneWidget);
  });

  testWidgets('To revise is a dash until it is known', (tester) async {
    final api = _busyStudent();
    api.answers['/student/weak-topics'] = ApiStandIn.fails;
    await openStudentApp(tester, api, at: '/study-plan');
    expect(find.text('—'), findsOneWidget);
  });

  testWidgets('an empty day still shows the numbers', (tester) async {
    await openStudentApp(tester, _busyStudent(), at: '/study-plan');
    await tester.tap(find.text('7'));
    await settle(tester);
    expect(find.text('Nothing planned for this day.'), findsOneWidget);
    expect(find.text('3-day streak'), findsOneWidget);
  });

  testWidgets('a tick asks for the plan and the numbers again', (tester) async {
    final api = _busyStudent();
    await openStudentApp(tester, api, at: '/study-plan');
    int asked(String path) => api.asked.where((one) => one == path).length;
    final before = asked('/student/study-plan/week');
    final numbers = asked('/student/dashboard');

    // The server moves the next item up, so a card must not keep the tick of
    // the one that was there before.
    (api.answers['/student/study-plan/week']! as List)[0] = {
      'date': '2027-01-01',
      'items': [_drill],
    };
    await tester.tap(find.text('Done').first);
    await settle(tester);
    expect(asked('/student/study-plan/week'), before + 1);
    expect(asked('/student/dashboard'), numbers + 1);
    expect(find.text('Seating arrangement'), findsOneWidget);
    expect(find.text('Pending'), findsOneWidget);
  });

  testWidgets('Courses: no course or a failed list keeps the live class', (
    tester,
  ) async {
    final api = _busyStudent();
    api.answers['/student/courses'] = ApiStandIn.fails;
    await openStudentApp(tester, api, at: '/my-courses');
    expect(find.byType(ErrorState), findsOneWidget);
    expect(find.text('Data interpretation'), findsOneWidget);

    api.answers['/student/courses'] = <Object>[];
    await tester.tap(find.text('Try again'));
    await settle(tester);
    expect(find.byType(EmptyState), findsOneWidget);
    expect(find.text('Data interpretation'), findsOneWidget);
  });
}
