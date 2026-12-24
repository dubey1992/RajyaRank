import '../../../core/i18n/i18n.dart';

class WishlistCourse {
  WishlistCourse({required this.id, required this.title});

  factory WishlistCourse.fromJson(Map<String, dynamic> json) {
    return WishlistCourse(
      id: json['id'] as String,
      title: localized(json, 'title') ?? '',
    );
  }

  final String id;
  final String title;
}
