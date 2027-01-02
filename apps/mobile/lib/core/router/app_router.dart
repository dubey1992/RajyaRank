import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../features/all_features/presentation/all_features_screen.dart';
import '../../features/auth/presentation/forgot_password_screen.dart';
import '../../features/auth/presentation/sign_in_screen.dart';
import '../../features/auth/presentation/welcome_screen.dart';
import '../../features/content_products/presentation/content_products_screen.dart';
import '../../features/courses/presentation/course_catalogue_screen.dart';
import '../../features/courses/presentation/course_detail_screen.dart';
import '../../features/current_affairs/presentation/current_affairs_screen.dart';
import '../../features/doubts/presentation/doubts_screen.dart';
import '../../features/explore/presentation/explore_screen.dart';
import '../../features/lesson/presentation/lesson_player_screen.dart';
import '../../features/live_classes/presentation/live_class_join_screen.dart';
import '../../features/live_classes/presentation/live_classes_screen.dart';
import '../../features/my_batch/presentation/my_batch_screen.dart';
import '../../features/my_papers/presentation/my_paper_detail_screen.dart';
import '../../features/my_papers/presentation/my_papers_screen.dart';
import '../../features/my_quizzes/presentation/my_quiz_detail_screen.dart';
import '../../features/notifications/presentation/notifications_screen.dart';
import '../../features/onboarding/presentation/onboarding_screen.dart';
import '../../features/payments/presentation/order_history_screen.dart';
import '../../features/payments/presentation/pricing_screen.dart';
import '../../features/payments/presentation/saved_cards_screen.dart';
import '../../features/search/presentation/search_screen.dart';
import '../../features/support/presentation/support_tickets_screen.dart';
import '../../features/tests/presentation/test_review_screen.dart';
import '../../features/tests/presentation/test_runner_screen.dart';
import '../../features/waiting/presentation/waiting_screen.dart';
import '../../features/wishlist/presentation/wishlist_screen.dart';
import '../auth/auth_repository.dart';
import '../i18n/language_scope.dart';
import '../navigation/home_place.dart';
import '../navigation/home_shell.dart';
import '../navigation/student_me.dart';

/// The only page of a student whose account isn't open yet.
const waitingRoute = '/waiting';

const _publicRoutes = {
  '/',
  '/login',
  '/signup',
  '/forgot-password',
  '/explore',
  // Matches web's /content — publicly browsable, same reasoning as
  // /courses below (GET content-products is @Public() on the API).
  '/content',
};

/// Matches web's `/courses` (catalogue) and `/courses/{id}` (detail) —
/// publicly browsable there (search/filter/syllabus/pricing/ratings, no
/// login wall; see `apps/api/src/catalogue/catalogue.controller.ts`'s
/// `@Public()` routes), so the app mirrors that instead of forcing a login
/// screen before a prospective student can see anything.
bool _isCoursesBrowsing(String location) =>
    location == '/courses' || location.startsWith('/courses/');

final appRouterProvider = Provider<GoRouter>((ref) {
  final reopen = pageToReopen;
  pageToReopen = null;
  return GoRouter(
    initialLocation: reopen ?? '/dashboard',
    refreshListenable: _StudentListenable(ref),
    redirect: (context, state) {
      final status = ref.read(authControllerProvider).status;
      final loc = state.matchedLocation;
      final onPublicRoute = _publicRoutes.contains(loc);
      final browsingCourses = _isCoursesBrowsing(loc);

      if (status == AuthStatus.unknown) return null;
      if (status == AuthStatus.signedOut &&
          !onPublicRoute &&
          !browsingCourses) {
        return '/';
      }
      if (status == AuthStatus.signedIn) {
        final me = ref.read(studentMeProvider).me;
        if (me?.approval != null) {
          return loc == waitingRoute ? null : waitingRoute;
        }
        // Before the first answer the page stays: the app starts again here
        // after a language change.
        if (me != null && loc == waitingRoute) return '/dashboard';
      }
      if (status == AuthStatus.signedIn &&
          const {'/', '/login', '/signup'}.contains(loc)) {
        return '/dashboard';
      }
      return null;
    },
    routes: [
      // The pages of a signed-out student open over the welcome, so Back
      // returns to it from any link to them.
      GoRoute(
        path: '/',
        builder: (context, state) => const WelcomeScreen(),
        routes: [
          GoRoute(
            path: 'explore',
            builder: (context, state) => const ExploreScreen(),
          ),
          for (final (path, createAccount) in const [
            ('login', false),
            ('signup', true),
          ])
            GoRoute(
              path: path,
              // One key for both, so changing tab keeps what was typed.
              pageBuilder: (context, state) => MaterialPage(
                key: const ValueKey('sign-in'),
                child: SignInScreen(createAccount: createAccount),
              ),
            ),
          GoRoute(
            path: 'forgot-password',
            builder: (context, state) => const ForgotPasswordScreen(),
          ),
        ],
      ),
      GoRoute(
        path: waitingRoute,
        builder: (context, state) => const WaitingScreen(),
      ),
      GoRoute(
        path: '/onboarding',
        builder: (context, state) => const OnboardingScreen(),
      ),
      for (final place in HomePlace.values)
        GoRoute(
          path: place.path,
          pageBuilder: (context, state) => NoTransitionPage(
            // One key for all of them, so the shell stays and only the page
            // inside it changes. A pushed one is a page of its own.
            key: state.pageKey.value.startsWith(place.path)
                ? const ValueKey('home')
                : state.pageKey,
            child: HomeShell(place: place),
          ),
        ),
      GoRoute(
        path: '/live-classes',
        builder: (context, state) => const LiveClassesScreen(),
      ),
      GoRoute(
        path: '/live-classes/:id/join',
        builder: (context, state) =>
            LiveClassJoinScreen(liveClassId: state.pathParameters['id']!),
      ),
      GoRoute(
        path: '/my-batch',
        builder: (context, state) => const MyBatchScreen(),
      ),
      GoRoute(
        path: '/content',
        builder: (context, state) => const ContentProductsScreen(),
      ),
      GoRoute(
        path: '/courses',
        builder: (context, state) => const CourseCatalogueScreen(),
      ),
      GoRoute(
        path: '/courses/:courseId',
        builder: (context, state) =>
            CourseDetailScreen(courseId: state.pathParameters['courseId']!),
      ),
      GoRoute(
        path: '/learn/:lessonId',
        builder: (context, state) =>
            LessonPlayerScreen(lessonId: state.pathParameters['lessonId']!),
      ),
      GoRoute(
        path: '/tests/runner',
        builder: (context, state) =>
            TestRunnerScreen(args: state.extra as RunnerArgs),
      ),
      GoRoute(
        path: '/tests/review/:attemptId',
        builder: (context, state) =>
            TestReviewScreen(attemptId: state.pathParameters['attemptId']!),
      ),
      GoRoute(
        path: '/account/orders',
        builder: (context, state) => const OrderHistoryScreen(),
      ),
      GoRoute(
        path: '/account/cards',
        builder: (context, state) => const SavedCardsScreen(),
      ),
      GoRoute(
        path: '/pricing',
        builder: (context, state) => const PricingScreen(),
      ),
      GoRoute(
        path: '/doubts',
        builder: (context, state) => const DoubtsScreen(),
      ),
      GoRoute(
        path: '/current-affairs',
        builder: (context, state) => const CurrentAffairsScreen(),
      ),
      GoRoute(
        path: '/search',
        builder: (context, state) => const SearchScreen(),
      ),
      GoRoute(
        path: '/wishlist',
        builder: (context, state) => const WishlistScreen(),
      ),
      GoRoute(
        path: '/support',
        builder: (context, state) => const SupportTicketsScreen(),
      ),
      GoRoute(
        path: '/notifications',
        builder: (context, state) => const NotificationsScreen(),
      ),
      GoRoute(
        path: '/my-quizzes/:id',
        builder: (context, state) =>
            MyQuizDetailScreen(quizId: state.pathParameters['id']!),
      ),
      GoRoute(
        path: '/my-papers',
        builder: (context, state) => const MyPapersScreen(),
      ),
      GoRoute(
        path: '/my-papers/:id',
        builder: (context, state) =>
            MyPaperDetailScreen(paperId: state.pathParameters['id']!),
      ),
      GoRoute(
        path: '/all-features',
        builder: (context, state) => const AllFeaturesScreen(),
      ),
    ],
  );
});

/// Bridges Riverpod's state changes into go_router's Listenable-based refresh
/// mechanism, so a login, a logout or an approval re-evaluates [redirect].
class _StudentListenable extends ChangeNotifier {
  _StudentListenable(Ref ref) {
    ref.listen(authControllerProvider, (_, _) => notifyListeners());
    ref.listen(
      studentMeProvider.select(
        (state) => (state.me != null, state.me?.approval != null),
      ),
      (_, _) => notifyListeners(),
    );
  }
}
