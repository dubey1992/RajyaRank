import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:rajyarank_student/core/i18n/i18n.dart';
import 'package:rajyarank_student/core/navigation/home_place.dart';
import 'package:rajyarank_student/core/navigation/student_me.dart';
import 'package:rajyarank_student/core/navigation/student_menu.dart';

import '../../support/student_app.dart';

StudentMenu _menu(Map<String, Object?> me) =>
    StudentMenu(StudentMe.fromJson(me.cast<String, dynamic>()));

List<String> _paths(StudentMenu menu) => [
  for (final group in studentNavGroups(menu))
    for (final item in group.items) item.path,
];

void main() {
  tearDown(() => currentLanguage = AppLanguage.en);

  final institute = _menu(studentMe(institute: true));

  // packages/contracts/src/student-menu.ts is the one list of the menu. The
  // app can't import it, so this reads it.
  group('the menu is the website’s', () {
    final source = File(
      '../../packages/contracts/src/student-menu.ts',
    ).readAsStringSync();
    String part(String from, String to) =>
        source.substring(source.indexOf(from), source.indexOf(to));
    final groups = part(
      'export function studentNavGroups',
      'export function studentFooterLinks',
    );
    final footer = part(
      'export function studentFooterLinks',
      'export function studentBottomTabs',
    );
    final tabs = source.substring(
      source.indexOf('export function studentBottomTabs'),
    );
    final words = RegExp(r"labelHi: '([^']+)',\s*labelEn: '([^']+)'");
    final links = RegExp(
      r"href: '([^']+)', labelHi: '([^']+)', labelEn: '([^']+)'",
    );

    for (final language in AppLanguage.values) {
      final word = language == AppLanguage.hi ? 1 : 2;
      test('the same words in the same order (${language.name})', () {
        currentLanguage = language;
        expect(
          [
            for (final group in studentNavGroups(institute)) ...[
              group.label,
              for (final item in group.items) item.label,
            ],
          ],
          [
            for (final match in words.allMatches(groups))
              // AP-13 adds the page for these.
              if (match[2] != 'Exam notices') match[word],
          ],
        );
        expect(
          [for (final item in studentFooterLinks(institute)) item.label],
          [for (final match in words.allMatches(footer)) match[word]],
        );
        expect(
          [
            tr('Home'),
            tr('Learn'),
            tr('Tutor'),
            tr('Practice'),
            tr('Me'),
          ],
          [for (final match in words.allMatches(tabs)) match[word]],
        );
      });
    }

    test('the same links', () {
      expect(_paths(institute), [
        for (final match in links.allMatches(groups))
          if (match[3] != 'Exam notices') match[1],
      ]);
    });
  });

  test('Tests and My batch are for an institute’s students', () {
    final independent = _menu(studentMe());
    expect(_paths(independent), isNot(contains('/tests')));
    expect(_paths(independent), isNot(contains('/my-batch')));
    expect(HomePlace.tests.isShown(independent), isFalse);
    expect(HomePlace.tests.openFor(independent), HomePlace.myTests);

    expect(_paths(institute), containsAll(['/tests', '/my-batch']));
    expect(HomePlace.tests.openFor(institute), HomePlace.tests);
  });

  test('before the first answer they are hidden, and the rest is shown', () {
    const unknown = StudentMenu(null);
    expect(_paths(unknown), hasLength(10));
    expect(_paths(unknown), isNot(contains('/tests')));
    expect(_paths(unknown), isNot(contains('/my-batch')));
  });

  test('a page that is switched off has no menu item', () {
    final older = _menu(studentMe(known: ['my_subjects']));
    expect(_paths(older), isNot(contains('/tutor')));
    expect(_paths(older), contains('/my-subjects'));
    expect(
      _paths(_menu(studentMe(paused: ['my_subjects']))),
      isNot(contains('/my-subjects')),
    );
  });

  test('the age group hides items, and a tab with none left', () {
    final young = _menu(
      studentMe(
        institute: true,
        visible: ['my-subjects', 'study-plan', 'live-classes'],
      ),
    );
    expect(_paths(young), ['/my-subjects', '/study-plan', '/live-classes']);
    expect(
      [for (final item in studentFooterLinks(young)) item.path],
      ['/account', '/support'],
      reason: 'never Profile and settings or Help',
    );
    expect(HomePlace.firstOf(HomeTab.practice, young), isNull);
    expect(HomePlace.firstOf(HomeTab.tutor, young), isNull);
    expect(
      HomePlace.courses.isShown(young),
      isTrue,
      reason: 'live classes are under Courses',
    );
  });
}
