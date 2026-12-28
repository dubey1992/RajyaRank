import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/i18n/i18n.dart';
import '../../../core/auth/auth_repository.dart';
import '../../../core/navigation/home_shell.dart';
import '../../../core/theme/app_theme.dart';
import '../data/tutor_models.dart';
import '../data/tutor_repository.dart';

/// The card shell both the syllabus and plan cards share — the mobile
/// mirror of web's `cardClass` (apps/web/components/SyllabusCard.tsx).
class CardShell extends StatelessWidget {
  const CardShell({super.key, required this.child, this.semanticsLabel});
  final Widget child;
  final String? semanticsLabel;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      container: true,
      label: semanticsLabel,
      child: Container(
        width: double.infinity,
        margin: const EdgeInsets.symmetric(vertical: 6),
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: AppColors.line),
        ),
        child: child,
      ),
    );
  }
}

/// `dd/mm/yyyy` — the one date format used across the whole app (see
/// order_history_screen.dart).
String formatIsoDate(String iso) {
  final date = DateTime.tryParse(iso);
  if (date == null) return iso;
  final dd = date.day.toString().padLeft(2, '0');
  final mm = date.month.toString().padLeft(2, '0');
  return '$dd/$mm/${date.year}';
}

class _Subject {
  _Subject(this.name, this.indexes);
  final String name;
  final List<int> indexes;
}

class _Stage {
  _Stage(this.name, this.subjects);
  final String name;
  final List<_Subject> subjects;
}

/// "Prelims: Reasoning" goes under a "Prelims" heading — ported from
/// SyllabusCard.tsx's `groupTopics`.
List<_Stage> _groupTopics(List<SyllabusTopicView> topics) {
  final stageRe = RegExp(r'^([^:]{2,30}):\s+(.+)$', unicode: true);
  final stages = <String, Map<String, List<int>>>{};
  for (var i = 0; i < topics.length; i++) {
    final match = stageRe.firstMatch(topics[i].subject);
    final stageName = match?.group(1) ?? '';
    final subjectName = match?.group(2) ?? topics[i].subject;
    final subjects = stages.putIfAbsent(stageName, () => {});
    (subjects[subjectName] ??= []).add(i);
  }
  return [
    for (final entry in stages.entries)
      _Stage(entry.key, [for (final s in entry.value.entries) _Subject(s.key, s.value)]),
  ];
}

/// A syllabus the student looks through and saves (OL-12), ported from
/// apps/web/components/SyllabusCard.tsx. Nothing is added to My subjects
/// until they press Save.
class SyllabusCard extends ConsumerStatefulWidget {
  const SyllabusCard({super.key, required this.draftId, required this.onSaved, required this.onAsk});

  final String draftId;
  final void Function(int added) onSaved;
  final void Function(String text) onAsk;

  @override
  ConsumerState<SyllabusCard> createState() => _SyllabusCardState();
}

class _SyllabusCardState extends ConsumerState<SyllabusCard> {
  SyllabusDraftView? _draft;
  Timer? _pollTimer;
  bool _offline = false;
  final Set<int> _off = {};
  final Map<int, String> _names = {};
  bool _editing = false;
  bool _saving = false;
  SavedTopicsResult? _result;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _pollTimer?.cancel();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final next = await ref.read(tutorRepositoryProvider).getSyllabusDraft(widget.draftId);
      if (!mounted) return;
      setState(() {
        _offline = false;
        _draft = next;
      });
      if (next.status == 'BUILDING') {
        _pollTimer = Timer(const Duration(seconds: 3), _load);
      }
    } catch (_) {
      if (!mounted) return;
      setState(() => _offline = true);
      _pollTimer = Timer(const Duration(seconds: 3), _load);
    }
  }

  List<SyllabusTopicView> get _kept {
    final draft = _draft;
    if (draft == null) return const [];
    final kept = <SyllabusTopicView>[];
    for (var i = 0; i < draft.topics.length; i++) {
      final t = draft.topics[i];
      if (_off.contains(i) || t.alreadyAdded) continue;
      final name = _names[i]?.trim();
      kept.add(SyllabusTopicView(
        subject: t.subject,
        chapter: t.chapter,
        name: (name == null || name.isEmpty) ? t.name : name,
        minutes: t.minutes,
        alreadyAdded: false,
      ));
    }
    return kept;
  }

  Future<void> _save() async {
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      final res = await ref.read(tutorRepositoryProvider).saveSyllabusDraft(widget.draftId, _kept);
      if (!mounted) return;
      setState(() {
        _result = res;
        _editing = false;
      });
      widget.onSaved(res.added);
    } catch (error) {
      if (!mounted) return;
      setState(() => _error = apiErrorMessage(error));
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  void _openMySubjects() {
    ref.read(homeTabIndexProvider.notifier).state = 3;
    context.go('/dashboard');
  }

  @override
  Widget build(BuildContext context) {
    final draft = _draft;

    if (draft == null || draft.status == 'BUILDING') {
      return CardShell(
        semanticsLabel: tr('Opening the syllabus…'),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                const SizedBox(
                  width: 16,
                  height: 16,
                  child: CircularProgressIndicator(strokeWidth: 2, color: AppColors.orange500),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    draft != null ? tr('Writing the {0} syllabus…', args: [draft.title]) : tr('Opening the syllabus…'),
                    style: const TextStyle(fontWeight: FontWeight.w700),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 6),
            Text(
              _offline
                  ? tr("No internet. This will appear once you're back online.")
                  : tr('This can take a minute or two. You can keep asking questions.'),
              style: const TextStyle(fontSize: 12, color: AppColors.muted),
            ),
          ],
        ),
      );
    }

    if (draft.status == 'FAILED') {
      final unknown = draft.failReason == 'unknown';
      return CardShell(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              unknown
                  ? tr('I couldn\'t find an exam or class called "{0}".', args: [draft.title])
                  : tr("The {0} syllabus couldn't be written just now.", args: [draft.title]),
              style: const TextStyle(fontWeight: FontWeight.w700),
            ),
            const SizedBox(height: 4),
            Text(
              unknown
                  ? tr('Ask again with its full name, or add the topics yourself.')
                  : tr("It didn't count towards today's limit."),
              style: const TextStyle(fontSize: 12, color: AppColors.muted),
            ),
            if (!unknown) ...[
              const SizedBox(height: 8),
              TextButton(
                onPressed: () => widget.onAsk(tr('Show me the syllabus for {0}.', args: [draft.title])),
                child: Text(tr('Try again')),
              ),
            ],
          ],
        ),
      );
    }

    final result = _result;
    if (result != null) {
      return CardShell(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              result.added == 1
                  ? tr('{0}: {1} topic saved to My subjects.', args: [draft.title, result.added])
                  : tr('{0}: {1} topics saved to My subjects.', args: [draft.title, result.added]),
              style: const TextStyle(fontWeight: FontWeight.w700, color: AppColors.success),
            ),
            TextButton(onPressed: _openMySubjects, child: Text(tr('Open My subjects'))),
          ],
        ),
      );
    }

    final ai = draft.isAiDraft;
    final stages = _groupTopics(draft.topics);
    final kept = _kept;

    return CardShell(
      semanticsLabel: tr('{0} syllabus', args: [draft.title]),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(tr('{0} syllabus', args: [draft.title]), style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w900)),
          const SizedBox(height: 8),
          Wrap(
            spacing: 6,
            runSpacing: 6,
            children: [
              if (ai) _Chip(text: tr('AI draft: check the official notice'), bg: const Color(0xFFFFF4E8), fg: const Color(0xFF7A3E00)),
              if (draft.checkedAt != null) _Chip(text: tr('Checked by RajyaRank'), bg: AppColors.teal100, fg: AppColors.success),
              _Chip(text: _sourceText(draft), bg: const Color(0xFFEEF1F7), fg: const Color(0xFF28407A)),
            ],
          ),
          const SizedBox(height: 10),
          Text(tr("Untick anything you don't need, then save it."), style: const TextStyle(fontSize: 13)),
          for (final stage in stages) ...[
            const SizedBox(height: 10),
            if (stage.name.isNotEmpty)
              Text(
                stage.name.toUpperCase(),
                style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w800, color: AppColors.muted, letterSpacing: 0.5),
              ),
            for (final subject in stage.subjects)
              _SubjectTile(
                subject: subject,
                topics: draft.topics,
                off: _off,
                names: _names,
                editing: _editing,
                onToggle: (indexes, on) => setState(() {
                  for (final i in indexes) {
                    if (on) {
                      _off.remove(i);
                    } else {
                      _off.add(i);
                    }
                  }
                }),
                onRename: (i, name) => setState(() => _names[i] = name),
              ),
          ],
          if (ai) ...[
            const SizedBox(height: 10),
            Text(
              tr('Always check exam dates, fees and eligibility in the official notice.'),
              style: const TextStyle(fontSize: 11, color: AppColors.muted),
            ),
          ],
          if (_error != null) ...[
            const SizedBox(height: 10),
            Text(_error!, style: const TextStyle(color: AppColors.danger, fontSize: 13)),
          ],
          const SizedBox(height: 10),
          Row(
            children: [
              OutlinedButton(
                onPressed: _saving
                    ? null
                    : () => setState(() {
                        _editing = !_editing;
                      }),
                child: Text(_editing ? tr('Done') : tr('Edit')),
              ),
              const SizedBox(width: 8),
              ElevatedButton(
                onPressed: (_saving || kept.isEmpty) ? null : _save,
                child: _saving
                    ? const SizedBox(
                        width: 16,
                        height: 16,
                        child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                      )
                    : Text(tr('Save to My subjects')),
              ),
            ],
          ),
        ],
      ),
    );
  }

  String _sourceText(SyllabusDraftView draft) {
    switch (draft.source) {
      case 'OFFICIAL':
        final name = draft.sourceName?.isNotEmpty == true ? draft.sourceName! : tr('official page');
        return draft.readAt != null
            ? tr('Source: {0}, read on {1}', args: [name, formatIsoDate(draft.readAt!)])
            : tr('Source: {0}', args: [name]);
      case 'INSTITUTE':
        final name = draft.sourceName?.isNotEmpty == true ? draft.sourceName! : tr('Your institute');
        return tr("{0}'s syllabus", args: [name]);
      case 'RAJYARANK':
        return tr("RajyaRank's syllabus");
      default:
        return draft.readAt != null
            ? tr("Source: the AI's own knowledge, {0}", args: [formatIsoDate(draft.readAt!)])
            : tr("Source: the AI's own knowledge");
    }
  }
}

class _Chip extends StatelessWidget {
  const _Chip({required this.text, required this.bg, required this.fg});
  final String text;
  final Color bg;
  final Color fg;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
      decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(999)),
      child: Text(text, style: TextStyle(fontSize: 11, fontWeight: FontWeight.w800, color: fg)),
    );
  }
}

class _SubjectTile extends StatelessWidget {
  const _SubjectTile({
    required this.subject,
    required this.topics,
    required this.off,
    required this.names,
    required this.editing,
    required this.onToggle,
    required this.onRename,
  });

  final _Subject subject;
  final List<SyllabusTopicView> topics;
  final Set<int> off;
  final Map<int, String> names;
  final bool editing;
  final void Function(List<int> indexes, bool on) onToggle;
  final void Function(int index, String name) onRename;

  @override
  Widget build(BuildContext context) {
    final free = subject.indexes.where((i) => !topics[i].alreadyAdded).toList();
    final ticked = free.where((i) => !off.contains(i)).length;
    final tristate = free.isEmpty
        ? false
        : ticked == 0
            ? false
            : ticked == free.length
                ? true
                : null;
    String? lastChapter;

    return ExpansionTile(
      tilePadding: EdgeInsets.zero,
      childrenPadding: const EdgeInsets.only(left: 16, bottom: 6),
      leading: Checkbox(
        value: tristate,
        tristate: true,
        onChanged: free.isEmpty ? null : (_) => onToggle(free, ticked < free.length),
        activeColor: AppColors.orange500,
      ),
      title: Text(subject.name, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14)),
      subtitle: Text(
        free.isEmpty ? tr('Already added') : tr('{0} of {1} topics', args: [ticked, free.length]),
        style: const TextStyle(fontSize: 11, color: AppColors.muted),
      ),
      children: [
        for (final i in subject.indexes) ...() {
          final t = topics[i];
          final widgets = <Widget>[];
          if (t.chapter != null && t.chapter != lastChapter) {
            widgets.add(Padding(
              padding: const EdgeInsets.only(top: 6, bottom: 2),
              child: Text(t.chapter!, style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: AppColors.muted)),
            ));
          }
          lastChapter = t.chapter;
          final name = names[i]?.trim();
          widgets.add(Row(
            children: [
              Checkbox(
                value: !t.alreadyAdded && !off.contains(i),
                onChanged: t.alreadyAdded ? null : (checked) => onToggle([i], checked ?? false),
                activeColor: AppColors.orange500,
              ),
              Expanded(
                child: editing && !t.alreadyAdded
                    ? TextFormField(
                        key: ValueKey('rename-$i'),
                        initialValue: name?.isNotEmpty == true ? name : t.name,
                        maxLength: 200,
                        decoration: const InputDecoration(isDense: true, counterText: ''),
                        onChanged: (value) => onRename(i, value),
                      )
                    : Text.rich(
                        TextSpan(
                          children: [
                            TextSpan(text: name?.isNotEmpty == true ? name : t.name),
                            if (t.alreadyAdded) TextSpan(text: ' · ${tr('already added')}', style: const TextStyle(fontSize: 11, color: AppColors.muted)),
                          ],
                        ),
                        style: const TextStyle(fontSize: 13),
                      ),
              ),
            ],
          ));
          return widgets;
        }(),
      ],
    );
  }
}
