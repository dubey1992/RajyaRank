import '../../../core/i18n/i18n.dart';

class PyqPaper {
  PyqPaper({
    required this.id,
    required this.examName,
    required this.title,
    required this.year,
  });

  factory PyqPaper.fromJson(Map<String, dynamic> json) {
    return PyqPaper(
      id: json['id'] as String,
      examName: localized(json, 'examName') ?? '',
      title: localized(json, 'title') ?? '',
      year: (json['year'] as num?)?.toInt() ?? 0,
    );
  }

  final String id;
  final String examName;
  final String title;
  final int year;
}
