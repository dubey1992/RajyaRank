import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../i18n/i18n.dart';
import '../../features/courses/presentation/my_courses_screen.dart';
import '../../features/dashboard/presentation/dashboard_screen.dart';
import '../../features/revision/presentation/revision_screen.dart';
import '../../features/study_plan/presentation/study_plan_screen.dart';
import '../../features/tests/presentation/test_catalogue_screen.dart';
import '../theme/app_theme.dart';
import 'student_menu.dart';

/// Lets a widget inside one tab (e.g. a dashboard "View study plan" button)
/// switch to another tab, since tabs aren't separate go_router routes — see
/// [HomeShell]'s class doc for why. The numbers are places in [HomeShell]'s
/// list of tabs and stay the same when a tab is hidden.
final homeTabIndexProvider = StateProvider<int>((ref) => 0);

/// The tabs that make up the signed-in home experience; Tests is for an
/// institute's students only, and the student's age group can hide any tab but
/// Home. Each tab owns
/// its own `Scaffold`/`AppBar` — nesting inside this shell's bottom nav bar
/// is deliberate over a go_router `StatefulShellRoute` to keep the M2 surface
/// area small; course-detail and lesson-player push on top as full screens.
class HomeShell extends ConsumerWidget {
  const HomeShell({super.key});

  static const _testsTab = 2;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    // Hidden until the answer is known, so the tab never appears and goes.
    final menu = ref.watch(studentMenuProvider).valueOrNull;
    final showTests = (menu?.tests ?? false) && menu.shows('tests');
    final inMenu = [true, menu.shows('my-courses'), showTests, menu.shows('study-plan'), menu.shows('revision')];
    final tabs = [
      for (var i = 0; i < inMenu.length; i++)
        if (inMenu[i]) i,
    ];
    // A button elsewhere can still open a page the age group's menu leaves
    // out, as long as there is a bar to leave it by.
    final chosen = ref.watch(homeTabIndexProvider);
    final index = tabs.length < 2 || (chosen == _testsTab && !showTests) ? 0 : chosen;
    Widget page(int i, Widget screen) => inMenu[i] || index == i ? screen : const SizedBox.shrink();
    return Scaffold(
      body: IndexedStack(
        index: index,
        children: [
          const DashboardScreen(),
          page(1, const MyCoursesScreen()),
          page(_testsTab, const TestCatalogueScreen()),
          page(3, const StudyPlanScreen()),
          page(4, const RevisionScreen()),
        ],
      ),
      bottomNavigationBar: tabs.length < 2 ? null : NavigationBar(
        selectedIndex: tabs.contains(index) ? tabs.indexOf(index) : 0,
        onDestinationSelected: (i) =>
            ref.read(homeTabIndexProvider.notifier).state = tabs[i],
        backgroundColor: Colors.white,
        indicatorColor: AppColors.navy100,
        destinations: [
          NavigationDestination(
            icon: Icon(Icons.home_outlined),
            selectedIcon: Icon(Icons.home, color: AppColors.navy900),
            label: tr('Home'),
          ),
          if (inMenu[1]) NavigationDestination(
            icon: Icon(Icons.menu_book_outlined),
            selectedIcon: Icon(Icons.menu_book, color: AppColors.navy900),
            label: tr('Courses'),
          ),
          if (showTests)
            NavigationDestination(
              icon: Icon(Icons.quiz_outlined),
              selectedIcon: Icon(Icons.quiz, color: AppColors.navy900),
              label: tr('Tests'),
            ),
          if (inMenu[3]) NavigationDestination(
            icon: Icon(Icons.event_note_outlined),
            selectedIcon: Icon(Icons.event_note, color: AppColors.navy900),
            label: tr('Study Plan'),
          ),
          if (inMenu[4]) NavigationDestination(
            icon: Icon(Icons.bookmark_outline),
            selectedIcon: Icon(Icons.bookmark, color: AppColors.navy900),
            label: tr('Revision'),
          ),
        ],
      ),
    );
  }
}
