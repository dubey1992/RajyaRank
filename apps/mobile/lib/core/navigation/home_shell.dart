import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../features/account/presentation/account_screen.dart';
import '../../features/courses/presentation/my_courses_screen.dart';
import '../../features/dashboard/presentation/dashboard_screen.dart';
import '../../features/my_quizzes/presentation/my_quizzes_screen.dart';
import '../../features/notifications/data/notification_repository.dart';
import '../../features/pyq/presentation/pyq_screen.dart';
import '../../features/revision/presentation/revision_screen.dart';
import '../../features/study_plan/presentation/custom_topics_screen.dart';
import '../../features/study_plan/presentation/study_plan_screen.dart';
import '../../features/tests/presentation/test_catalogue_screen.dart';
import '../../features/tutor/presentation/tutor_screen.dart';
import '../i18n/i18n.dart';
import '../theme/app_theme.dart';
import '../widgets/app_logo.dart';
import '../widgets/app_tab_strip.dart';
import 'home_place.dart';
import 'menu_drawer.dart';
import 'menu_problem.dart';
import 'student_menu.dart';

/// The top bar, the ☰ menu and the bottom bar around every [HomePlace]. The
/// router keeps one of these for all of them, so a page keeps its scroll and
/// what was typed while the student looks at another one.
class HomeShell extends ConsumerStatefulWidget {
  const HomeShell({super.key, this.place = HomePlace.home});

  final HomePlace place;

  @override
  ConsumerState<HomeShell> createState() => _HomeShellState();
}

class _HomeShellState extends ConsumerState<HomeShell> {
  final _scaffold = GlobalKey<ScaffoldState>();

  /// Pages are built, and ask the API, when they are first opened.
  final _opened = <HomePlace>{};

  /// Where the student was in each tab.
  final _last = <HomeTab, HomePlace>{};
  bool _menuOpen = false;

  @override
  Widget build(BuildContext context) {
    final menu = ref.watch(studentMenuProvider);
    final place = widget.place.openFor(menu);
    _opened.add(place);
    _last[place.tab] = place;

    final strip = [
      for (final other in HomePlace.values)
        if (other.tab == place.tab && (other.isShown(menu) || other == place))
          (value: other, label: other.label),
    ];
    final onTop = !(ModalRoute.of(context)?.isFirst ?? true);

    return PopScope(
      // Back closes the menu, then goes to Home, then leaves the app.
      canPop: !_menuOpen && (place == HomePlace.home || onTop),
      onPopInvokedWithResult: (popped, _) {
        if (popped) return;
        if (_menuOpen) {
          _scaffold.currentState?.closeDrawer();
        } else {
          context.go(HomePlace.home.path);
        }
      },
      child: Scaffold(
        key: _scaffold,
        appBar: _TopBar(place),
        drawer: MenuDrawer(current: place),
        onDrawerChanged: (open) => setState(() => _menuOpen = open),
        body: Column(
          children: [
            const MenuProblem(),
            if (strip.length > 1)
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 14, 16, 0),
                child: AppTabStrip<HomePlace>(
                  tabs: strip,
                  selected: place,
                  onSelected: (other) => context.go(other.path),
                ),
              ),
            Expanded(
              child: IndexedStack(
                index: place.index,
                sizing: StackFit.expand,
                children: [
                  for (final other in HomePlace.values)
                    _opened.contains(other) && other.openFor(menu) == other
                        ? _screen(other)
                        : const SizedBox.shrink(),
                ],
              ),
            ),
          ],
        ),
        bottomNavigationBar: _bottomBar(menu, place),
      ),
    );
  }

  Widget _screen(HomePlace place) => switch (place) {
    HomePlace.home => const DashboardScreen(),
    HomePlace.subjects => const CustomTopicsScreen(),
    HomePlace.studyPlan => const StudyPlanScreen(),
    HomePlace.courses => const MyCoursesScreen(),
    HomePlace.tutor => const TutorScreen(),
    HomePlace.myTests => const MyQuizzesScreen(),
    HomePlace.revision => const RevisionScreen(),
    HomePlace.pastPapers => const PyqScreen(),
    HomePlace.tests => const TestCatalogueScreen(),
    HomePlace.me => const AccountScreen(),
  };

  Widget _bottomBar(StudentMenu menu, HomePlace place) {
    // A tab with nothing for the student's age group goes, unless a link has
    // just opened it.
    final tabs = [
      for (final tab in HomeTab.values)
        if (tab == place.tab || HomePlace.firstOf(tab, menu) != null) tab,
    ];
    return DecoratedBox(
      position: DecorationPosition.foreground,
      decoration: const BoxDecoration(
        border: Border(top: BorderSide(color: AppColors.rule)),
      ),
      child: NavigationBar(
        selectedIndex: tabs.indexOf(place.tab),
        onDestinationSelected: (i) {
          final tab = tabs[i];
          if (tab == place.tab) return;
          final last = _last[tab];
          final next = last != null && last.isShown(menu)
              ? last
              : HomePlace.firstOf(tab, menu)!;
          context.go(next.path);
        },
        destinations: [
          for (final tab in tabs)
            NavigationDestination(
              icon: Icon(switch (tab) {
                HomeTab.home => Icons.home_outlined,
                HomeTab.learn => Icons.book_outlined,
                HomeTab.tutor => Icons.chat_bubble_outline,
                HomeTab.practice => Icons.assignment_outlined,
                HomeTab.me => Icons.person_outline,
              }),
              label: _tabLabel(tab),
            ),
        ],
      ),
    );
  }
}

String _tabLabel(HomeTab tab) => switch (tab) {
  HomeTab.home => tr('Home'),
  HomeTab.learn => tr('Learn'),
  HomeTab.tutor => tr('Tutor'),
  HomeTab.practice => tr('Practice'),
  HomeTab.me => tr('Me'),
};

class _TopBar extends ConsumerWidget implements PreferredSizeWidget {
  const _TopBar(this.place);

  final HomePlace place;

  @override
  Size get preferredSize => const Size.fromHeight(58);

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final unread = ref.watch(hasUnreadNotificationsProvider);
    return AppBar(
      toolbarHeight: 58,
      titleSpacing: 0,
      leading: IconButton(
        onPressed: Scaffold.of(context).openDrawer,
        tooltip: tr('Menu'),
        icon: const Icon(Icons.menu),
      ),
      title: switch (place.tab) {
        HomeTab.home => const AppLogo(),
        HomeTab.tutor => _title(tr('RajyaRank AI Tutor'), AppText.cardTitle),
        _ => _title(_tabLabel(place.tab), AppText.pageTitle),
      },
      actions: [
        IconButton(
          onPressed: () => context.push('/search'),
          tooltip: tr('Search'),
          icon: const Icon(Icons.search),
        ),
        IconButton(
          onPressed: () => context.push('/notifications'),
          tooltip: unread ? tr('New notifications') : tr('Notifications'),
          icon: Badge(
            isLabelVisible: unread,
            smallSize: 9,
            backgroundColor: AppColors.saffron,
            child: const Icon(Icons.notifications_none),
          ),
        ),
        const SizedBox(width: 4),
      ],
    );
  }

  /// Shrinks on a narrow phone with large text, never ends in "…".
  Widget _title(String text, TextStyle style) => FittedBox(
    fit: BoxFit.scaleDown,
    child: Text(text, style: style),
  );
}
