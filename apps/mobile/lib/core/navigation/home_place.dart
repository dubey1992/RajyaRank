import 'package:flutter/widgets.dart';
import 'package:go_router/go_router.dart';

import '../i18n/i18n.dart';
import 'student_menu.dart';

/// The bottom bar, in the order of studentBottomTabs() in packages/contracts.
enum HomeTab { home, learn, tutor, practice, me }

/// Every page that shows the bottom bar. Learn and Practice have several, in
/// a strip. The paths are the website's, so a link opens the same page in both.
enum HomePlace {
  home(HomeTab.home, '/dashboard'),
  subjects(HomeTab.learn, '/my-subjects'),
  studyPlan(HomeTab.learn, '/study-plan'),
  courses(HomeTab.learn, '/my-courses'),
  tutor(HomeTab.tutor, '/tutor'),
  myTests(HomeTab.practice, '/my-quizzes'),
  revision(HomeTab.practice, '/revision'),
  pastPapers(HomeTab.practice, '/pyq'),
  tests(HomeTab.practice, '/tests'),
  me(HomeTab.me, '/account');

  const HomePlace(this.tab, this.path);

  final HomeTab tab;
  final String path;

  static HomePlace? at(String path) =>
      values.where((place) => place.path == path).firstOrNull;

  /// In the strip and, when a tab has any, in the bottom bar.
  bool isShown(StudentMenu menu) => switch (this) {
    home || me => true,
    subjects => menu.shows('my-subjects'),
    studyPlan => menu.shows('study-plan'),
    // Live classes are under Courses, so either one keeps it.
    courses => menu.shows('my-courses') || menu.shows('live-classes'),
    tutor => menu.shows('tutor'),
    myTests => menu.shows('my-quizzes'),
    revision => menu.shows('revision'),
    pastPapers => menu.shows('pyq'),
    tests => menu.tests,
  };

  /// A link may open a page the age group's menu leaves out, but never the
  /// institute's tests for a student with no institute.
  HomePlace openFor(StudentMenu menu) =>
      this == tests && !menu.tests ? firstOf(tab, menu) ?? home : this;

  /// The page a tab opens on. Null when the tab has nothing for this student.
  static HomePlace? firstOf(HomeTab tab, StudentMenu menu) => values
      .where((place) => place.tab == tab && place.isShown(menu))
      .firstOrNull;

  /// The word in the strip.
  String get label => switch (this) {
    home => tr('Home'),
    subjects => tr('My subjects'),
    studyPlan => tr('Study plan'),
    courses => tr('Courses'),
    tutor => tr('Tutor'),
    myTests => tr('My tests'),
    revision => tr('Revision'),
    pastPapers => tr('Past papers'),
    tests => tr('Tests'),
    me => tr('Me'),
  };
}

/// Opens a page of the app from anywhere: one with the bottom bar takes the
/// place of what is on screen, any other goes on top with a back arrow.
void openPage(BuildContext context, String path) =>
    HomePlace.at(path) == null ? context.push(path) : context.go(path);
