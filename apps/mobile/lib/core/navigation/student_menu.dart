import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../i18n/i18n.dart';
import 'student_me.dart';

/// What this student's menu shows. It decides what is shown, never what the
/// API allows.
class StudentMenu {
  const StudentMenu(this._me);
  final StudentMe? _me;

  /// For an institute's students only, so hidden until we know.
  bool get tests => (_me?.tests ?? false) && shows('tests');
  bool get myBatch => (_me?.myBatch ?? false) && shows('my-batch');

  /// Whether the student's age group sees [key], a StudentMenuItemKey from
  /// packages/contracts.
  bool shows(String key) => _me?.visibleKeys?.contains(key) ?? true;

  bool isOff(String feature) => _me?.isOff(feature) ?? false;
}

final studentMenuProvider = Provider<StudentMenu>(
  (ref) => StudentMenu(ref.watch(studentMeProvider.select((s) => s.me))),
);

/// A line of the ☰ menu. [institute] marks what comes from an institute.
typedef MenuItem = ({String label, String path, bool institute});

typedef MenuGroup = ({String label, List<MenuItem> items});

/// studentNavGroups() in packages/contracts/src/student-menu.ts: the same
/// groups, words, order and rules. Exam notices join them in AP-13.
List<MenuGroup> studentNavGroups(StudentMenu menu) {
  List<MenuItem> keep(List<(bool, MenuItem)> all) => [
    for (final (shown, item) in all)
      if (shown) item,
  ];
  final groups = <MenuGroup>[
    (
      label: tr('Learn'),
      items: keep([
        (
          menu.shows('my-subjects') && !menu.isOff('my_subjects'),
          _item(tr('My subjects'), '/my-subjects'),
        ),
        (menu.shows('study-plan'), _item(tr('Study plan'), '/study-plan')),
        (menu.shows('my-courses'), _item(tr('My courses'), '/my-courses')),
        (
          menu.shows('live-classes'),
          _item(tr('Live classes'), '/live-classes'),
        ),
      ]),
    ),
    (
      label: tr('Practice'),
      items: keep([
        (
          menu.shows('my-quizzes'),
          _item(tr('My practice tests'), '/my-quizzes'),
        ),
        (menu.shows('revision'), _item(tr('Revision'), '/revision')),
        (menu.shows('pyq'), _item(tr('Previous year papers'), '/pyq')),
        (menu.tests, _item(tr('Tests'), '/tests', institute: true)),
      ]),
    ),
    (
      label: tr('Ask'),
      items: keep([
        (
          menu.shows('tutor') && !menu.isOff('student_tutor'),
          _item(tr('RajyaRank AI Tutor'), '/tutor'),
        ),
        (menu.shows('doubts'), _item(tr('My doubts'), '/doubts')),
      ]),
    ),
    (
      label: tr('Updates'),
      items: keep([
        (
          menu.shows('current-affairs'),
          _item(tr('Current affairs'), '/current-affairs'),
        ),
        (menu.myBatch, _item(tr('My batch'), '/my-batch', institute: true)),
      ]),
    ),
  ];
  return [
    for (final group in groups)
      if (group.items.isNotEmpty) group,
  ];
}

/// studentFooterLinks() in the same file. "All features" opens the app's own
/// list; the app's /explore is the page for signed-out visitors.
List<MenuItem> studentFooterLinks(StudentMenu menu) => [
  if (menu.shows('my-plan')) _item(tr('My plan'), '/account'),
  _item(tr('Profile and settings'), '/account'),
  _item(tr('Help'), '/support'),
  if (menu.shows('explore')) _item(tr('All features'), '/all-features'),
];

MenuItem _item(String label, String path, {bool institute = false}) =>
    (label: label, path: path, institute: institute);
