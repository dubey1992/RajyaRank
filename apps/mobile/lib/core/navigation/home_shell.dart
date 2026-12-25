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
/// institute's students only. Each tab owns
/// its own `Scaffold`/`AppBar` — nesting inside this shell's bottom nav bar
/// is deliberate over a go_router `StatefulShellRoute` to keep the M2 surface
/// area small; course-detail and lesson-player push on top as full screens.
class HomeShell extends ConsumerWidget {
  const HomeShell({super.key});

  static const _testsTab = 2;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    // Hidden until the answer is known, so the tab never appears and goes.
    final showTests = ref.watch(studentMenuProvider).valueOrNull?.tests ?? false;
    final tabs = [
      for (var i = 0; i < 5; i++)
        if (i != _testsTab || showTests) i,
    ];
    final chosen = ref.watch(homeTabIndexProvider);
    final index = tabs.contains(chosen) ? chosen : 0;
    return Scaffold(
      body: IndexedStack(
        index: index,
        children: [
          const DashboardScreen(),
          const MyCoursesScreen(),
          showTests ? const TestCatalogueScreen() : const SizedBox.shrink(),
          const StudyPlanScreen(),
          const RevisionScreen(),
        ],
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: tabs.indexOf(index),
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
          NavigationDestination(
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
          NavigationDestination(
            icon: Icon(Icons.event_note_outlined),
            selectedIcon: Icon(Icons.event_note, color: AppColors.navy900),
            label: tr('Study Plan'),
          ),
          NavigationDestination(
            icon: Icon(Icons.bookmark_outline),
            selectedIcon: Icon(Icons.bookmark, color: AppColors.navy900),
            label: tr('Revision'),
          ),
        ],
      ),
    );
  }
}
