import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/i18n/i18n.dart';
import '../../../core/auth/auth_repository.dart';
import '../../../core/speech/speech_input.dart';
import '../../../core/theme/app_theme.dart';
import '../data/study_plan_models.dart';
import '../data/study_plan_repository.dart';

/// Lets an independent student build their own topic list — the mobile
/// mirror of web's custom-topics manager on `/study-plan`. The first
/// [StudyPlanAccessStatus.freeTopicLimit] topics are free; beyond that an
/// unsubscribed student is offered the plans screen instead of a raw 409.
/// With My subjects switched on there is no limit, topics have a subject, and
/// they can be spoken.
class CustomTopicsScreen extends ConsumerStatefulWidget {
  const CustomTopicsScreen({super.key});

  @override
  ConsumerState<CustomTopicsScreen> createState() => _CustomTopicsScreenState();
}

class _CustomTopicsScreenState extends ConsumerState<CustomTopicsScreen> {
  bool _adding = false;
  bool _bulkMode = false;
  bool _saving = false;
  bool _listening = false;
  bool _spoken = false;
  String? _error;

  final _nameController = TextEditingController();
  final _subjectController = TextEditingController();
  final _moduleController = TextEditingController();
  final _bulkController = TextEditingController();

  late final SpeechInput _speech = ref.read(speechInputProvider);

  @override
  void dispose() {
    if (_listening) _speech.cancel();
    _nameController.dispose();
    _subjectController.dispose();
    _moduleController.dispose();
    _bulkController.dispose();
    super.dispose();
  }

  Future<void> _speak() async {
    if (_listening) return _speech.stop();
    setState(() {
      _listening = true;
      _error = null;
    });
    await _speech.listen(
      hindi: isHindi,
      onText: (text) {
        // A list gets a new line. A single topic is replaced, so a wrong
        // word can simply be said again.
        final box = _bulkMode ? _bulkController : _nameController;
        final before = _bulkMode ? box.text.trimRight() : '';
        box.text = before.isEmpty ? text : '$before\n$text';
        _spoken = true;
      },
      onProblem: (problem) => setState(
        () => _error = switch (problem) {
          SpeechProblem.unavailable => tr('Voice typing isn\'t available. Allow the microphone for RajyaRank in your phone settings, or type the topic.'),
          SpeechProblem.nothingHeard => tr('Nothing was heard. Press the button and speak again.'),
          SpeechProblem.failed => tr('Your voice couldn\'t be turned into text. Try again, or type the topic.'),
        },
      ),
      onEnd: () => setState(() => _listening = false),
    );
  }

  /// Saves through My subjects, which has no topic limit.
  Future<void> _submitToMySubjects() async {
    final names = (_bulkMode ? _bulkController.text.split('\n') : [_nameController.text])
        .map((l) => l.trim())
        .where((l) => l.isNotEmpty)
        .toList();
    if (names.isEmpty) {
      setState(() => _error = tr('Enter at least one topic.'));
      return;
    }
    if (names.any((n) => n.length > 200)) {
      setState(() => _error = tr('A topic is too long. Put one topic on each line.'));
      return;
    }
    if (names.length > 200) {
      setState(() => _error = tr('Add up to 200 topics at a time.'));
      return;
    }
    setState(() {
      _saving = true;
      _error = null;
    });
    final subject = _subjectController.text.trim();
    final chapter = _moduleController.text.trim();
    try {
      final saved = await ref.read(studyPlanRepositoryProvider).addMyTopics(
            names: names,
            subject: subject.isEmpty ? null : subject,
            chapter: chapter.isEmpty ? null : chapter,
            spoken: _spoken,
          );
      ref.invalidate(customTopicsProvider);
      ref.invalidate(studyPlanWeekProvider);
      if (!mounted) return;
      _nameController.clear();
      _bulkController.clear();
      _spoken = false;
      setState(() => _adding = false);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text([
            tr('{0} added.', args: [saved.added]),
            if (saved.skipped > 0) tr('{0} already in your list.', args: [saved.skipped]),
          ].join(' ')),
        ),
      );
    } catch (error) {
      if (mounted) setState(() => _error = apiErrorMessage(error));
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _submitSingle() async {
    final name = _nameController.text.trim();
    if (name.isEmpty) return;
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      await ref.read(studyPlanRepositoryProvider).createCustomTopic(
            name: name,
            moduleName: _moduleController.text.trim().isEmpty ? null : _moduleController.text.trim(),
          );
      _nameController.clear();
      ref.invalidate(customTopicsProvider);
      ref.invalidate(studyPlanAccessStatusProvider);
      ref.invalidate(studyPlanWeekProvider);
      setState(() => _adding = false);
    } catch (error) {
      if (apiErrorCode(error) == 'SUBSCRIPTION_REQUIRED') {
        await _promptSubscriptionRequired();
      } else {
        setState(() => _error = apiErrorMessage(error));
      }
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _submitBulk() async {
    final names = _bulkController.text
        .split('\n')
        .map((l) => l.trim())
        .where((l) => l.isNotEmpty)
        .toList();
    if (names.isEmpty) return;
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      await ref.read(studyPlanRepositoryProvider).bulkCreateCustomTopics(
            names: names,
            moduleName: _moduleController.text.trim().isEmpty ? null : _moduleController.text.trim(),
          );
      _bulkController.clear();
      ref.invalidate(customTopicsProvider);
      ref.invalidate(studyPlanAccessStatusProvider);
      ref.invalidate(studyPlanWeekProvider);
      setState(() {
        _adding = false;
        _bulkMode = false;
      });
    } catch (error) {
      if (apiErrorCode(error) == 'SUBSCRIPTION_REQUIRED') {
        await _promptSubscriptionRequired();
      } else {
        setState(() => _error = apiErrorMessage(error));
      }
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _delete(CustomTopicView topic) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(tr('Remove topic?')),
        content: Text(tr('"{0}" will be removed from your study plan.', args: [topic.name])),
        actions: [
          TextButton(onPressed: () => Navigator.of(context).pop(false), child: Text(tr('Cancel'))),
          TextButton(onPressed: () => Navigator.of(context).pop(true), child: Text(tr('Remove'))),
        ],
      ),
    );
    if (confirmed != true) return;
    try {
      await ref.read(studyPlanRepositoryProvider).deleteCustomTopic(topic.id);
      ref.invalidate(customTopicsProvider);
      ref.invalidate(studyPlanAccessStatusProvider);
      ref.invalidate(studyPlanWeekProvider);
    } catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(apiErrorMessage(error))));
      }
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
    if (confirmed == true && mounted) {
      context.push('/pricing');
    }
  }

  @override
  Widget build(BuildContext context) {
    final topics = ref.watch(customTopicsProvider);
    final access = ref.watch(studyPlanAccessStatusProvider);
    final features = ref.watch(topicFeaturesProvider).valueOrNull ?? (mySubjects: false, voice: false);

    return Scaffold(
      appBar: AppBar(
        title: Text(tr('My Topics')),
        actions: [
          IconButton(
            icon: Icon(_adding ? Icons.close : Icons.add),
            tooltip: _adding ? tr('Cancel') : tr('Add topic'),
            onPressed: () => setState(() => _adding = !_adding),
          ),
        ],
      ),
      // One scroll view, so the form is never cut off by the keyboard.
      body: CustomScrollView(
        slivers: [
          SliverToBoxAdapter(child: access.maybeWhen(
            data: (status) => status.hasActiveSubscription
                ? const SizedBox.shrink()
                : Container(
                    width: double.infinity,
                    color: AppColors.navy100,
                    padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
                    child: Text(
                      tr('{0}/{1} free topics used', args: [status.customTopicCount, status.freeTopicLimit]),
                      style: const TextStyle(fontSize: 12, color: AppColors.navy900),
                    ),
                  ),
            orElse: () => const SizedBox.shrink(),
          )),
          if (_adding)
            SliverToBoxAdapter(child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: SegmentedButton<bool>(
                          segments: [
                            ButtonSegment(value: false, label: Text(tr('Single'))),
                            ButtonSegment(value: true, label: Text(tr('Bulk paste'))),
                          ],
                          selected: {_bulkMode},
                          onSelectionChanged: _listening ? null : (s) => setState(() => _bulkMode = s.first),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 12),
                  if (features.mySubjects) ...[
                    TextField(
                      controller: _subjectController,
                      maxLength: 100,
                      decoration: InputDecoration(
                        hintText: tr('Subject (optional)'),
                        counterText: '',
                        border: OutlineInputBorder(),
                      ),
                    ),
                    const SizedBox(height: 10),
                  ],
                  TextField(
                    controller: _moduleController,
                    decoration: InputDecoration(
                      hintText: tr('Module/chapter name (optional)'),
                      border: OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 10),
                  if (_bulkMode)
                    TextField(
                      controller: _bulkController,
                      maxLines: 6,
                      decoration: InputDecoration(
                        hintText: tr('One topic per line\ne.g.\nIndian Polity - Fundamental Rights\nModern History - 1857 Revolt'),
                        border: OutlineInputBorder(),
                      ),
                    )
                  else
                    TextField(
                      controller: _nameController,
                      decoration: InputDecoration(
                        hintText: tr('Topic name'),
                        border: OutlineInputBorder(),
                      ),
                    ),
                  if (features.voice) ...[
                    const SizedBox(height: 10),
                    OutlinedButton.icon(
                      onPressed: _saving ? null : _speak,
                      icon: Icon(_listening ? Icons.stop : Icons.mic),
                      label: Text(_listening ? tr('Listening… press to stop') : tr('Say a topic')),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      tr('Your phone may send the sound to its maker, such as Google, to turn it into text. RajyaRank never gets the sound.'),
                      style: const TextStyle(fontSize: 12, color: AppColors.muted),
                    ),
                  ],
                  if (_error != null) ...[
                    const SizedBox(height: 10),
                    Text(_error!, style: const TextStyle(color: AppColors.danger)),
                  ],
                  const SizedBox(height: 10),
                  ElevatedButton(
                    onPressed: _saving || _listening
                        ? null
                        : features.mySubjects
                        ? _submitToMySubjects
                        : (_bulkMode ? _submitBulk : _submitSingle),
                    child: _saving
                        ? const SizedBox(
                            width: 18,
                            height: 18,
                            child: CircularProgressIndicator(strokeWidth: 2.2, color: Colors.white),
                          )
                        : Text(_bulkMode ? tr('Add topics') : tr('Add topic')),
                  ),
                ],
              ),
            )),
          const SliverToBoxAdapter(child: Divider(height: 1, color: AppColors.line)),
          topics.when(
              loading: () => const SliverFillRemaining(hasScrollBody: false, child: Center(child: CircularProgressIndicator())),
              error: (error, _) => SliverFillRemaining(hasScrollBody: false, child: Center(child: Text(apiErrorMessage(error)))),
              data: (list) {
                if (list.isEmpty) {
                  return SliverFillRemaining(
                    hasScrollBody: false,
                    child: Center(child: Padding(
                      padding: EdgeInsets.all(24),
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(Icons.checklist, size: 40, color: AppColors.muted),
                          SizedBox(height: 10),
                          Text(
                            tr('No custom topics yet'),
                            style: TextStyle(fontWeight: FontWeight.w700, fontSize: 15),
                          ),
                          SizedBox(height: 6),
                          Text(
                            features.mySubjects ? tr('Add topics from your own syllabus. They go into your study plan by themselves.') : tr('Add topics from your own syllabus — one at a time, or paste a whole list at once under the same module name. Each topic is automatically woven into your day-by-day Study Plan alongside any course lessons, where you can mark it done or reschedule it like any other task. The first 3 topics are free; beyond that an active subscription plan is needed.'),
                            textAlign: TextAlign.center,
                            style: TextStyle(color: AppColors.muted, fontSize: 12.5, height: 1.4),
                          ),
                        ],
                      ),
                    )),
                  );
                }
                return SliverPadding(
                  padding: const EdgeInsets.all(16),
                  sliver: SliverList.separated(
                  itemCount: list.length,
                  separatorBuilder: (_, _) => const SizedBox(height: 8),
                  itemBuilder: (context, i) {
                    final t = list[i];
                    return Card(
                      margin: EdgeInsets.zero,
                      child: ListTile(
                        title: Text(t.name, style: const TextStyle(fontWeight: FontWeight.w600)),
                        subtitle: Text(
                          [
                            if (t.subject != null) t.subject!,
                            if (t.moduleName != null) t.moduleName!,
                            tr('{0} min', args: [t.estimatedMinutes]),
                          ].join(' · '),
                        ),
                        trailing: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Container(
                              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                              decoration: BoxDecoration(
                                color: (t.scheduled ? AppColors.success : AppColors.danger).withValues(alpha: 0.1),
                                borderRadius: BorderRadius.circular(20),
                              ),
                              child: Text(
                                t.scheduled ? tr('Scheduled') : tr('Not yet scheduled'),
                                style: TextStyle(
                                  fontSize: 10,
                                  fontWeight: FontWeight.w600,
                                  color: t.scheduled ? AppColors.success : AppColors.danger,
                                ),
                              ),
                            ),
                            IconButton(
                              icon: const Icon(Icons.delete_outline, size: 20),
                              onPressed: () => _delete(t),
                            ),
                          ],
                        ),
                      ),
                    );
                  },
                ));
              },
            ),
        ],
      ),
    );
  }
}
