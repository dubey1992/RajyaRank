import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rajyarank_student/core/i18n/i18n.dart';
import 'package:rajyarank_student/core/theme/app_theme.dart';
import 'package:rajyarank_student/core/widgets/app_buttons.dart';
import 'package:rajyarank_student/core/widgets/app_card.dart';
import 'package:rajyarank_student/core/widgets/empty_state.dart';
import 'package:rajyarank_student/core/widgets/pill_badge.dart';

import '../../support/layout_check.dart';
import '../../support/pictures.dart';

// Sample words from the boards. They are not in the app, so not in hi.dart.
String _t(String en, String hi) => isHindi ? hi : en;

void _nothing() {}

/// The widgets the app already had, in the new look.
Widget _page() => Scaffold(
  body: SafeArea(
    child: ListView(
      padding: const EdgeInsets.all(16),
      children: [
        AppCard(
          variant: AppCardVariant.hero,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                _t('1 AI test left today', 'आज 1 AI टेस्ट बचा है'),
                style: AppText.tab.copyWith(color: AppColors.saffronSoft),
              ),
              const SizedBox(height: 10),
              MainButton(
                label: _t('Make a test with AI', 'AI से टेस्ट बनाएँ'),
                onPressed: _nothing,
              ),
            ],
          ),
        ),
        const SizedBox(height: 14),
        AppCard(
          child: Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (final (label, tone) in [
                (_t('Start', 'शुरू करें'), PillTone.info),
                ('75%', PillTone.done),
                ('45%', PillTone.warning),
                (_t('Closed', 'बंद'), PillTone.quiet),
              ])
                PillBadge(label: label, tone: tone),
            ],
          ),
        ),
        const SizedBox(height: 14),
        SecondaryButton(label: _t('Next', 'आगे'), onPressed: _nothing),
        const SizedBox(height: 14),
        OutlineBrandButton(label: _t('Back', 'पीछे'), onPressed: _nothing),
        const SizedBox(height: 14),
        AddButton(
          icon: Icons.sort,
          label: _t(
            'Make a practice test from your notes',
            'अपने नोट्स से प्रैक्टिस टेस्ट बनाएँ',
          ),
          onPressed: _nothing,
        ),
        EmptyState(
          icon: Icons.menu_book_outlined,
          title: _t('No subjects yet', 'अभी कोई विषय नहीं'),
          message: _t('Add your first subject.', 'अपना पहला विषय जोड़ें।'),
        ),
        ErrorState(
          message: tr(
            'Could not reach RajyaRank. Check your internet connection.',
          ),
          onRetry: _nothing,
        ),
      ],
    ),
  ),
);

void main() {
  tearDown(() => currentLanguage = AppLanguage.en);

  testWidgets('cards, buttons, pills and messages fit every phone', (
    tester,
  ) async {
    await expectGoodLayout(tester, _page);
    await savePictures(tester, 'ap01-restyled', _page);
  });

  testWidgets('a busy main button cannot be pressed twice', (tester) async {
    var presses = 0;
    Widget button({required bool busy}) => appFrame(
      Scaffold(
        body: MainButton(label: 'Pay', busy: busy, onPressed: () => presses++),
      ),
    );
    await tester.pumpWidget(button(busy: false));
    await tester.tap(find.byType(MainButton));
    await tester.pumpWidget(button(busy: true));
    await tester.tap(find.byType(MainButton));
    expect(presses, 1);
    expect(find.bySemanticsLabel('Pay'), findsOneWidget);
  });

  testWidgets('an error offers Try again in the student\'s language', (
    tester,
  ) async {
    var tries = 0;
    currentLanguage = AppLanguage.hi;
    await tester.pumpWidget(
      appFrame(
        Scaffold(
          body: ErrorState(message: 'x', onRetry: () => tries++),
        ),
      ),
    );
    await tester.tap(find.text('फिर कोशिश करें'));
    expect(tries, 1);
  });
}
