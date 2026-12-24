import '../../../core/i18n/i18n.dart';

class CurrentAffairItem {
  CurrentAffairItem({
    required this.id,
    required this.title,
    required this.body,
    required this.category,
    required this.publishedAt,
  });

  factory CurrentAffairItem.fromJson(Map<String, dynamic> json) {
    return CurrentAffairItem(
      id: json['id'] as String,
      title: localized(json, 'title') ?? '',
      body: localized(json, 'body') ?? '',
      category: json['category'] as String? ?? '',
      publishedAt:
          DateTime.tryParse(json['publishedAt'] as String? ?? '') ??
          DateTime.now(),
    );
  }

  final String id;
  final String title;
  final String body;
  final String category;
  final DateTime publishedAt;

  /// Mirrors web's client-computed "New" badge — the API has no isNew flag.
  bool get isNew =>
      DateTime.now().difference(publishedAt) < const Duration(hours: 48);
}
