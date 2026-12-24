import '../../../core/i18n/i18n.dart';

class LiveClass {
  LiveClass({
    required this.id,
    required this.courseTitle,
    required this.title,
    required this.description,
    required this.startsAt,
    required this.durationMinutes,
    required this.phase,
  });

  factory LiveClass.fromJson(Map<String, dynamic> json) {
    return LiveClass(
      id: json['id'] as String,
      courseTitle: localized(json, 'courseTitle') ?? '',
      title: localized(json, 'title') ?? '',
      description: localized(json, 'description'),
      startsAt: DateTime.parse(json['startsAt'] as String),
      durationMinutes: json['durationMinutes'] as int? ?? 0,
      phase: json['phase'] as String? ?? 'UPCOMING',
    );
  }

  final String id;
  final String courseTitle;
  final String title;
  final String? description;
  final DateTime startsAt;
  final int durationMinutes;
  final String phase;

  bool get isLiveNow => phase == 'LIVE_NOW';
  bool get hasEnded => phase == 'ENDED';

  /// Join opens 10 minutes before start — mirrors the server's own window
  /// check in LiveClassesService#join, so the button only enables when the
  /// call would actually succeed. The server's own /upcoming endpoint
  /// already excludes ended classes, but hasEnded is still checked here
  /// defensively rather than assuming that filtering can never change.
  bool get canJoin =>
      !hasEnded &&
      (isLiveNow ||
          DateTime.now().isAfter(
            startsAt.subtract(const Duration(minutes: 10)),
          ));
}
