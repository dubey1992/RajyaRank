import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/i18n/i18n.dart';
import '../../../core/auth/auth_repository.dart';
import '../../../core/theme/app_theme.dart';
import '../../study_plan/data/study_plan_repository.dart';
import '../data/my_quizzes_repository.dart';

/// Student-authored practice tests — mobile mirror of web's `/my-quizzes`.
/// Free for any logged-in student, no subscription gate.
class MyQuizzesScreen extends ConsumerStatefulWidget {
  const MyQuizzesScreen({super.key});

  @override
  ConsumerState<MyQuizzesScreen> createState() => _MyQuizzesScreenState();
}

class _MyQuizzesScreenState extends ConsumerState<MyQuizzesScreen> {
  bool _creating = false;
  bool _saving = false;
  String? _error;
  final _titleController = TextEditingController();
  String? _topicId;

  @override
  void dispose() {
    _titleController.dispose();
    super.dispose();
  }

  Future<void> _create() async {
    final title = _titleController.text.trim();
    if (title.isEmpty) return;
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      final quiz = await ref.read(myQuizzesRepositoryProvider).create(title: title, customTopicId: _topicId);
      ref.invalidate(myQuizzesProvider);
      if (mounted) context.push('/my-quizzes/${quiz.id}');
    } catch (error) {
      setState(() => _error = apiErrorMessage(error));
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final quizzes = ref.watch(myQuizzesProvider);
    final topics = ref.watch(customTopicsProvider);

    return Scaffold(
      appBar: AppBar(
        title: Text(tr('My Practice Tests')),
        actions: [
          IconButton(
            icon: Icon(_creating ? Icons.close : Icons.add),
            tooltip: _creating ? tr('Cancel') : tr('Create'),
            onPressed: () => setState(() => _creating = !_creating),
          ),
        ],
      ),
      body: Column(
        children: [
          if (_creating)
            Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  TextField(
                    controller: _titleController,
                    decoration: InputDecoration(hintText: tr('Quiz title'), border: OutlineInputBorder()),
                  ),
                  const SizedBox(height: 10),
                  topics.maybeWhen(
                    data: (list) => list.isEmpty
                        ? const SizedBox.shrink()
                        : DropdownButtonFormField<String?>(
                            initialValue: _topicId,
                            decoration: InputDecoration(labelText: tr('Link to topic (optional)'), border: OutlineInputBorder()),
                            items: [
                              DropdownMenuItem(value: null, child: Text(tr('None'))),
                              for (final t in list) DropdownMenuItem(value: t.id, child: Text(t.name, overflow: TextOverflow.ellipsis)),
                            ],
                            onChanged: (v) => setState(() => _topicId = v),
                          ),
                    orElse: () => const SizedBox.shrink(),
                  ),
                  if (_error != null) ...[
                    const SizedBox(height: 10),
                    Text(_error!, style: const TextStyle(color: AppColors.danger)),
                  ],
                  const SizedBox(height: 10),
                  ElevatedButton(
                    onPressed: _saving ? null : _create,
                    child: _saving
                        ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2.2, color: Colors.white))
                        : Text(tr('Create')),
                  ),
                ],
              ),
            ),
          const Divider(height: 1, color: AppColors.line),
          Expanded(
            child: quizzes.when(
              loading: () => const Center(child: CircularProgressIndicator()),
              error: (error, _) => Center(child: Text(apiErrorMessage(error))),
              data: (list) {
                if (list.isEmpty) {
                  return Center(
                    child: Padding(
                      padding: EdgeInsets.all(24),
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(Icons.edit_note, size: 40, color: AppColors.muted),
                          SizedBox(height: 10),
                          Text(
                            tr('No practice tests yet'),
                            style: TextStyle(fontWeight: FontWeight.w700, fontSize: 15),
                          ),
                          SizedBox(height: 6),
                          Text(
                            tr("Build your own MCQ test: type questions one at a time, or paste/upload a block of many at once and they'll be parsed automatically. Take it whenever you're ready for an instant score with explanations — link it to a study topic and a wrong answer will auto-schedule a revision session for you."),
                            textAlign: TextAlign.center,
                            style: TextStyle(color: AppColors.muted, fontSize: 12.5, height: 1.4),
                          ),
                        ],
                      ),
                    ),
                  );
                }
                return ListView.separated(
                  padding: const EdgeInsets.all(16),
                  itemCount: list.length,
                  separatorBuilder: (_, _) => const SizedBox(height: 8),
                  itemBuilder: (context, i) {
                    final q = list[i];
                    return Card(
                      margin: EdgeInsets.zero,
                      child: ListTile(
                        title: Text(q.title, style: const TextStyle(fontWeight: FontWeight.w600)),
                        subtitle: Text(tr('{0} questions', args: [q.questionCount])),
                        trailing: q.bestScore != null
                            ? Text(tr('{0}% best', args: [q.bestScore!.round()]), style: const TextStyle(fontWeight: FontWeight.w700, color: AppColors.success))
                            : null,
                        onTap: () => context.push('/my-quizzes/${q.id}'),
                      ),
                    );
                  },
                );
              },
            ),
          ),
        ],
      ),
    );
  }
}
