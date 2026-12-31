import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rajyarank_student/core/i18n/i18n.dart';
import 'package:rajyarank_student/core/theme/app_theme.dart';

const _sizes = [Size(360, 740), Size(390, 844)];
const _textScales = [1.0, 1.3];

/// [screen] as the app shows it, in the language of [currentLanguage].
Widget appFrame(
  Widget screen, {
  List<Override> overrides = const [],
  double textScale = 1,
}) => ProviderScope(
  overrides: overrides,
  child: MaterialApp(
    debugShowCheckedModeBanner: false,
    theme: AppTheme.light(),
    locale: Locale(currentLanguage.name),
    supportedLocales: const [Locale('en'), Locale('hi')],
    localizationsDelegates: GlobalMaterialLocalizations.delegates,
    builder: (context, child) => MediaQuery(
      data: MediaQuery.of(
        context,
      ).copyWith(textScaler: TextScaler.linear(textScale)),
      child: child!,
    ),
    home: screen,
  ),
);

/// Opens [screen] on two phone sizes, in Hindi and English, with normal and
/// large text, and scrolls it to the end. Fails with every problem found:
/// overflow, cut-off text, text under 12, a control under 44 by 44, a button with no label,
/// or weak contrast. [open] runs after the screen is shown, to press what
/// opens a sheet or another tab.
Future<void> expectGoodLayout(
  WidgetTester tester,
  Widget Function() screen, {
  List<Override> overrides = const [],
  Future<void> Function(WidgetTester tester)? open,
}) async {
  final before = currentLanguage;
  final semantics = tester.ensureSemantics();
  final problems = <String>{};
  try {
    for (final language in AppLanguage.values) {
      for (final size in _sizes) {
        for (final scale in _textScales) {
          currentLanguage = language;
          tester.view.physicalSize = size;
          tester.view.devicePixelRatio = 1;
          // A new screen each time, never the last one with its old state.
          await tester.pumpWidget(const SizedBox());
          await tester.pumpWidget(
            appFrame(screen(), overrides: overrides, textScale: scale),
          );
          await _settle(tester);
          await open?.call(tester);
          await _settle(tester);
          final where =
              '${language.name}, ${size.width.toInt()} wide, text x$scale';
          for (final problem in await _problems(tester)) {
            problems.add('$where: $problem');
          }
        }
      }
    }
  } finally {
    currentLanguage = before;
    semantics.dispose();
    tester.view.reset();
  }
  if (problems.isNotEmpty) fail('Layout problems:\n${problems.join('\n')}');
}

/// Not pumpAndSettle: a loading circle never settles.
Future<void> _settle(WidgetTester tester) async {
  for (var i = 0; i < 6; i++) {
    await tester.pump(const Duration(milliseconds: 100));
  }
}

Future<Set<String>> _problems(WidgetTester tester) async {
  final found = <String>{};
  final page = _mainScroll(tester);
  while (true) {
    for (
      Object? error = tester.takeException();
      error != null;
      error = tester.takeException()
    ) {
      found.add('$error'.split('\n').first);
    }
    found.addAll(_smallText(tester));
    found.addAll(cutOffText(tester));
    for (final guideline in [
      iOSTapTargetGuideline,
      labeledTapTargetGuideline,
      textContrastGuideline,
    ]) {
      final result = await guideline.evaluate(tester);
      if (!result.passed) found.add('${result.reason}'.trim());
    }
    if (page == null || page.pixels >= page.maxScrollExtent) return found;
    page.jumpTo(
      (page.pixels + page.viewportDimension * 0.8).clamp(
        0,
        page.maxScrollExtent,
      ),
    );
    await tester.pump();
  }
}

/// The longest up-and-down scroll of the screen on top.
ScrollPosition? _mainScroll(WidgetTester tester) {
  ScrollPosition? longest;
  for (final state in tester.stateList<ScrollableState>(
    find.byType(Scrollable).hitTestable(),
  )) {
    final position = state.position;
    if (position.axis != Axis.vertical || !position.hasContentDimensions) {
      continue;
    }
    if (longest == null || position.maxScrollExtent > longest.maxScrollExtent) {
      longest = position;
    }
  }
  return longest;
}

/// Text in a box too low for its lines. Flutter hides the rest and reports
/// nothing. Text that ends in "…" on purpose is fine.
Set<String> cutOffText(WidgetTester tester) => {
  for (final object in tester.allRenderObjects.whereType<RenderParagraph>())
    if (object.hasSize && object.textSize.height > object.size.height + 0.5)
      'cut-off text: "${object.text.toPlainText()}"',
};

Set<String> _smallText(WidgetTester tester) {
  final small = <String>{};
  void look(InlineSpan? span, double size) {
    if (span is! TextSpan) return;
    final own = span.style?.fontSize ?? size;
    final text = span.text?.trim() ?? '';
    final icon = span.style?.fontFamily == 'MaterialIcons';
    if (text.isNotEmpty && !icon && own < 12) {
      small.add('text of $own: "$text"');
    }
    for (final child in span.children ?? const <InlineSpan>[]) {
      look(child, own);
    }
  }

  for (final object in tester.allRenderObjects) {
    if (object is RenderParagraph) look(object.text, 14);
    if (object is RenderEditable) look(object.text, 14);
  }
  return small;
}
