import '../../../core/i18n/i18n.dart';

/// Mirrors GET /states (apps/api/src/catalogue/catalogue.controller.ts).
class StateOption {
  StateOption({required this.id, required this.name});

  factory StateOption.fromJson(Map<String, dynamic> json) =>
      StateOption(id: json['id'] as String, name: localized(json, 'name') ?? '');

  final String id;
  final String name;
}

/// Mirrors GET /exams — same list the admin exam dropdown and the public
/// exams page use.
class ExamOption {
  ExamOption({required this.id, required this.name});

  factory ExamOption.fromJson(Map<String, dynamic> json) =>
      ExamOption(id: json['id'] as String, name: localized(json, 'name') ?? '');

  final String id;
  final String name;
}

/// Matches `qualificationSchema` in packages/contracts/src/student.ts exactly
/// — these are the literal enum values the API expects on the wire.
enum Qualification { tenth, twelfth, graduate, postgraduate, technical }

extension QualificationLabel on Qualification {
  String get wireValue => switch (this) {
    Qualification.tenth => '10TH',
    Qualification.twelfth => '12TH',
    Qualification.graduate => 'GRADUATE',
    Qualification.postgraduate => 'POSTGRADUATE',
    Qualification.technical => 'TECHNICAL',
  };

  String get label => switch (this) {
    Qualification.tenth => tr('10th pass'),
    Qualification.twelfth => tr('12th pass'),
    Qualification.graduate => tr('Graduate'),
    Qualification.postgraduate => tr('Postgraduate'),
    Qualification.technical => tr('Technical / diploma'),
  };
}
