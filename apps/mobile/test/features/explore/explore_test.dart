import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rajyarank_student/core/i18n/i18n.dart';
import 'package:rajyarank_student/features/auth/presentation/sign_in_screen.dart';
import 'package:rajyarank_student/features/courses/presentation/course_catalogue_screen.dart';
import 'package:rajyarank_student/features/explore/presentation/explore_sections.dart';

import '../../support/api_stand_in.dart';
import '../../support/layout_check.dart';
import '../../support/pictures.dart';
import '../../support/student_app.dart';

Map<String, Object?> _course(String id, String en, String hi, int students) => {
  'id': id,
  'code': id,
  'titleEn': en,
  'titleHi': hi,
  'orgName': 'Bright Academy',
  'avgRating': 4.5,
  'ratingCount': students,
  'enrollmentCount': students,
};

Map<String, Object?> _product(String courseId, int priceMinor) => {
  'id': 'p-$courseId',
  'code': 'P-$courseId',
  'titleEn': courseId,
  'titleHi': courseId,
  'kind': 'COURSE',
  'courseId': courseId,
  'priceMinor': priceMinor,
};

ApiStandIn _full() => ApiStandIn({
  '/platform-stats': {'students': 125430, 'institutes': 12, 'exams': 24},
  '/courses': [
    _course('c1', 'SSC CGL: complete course', 'SSC CGL: पूरा कोर्स', 3),
    _course('c2', 'Banking basics', 'बैंकिंग की शुरुआत', 40),
  ],
  '/products': [_product('c1', 49900), _product('c2', 0)],
  '/exams': [
    {'id': 'e1', 'code': 'SSC_CHSL', 'nameEn': 'SSC CHSL', 'nameHi': ''},
    {'id': 'e2', 'code': 'RRB_NTPC', 'nameEn': 'RRB NTPC', 'nameHi': ''},
    {'id': 'e3', 'code': 'OTHER', 'nameEn': 'Other exam', 'nameHi': ''},
  ],
  '/testimonials': [
    {
      'id': 't1',
      'quoteEn': 'The daily plan keeps me on track, even on busy days.',
      'quoteHi':
          'रोज़ का प्लान व्यस्त दिनों में भी मुझे सही रास्ते पर रखता है।',
      'studentName': 'Asha K.',
      'initials': 'AK',
      'examLabel': 'SSC CGL',
    },
    {
      'id': 't2',
      'quoteEn': 'Short videos.',
      'quoteHi': 'छोटे वीडियो।',
      'studentName': 'Ravi S.',
      'initials': 'RS',
      'examLabel': 'Railways',
    },
  ],
  '/current-affairs': [
    {
      'id': 'a1',
      'titleEn': 'New railway line opens in the north-east',
      'titleHi': 'पूर्वोत्तर में नई रेल लाइन शुरू',
      'category': 'National',
      'publishedAt': DateTime.now()
          .subtract(const Duration(days: 2, hours: 1))
          .toIso8601String(),
    },
  ],
  '/faqs': [
    {
      'id': 'f1',
      'questionEn': 'Is it really free to start?',
      'questionHi': 'क्या शुरू करना सच में मुफ़्त है?',
      'answerEn': 'Yes. No card is needed.',
      'answerHi': 'हाँ। कार्ड की ज़रूरत नहीं।',
    },
  ],
});

ApiStandIn _failing() => ApiStandIn({
  for (final path in _full().answers.keys) path: ApiStandIn.fails,
});

void main() {
  setUp(forgetStudent);
  tearDown(() => currentLanguage = AppLanguage.en);

  Future<void> open(WidgetTester tester, ApiStandIn api) async {
    await openStudentApp(tester, api, at: '/explore');
    tester.view.physicalSize = const Size(390, 4000);
    await settle(tester);
  }

  testWidgets('shows what the API has, most popular course first', (
    tester,
  ) async {
    await open(tester, _full());
    expect(find.text('1,25,400+'), findsOneWidget);
    expect(find.text('12+'), findsOneWidget);
    expect(find.text('20+'), findsOneWidget);
    expect(find.text('₹499'), findsOneWidget);
    expect(find.text('Free'), findsOneWidget);
    expect(
      tester.getTopLeft(find.text('Banking basics')).dy,
      lessThan(tester.getTopLeft(find.text('SSC CGL: complete course')).dy),
    );
    expect(find.text('SSC CGL'), findsNWidgets(2), reason: 'exam and student');
    expect(find.text('Other exam'), findsNothing);
    expect(find.text('National · 2d'), findsOneWidget);

    await tester.tap(find.text('Is it really free to start?'));
    await settle(tester);
    expect(find.text('Yes. No card is needed.'), findsOneWidget);
  });

  testWidgets('small numbers are left out', (tester) async {
    final api = _full()
      ..answers['/platform-stats'] = {
        'students': 99,
        'institutes': 4,
        'exams': 9,
      };
    await open(tester, api);
    expect(find.text('Active students'), findsNothing);
    expect(find.text('Partner institutes'), findsNothing);
    expect(find.text('Government exams'), findsNothing);
  });

  test('numbers are grouped the Indian way', () {
    expect(
      [
        for (final n in [5, 950, 1000, 99999, 125400, 12345678]) indianCount(n),
      ],
      ['5', '950', '1,000', '99,999', '1,25,400', '1,23,45,678'],
    );
  });

  testWidgets('with nothing published it says so', (tester) async {
    await open(tester, ApiStandIn({'/platform-stats': null}));
    expect(find.text('No courses live yet — check back soon.'), findsOneWidget);
    expect(
      find.text('Nothing published yet — check back soon.'),
      findsOneWidget,
    );
    expect(find.text('What students say'), findsNothing);
    expect(find.text('Common questions'), findsNothing);
    expect(find.text('Prepare for'), findsNothing);
  });

  testWidgets('a failure can be tried again', (tester) async {
    final api = _failing();
    await open(tester, api);
    expect(find.text("Couldn't load courses."), findsOneWidget);
    expect(find.text("Couldn't load current affairs."), findsOneWidget);

    api.answers.addAll(_full().answers);
    await tester.tap(find.text('Try again').first);
    await settle(tester);
    expect(find.text('Banking basics'), findsOneWidget);
    expect(find.text('What students say'), findsOneWidget);
    expect(find.text('Try again'), findsNothing);
  });

  testWidgets('search opens the courses, and Sign in opens sign in', (
    tester,
  ) async {
    await open(tester, _full());
    await tester.tap(find.text('Search UPSC, SSC, State PCS…'));
    await settle(tester);
    expect(find.byType(CourseCatalogueScreen), findsOneWidget);

    await open(tester, _full());
    await tester.tap(find.text('Sign in'));
    await settle(tester);
    expect(find.byType(SignInScreen), findsOneWidget);
  });

  test('has no emoji and promises no mock tests', () {
    final emoji = RegExp(
      r'[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]',
      unicode: true,
    );
    for (final file in Directory(
      'lib/features/explore',
    ).listSync(recursive: true).whereType<File>()) {
      final text = file.readAsStringSync();
      expect(text, isNot(contains(emoji)), reason: file.path);
      for (final said in RegExp(r"'[^'\n]*'").allMatches(text)) {
        expect(
          said[0]!.toLowerCase(),
          isNot(contains('mock')),
          reason: file.path,
        );
      }
    }
  });

  for (final (name, api) in [
    ('full', _full()),
    ('failed', _failing()),
    ('empty', ApiStandIn({'/platform-stats': null})),
  ]) {
    testWidgets('$name: good layout', (tester) async {
      await expectGoodLayout(
        tester,
        () => const StudentApp(at: '/explore'),
        overrides: [api.asOverride],
      );
      await savePictures(
        tester,
        'ap03-explore-$name',
        () => const StudentApp(at: '/explore'),
        overrides: [api.asOverride],
      );
    });
  }

  for (final (part, heading) in [
    (2, 'Popular courses'),
    (3, 'From current affairs'),
  ]) {
    testWidgets('pictures of part $part', (tester) async {
      await savePictures(
        tester,
        'ap03-explore-part$part',
        () => const StudentApp(at: '/explore'),
        overrides: [_full().asOverride],
        open: (tester) async {
          await settle(tester);
          await Scrollable.ensureVisible(
            tester.element(find.text(tr(heading))),
          );
        },
      );
    });
  }
}
