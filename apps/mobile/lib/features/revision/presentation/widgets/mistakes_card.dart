import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../../core/i18n/i18n.dart';
import '../../../../core/theme/app_theme.dart';
import '../../../../core/widgets/app_card.dart';
import '../../../../core/widgets/app_list_row.dart';
import '../../../../core/widgets/app_progress_bar.dart';
import '../../../../core/widgets/app_sheet.dart';
import '../../../study_plan/data/study_plan_models.dart';
import '../../../study_plan/data/study_plan_repository.dart';
import '../../data/revision_models.dart';
import '../../data/revision_repository.dart';

/// The kinds of mistake the student repeats. Nothing when the request fails.
class MistakesCard extends ConsumerWidget {
  const MistakesCard({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) =>
      ref.watch(mistakeDnaProvider).when(
        loading: () => const AppCard(
          child: SizedBox(
            height: 100,
            child: Center(child: CircularProgressIndicator()),
          ),
        ),
        error: (_, _) => const SizedBox.shrink(),
        data: (data) => AppCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(tr('Mistake DNA'), style: AppText.cardTitle),
              const SizedBox(height: 4),
              if (!data.available)
                Text(
                  tr('Take a few tests to see your mistake patterns here.'),
                  style: AppText.second,
                )
              else ...[
                Text(
                  tr(
                    '{0} wrong answers · last {1} days',
                    args: [data.totalWrong, data.windowDays],
                  ),
                  style: AppText.second,
                ),
                for (final item in data.byType) ...[
                  const SizedBox(height: 12),
                  Row(
                    children: [
                      Expanded(child: Text(item.label, style: AppText.body)),
                      const SizedBox(width: 12),
                      Text(
                        '${item.count} · ${item.percent}%',
                        style: AppText.second,
                      ),
                    ],
                  ),
                  const SizedBox(height: 6),
                  AppProgressBar(
                    value: item.percent / 100,
                    label: item.label,
                    color: AppColors.amber,
                  ),
                ],
                const SizedBox(height: 4),
                Align(
                  alignment: AlignmentDirectional.centerStart,
                  child: TextButton(
                    style: TextButton.styleFrom(
                      padding: EdgeInsets.zero,
                      minimumSize: const Size(48, 48),
                    ),
                    onPressed: () => showAppSheet<void>(
                      context,
                      title: tr('Mistake Coach'),
                      children: const [_Coach()],
                    ),
                    child: Text(tr('3-day Mistake Coach →')),
                  ),
                ),
              ],
            ],
          ),
        ),
      );
}

/// Up to three mistake drills still to do in this week's plan.
class _Coach extends ConsumerWidget {
  const _Coach();

  @override
  Widget build(BuildContext context, WidgetRef ref) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      Text(
        tr('Up to 3 pending drills targeting your recent mistakes.'),
        style: AppText.second,
      ),
      const SizedBox(height: 12),
      ref.watch(studyPlanWeekProvider).when(
        loading: () => const Padding(
          padding: EdgeInsets.symmetric(vertical: 20),
          child: Center(child: CircularProgressIndicator()),
        ),
        error: (_, _) => Text(
          tr('Could not load your study plan.'),
          style: AppText.body,
        ),
        data: (days) {
          final drills = [
            for (final day in days)
              for (final item in day.items)
                if (item.kind == PlanItemKind.mistakeDrill &&
                    item.status == PlanItemStatus.pending)
                  (day.date, item),
          ];
          if (drills.isEmpty) {
            return Text(tr('No drills scheduled yet.'), style: AppText.body);
          }
          return AppListCard(
            children: [
              for (final (date, item) in drills.take(3))
                AppListRow(title: item.title, subtitle: _about(date, item)),
            ],
          );
        },
      ),
    ],
  );

  String _about(String date, PlanItemView item) {
    final why = item.triggerMistakeType;
    return tr(
      '{0} · {1} min{2}',
      args: [
        date,
        item.estimatedMinutes,
        why == null ? '' : ' · ${mistakeTypeLabel(why)}',
      ],
    );
  }
}
