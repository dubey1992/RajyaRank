import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/auth/auth_repository.dart';
import '../../../core/i18n/i18n.dart';
import '../../../core/navigation/student_me.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/widgets/app_buttons.dart';
import '../../../core/widgets/app_field.dart';
import '../../../core/widgets/app_logo.dart';
import '../../../core/widgets/app_progress_bar.dart';
import '../../../core/widgets/choice_pill.dart';
import '../../../core/widgets/empty_state.dart';
import '../../auth/presentation/auth_page.dart';
import '../../dashboard/data/dashboard_repository.dart';
import '../data/onboarding_models.dart';
import '../data/onboarding_repository.dart';

const _steps = 5;

/// `/onboarding`: five short questions after sign-up. AP-09 replaces them.
class OnboardingScreen extends ConsumerStatefulWidget {
  const OnboardingScreen({super.key});

  @override
  ConsumerState<OnboardingScreen> createState() => _OnboardingScreenState();
}

class _OnboardingScreenState extends ConsumerState<OnboardingScreen> {
  final _instituteCode = TextEditingController();
  int _step = 0;

  String? _stateId;
  String? _examId;
  Qualification? _qualification;
  int _dailyMinutes = 60;
  bool _busy = false;
  String? _error;

  /// Why the institute's code didn't work. The answers are saved by then.
  String? _codeProblem;

  @override
  void dispose() {
    _instituteCode.dispose();
    super.dispose();
  }

  bool get _answered => switch (_step) {
    0 => _stateId != null,
    1 => _examId != null,
    2 => _qualification != null,
    _ => true,
  };

  void _goTo(int step) {
    HapticFeedback.selectionClick();
    setState(() {
      _step = step;
      _error = null;
    });
  }

  Future<void> _send(Future<void> Function(OnboardingRepository) action) async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await action(ref.read(onboardingRepositoryProvider));
    } catch (error) {
      if (mounted) setState(() => _error = apiErrorMessage(error));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _skip() => _send((api) async {
    await api.skip();
    _openHome();
  });

  void _finish() => _send((api) async {
    await api.submit(
      stateId: _stateId!,
      targetExamId: _examId!,
      qualification: _qualification!,
      dailyStudyMinutes: _dailyMinutes,
    );
    final code = _instituteCode.text.trim();
    if (code.isNotEmpty) {
      try {
        await api.joinInstitution(code);
      } catch (error) {
        // A wrong code never holds the student back, but they are told.
        if (mounted) setState(() => _codeProblem = apiErrorMessage(error));
        return;
      }
    }
    _openHome();
  });

  void _openHome() {
    if (!mounted) return;
    ref.invalidate(dashboardProvider);
    unawaited(ref.read(studentMeProvider.notifier).refresh());
    context.go('/dashboard');
  }

  @override
  Widget build(BuildContext context) {
    if (_codeProblem != null) {
      return AuthPage(
        children: [
          const Align(alignment: Alignment.centerLeft, child: LogoMark()),
          const SizedBox(height: 18),
          AuthTitle(
            tr("Let's set you up"),
            tr(
              'The rest of your profile was saved. You can join an institution later from Profile & Settings.',
            ),
          ),
          FormError(_codeProblem!),
          MainButton(label: tr('Continue'), onPressed: _openHome),
        ],
      );
    }
    final last = _step == _steps - 1;
    // The phone's Back goes to the question before this one.
    return PopScope(
      canPop: _step == 0,
      onPopInvokedWithResult: (popped, _) {
        if (!popped && !_busy) _goTo(_step - 1);
      },
      child: Scaffold(
        body: SafeArea(
          child: Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 480),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  _Header(step: _step, onSkip: _busy ? null : _skip),
                  Expanded(
                    child: SingleChildScrollView(
                      key: ValueKey(_step),
                      padding: const EdgeInsets.all(18),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: _question(),
                      ),
                    ),
                  ),
                  Padding(
                    padding: const EdgeInsets.fromLTRB(18, 10, 18, 16),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        if (_error != null) FormError(_error!),
                        Row(
                          children: [
                            if (_step > 0) ...[
                              OutlineBrandButton(
                                label: tr('Back'),
                                onPressed: _busy
                                    ? null
                                    : () => _goTo(_step - 1),
                              ),
                              const SizedBox(width: 12),
                            ],
                            Expanded(
                              child: MainButton(
                                label: last ? tr('Finish') : tr('Continue'),
                                busy: _busy,
                                onPressed: !_answered
                                    ? null
                                    : last
                                    ? _finish
                                    : () => _goTo(_step + 1),
                              ),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  List<Widget> _question() => switch (_step) {
    0 => [
      AuthTitle(
        tr('Where are you preparing from?'),
        tr('This helps us surface the right state-level exams for you.'),
      ),
      _ServerChoices(
        value: ref.watch(statesProvider),
        option: (state) => (value: state.id, label: state.name),
        selected: _stateId,
        onSelected: (id) => setState(() => _stateId = id),
        onRetry: () => ref.invalidate(statesProvider),
      ),
    ],
    1 => [
      AuthTitle(
        tr('Which exam are you targeting?'),
        tr('Your dashboard and study plan build around this exam.'),
      ),
      _ServerChoices(
        value: ref.watch(examsProvider),
        option: (exam) => (value: exam.id, label: exam.name),
        selected: _examId,
        onSelected: (id) => setState(() => _examId = id),
        onRetry: () => ref.invalidate(examsProvider),
      ),
    ],
    2 => [
      AuthTitle(
        tr("What's your current qualification?"),
        tr('We use this to recommend the right starting difficulty.'),
      ),
      ChoicePills(
        options: [
          for (final q in Qualification.values) (value: q, label: q.label),
        ],
        selected: _qualification,
        onSelected: (q) => setState(() => _qualification = q),
      ),
    ],
    3 => [
      AuthTitle(
        tr('How much can you study daily?'),
        tr(
          "We'll fit your study plan into this budget — you can change it later.",
        ),
      ),
      Text(
        switch ((_dailyMinutes ~/ 60, _dailyMinutes % 60)) {
          (0, final minutes) => tr('{0}m / day', args: [minutes]),
          (final hours, 0) => tr('{0}h / day', args: [hours]),
          (final hours, final minutes) => tr(
            '{0}h {1}m / day',
            args: [hours, minutes],
          ),
        },
        textAlign: TextAlign.center,
        style: AppText.bigTitle,
      ),
      Slider(
        value: _dailyMinutes.toDouble(),
        min: 15,
        max: 480,
        divisions: 31,
        label: tr('{0} min', args: [_dailyMinutes]),
        semanticFormatterCallback: (v) => tr('{0} min', args: [v.round()]),
        onChanged: (v) => setState(() => _dailyMinutes = v.round()),
      ),
    ],
    _ => [
      AuthTitle(
        tr('Joining through an institute?'),
        tr(
          'If your coaching institute gave you an access code, enter it here. Otherwise, just tap Finish.',
        ),
      ),
      AppField(
        label: tr('Institute access code (optional)'),
        controller: _instituteCode,
        textCapitalization: TextCapitalization.characters,
      ),
    ],
  };
}

class _Header extends StatelessWidget {
  const _Header({required this.step, required this.onSkip});

  final int step;
  final VoidCallback? onSkip;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.fromLTRB(18, 14, 18, 0),
    child: Column(
      children: [
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            const LogoMark(),
            TextButton(
              onPressed: onSkip,
              style: TextButton.styleFrom(
                minimumSize: const Size(48, 48),
                padding: const EdgeInsets.only(left: 12),
              ),
              child: Text(tr('Skip for now')),
            ),
          ],
        ),
        const SizedBox(height: 10),
        AppProgressBar(
          value: (step + 1) / _steps,
          label: tr('Step {0} of {1}', args: [step + 1, _steps]),
        ),
      ],
    ),
  );
}

/// Choices that come from the API.
class _ServerChoices<T> extends StatelessWidget {
  const _ServerChoices({
    required this.value,
    required this.option,
    required this.selected,
    required this.onSelected,
    required this.onRetry,
  });

  final AsyncValue<List<T>> value;
  final ({String value, String label}) Function(T item) option;
  final String? selected;
  final ValueChanged<String> onSelected;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) => value.when(
    // After "Try again" the circle shows, not the old error.
    skipLoadingOnRefresh: false,
    loading: () => const Padding(
      padding: EdgeInsets.all(32),
      child: Center(child: CircularProgressIndicator()),
    ),
    error: (error, _) =>
        ErrorState(message: apiErrorMessage(error), onRetry: onRetry),
    data: (items) => items.isEmpty
        ? EmptyState(
            icon: Icons.list_alt,
            title: tr('Nothing to choose from yet. You can skip this for now.'),
          )
        : ChoicePills(
            options: [for (final item in items) option(item)],
            selected: selected,
            onSelected: onSelected,
          ),
  );
}
