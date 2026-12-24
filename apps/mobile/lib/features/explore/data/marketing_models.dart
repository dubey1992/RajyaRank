import '../../../core/i18n/i18n.dart';

class Testimonial {
  Testimonial({
    required this.id,
    required this.quote,
    required this.studentName,
    required this.initials,
    required this.examLabel,
  });

  factory Testimonial.fromJson(Map<String, dynamic> json) {
    return Testimonial(
      id: json['id'] as String,
      quote: localized(json, 'quote') ?? '',
      studentName: json['studentName'] as String? ?? '',
      initials: json['initials'] as String? ?? '',
      examLabel: json['examLabel'] as String? ?? '',
    );
  }

  final String id;
  final String quote;
  final String studentName;
  final String initials;
  final String examLabel;
}

class Faq {
  Faq({required this.id, required this.question, required this.answer});

  factory Faq.fromJson(Map<String, dynamic> json) {
    return Faq(
      id: json['id'] as String,
      question: localized(json, 'question') ?? '',
      answer: localized(json, 'answer') ?? '',
    );
  }

  final String id;
  final String question;
  final String answer;
}
