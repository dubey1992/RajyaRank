import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rajyarank_student/core/theme/app_theme.dart';
import 'package:rajyarank_student/core/theme/font_licences.dart';

double _width(String text, TextStyle style) {
  final painter = TextPainter(
    text: TextSpan(text: text, style: style),
    textDirection: TextDirection.ltr,
  )..layout();
  final width = painter.width;
  painter.dispose();
  return width;
}

void main() {
  test('no font is downloaded while the app runs', () {
    expect(File('pubspec.yaml').readAsStringSync(), isNot(contains('google_fonts')));
  });

  testWidgets('the bundled fonts hold ₹ and Hindi', (tester) async {
    // With no letters for a sign, every sign gets the same empty box.
    const inter = TextStyle(fontFamily: AppText.sans, fontSize: 40);
    const deva = TextStyle(fontFamily: 'Noto Sans Devanagari', fontSize: 40);
    const nowhere = '\u{10FFFD}';
    expect(_width('₹', inter), isNot(_width(nowhere, inter)));
    expect(_width('क', deva), isNot(_width(nowhere, deva)));
    // Hindi in an Inter style takes its letters from the fallback.
    expect(
      _width('कक्षा', inter.copyWith(fontFamilyFallback: AppText.fallback)),
      _width('कक्षा', deva),
    );
  });

  testWidgets('one font file gives every weight', (tester) async {
    const light = TextStyle(fontFamily: AppText.sans, fontSize: 40);
    expect(
      _width('Weight', light.copyWith(fontWeight: FontWeight.w800)),
      greaterThan(_width('Weight', light)),
    );
  });

  testWidgets('the licence page names each font', (tester) async {
    registerFontLicences();
    final fonts = <String>{};
    await tester.runAsync(() async {
      await for (final licence in LicenseRegistry.licenses) {
        fonts.addAll(licence.packages);
      }
    });
    expect(
      fonts,
      containsAll(['Bricolage Grotesque', 'Inter', 'Noto Sans Devanagari']),
    );
  });
}
