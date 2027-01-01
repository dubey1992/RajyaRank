import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/gestures.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../core/i18n/i18n.dart';
import '../../../core/auth/auth_repository.dart';
import '../../../core/navigation/student_menu.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/widgets/empty_state.dart';
import '../data/tutor_models.dart';
import '../data/tutor_repository.dart';
import 'plan_card.dart';
import 'syllabus_card.dart';

enum _ChatLang { hi, hinglish, en }

// Mirrors apps/web/app/[locale]/self-learning/session/session-client.tsx's
// LANG_STEER — the model already replies in whichever language the student
// writes in, so these three chips exist only to steer it when a student
// wants a different reply language than their own message is in. Kept as a
// suffix string (not a separate request field) so the API contract stays
// exactly what the web app already sends.
const Map<_ChatLang, String?> _langSteer = {
  _ChatLang.hi: null,
  _ChatLang.hinglish: '\n\n(Please reply in Hinglish — Hindi written in Roman letters.)',
  _ChatLang.en: '\n\n(Please reply in English.)',
};

class _ChatMessage {
  _ChatMessage({required this.isUser, required this.text, this.cards = const []});
  final bool isUser;
  final String text;
  final List<TutorCard> cards;
}

/// The AI tutor, on the same `/agent/chat` + `/agent/tutor-status` endpoints
/// the web self-learning session page uses — same daily cap, same
/// off-during-a-timed-test and self-harm handling, since all of that lives
/// server-side in agent.service.ts and is identical for every client.
class TutorScreen extends ConsumerStatefulWidget {
  const TutorScreen({super.key});

  @override
  ConsumerState<TutorScreen> createState() => _TutorScreenState();
}

class _TutorScreenState extends ConsumerState<TutorScreen> {
  final _controller = TextEditingController();
  final _scrollController = ScrollController();
  final List<_ChatMessage> _messages = [];
  String? _chatId;
  _ChatLang _lang = isHindi ? _ChatLang.hi : _ChatLang.en;
  bool _sending = false;
  String? _error;
  TutorStatus? _status;
  /// Goes up when a syllabus is saved, so a plan card in the chat re-fetches
  /// its preview and counts the newly-saved topics (OL-12).
  int _saves = 0;

  @override
  void initState() {
    super.initState();
    _loadStatus();
  }

  @override
  void dispose() {
    _controller.dispose();
    _scrollController.dispose();
    super.dispose();
  }

  Future<void> _loadStatus() async {
    try {
      final status = await ref.read(tutorRepositoryProvider).getStatus();
      if (mounted) setState(() => _status = status);
    } catch (_) {
      // Non-fatal — the cap banner just stays hidden.
    }
  }

  Future<void> _send() async {
    final text = _controller.text.trim();
    if (text.isEmpty || _sending) return;
    _controller.clear();
    await _sendText(text);
  }

  Future<void> _sendText(String text) async {
    if (_sending) return;
    setState(() {
      _messages.add(_ChatMessage(isUser: true, text: text));
      _sending = true;
      _error = null;
    });
    _scrollToEnd();
    final steer = _langSteer[_lang];
    try {
      final result = await ref
          .read(tutorRepositoryProvider)
          .sendMessage(chatId: _chatId, message: steer == null ? text : '$text$steer');
      if (!mounted) return;
      setState(() {
        _chatId = result.chatId;
        _messages.add(_ChatMessage(isUser: false, text: result.reply, cards: result.cards));
      });
      unawaited(_loadStatus());
    } catch (error) {
      if (!mounted) return;
      setState(() => _error = apiErrorMessage(error));
    } finally {
      if (mounted) setState(() => _sending = false);
      _scrollToEnd();
    }
  }

  void _scrollToEnd() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!_scrollController.hasClients) return;
      _scrollController.animateTo(
        _scrollController.position.maxScrollExtent,
        duration: const Duration(milliseconds: 200),
        curve: Curves.easeOut,
      );
    });
  }

  @override
  Widget build(BuildContext context) {
    final status = _status;
    if (ref.watch(studentMenuProvider).isOff('student_tutor')) {
      return Center(
        child: EmptyState(
          icon: Icons.pause_circle_outline,
          title: tr('The tutor is paused right now'),
          message: tr('We’ll switch it back on. Your earlier work is safe.'),
        ),
      );
    }
    return Column(
      children: [
        if (status != null)
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 10, 16, 0),
            child: Text(
              status.remainingToday == null
                  ? tr('Unlimited questions today')
                  : tr('{0} of {1} questions left today', args: [status.remainingToday, status.dailyCap]),
              style: const TextStyle(fontSize: 12, color: AppColors.muted),
            ),
          ),
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 10, 16, 0),
          child: Row(
            children: [
              for (final lang in _ChatLang.values) ...[
                _LangChip(
                  label: switch (lang) {
                    _ChatLang.hi => 'हिंदी',
                    _ChatLang.hinglish => 'Hinglish',
                    _ChatLang.en => 'English',
                  },
                  selected: _lang == lang,
                  onTap: () => setState(() => _lang = lang),
                ),
                const SizedBox(width: 8),
              ],
            ],
          ),
        ),
        if (_error != null)
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 10, 16, 0),
            child: Container(
              width: double.infinity,
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: AppColors.danger.withValues(alpha: 0.08),
                borderRadius: BorderRadius.circular(8),
              ),
              child: Text(
                _error!,
                style: const TextStyle(color: AppColors.danger, fontSize: 13),
              ),
            ),
          ),
        Expanded(
          child: _messages.isEmpty
              ? Center(
                  child: Padding(
                    padding: EdgeInsets.all(24),
                    child: Text(
                      tr('Ask your tutor anything — in Hindi, Hinglish, or English.'),
                      textAlign: TextAlign.center,
                      style: TextStyle(color: AppColors.muted),
                    ),
                  ),
                )
              : ListView.builder(
                  controller: _scrollController,
                  padding: const EdgeInsets.all(16),
                  itemCount: _messages.length + (_sending ? 1 : 0),
                  itemBuilder: (context, i) {
                    if (i == _messages.length) {
                      return Padding(
                        padding: EdgeInsets.only(top: 4),
                        child: Text(tr('Tutor is typing…'), style: TextStyle(color: AppColors.muted, fontSize: 12)),
                      );
                    }
                    final message = _messages[i];
                    return Column(
                      crossAxisAlignment: message.isUser ? CrossAxisAlignment.end : CrossAxisAlignment.start,
                      children: [
                        Align(
                          alignment: message.isUser ? Alignment.centerRight : Alignment.centerLeft,
                          child: Container(
                            margin: const EdgeInsets.only(bottom: 8),
                            constraints: BoxConstraints(maxWidth: MediaQuery.of(context).size.width * 0.78),
                            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                            decoration: BoxDecoration(
                              color: message.isUser ? AppColors.orange500 : AppColors.surfaceSoft,
                              borderRadius: BorderRadius.circular(12),
                            ),
                            child: _MessageText(message: message),
                          ),
                        ),
                        for (final card in message.cards)
                          card.isPlan
                              ? PlanCard(
                                  key: ValueKey('plan-${card.until}-${card.minutesPerDay}'),
                                  until: card.until!,
                                  minutesPerDay: card.minutesPerDay!,
                                  saves: _saves,
                                )
                              : SyllabusCard(
                                  key: ValueKey('syllabus-${card.draftId}'),
                                  draftId: card.draftId!,
                                  onSaved: (_) => setState(() => _saves++),
                                  onAsk: (text) => unawaited(_sendText(text)),
                                ),
                      ],
                    );
                  },
                ),
        ),
        Padding(
          padding: EdgeInsets.fromLTRB(16, 8, 16, MediaQuery.of(context).viewInsets.bottom + 16),
          child: Row(
            children: [
              Expanded(
                child: TextField(
                  controller: _controller,
                  enabled: !_sending,
                  decoration: InputDecoration(hintText: tr('Type your question…')),
                  onSubmitted: (_) => _send(),
                ),
              ),
              const SizedBox(width: 8),
              IconButton.filled(
                onPressed: _sending ? null : _send,
                tooltip: tr('Send'),
                icon: const Icon(Icons.send),
              ),
            ],
          ),
        ),
      ],
    );
  }
}

/// A message whose web links open in the browser, so a student can check the
/// official page the tutor names (OL-13).
class _MessageText extends StatefulWidget {
  const _MessageText({required this.message});
  final _ChatMessage message;

  @override
  State<_MessageText> createState() => _MessageTextState();
}

class _MessageTextState extends State<_MessageText> {
  static final _link = RegExp(r'https?://[^\s)\]>]+');
  final List<TapGestureRecognizer> _taps = [];
  late final List<InlineSpan> _spans = _build();

  List<InlineSpan> _build() {
    final text = widget.message.text;
    if (widget.message.isUser) return [TextSpan(text: text)];
    final spans = <InlineSpan>[];
    var end = 0;
    for (final match in _link.allMatches(text)) {
      final url = match[0]!;
      final tap = TapGestureRecognizer()..onTap = () => launchUrl(Uri.parse(url), mode: LaunchMode.externalApplication);
      _taps.add(tap);
      spans
        ..add(TextSpan(text: text.substring(end, match.start)))
        ..add(TextSpan(
          text: url,
          recognizer: tap,
          style: const TextStyle(color: AppColors.orange500, decoration: TextDecoration.underline),
        ));
      end = match.end;
    }
    return spans..add(TextSpan(text: text.substring(end)));
  }

  @override
  void dispose() {
    for (final tap in _taps) {
      tap.dispose();
    }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Text.rich(
      TextSpan(children: _spans),
      style: TextStyle(color: widget.message.isUser ? Colors.white : AppColors.navy900),
    );
  }
}

class _LangChip extends StatelessWidget {
  const _LangChip({required this.label, required this.selected, required this.onTap});
  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return InkWell(
      borderRadius: BorderRadius.circular(20),
      onTap: onTap,
      child: Container(
        constraints: const BoxConstraints(minHeight: 44),
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(22),
          border: Border.all(color: selected ? AppColors.orange500 : AppColors.line),
          color: selected ? AppColors.orange500.withValues(alpha: 0.08) : Colors.white,
        ),
        child: Center(
          widthFactor: 1,
          heightFactor: 1,
          child: Text(
            label,
            style: TextStyle(
              fontSize: 12,
              fontWeight: FontWeight.w600,
              color: selected ? AppColors.orange500 : AppColors.muted,
            ),
          ),
        ),
      ),
    );
  }
}
