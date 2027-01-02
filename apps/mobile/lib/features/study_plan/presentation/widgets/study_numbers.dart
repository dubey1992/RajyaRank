import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../../core/i18n/i18n.dart';
import '../../../../core/theme/app_theme.dart';
import '../../../../core/widgets/app_card.dart';
import '../../../../core/widgets/app_progress_bar.dart';
import '../../../dashboard/data/dashboard_models.dart';
import '../../../dashboard/data/dashboard_repository.dart';
import '../../../revision/data/revision_repository.dart';

const _weekdays = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const _weekdaysHi = ['सो', 'मं', 'बु', 'गु', 'शु', 'श', 'र'];

/// The weekly goal, the streak and the totals, which were on Home. Nothing
/// when the request fails, so the plan above still shows.
class StudyNumbers extends ConsumerWidget {
  const StudyNumbers({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) =>
      ref.watch(dashboardProvider).maybeWhen(
        orElse: () => const SizedBox.shrink(),
        data: (data) => Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Semantics(
              header: true,
              child: Text(tr('Your progress'), style: AppText.cardTitle),
            ),
            const SizedBox(height: 10),
            if (data.weeklyGoalTargetMinutes > 0) ...[
              _WeeklyGoal(data),
              const SizedBox(height: 12),
            ],
            _Streak(data),
            const SizedBox(height: 12),
            _Totals(
              data,
              toRevise: ref.watch(weakTopicsProvider).valueOrNull?.length,
            ),
          ],
        ),
      );
}

class _WeeklyGoal extends StatelessWidget {
  const _WeeklyGoal(this.data);

  final DashboardData data;

  @override
  Widget build(BuildContext context) {
    final minutes = tr(
      '{0} of {1} min',
      args: [data.weeklyGoalDoneMinutes, data.weeklyGoalTargetMinutes],
    );
    return AppCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(tr('Weekly goal'), style: AppText.rowTitle),
          Text(minutes, style: AppText.second),
          const SizedBox(height: 8),
          AppProgressBar(value: data.weeklyGoalPercent, label: minutes),
        ],
      ),
    );
  }
}

/// The last seven days, oldest first; the last one is today.
class _Streak extends StatelessWidget {
  const _Streak(this.data);

  final DashboardData data;

  @override
  Widget build(BuildContext context) {
    final today = DateTime.now();
    final week = data.streakWeek;
    return AppCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            tr('{0}-day streak', args: [data.studyStreakDays]),
            style: AppText.rowTitle,
          ),
          const SizedBox(height: 10),
          Semantics(
            label: tr(
              'Studied on {0} of the last 7 days',
              args: [week.where((studied) => studied).length],
            ),
            excludeSemantics: true,
            child: Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                for (var i = 0; i < 7; i++)
                  _Day(
                    letter: (isHindi ? _weekdaysHi : _weekdays)[
                        today.subtract(Duration(days: 6 - i)).weekday - 1],
                    studied: i < week.length && week[i],
                    isToday: i == 6,
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _Day extends StatelessWidget {
  const _Day({
    required this.letter,
    required this.studied,
    required this.isToday,
  });

  final String letter;
  final bool studied;
  final bool isToday;

  @override
  Widget build(BuildContext context) => Column(
    children: [
      Container(
        width: 30,
        height: 30,
        decoration: BoxDecoration(
          shape: BoxShape.circle,
          color: studied ? AppColors.mint : AppColors.track,
          border: isToday ? Border.all(color: AppColors.ink, width: 2) : null,
        ),
        child: studied
            ? const Icon(Icons.check, size: 18, color: AppColors.green)
            : null,
      ),
      const SizedBox(height: 4),
      Text(letter, style: AppText.label),
    ],
  );
}

class _Totals extends StatelessWidget {
  const _Totals(this.data, {required this.toRevise});

  final DashboardData data;

  /// Null while it isn't known.
  final int? toRevise;

  @override
  Widget build(BuildContext context) {
    final score = data.avgTestScorePercent;
    final totals = [
      (tr('Study time'), tr('{0} min', args: [data.studyTimeMinutes])),
      (tr('Course'), '${data.coursePercent}%'),
      (tr('Avg score'), score == null ? '—' : '$score%'),
      (tr('Lessons'), '${data.lessonsCompleted}'),
      (tr('Tests'), '${data.testsAttempted}'),
      (tr('To revise'), '${toRevise ?? '—'}'),
    ];
    return AppCard(
      child: Column(
        children: [
          for (var i = 0; i < totals.length; i += 3) ...[
            if (i > 0) const SizedBox(height: 14),
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                for (final (label, value) in totals.skip(i).take(3))
                  Expanded(
                    child: MergeSemantics(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(value, style: AppText.cardTitle),
                          Text(label, style: AppText.second),
                        ],
                      ),
                    ),
                  ),
              ],
            ),
          ],
        ],
      ),
    );
  }
}
