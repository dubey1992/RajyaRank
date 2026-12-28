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
  TutorChatResult({required this.chatId, required this.reply, required this.cards});

  factory TutorChatResult.fromJson(Map<String, dynamic> json) {
    final cardsJson = (json['cards'] as List<dynamic>?) ?? const [];
    return TutorChatResult(
      chatId: json['chatId'] as String,
      reply: json['reply'] as String? ?? '',
      cards: cardsJson.cast<Map<String, dynamic>>().map(TutorCard.fromJson).toList(),
    );
  }

  final String chatId;
  final String reply;
  final List<TutorCard> cards;
}

/// Hand-ported from `TutorCard` (packages/contracts/src/tutor-plan.ts) — a
/// lightweight pointer shown under a reply (OL-12); each card widget fetches
/// its own full data, nothing is saved by the chat itself.
class TutorCard {
  TutorCard._({required this.isPlan, this.draftId, this.until, this.minutesPerDay});

  factory TutorCard.fromJson(Map<String, dynamic> json) {
    if (json['type'] == 'plan') {
      return TutorCard._(
        isPlan: true,
        until: json['until'] as String,
        minutesPerDay: (json['minutesPerDay'] as num).toInt(),
      );
    }
    return TutorCard._(isPlan: false, draftId: json['draftId'] as String);
  }

  final bool isPlan;
  final String? draftId;
  final String? until;
  final int? minutesPerDay;
}

/// Hand-ported from `SyllabusTopic` (packages/contracts/src/tutor-plan.ts),
/// with the draft's own `alreadyAdded` flag folded in.
class SyllabusTopicView {
  SyllabusTopicView({
    required this.subject,
    required this.chapter,
    required this.name,
    required this.minutes,
    required this.alreadyAdded,
  });

  factory SyllabusTopicView.fromJson(Map<String, dynamic> json) {
    return SyllabusTopicView(
      subject: json['subject'] as String? ?? '',
      chapter: json['chapter'] as String?,
      name: json['name'] as String? ?? '',
      minutes: (json['minutes'] as num?)?.toInt() ?? 30,
      alreadyAdded: json['alreadyAdded'] as bool? ?? false,
    );
  }

  final String subject;
  final String? chapter;
  final String name;
  final int minutes;
  final bool alreadyAdded;
}

/// Hand-ported from `SyllabusDraftView` (packages/contracts/src/tutor-plan.ts).
class SyllabusDraftView {
  SyllabusDraftView({
    required this.id,
    required this.title,
    required this.status,
    required this.failReason,
    required this.source,
    required this.sourceName,
    required this.sourceUrl,
    required this.readAt,
    required this.checkedAt,
    required this.topics,
  });

  factory SyllabusDraftView.fromJson(Map<String, dynamic> json) {
    final topicsJson = (json['topics'] as List<dynamic>?) ?? const [];
    return SyllabusDraftView(
      id: json['id'] as String,
      title: json['title'] as String? ?? '',
      status: json['status'] as String? ?? 'BUILDING',
      failReason: json['failReason'] as String?,
      source: json['source'] as String?,
      sourceName: json['sourceName'] as String?,
      sourceUrl: json['sourceUrl'] as String?,
      readAt: json['readAt'] as String?,
      checkedAt: json['checkedAt'] as String?,
      topics: topicsJson.cast<Map<String, dynamic>>().map(SyllabusTopicView.fromJson).toList(),
    );
  }

  final String id;
  final String title;
  final String status;
  final String? failReason;
  final String? source;
  final String? sourceName;
  final String? sourceUrl;
  final String? readAt;
  final String? checkedAt;
  final List<SyllabusTopicView> topics;

  /// `OFFICIAL` and `AI` are both model-drafted, unlike `RAJYARANK`/`INSTITUTE`.
  bool get isAiDraft => source == 'AI' || source == 'OFFICIAL';
}

/// Hand-ported from `AddMyTopicsResult` — only the two fields the card shows.
class SavedTopicsResult {
  SavedTopicsResult({required this.added, required this.skipped});

  factory SavedTopicsResult.fromJson(Map<String, dynamic> json) {
    return SavedTopicsResult(
      added: (json['added'] as num?)?.toInt() ?? 0,
      skipped: (json['skipped'] as num?)?.toInt() ?? 0,
    );
  }

  final int added;
  final int skipped;
}

/// Hand-ported from `BuiltPlanWeek` (packages/contracts/src/tutor-plan.ts).
class BuiltPlanWeek {
  BuiltPlanWeek({
    required this.from,
    required this.subjects,
    required this.topics,
    required this.revisions,
    required this.tests,
  });

  factory BuiltPlanWeek.fromJson(Map<String, dynamic> json) {
    final subjectsJson = (json['subjects'] as List<dynamic>?) ?? const [];
    return BuiltPlanWeek(
      from: json['from'] as String,
      subjects: subjectsJson.cast<String>(),
      topics: (json['topics'] as num?)?.toInt() ?? 0,
      revisions: (json['revisions'] as num?)?.toInt() ?? 0,
      tests: (json['tests'] as num?)?.toInt() ?? 0,
    );
  }

  final String from;
  final List<String> subjects;
  final int topics;
  final int revisions;
  final int tests;
}

/// Hand-ported from `BuiltPlanPreview` (packages/contracts/src/tutor-plan.ts).
class BuiltPlanPreview {
  BuiltPlanPreview({
    required this.until,
    required this.minutesPerDay,
    required this.toLearn,
    required this.leftOut,
    required this.neededMinutesPerDay,
    required this.learntBy,
    required this.weeks,
  });

  factory BuiltPlanPreview.fromJson(Map<String, dynamic> json) {
    final weeksJson = (json['weeks'] as List<dynamic>?) ?? const [];
    return BuiltPlanPreview(
      until: json['until'] as String,
      minutesPerDay: (json['minutesPerDay'] as num?)?.toInt() ?? 30,
      toLearn: (json['toLearn'] as num?)?.toInt() ?? 0,
      leftOut: (json['leftOut'] as num?)?.toInt() ?? 0,
      neededMinutesPerDay: (json['neededMinutesPerDay'] as num?)?.toInt() ?? 0,
      learntBy: json['learntBy'] as String?,
      weeks: weeksJson.cast<Map<String, dynamic>>().map(BuiltPlanWeek.fromJson).toList(),
    );
  }

  final String until;
  final int minutesPerDay;
  final int toLearn;
  final int leftOut;
  final int neededMinutesPerDay;
  final String? learntBy;
  final List<BuiltPlanWeek> weeks;
}
