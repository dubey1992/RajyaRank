import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/i18n/i18n.dart';
import '../../../core/i18n/language_switch.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/widgets/app_buttons.dart';
import '../../../core/widgets/app_card.dart';
import '../../../core/widgets/app_logo.dart';
import '../../courses/data/catalogue_repository.dart';
import '../../current_affairs/data/current_affairs_repository.dart';
import '../data/marketing_repository.dart';
import 'explore_sections.dart';

/// `/explore`: what a signed-out student can look at before making an account.
class ExploreScreen extends ConsumerWidget {
  const ExploreScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    void refresh() {
      ref
        ..invalidate(platformStatsProvider)
        ..invalidate(publicCoursesProvider)
        ..invalidate(filterableCoursesProvider)
        ..invalidate(examsProvider)
        ..invalidate(publicCurrentAffairsProvider)
        ..invalidate(testimonialsProvider)
        ..invalidate(faqsProvider);
    }

    void openCourses() => context.push('/courses');
    void signIn() => context.go('/login');

    return Scaffold(
      appBar: AppBar(
        title: const LogoName(fontSize: 20),
        actions: const [LanguagePill(), SizedBox(width: 12)],
      ),
      body: RefreshIndicator(
        onRefresh: () async => refresh(),
        child: SingleChildScrollView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              _Hero(onSearch: openCourses),
              const ExploreStats(),
              SectionTitle(
                tr('A complete preparation system'),
                text: tr(
                  'Every feature exists to give students clear direction, practice and performance feedback.',
                ),
              ),
              const ExploreFeatures(),
              SectionTitle(tr('Popular courses'), onSeeAll: openCourses),
              ExploreCourses(onRetry: refresh),
              const ExploreExams(),
              const ExploreTestimonials(),
              SectionTitle(tr('From current affairs'), onSeeAll: signIn),
              ExploreAffairs(onRetry: refresh, onOpen: signIn),
              const ExploreFaqs(),
              const SizedBox(height: 24),
              OutlineBrandButton(
                label: tr('Browse all courses'),
                onPressed: openCourses,
              ),
            ],
          ),
        ),
      ),
      bottomNavigationBar: NavigationBar(
        onDestinationSelected: (i) => switch (i) {
          1 => openCourses(),
          2 => signIn(),
          _ => null,
        },
        destinations: [
          NavigationDestination(
            icon: const Icon(Icons.home_outlined),
            label: tr('Home'),
          ),
          NavigationDestination(
            icon: const Icon(Icons.menu_book_outlined),
            label: tr('Courses'),
          ),
          NavigationDestination(
            icon: const Icon(Icons.login),
            label: tr('Sign in'),
          ),
        ],
      ),
    );
  }
}

class _Hero extends StatelessWidget {
  const _Hero({required this.onSearch});

  final VoidCallback onSearch;

  @override
  Widget build(BuildContext context) => AppCard(
    variant: AppCardVariant.hero,
    padding: const EdgeInsets.all(18),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Semantics(
          header: true,
          child: Text(
            tr('Your rank starts here.'),
            style: AppText.bigTitle.copyWith(color: Colors.white),
          ),
        ),
        const SizedBox(height: 6),
        Text(
          tr(
            'Video classes in simple language, notes, previous-year questions and a personalised daily study plan. Hindi-first, for students all over India.',
          ),
          style: AppText.body.copyWith(color: AppColors.inkSoft),
        ),
        const SizedBox(height: 16),
        Material(
          color: AppColors.card,
          borderRadius: BorderRadius.circular(14),
          clipBehavior: Clip.antiAlias,
          child: Semantics(
            button: true,
            child: InkWell(
              onTap: onSearch,
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: Row(
                  children: [
                    const Icon(Icons.search, size: 22, color: AppColors.body),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Text(
                        tr('Search UPSC, SSC, State PCS…'),
                        style: AppText.body.copyWith(color: AppColors.body),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ],
    ),
  );
}

/// A heading over a card, with "See all" when there is more to open.
class SectionTitle extends StatelessWidget {
  const SectionTitle(this.title, {super.key, this.text, this.onSeeAll});

  final String title;
  final String? text;
  final VoidCallback? onSeeAll;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(top: 24, bottom: 10),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Expanded(
              child: Semantics(
                header: true,
                child: Text(title, style: AppText.pageTitle),
              ),
            ),
            if (onSeeAll != null)
              TextButton(
                onPressed: onSeeAll,
                style: TextButton.styleFrom(minimumSize: const Size(48, 48)),
                child: Text(tr('See all')),
              ),
          ],
        ),
        if (text != null) Text(text!, style: AppText.second),
      ],
    ),
  );
}

/// A square with an icon, at the start of a row.
class RowIcon extends StatelessWidget {
  const RowIcon(this.icon, {super.key});

  final IconData icon;

  @override
  Widget build(BuildContext context) => Container(
    width: 44,
    height: 44,
    decoration: BoxDecoration(
      color: AppColors.sky,
      borderRadius: BorderRadius.circular(14),
    ),
    child: Icon(icon, size: 22, color: AppColors.link),
  );
}
