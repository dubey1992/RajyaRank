/// Hand-ported from `TutorStatusView` (packages/contracts/src/agent.ts).
/// null `dailyCap`/`remainingToday` means unlimited, same as web.
class TutorStatus {
  TutorStatus({
    required this.dailyCap,
    required this.usedToday,
    required this.remainingToday,
  });

  factory TutorStatus.fromJson(Map<String, dynamic> json) {
    return TutorStatus(
      dailyCap: (json['dailyCap'] as num?)?.toInt(),
      usedToday: (json['usedToday'] as num?)?.toInt() ?? 0,
      remainingToday: (json['remainingToday'] as num?)?.toInt(),
    );
  }

  final int? dailyCap;
  final int usedToday;
  final int? remainingToday;
}

/// Hand-ported from `AgentChatResponse` (packages/contracts/src/agent.ts) —
/// only the fields the chat screen actually renders.
class TutorChatResult {
  TutorChatResult({required this.chatId, required this.reply});

  factory TutorChatResult.fromJson(Map<String, dynamic> json) {
    return TutorChatResult(
      chatId: json['chatId'] as String,
      reply: json['reply'] as String? ?? '',
    );
  }

  final String chatId;
  final String reply;
}
