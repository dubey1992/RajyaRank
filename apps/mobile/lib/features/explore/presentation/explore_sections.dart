import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/i18n/i18n.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/widgets/app_card.dart';
import '../../../core/widgets/app_list_row.dart';
import '../../../core/widgets/empty_state.dart';
import '../../../core/widgets/pill_badge.dart';
import '../../courses/data/catalogue_models.dart';
import '../../courses/data/catalogue_repository.dart';
import '../../current_affairs/data/current_affairs_repository.dart';
import '../data/marketing_content.dart';
import '../data/marketing_models.dart';
import '../data/marketing_repository.dart';
import 'explore_screen.dart';

/// Rounded down, and left out while small, as on the website (`shownStats`).
class ExploreStats extends ConsumerWidget {
  const ExploreStats({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final stats = ref.watch(platformStatsProvider).valueOrNull;
    if (stats == null) return const SizedBox.shrink();
    final shown = [
      for (final (n, floor, step, label) in [
        (stats.students, 100, 50, tr('Active students')),
        (stats.institutes, 5, 1, tr('Partner institutes')),
        (stats.exams, 10, 10, tr('Government exams')),
      ])
        if (n >= floor)
          (value: '${indianCount(n ~/ step * step)}+', label: label),
    ];
    if (shown.isEmpty) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.only(top: 12),
      child: AppCard(
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            for (final (i, stat) in shown.indexed) ...[
              if (i > 0) const SizedBox(width: 12),
              Expanded(
                child: MergeSemantics(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      FittedBox(
                        fit: BoxFit.scaleDown,
                        child: Text(stat.value, style: AppText.bigNumber),
                      ),
                      Text(stat.label, style: AppText.second),
                    ],
                  ),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

/// 1,25,000
String indianCount(int n) =>
    '$n'.replaceAllMapped(RegExp(r'\B(?=(\d{2})*\d{3}$)'), (_) => ',');

class ExploreFeatures extends StatelessWidget {
  const ExploreFeatures({super.key});

  @override
  Widget build(BuildContext context) => AppListCard(
    children: [
      for (final feature in appFeatures())
        AppListRow(
          leading: RowIcon(feature.icon),
          title: feature.title,
          subtitle: feature.text,
        ),
    ],
  );
}

class ExploreCourses extends ConsumerWidget {
  const ExploreCourses({super.key, required this.onRetry});

  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context, WidgetRef ref) => _Loaded(
    value: ref.watch(filterableCoursesProvider),
    problem: tr("Couldn't load courses."),
    onRetry: onRetry,
    icon: Icons.menu_book_outlined,
    empty: tr('No courses live yet — check back soon.'),
    rows: (all) {
      final popular = [...all]
        ..sort(
          (a, b) =>
              b.course.enrollmentCount.compareTo(a.course.enrollmentCount),
        );
      return [for (final item in popular.take(8)) _row(context, item)];
    },
  );

  Widget _row(BuildContext context, FilterableCourse item) {
    final FilterableCourse(:course, :product) = item;
    final about = [
      ?course.orgName,
      if (course.ratingCount > 0)
        tr('{0} out of 5', args: [course.avgRating.toStringAsFixed(1)]),
    ].join(' · ');
    return AppListRow(
      leading: const RowIcon(Icons.menu_book_outlined),
      title: course.title,
      subtitle: about.isEmpty ? null : about,
      trailing: Text(
        product.isFree
            ? tr('Free')
            : '₹${product.priceRupees.toStringAsFixed(0)}',
        style: AppText.tab,
      ),
      onTap: () => context.push('/courses/${course.id}'),
    );
  }
}

/// The exams in the catalogue, by the names the website uses for them.
class ExploreExams extends ConsumerWidget {
  const ExploreExams({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final exams = ref.watch(examsProvider).valueOrNull ?? const [];
    final names = examNames({for (final exam in exams) exam.code});
    if (names.isEmpty) return const SizedBox.shrink();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SectionTitle(tr('Prepare for')),
        AppCard(
          child: Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (final name in names)
                PillBadge(label: name, tone: PillTone.info),
            ],
          ),
        ),
      ],
    );
  }
}

/// Left out when there are none: "no reviews yet" helps nobody.
class ExploreTestimonials extends ConsumerWidget {
  const ExploreTestimonials({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final items = ref.watch(testimonialsProvider).valueOrNull ?? const [];
    if (items.isEmpty) return const SizedBox.shrink();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SectionTitle(tr('What students say')),
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          child: IntrinsicHeight(
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                for (final (i, item) in items.indexed) ...[
                  if (i > 0) const SizedBox(width: 12),
                  SizedBox(width: 290, child: _testimonial(item)),
                ],
              ],
            ),
          ),
        ),
      ],
    );
  }

  Widget _testimonial(Testimonial item) => AppCard(
    child: Column(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Align(
          alignment: Alignment.centerLeft,
          child: Text(item.quote, style: AppText.body),
        ),
        const SizedBox(height: 8),
        AppListRow(
          leading: CircleAvatar(
            radius: 22,
            backgroundColor: AppColors.ink,
            child: ExcludeSemantics(
              child: Text(
                item.initials,
                textScaler: TextScaler.noScaling,
                style: AppText.tab.copyWith(color: Colors.white),
              ),
            ),
          ),
          title: item.studentName,
          subtitle: item.examLabel,
        ),
      ],
    ),
  );
}

class ExploreAffairs extends ConsumerWidget {
  const ExploreAffairs({
    super.key,
    required this.onRetry,
    required this.onOpen,
  });

  final VoidCallback onRetry;
  final VoidCallback onOpen;

  @override
  Widget build(BuildContext context, WidgetRef ref) => _Loaded(
    value: ref.watch(publicCurrentAffairsProvider),
    problem: tr("Couldn't load current affairs."),
    onRetry: onRetry,
    icon: Icons.newspaper_outlined,
    empty: tr('Nothing published yet — check back soon.'),
    rows: (all) => [
      for (final item in all.take(3))
        AppListRow(
          leading: const RowIcon(Icons.newspaper_outlined),
          title: item.title,
          subtitle: [
            if (item.category.isNotEmpty) item.category,
            _age(item.publishedAt),
          ].join(' · '),
          onTap: onOpen,
        ),
    ],
  );

  static String _age(DateTime published) {
    final age = DateTime.now().difference(published);
    if (age.inHours < 1) return tr('{0}m', args: [age.inMinutes]);
    if (age.inHours < 24) return tr('{0}h', args: [age.inHours]);
    return tr('{0}d', args: [age.inDays]);
  }
}

class ExploreFaqs extends ConsumerWidget {
  const ExploreFaqs({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final faqs = ref.watch(faqsProvider).valueOrNull ?? const [];
    if (faqs.isEmpty) return const SizedBox.shrink();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SectionTitle(tr('Common questions')),
        AppListCard(
          children: [
            for (final faq in faqs.take(5))
              ExpansionTile(
                shape: const Border(),
                tilePadding: EdgeInsets.zero,
                childrenPadding: const EdgeInsets.only(bottom: 14),
                expandedAlignment: Alignment.centerLeft,
                title: Text(faq.question, style: AppText.rowTitle),
                children: [
                  Text(
                    faq.answer,
                    style: AppText.body.copyWith(color: AppColors.body),
                  ),
                ],
              ),
          ],
        ),
      ],
    );
  }
}

/// A card of rows, or why there are none.
class _Loaded<T> extends StatelessWidget {
  const _Loaded({
    required this.value,
    required this.rows,
    required this.problem,
    required this.onRetry,
    required this.icon,
    required this.empty,
  });

  final AsyncValue<List<T>> value;
  final List<Widget> Function(List<T> items) rows;
  final String problem;
  final VoidCallback onRetry;
  final IconData icon;
  final String empty;

  @override
  Widget build(BuildContext context) => value.when(
    loading: () => const Padding(
      padding: EdgeInsets.all(32),
      child: Center(child: CircularProgressIndicator()),
    ),
    error: (_, _) => AppCard(
      child: Center(
        child: ErrorState(message: problem, onRetry: onRetry),
      ),
    ),
    data: (items) => items.isEmpty
        ? AppCard(
            child: Center(
              child: EmptyState(icon: icon, title: empty),
            ),
          )
        : AppListCard(children: rows(items)),
  );
}
