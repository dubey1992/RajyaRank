import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rajyarank_student/core/i18n/i18n.dart';

import 'layout_check.dart';

/// Saves [screen] at 390 by 844 in English and Hindi, as `name-en.png` and
/// `name-hi.png`, for a pull request. Does nothing unless a folder is given:
///
///     APP_PICTURES=build/pictures flutter test
///
/// They are the size of the boards (585 wide), to lay side by side.
Future<void> savePictures(
  WidgetTester tester,
  String name,
  Widget Function() screen, {
  List<Override> overrides = const [],
  Future<void> Function(WidgetTester tester)? open,
}) async {
  final folder = Platform.environment['APP_PICTURES'];
  if (folder == null) return;
  final before = currentLanguage;
  tester.view.physicalSize = const Size(390, 844);
  tester.view.devicePixelRatio = 1;
  try {
    for (final language in AppLanguage.values) {
      currentLanguage = language;
      final frame = GlobalKey();
      await tester.pumpWidget(const SizedBox());
      await tester.pumpWidget(
        RepaintBoundary(
          key: frame,
          child: appFrame(screen(), overrides: overrides),
        ),
      );
      // Pictures inside the app load outside the test's own clock.
      await tester.runAsync(() async {
        for (final image in tester.elementList(find.byType(Image))) {
          await precacheImage((image.widget as Image).image, image);
        }
      });
      for (var i = 0; i < 6; i++) {
        await tester.pump(const Duration(milliseconds: 100));
      }
      await open?.call(tester);
      for (var i = 0; i < 6; i++) {
        await tester.pump(const Duration(milliseconds: 100));
      }
      final boundary =
          frame.currentContext!.findRenderObject()! as RenderRepaintBoundary;
      await tester.runAsync(() async {
        final image = await boundary.toImage(pixelRatio: 1.5);
        final bytes = await image.toByteData(format: ui.ImageByteFormat.png);
        final file = File('$folder/$name-${language.name}.png');
        await file.create(recursive: true);
        await file.writeAsBytes(bytes!.buffer.asUint8List());
        image.dispose();
      });
    }
  } finally {
    currentLanguage = before;
    tester.view.reset();
  }
}
