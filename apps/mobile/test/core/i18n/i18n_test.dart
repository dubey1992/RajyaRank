import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:rajyarank_student/core/i18n/hi.dart';
import 'package:rajyarank_student/core/i18n/i18n.dart';

Set<String> _placeholders(String text) =>
    RegExp(r'\{\d+\}').allMatches(text).map((m) => m[0]!).toSet();

void main() {
  tearDown(() => currentLanguage = AppLanguage.en);

  test('every tr() text in the app has a Hindi translation', () {
    final call = RegExp(
      r"""\btr\(\s*(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)")""",
    );
    final missing = <String>[];
    var found = 0;
    for (final file in Directory('lib').listSync(recursive: true)) {
      if (file is! File || !file.path.endsWith('.dart')) continue;
      if (file.path.contains('i18n')) continue;
      for (final match in call.allMatches(file.readAsStringSync())) {
        found++;
        final text = (match[1] ?? match[2]!)
            .replaceAll(r'\n', '\n')
            .replaceAllMapped(RegExp(r'\\(.)'), (m) => m[1]!);
        if (!hindi.containsKey(text)) missing.add('${file.path}: $text');
      }
    }
    expect(found, greaterThan(500));
    expect(missing, isEmpty);
  });

  test('translations keep the same placeholders as the English', () {
    for (final entry in hindi.entries) {
      expect(
        _placeholders(entry.value),
        _placeholders(entry.key),
        reason: entry.key,
      );
    }
  });

  test('tr fills values, honours notes and falls back to English', () {
    expect(tr('Hey, {0}', args: ['Asha']), 'Hey, Asha');
    currentLanguage = AppLanguage.hi;
    expect(tr('Hey, {0}', args: ['Asha']), 'नमस्ते, Asha');
    expect(tr('Leave'), 'छोड़ें');
    expect(tr('Leave', note: 'attendance'), 'छुट्टी');
    expect(tr('Not translated yet'), 'Not translated yet');
  });

  test('bilingual fields use the app language, then whichever has text', () {
    const both = {'titleEn': 'Polity', 'titleHi': 'राजव्यवस्था'};
    const onlyEnglish = {'titleEn': 'Polity', 'titleHi': ''};
    expect(localized(both, 'title'), 'Polity');
    currentLanguage = AppLanguage.hi;
    expect(localized(both, 'title'), 'राजव्यवस्था');
    expect(localized(onlyEnglish, 'title'), 'Polity');
    expect(localizedPair({'en': null, 'hi': 'हाँ'}), 'हाँ');
  });
}
