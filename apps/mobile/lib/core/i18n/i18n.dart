import 'hi.dart';

/// The two languages the app speaks, same as the website.
enum AppLanguage { en, hi }

/// Set once at startup and again when the student switches language. It is a
/// plain global rather than an inherited widget because models and helpers
/// with no BuildContext need it too; [LanguageScope] rebuilds the whole app
/// on a change, so nothing keeps showing the previous language.
AppLanguage currentLanguage = AppLanguage.en;

bool get isHindi => currentLanguage == AppLanguage.hi;

/// Translates [english], filling `{0}`, `{1}`… from [args]. Text with no
/// Hindi entry is shown in English, never as a blank or a key.
///
/// [note] separates English words that need different Hindi in different
/// places, e.g. "Leave" the button and "Leave" the attendance mark.
String tr(String english, {List<Object?> args = const [], String? note}) {
  var text = english;
  if (isHindi) {
    text =
        (note == null ? null : hindi['$english|$note']) ??
        hindi[english] ??
        english;
  }
  if (args.isEmpty) return text;
  return text.replaceAllMapped(RegExp(r'\{(\d+)\}'), (match) {
    final index = int.parse(match[1]!);
    return index < args.length ? '${args[index]}' : match[0]!;
  });
}

/// Reads a bilingual API field such as `titleEn`/`titleHi`, preferring the
/// app's language and falling back to whichever one has text.
String? localized(Map<String, dynamic> json, String field) =>
    _pick(json['${field}En'], json['${field}Hi']);

/// Same as [localized], for fields shaped `{ "en": …, "hi": … }`.
String? localizedPair(Map<String, dynamic> json) =>
    _pick(json['en'], json['hi']);

String? _pick(Object? en, Object? hi) {
  final first = isHindi ? hi : en;
  final second = isHindi ? en : hi;
  if (first is String && first.trim().isNotEmpty) return first;
  return second is String ? second : null;
}
