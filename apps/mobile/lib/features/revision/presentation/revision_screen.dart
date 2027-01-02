import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/i18n/i18n.dart';
import '../../../core/auth/auth_repository.dart';
import '../../../core/theme/app_theme.dart';
import '../data/revision_models.dart';
import '../data/revision_repository.dart';
import 'widgets/mistakes_card.dart';
import 'widgets/readiness_card.dart';

class RevisionScreen extends ConsumerWidget {
  const RevisionScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final weakTopics = ref.watch(weakTopicsProvider);
    final revision = ref.watch(revisionDataProvider);

    return RefreshIndicator(
      onRefresh: () async {
        ref.invalidate(weakTopicsProvider);
        ref.invalidate(revisionDataProvider);
        ref.invalidate(readinessProvider);
        ref.invalidate(mistakeDnaProvider);
      },
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Text(tr('Weak topics'), style: Theme.of(context).textTheme.titleMedium),
          const SizedBox(height: 8),
          weakTopics.when(
            loading: () => const Padding(
              padding: EdgeInsets.symmetric(vertical: 16),
              child: Center(child: CircularProgressIndicator()),
            ),
            error: (error, _) => Text(
              apiErrorMessage(error),
              style: const TextStyle(color: AppColors.danger),
            ),
            data: (topics) => topics.isEmpty
                ? Padding(
                    padding: EdgeInsets.symmetric(vertical: 8),
                    child: Text(
                      tr('No weak areas detected yet — keep attempting tests.'),
                      style: TextStyle(color: AppColors.muted),
                    ),
                  )
                : Column(
                    children: [
                      for (final topic in topics) _WeakTopicRow(topic: topic),
                    ],
                  ),
          ),
          const SizedBox(height: 24),
          Text(
            tr('Continue where you left off'),
            style: Theme.of(context).textTheme.titleMedium,
          ),
          const SizedBox(height: 8),
          revision.when(
            loading: () => const Padding(
              padding: EdgeInsets.symmetric(vertical: 16),
              child: Center(child: CircularProgressIndicator()),
            ),
            error: (error, _) => Text(
              apiErrorMessage(error),
              style: const TextStyle(color: AppColors.danger),
            ),
            data: (data) => data.inProgress.isEmpty
                ? Padding(
                    padding: EdgeInsets.symmetric(vertical: 8),
                    child: Text(
                      tr('Nothing in progress right now.'),
                      style: TextStyle(color: AppColors.muted),
                    ),
                  )
                : Column(
                    children: [
                      for (final lesson in data.inProgress)
                        _LessonRow(
                          title: lesson.title,
                          trailing: lesson.percentComplete != null
                              ? '${lesson.percentComplete}%'
                              : null,
                          onTap: () =>
                              context.push('/learn/${lesson.lessonId}'),
                        ),
                    ],
                  ),
          ),
          const SizedBox(height: 24),
          Text(tr('Saved lessons'), style: Theme.of(context).textTheme.titleMedium),
          const SizedBox(height: 8),
          revision.when(
            loading: () => const SizedBox.shrink(),
            error: (error, _) => const SizedBox.shrink(),
            data: (data) => data.bookmarked.isEmpty
                ? Padding(
                    padding: EdgeInsets.symmetric(vertical: 8),
                    child: Text(
                      tr('Bookmark a lesson from its player to save it here.'),
                      style: TextStyle(color: AppColors.muted),
                    ),
                  )
                : Column(
                    children: [
                      for (final lesson in data.bookmarked)
                        _LessonRow(
                          title: lesson.title,
                          trailing: null,
                          onTap: () =>
                              context.push('/learn/${lesson.lessonId}'),
                        ),
                    ],
                  ),
          ),
          const SizedBox(height: 24),
          Text(tr('Am I ready?'), style: Theme.of(context).textTheme.titleMedium),
          const SizedBox(height: 8),
          const ReadinessCard(),
          const SizedBox(height: 12),
          const MistakesCard(),
        ],
      ),
    );
  }
}

class _WeakTopicRow extends StatelessWidget {
  const _WeakTopicRow({required this.topic});

  final WeakTopic topic;

  @override
  Widget build(BuildContext context) {
    final percent = topic.accuracy;
    final color = percent < 50
        ? AppColors.danger
        : (percent < 75 ? AppColors.warning : AppColors.success);
    return Card(
      margin: const EdgeInsets.only(bottom: 8),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
        child: Row(
          children: [
            Expanded(child: Text(topic.name)),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
              decoration: BoxDecoration(
                color: color.withValues(alpha: 0.1),
                borderRadius: BorderRadius.circular(20),
              ),
              child: Text(
                tr('{0}% accuracy', args: [percent]),
                style: TextStyle(
                  color: color,
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _LessonRow extends StatelessWidget {
  const _LessonRow({
    required this.title,
    required this.trailing,
    required this.onTap,
  });

  final String title;
  final String? trailing;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Card(
      margin: const EdgeInsets.only(bottom: 8),
      child: ListTile(
        leading: const Icon(Icons.play_circle_outline, color: AppColors.navy800),
        title: Text(title),
        trailing: trailing != null
            ? Text(trailing!, style: const TextStyle(color: AppColors.muted))
            : const Icon(Icons.chevron_right, color: AppColors.muted),
        onTap: onTap,
      ),
    );
  }
}
