import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/i18n/i18n.dart';
import '../../../core/navigation/student_me.dart';
import '../../../core/navigation/student_menu.dart';
import '../../../core/auth/auth_repository.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/updates/app_update_banner.dart';
import '../../live_classes/presentation/widgets/live_class_banner.dart';
import '../data/dashboard_models.dart';
import '../data/dashboard_repository.dart';
import 'widgets/continue_learning_section.dart';
import 'widgets/getting_started_checklist.dart';
import 'widgets/hero_panel.dart';
import 'widgets/needs_attention_card.dart';

class DashboardScreen extends ConsumerWidget {
  const DashboardScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final dashboard = ref.watch(dashboardProvider);

    // Mirrors apps/web/app/[locale]/dashboard/page.tsx's server-side
    // `if (!data.onboarded) redirect('/onboarding')` — done here via ref.listen
    // (a build-time side effect) rather than inside `.when()`, since routing
    // during build would otherwise trigger a "setState during build" error.
    ref.listen(dashboardProvider, (previous, next) {
      next.whenData((data) {
        if (!data.onboarded) context.go('/onboarding');
      });
    });

    return dashboard.when(
      loading: () => const Center(child: CircularProgressIndicator()),
      error: (error, _) => _DashboardError(
        message: apiErrorMessage(error),
        onRetry: () => ref.invalidate(dashboardProvider),
      ),
      data: (data) => _DashboardBody(
        data: data,
        onRefresh: () async {
          ref.invalidate(dashboardProvider);
          await ref.read(studentMeProvider.notifier).refresh();
        },
      ),
    );
  }
}

class _DashboardError extends StatelessWidget {
  const _DashboardError({required this.message, required this.onRetry});

  final String message;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Icon(
              Icons.wifi_off_rounded,
              color: AppColors.muted,
              size: 40,
            ),
            const SizedBox(height: 12),
            Text(message, textAlign: TextAlign.center),
            const SizedBox(height: 16),
            ElevatedButton(onPressed: onRetry, child: Text(tr('Retry'))),
          ],
        ),
      ),
    );
  }
}

class _DashboardBody extends ConsumerWidget {
  const _DashboardBody({required this.data, required this.onRefresh});

  final DashboardData data;
  final Future<void> Function() onRefresh;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final name = data.greetingName;
    final menu = ref.watch(studentMenuProvider);

    return TweenAnimationBuilder<double>(
      tween: Tween(begin: 0, end: 1),
      duration: const Duration(milliseconds: 380),
      curve: Curves.easeOut,
      builder: (context, t, child) => Opacity(
        opacity: t,
        child: Transform.translate(
          offset: Offset(0, (1 - t) * 12),
          child: child,
        ),
      ),
      child: RefreshIndicator(
        onRefresh: onRefresh,
        child: ListView(
          padding: const EdgeInsets.all(20),
          children: [
            const AppUpdateBanner(),
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(
                  child: Text(
                    name == null || name.isEmpty ? tr('Hey there') : tr('Hey, {0}', args: [name]),
                    style: Theme.of(context).textTheme.headlineSmall,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 4),
            Text(
              tr('What should you study today?'),
              style: TextStyle(color: AppColors.muted),
            ),
            const SizedBox(height: 12),
            Row(
              children: [
                if (data.resumeLessonId != null) ...[
                  Expanded(
                    child: OutlinedButton.icon(
                      onPressed: () =>
                          context.push('/learn/${data.resumeLessonId}'),
                      icon: const Icon(Icons.play_circle_outline, size: 18),
                      label: Text(tr('Continue Learning')),
                    ),
                  ),
                  const SizedBox(width: 10),
                ],
                if (menu.shows('current-affairs')) Expanded(
                  child: OutlinedButton.icon(
                    onPressed: () => context.push('/current-affairs'),
                    icon: const Icon(Icons.newspaper_outlined, size: 18),
                    label: Text(tr('Current Affairs')),
                  ),
                ),
              ],
            ),
            // With no Tests tab, the student's own tests need a way in.
            if (!menu.tests && menu.shows('my-quizzes')) ...[
              const SizedBox(height: 8),
              SizedBox(
                width: double.infinity,
                child: OutlinedButton.icon(
                  onPressed: () => context.go('/my-quizzes'),
                  icon: const Icon(Icons.edit_note, size: 18),
                  label: Text(tr('My Practice Tests')),
                ),
              ),
            ],
            const SizedBox(height: 20),
            HeroPanel(data: data),
            const SizedBox(height: 20),
            if (menu.shows('live-classes')) ...[
              const LiveClassBanner(),
              const SizedBox(height: 20),
            ],
            const GettingStartedChecklist(),
            ContinueLearningSection(items: data.continueWatching),
            if (data.continueWatching.isNotEmpty) const SizedBox(height: 8),
            if (menu.shows('study-plan')) ...[
            Text(
              tr("Today's plan"),
              style: Theme.of(context).textTheme.titleMedium,
            ),
            const SizedBox(height: 8),
            if (data.todayPlan.isEmpty)
              Card(
                child: Padding(
                  padding: EdgeInsets.all(16),
                  child: Text(tr('Nothing scheduled yet. Pick a course.')),
                ),
              )
            else
              ...data.todayPlan.map(
                (item) => Card(
                  margin: const EdgeInsets.only(bottom: 10),
                  child: InkWell(
                    borderRadius: BorderRadius.circular(14),
                    onTap: item.lessonId == null
                        ? null
                        : () => context.push('/learn/${item.lessonId}'),
                    child: ListTile(
                      leading: const CircleAvatar(
                        backgroundColor: AppColors.navy100,
                        child: Icon(
                          Icons.play_arrow_rounded,
                          color: AppColors.navy900,
                        ),
                      ),
                      title: Text(item.title),
                      subtitle: Text(
                        item.freePreview
                            ? tr('{0} · Free preview', args: [tr(item.kind)])
                            : tr(item.kind),
                      ),
                      trailing: item.lessonId == null
                          ? null
                          : Text(
                              item.freePreview ? tr('Open') : tr('Unlock'),
                              style: const TextStyle(
                                color: AppColors.navy900,
                                fontWeight: FontWeight.w600,
                                fontSize: 13,
                              ),
                            ),
                    ),
                  ),
                ),
              ),
            const SizedBox(height: 24),
            ],
            if (menu.shows('revision')) ...[
              const NeedsAttentionCard(),
            ],
          ],
        ),
      ),
    );
  }
}
