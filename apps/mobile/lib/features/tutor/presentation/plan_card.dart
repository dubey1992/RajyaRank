import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/i18n/i18n.dart';
import '../../../core/auth/auth_repository.dart';
import '../../../core/navigation/home_shell.dart';
import '../../../core/theme/app_theme.dart';
import '../data/tutor_models.dart';
import '../data/tutor_repository.dart';
import 'syllabus_card.dart' show CardShell, formatIsoDate;

const _choices = [30, 60, 90, 120, 180, 240, 300, 360, 480];
const _weeksShown = 4;
// Hand-ported from `MAX_PLAN_DAYS` (packages/contracts/src/tutor-plan.ts).
const _maxPlanDays = 366;

/// The plan the tutor offers (OL-12), ported from
/// apps/web/components/PlanCard.tsx. The student's own plan stays until
/// they press "Use this plan".
class PlanCard extends ConsumerStatefulWidget {
  const PlanCard({
    super.key,
    required this.until,
    required this.minutesPerDay,
    required this.saves,
  });

  final String until;
  final int minutesPerDay;
  /// Changes when topics are saved, so the preview re-fetches.
  final int saves;

  @override
  ConsumerState<PlanCard> createState() => _PlanCardState();
}

class _PlanCardState extends ConsumerState<PlanCard> {
  late String _until = widget.until;
  late int _minutes = widget.minutesPerDay;
  BuiltPlanPreview? _plan;
  bool _showAll = false;
  bool _busy = false;
  bool _used = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _loadPlan();
  }

  @override
  void didUpdateWidget(covariant PlanCard oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.saves != widget.saves) _loadPlan();
  }

  Future<void> _loadPlan() async {
    setState(() => _error = null);
    try {
      final plan = await ref.read(tutorRepositoryProvider).previewPlan(until: _until, minutesPerDay: _minutes);
      if (!mounted) return;
      setState(() => _plan = plan);
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _plan = null;
        _error = tr("The plan didn't open. Check your internet.");
      });
    }
  }

  String _time(int minutes) {
    final h = minutes ~/ 60;
    final rest = minutes % 60;
    if (h > 0 && rest > 0) return tr('{0} hr {1} min', args: [h, rest]);
    if (h > 0) return h == 1 ? tr('{0} hour', args: [h]) : tr('{0} hours', args: [h]);
    return tr('{0} min', args: [rest]);
  }

  Future<void> _use() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ref.read(tutorRepositoryProvider).usePlan(until: _until, minutesPerDay: _minutes);
      if (!mounted) return;
      setState(() => _used = true);
    } catch (error) {
      if (!mounted) return;
      setState(() => _error = apiErrorMessage(error));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _openStudyPlan() {
    ref.read(homeTabIndexProvider.notifier).state = 3;
    context.go('/dashboard');
  }

  Future<void> _pickUntil() async {
    final now = DateTime.now();
    final first = now.add(const Duration(days: 1));
    final last = now.add(Duration(days: _maxPlanDays - 1));
    final picked = await showDatePicker(
      context: context,
      initialDate: DateTime.tryParse(_until) ?? first,
      firstDate: first,
      lastDate: last,
    );
    if (picked != null) {
      setState(() => _until = picked.toIso8601String().substring(0, 10));
      _loadPlan();
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_used) {
      return CardShell(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              tr('Your study plan is set up to {0}.', args: [formatIsoDate(_until)]),
              style: const TextStyle(fontWeight: FontWeight.w700, color: AppColors.success),
            ),
            TextButton(onPressed: _openStudyPlan, child: Text(tr("See today's plan"))),
          ],
        ),
      );
    }

    final plan = _plan;
    final needed = plan == null ? 0 : (plan.neededMinutesPerDay > 720 ? 720 : plan.neededMinutesPerDay);
    final minuteChoices = {..._choices, _minutes}.toList()..sort();

    return CardShell(
      semanticsLabel: tr('Study plan'),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(tr('Study plan to {0}', args: [formatIsoDate(_until)]), style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w900)),
          const SizedBox(height: 10),
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: _Field(
                  label: tr('Time a day'),
                  child: DropdownButtonFormField<int>(
                    initialValue: _minutes,
                    isDense: true,
                    items: [for (final m in minuteChoices) DropdownMenuItem(value: m, child: Text(_time(m)))],
                    onChanged: (value) {
                      if (value == null) return;
                      setState(() => _minutes = value);
                      _loadPlan();
                    },
                  ),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: _Field(
                  label: tr('Last day'),
                  child: OutlinedButton(
                    onPressed: _pickUntil,
                    child: Text(formatIsoDate(_until)),
                  ),
                ),
              ),
            ],
          ),
          if (_error != null) ...[
            const SizedBox(height: 10),
            Text(_error!, style: const TextStyle(color: AppColors.danger, fontSize: 13)),
            if (plan == null)
              TextButton(onPressed: _loadPlan, child: Text(tr('Try again'))),
          ],
          if (plan == null && _error == null) ...[
            const SizedBox(height: 10),
            Text(tr('Opening the plan…'), style: const TextStyle(fontSize: 13, color: AppColors.muted)),
          ] else if (plan != null && plan.toLearn == 0) ...[
            const SizedBox(height: 10),
            Text(
              tr('Save the syllabus to My subjects first. The plan will then appear here.'),
              style: const TextStyle(fontSize: 13),
            ),
          ] else if (plan != null) ...[
            const SizedBox(height: 10),
            Text(
              plan.leftOut > 0
                  ? tr('Only {0} of {1} topics fit in this time.', args: [plan.toLearn - plan.leftOut, plan.toLearn])
                  : plan.learntBy != null
                      ? (plan.toLearn == 1
                          ? tr('{0} topic, all studied by {1}. Then revision.', args: [plan.toLearn, formatIsoDate(plan.learntBy!)])
                          : tr('{0} topics, all studied by {1}. Then revision.', args: [plan.toLearn, formatIsoDate(plan.learntBy!)]))
                      : (plan.toLearn == 1
                          ? tr('{0} topic. Then revision.', args: [plan.toLearn])
                          : tr('{0} topics. Then revision.', args: [plan.toLearn])),
              style: const TextStyle(fontSize: 13),
            ),
            if (plan.leftOut > 0 && needed > _minutes)
              TextButton(
                onPressed: () {
                  setState(() => _minutes = needed);
                  _loadPlan();
                },
                child: Text(tr('Study {0} a day to fit them all', args: [_time(needed)])),
              ),
            Container(
              margin: const EdgeInsets.only(top: 6),
              decoration: const BoxDecoration(border: Border(top: BorderSide(color: AppColors.line), bottom: BorderSide(color: AppColors.line))),
              child: Column(
                children: [
                  for (final week in (_showAll ? plan.weeks : plan.weeks.take(_weeksShown).toList()))
                    Container(
                      padding: const EdgeInsets.symmetric(vertical: 8),
                      decoration: const BoxDecoration(border: Border(top: BorderSide(color: AppColors.line, width: 0.5))),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(tr('From {0}', args: [formatIsoDate(week.from)]), style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13)),
                          if (week.subjects.isNotEmpty)
                            Text(
                              week.subjects.take(4).join(', ') + (week.subjects.length > 4 ? tr(' and {0} more', args: [week.subjects.length - 4]) : ''),
                              style: const TextStyle(fontSize: 11),
                            ),
                          Text(
                            [
                              if (week.topics > 0) tr('{0} to learn', args: [week.topics]),
                              if (week.revisions > 0) tr('{0} to revise', args: [week.revisions]),
                              if (week.tests > 0)
                                (week.tests == 1 ? tr('{0} test', args: [week.tests]) : tr('{0} tests', args: [week.tests])),
                            ].join(' · '),
                            style: const TextStyle(fontSize: 11, color: AppColors.muted),
                          ),
                        ],
                      ),
                    ),
                ],
              ),
            ),
            if (plan.weeks.length > _weeksShown)
              TextButton(
                onPressed: () => setState(() => _showAll = !_showAll),
                child: Text(_showAll ? tr('Show fewer weeks') : tr('Show all {0} weeks', args: [plan.weeks.length])),
              ),
            const SizedBox(height: 6),
            ElevatedButton(
              onPressed: _busy ? null : _use,
              child: _busy
                  ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                  : Text(tr('Use this plan')),
            ),
            const SizedBox(height: 4),
            Text(
              tr('It replaces the study plan you have now.'),
              style: const TextStyle(fontSize: 11, color: AppColors.muted),
            ),
          ],
        ],
      ),
    );
  }
}

class _Field extends StatelessWidget {
  const _Field({required this.label, required this.child});
  final String label;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(label, style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700)),
        const SizedBox(height: 4),
        child,
      ],
    );
  }
}
