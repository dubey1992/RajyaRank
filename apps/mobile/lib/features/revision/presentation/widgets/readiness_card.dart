import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../../core/i18n/i18n.dart';
import '../../../../core/theme/app_theme.dart';
import '../../../../core/widgets/app_buttons.dart';
import '../../../../core/widgets/app_card.dart';
import '../../../../core/widgets/app_progress_bar.dart';
import '../../../../core/widgets/app_sheet.dart';
import '../../data/revision_models.dart';
import '../../data/revision_repository.dart';

const _dimensions = [
  ('Concept mastery', 35, 'How well you know the concepts you\'ve studied so far.'),
  ('Syllabus coverage', 20, 'How much of your target exam\'s syllabus you\'ve touched.'),
  ('Revision retention', 20, 'Whether earlier topics are still sticking on revisit.'),
  ('Test efficiency', 15, 'Accuracy and pace across your recent test attempts.'),
  ('Consistency', 10, 'How regularly you\'ve been showing up to study.'),
];

/// The readiness score and how it is made up. Nothing when the request fails.
class ReadinessCard extends ConsumerWidget {
  const ReadinessCard({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) =>
      ref.watch(readinessProvider).when(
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
              Text(tr('Exam readiness'), style: AppText.cardTitle),
              const SizedBox(height: 8),
              ...data.available ? _score(context, data) : _noScore(context, data),
            ],
          ),
        ),
      );

  List<Widget> _noScore(BuildContext context, ReadinessData data) {
    final noExam = data.reason == 'ONBOARDING_INCOMPLETE';
    return [
      Text(
        noExam
            ? tr('Set a target exam to see your readiness score.')
            : tr('Not yet available for your exam.'),
        style: AppText.second,
      ),
      if (noExam) ...[
        const SizedBox(height: 12),
        OutlineBrandButton(
          label: tr('Set target exam'),
          onPressed: () => context.go('/account'),
        ),
      ],
    ];
  }

  List<Widget> _score(BuildContext context, ReadinessData data) {
    final breakdown = data.breakdown;
    return [
      Text('${data.score}%', style: AppText.bigNumber),
      const SizedBox(height: 6),
      AppProgressBar(value: data.score / 100, label: tr('Exam readiness')),
      const SizedBox(height: 10),
      Text(
        tr('Not a rank or selection predictor — a study-behaviour signal.'),
        style: AppText.second,
      ),
      if (breakdown != null)
        _LinkButton(
          label: tr('How is this calculated?'),
          onPressed: () => _showBreakdown(context, breakdown),
        ),
    ];
  }

  void _showBreakdown(BuildContext context, ReadinessBreakdown b) {
    final values = [
      b.conceptMastery,
      b.syllabusCoverage,
      b.revisionRetention,
      b.testEfficiency,
      b.consistency,
    ];
    showAppSheet<void>(
      context,
      title: tr('Readiness breakdown'),
      children: [
        Text(
          tr('Five weighted dimensions, not a rank or selection predictor.'),
          style: AppText.second,
        ),
        for (final (i, (name, weight, about)) in _dimensions.indexed) ...[
          const SizedBox(height: 16),
          Row(
            children: [
              Expanded(
                child: Text('${tr(name)} · $weight%', style: AppText.rowTitle),
              ),
              const SizedBox(width: 12),
              Text('${values[i]}%', style: AppText.rowTitle),
            ],
          ),
          const SizedBox(height: 2),
          Text(tr(about), style: AppText.second),
          const SizedBox(height: 8),
          AppProgressBar(value: values[i] / 100, label: tr(name)),
        ],
      ],
    );
  }
}

class _LinkButton extends StatelessWidget {
  const _LinkButton({required this.label, required this.onPressed});

  final String label;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) => Align(
    alignment: AlignmentDirectional.centerStart,
    child: TextButton(
      style: TextButton.styleFrom(
        padding: EdgeInsets.zero,
        minimumSize: const Size(48, 48),
      ),
      onPressed: onPressed,
      child: Text(label),
    ),
  );
}
