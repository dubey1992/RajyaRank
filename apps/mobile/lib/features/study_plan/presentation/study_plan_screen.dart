import 'dart:math';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../core/i18n/i18n.dart';
import '../../../core/auth/auth_repository.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/widgets/empty_state.dart';
import '../../../core/widgets/page_actions.dart';
import '../../../core/widgets/pill_badge.dart';
import '../../dashboard/data/dashboard_repository.dart';
import '../../revision/data/revision_repository.dart';
import '../data/study_plan_models.dart';
import '../data/study_plan_repository.dart';
import 'widgets/study_numbers.dart';

class StudyPlanScreen extends ConsumerStatefulWidget {
  const StudyPlanScreen({super.key});

  @override
  ConsumerState<StudyPlanScreen> createState() => _StudyPlanScreenState();
}

class _StudyPlanScreenState extends ConsumerState<StudyPlanScreen> {
  int _selectedDay = 0;
  bool _regenerating = false;

  Future<void> _regenerate() async {
    setState(() => _regenerating = true);
    try {
      await ref.read(studyPlanRepositoryProvider).regenerate();
      ref.invalidate(studyPlanWeekProvider);
      setState(() => _selectedDay = 0);
    } catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(apiErrorMessage(error))));
      }
    } finally {
      if (mounted) setState(() => _regenerating = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final week = ref.watch(studyPlanWeekProvider);

    return PageWithActions(
      actions: [
        (
          icon: Icons.checklist,
          label: tr('My topics'),
          onPressed: () => context.go('/my-subjects'),
        ),
        (
          icon: Icons.refresh,
          label: tr('Regenerate plan'),
          onPressed: _regenerating ? null : _regenerate,
        ),
      ],
      child: RefreshIndicator(
        onRefresh: () async {
          ref.invalidate(studyPlanWeekProvider);
          ref.invalidate(dashboardProvider);
          ref.invalidate(weakTopicsProvider);
        },
        child: ListView(
          padding: const EdgeInsets.symmetric(vertical: 10),
          children: [
            ...week.when(
              loading: () => const [
                Padding(
                  padding: EdgeInsets.all(32),
                  child: Center(child: CircularProgressIndicator()),
                ),
              ],
              error: (error, _) => [
                ErrorState(
                  message: apiErrorMessage(error),
                  onRetry: () => ref.invalidate(studyPlanWeekProvider),
                ),
              ],
              data: _plan,
            ),
            const Padding(
              padding: EdgeInsets.fromLTRB(16, 14, 16, 6),
              child: StudyNumbers(),
            ),
          ],
        ),
      ),
    );
  }

  List<Widget> _plan(List<StudyPlanDay> days) {
    final day = days.isEmpty
        ? null
        : days[_selectedDay.clamp(0, days.length - 1)];
    return [
      if (day != null) ...[
        // The week fits the width; with large text it scrolls sideways.
        LayoutBuilder(
          builder: (context, size) => SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.symmetric(horizontal: 16),
            child: Row(
              spacing: 5,
              children: [
                for (final (i, one) in days.indexed)
                  _DayButton(
                    width: max(44, (size.maxWidth - 32 - 6 * 5) / 7),
                    label: i == 0 ? tr('Today') : _weekdayLabel(one.date),
                    number: DateTime.tryParse(one.date)?.day,
                    selected: one == day,
                    onTap: () => setState(() => _selectedDay = i),
                  ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 14),
      ],
      if (day == null || day.items.isEmpty)
        EmptyState(
          icon: Icons.event_available_outlined,
          title: tr('Nothing planned for this day.'),
        )
      else
        for (final item in day.items)
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            child: _PlanItemCard(
              key: ValueKey(item.id),
              item: item,
              dayDate: day.date,
            ),
          ),
    ];
  }

  String _weekdayLabel(String day) {
    final date = DateTime.tryParse(day);
    if (date == null) return '';
    const labels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    return tr(labels[date.weekday - 1]);
  }
}

/// One day of the week above the plan.
class _DayButton extends StatelessWidget {
  const _DayButton({
    required this.width,
    required this.label,
    required this.number,
    required this.selected,
    required this.onTap,
  });

  final double width;
  final String label;
  final int? number;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final color = selected ? Colors.white : AppColors.ink;
    return MergeSemantics(
      child: Semantics(
        button: true,
        selected: selected,
        child: Material(
          color: selected ? AppColors.ink : AppColors.card,
          clipBehavior: Clip.antiAlias,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(16),
            side: BorderSide(color: selected ? AppColors.ink : AppColors.rule),
          ),
          child: InkWell(
            onTap: onTap,
            child: ConstrainedBox(
              constraints: BoxConstraints(minWidth: width, minHeight: 60),
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 7),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(
                      label,
                      style: AppText.label.copyWith(
                        color: color,
                        letterSpacing: 0,
                      ),
                    ),
                    Text(
                      '${number ?? '-'}',
                      style: AppText.rowTitle.copyWith(color: color),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _PlanItemCard extends ConsumerStatefulWidget {
  const _PlanItemCard({super.key, required this.item, required this.dayDate});

  final PlanItemView item;
  final String dayDate;

  @override
  ConsumerState<_PlanItemCard> createState() => _PlanItemCardState();
}

class _PlanItemCardState extends ConsumerState<_PlanItemCard> {
  PlanItemStatus? _optimisticStatus;
  bool _busy = false;

  @override
  void didUpdateWidget(_PlanItemCard oldWidget) {
    super.didUpdateWidget(oldWidget);
    // The server's own answer is here.
    if (!_busy && widget.item != oldWidget.item) _optimisticStatus = null;
  }

  PlanItemStatus get _status => _optimisticStatus ?? widget.item.status;

  Future<void> _setStatus(String status) async {
    setState(() {
      _busy = true;
      _optimisticStatus = status == 'DONE'
          ? PlanItemStatus.done
          : PlanItemStatus.skipped;
    });
    try {
      await ref
          .read(studyPlanRepositoryProvider)
          .markStatus(widget.item.id, status);
      // Home and the numbers below the plan use the same answers.
      ref.invalidate(studyPlanWeekProvider);
      ref.invalidate(dashboardProvider);
    } catch (error) {
      if (mounted) {
        setState(() => _optimisticStatus = null);
        if (apiErrorCode(error) == 'SUBSCRIPTION_REQUIRED') {
          await _promptSubscriptionRequired();
        } else {
          ScaffoldMessenger.of(context)
              .showSnackBar(SnackBar(content: Text(apiErrorMessage(error))));
        }
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _promptSubscriptionRequired() async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(tr('A subscription plan is needed')),
        content: Text(
          tr("You've used your free custom topics. Do you want to continue to purchase a plan for unlimited topics?"),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.of(context).pop(false), child: Text(tr('Cancel'))),
          TextButton(onPressed: () => Navigator.of(context).pop(true), child: Text(tr('View plans'))),
        ],
      ),
    );
    if (confirmed == true && mounted) context.push('/pricing');
  }

  Future<void> _reschedule() async {
    final base = DateTime.tryParse(widget.dayDate) ?? DateTime.now();
    final picked = await showDatePicker(
      context: context,
      initialDate: base.add(const Duration(days: 1)),
      firstDate: base,
      lastDate: base.add(const Duration(days: 60)),
    );
    if (picked == null) return;
    setState(() => _busy = true);
    try {
      // Server validates `toDate` with zod's `.datetime()`, which requires a
      // full ISO-8601 UTC string ("...T00:00:00.000Z") — a bare date like
      // "2026-08-25" fails that check with a 422 VALIDATION_FAILED.
      final iso = DateTime.utc(
        picked.year,
        picked.month,
        picked.day,
      ).toIso8601String();
      await ref
          .read(studyPlanRepositoryProvider)
          .reschedule(widget.item.id, iso);
      ref.invalidate(studyPlanWeekProvider);
    } catch (error) {
      if (mounted) {
        if (apiErrorCode(error) == 'SUBSCRIPTION_REQUIRED') {
          await _promptSubscriptionRequired();
        } else {
          ScaffoldMessenger.of(context)
              .showSnackBar(SnackBar(content: Text(apiErrorMessage(error))));
        }
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final item = widget.item;
    final isPending = _status == PlanItemStatus.pending;

    return Card(
      margin: const EdgeInsets.only(bottom: 10),
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Icon(_kindIcon(item.kind), size: 18, color: AppColors.navy800),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    item.title,
                    style: const TextStyle(fontWeight: FontWeight.w600),
                  ),
                ),
                _StatusPill(status: _status),
              ],
            ),
            const SizedBox(height: 4),
            Row(
              children: [
                Text(
                  tr('{0} min', args: [item.estimatedMinutes]),
                  style: const TextStyle(color: AppColors.muted, fontSize: 12),
                ),
                if (item.kind == PlanItemKind.custom) ...[
                  const SizedBox(width: 8),
                  Flexible(child: PillBadge(label: tr('My topic'))),
                ],
              ],
            ),
            if (item.noteText != null && item.noteText!.isNotEmpty) ...[
              const SizedBox(height: 4),
              Text(
                item.noteText!,
                style: const TextStyle(color: AppColors.muted, fontSize: 12),
              ),
            ],
            if (item.resourceUrl != null) ...[
              const SizedBox(height: 4),
              InkWell(
                onTap: () => launchUrl(Uri.parse(item.resourceUrl!), mode: LaunchMode.externalApplication),
                child: Text(
                  item.resourceLabel?.isNotEmpty == true ? item.resourceLabel! : item.resourceUrl!,
                  style: const TextStyle(color: AppColors.navy800, fontSize: 12, decoration: TextDecoration.underline),
                ),
              ),
            ],
            if (isPending) ...[
              const SizedBox(height: 10),
              // Moves the actions to a second line when they don't fit, which
              // Hindi labels or a narrow phone can cause.
              OverflowBar(
                alignment: item.lessonId != null
                    ? MainAxisAlignment.spaceBetween
                    : MainAxisAlignment.end,
                overflowAlignment: OverflowBarAlignment.end,
                children: [
                  if (item.lessonId != null)
                    TextButton(
                      onPressed: _busy
                          ? null
                          : () => context.push('/learn/${item.lessonId}'),
                      child: Text(item.freePreview ? tr('Open') : tr('Unlock')),
                    ),
                  Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      TextButton(
                        onPressed: _busy ? null : _reschedule,
                        child: Text(tr('Reschedule')),
                      ),
                      TextButton(
                        onPressed: _busy ? null : () => _setStatus('SKIPPED'),
                        child: Text(tr('Skip')),
                      ),
                      ElevatedButton(
                        onPressed: _busy ? null : () => _setStatus('DONE'),
                        child: Text(tr('Done', note: 'button')),
                      ),
                    ],
                  ),
                ],
              ),
            ],
          ],
        ),
      ),
    );
  }

  IconData _kindIcon(PlanItemKind kind) => switch (kind) {
    PlanItemKind.lesson => Icons.menu_book_outlined,
    PlanItemKind.weakTopicDrill => Icons.trending_up,
    PlanItemKind.mistakeDrill => Icons.error_outline,
    PlanItemKind.test => Icons.quiz_outlined,
    PlanItemKind.custom => Icons.edit_note,
    PlanItemKind.unknown => Icons.circle_outlined,
  };
}

class _StatusPill extends StatelessWidget {
  const _StatusPill({required this.status});

  final PlanItemStatus status;

  @override
  Widget build(BuildContext context) {
    final (label, tone) = switch (status) {
      PlanItemStatus.done => (tr('Done'), PillTone.done),
      PlanItemStatus.skipped => (tr('Skipped'), PillTone.quiet),
      PlanItemStatus.missed => (tr('Missed'), PillTone.warning),
      PlanItemStatus.rescheduled => (tr('Rescheduled'), PillTone.warning),
      PlanItemStatus.pending => (tr('Pending'), PillTone.info),
    };
    return PillBadge(label: label, tone: tone);
  }
}
