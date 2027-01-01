import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rajyarank_student/core/i18n/i18n.dart';
import 'package:rajyarank_student/core/theme/app_theme.dart';
import 'package:rajyarank_student/core/widgets/app_buttons.dart';
import 'package:rajyarank_student/core/widgets/app_card.dart';
import 'package:rajyarank_student/core/widgets/app_list_row.dart';
import 'package:rajyarank_student/core/widgets/app_logo.dart';
import 'package:rajyarank_student/core/widgets/app_progress_bar.dart';
import 'package:rajyarank_student/core/widgets/app_sheet.dart';
import 'package:rajyarank_student/core/widgets/app_tab_strip.dart';
import 'package:rajyarank_student/core/widgets/empty_state.dart';
import 'package:rajyarank_student/core/widgets/pill_badge.dart';

import '../../support/layout_check.dart';
import '../../support/pictures.dart';

// Sample words from the boards. They are not in the app, so not in hi.dart.
String _t(String en, String hi) => isHindi ? hi : en;

Widget _page(List<Widget> children) => Scaffold(
  body: SafeArea(
    child: ListView.separated(
      padding: const EdgeInsets.all(16),
      itemCount: children.length,
      itemBuilder: (_, i) => children[i],
      separatorBuilder: (_, _) => const SizedBox(height: 14),
    ),
  ),
);

void _nothing() {}

/// The middle of board 19-practice.
Widget _practice() => _page([
  AppTabStrip(
    tabs: [
      (value: 0, label: _t('My tests', 'मेरे टेस्ट')),
      (value: 1, label: _t('Revision', 'रिवीज़न')),
      (value: 2, label: _t('Past papers', 'पुराने पेपर')),
    ],
    selected: 0,
    onSelected: (_) {},
  ),
  AppCard(
    variant: AppCardVariant.hero,
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          _t('1 AI test left today', 'आज 1 AI टेस्ट बचा है'),
          style: AppText.tab.copyWith(color: AppColors.saffronSoft),
        ),
        const SizedBox(height: 4),
        Text(
          _t(
            'Test yourself on your own syllabus',
            'अपने सिलेबस पर खुद को परखें',
          ),
          style: AppText.cardTitle.copyWith(color: Colors.white),
        ),
        const SizedBox(height: 4),
        Text(
          _t(
            'Pick a topic, a chapter or a subject. RajyaRank AI writes the questions.',
            'टॉपिक, चैप्टर या विषय चुनें। सवाल RajyaRank AI बनाएगा।',
          ),
          style: AppText.second.copyWith(color: AppColors.inkSoft),
        ),
        const SizedBox(height: 10),
        MainButton(
          label: _t('Make a test with AI', 'AI से टेस्ट बनाएँ'),
          onPressed: _nothing,
        ),
      ],
    ),
  ),
  for (final (title, line, pill, tone) in [
    (
      _t('Profit and loss', 'लाभ और हानि'),
      _t(
        'Made by RajyaRank AI · 10 questions',
        'RajyaRank AI ने बनाया · 10 सवाल',
      ),
      _t('Start', 'शुरू करें'),
      PillTone.info,
    ),
    (
      _t('Practice: ratio', 'अभ्यास: अनुपात'),
      _t('From your topic lesson · 4 questions', 'टॉपिक पाठ से · 4 सवाल'),
      '75%',
      PillTone.done,
    ),
    (
      _t('Simplification drill', 'सरलीकरण अभ्यास'),
      _t('You made this · 20 questions', 'आपने बनाया · 20 सवाल'),
      '45%',
      PillTone.warning,
    ),
  ])
    AppListCard(
      children: [
        AppListRow(
          title: title,
          subtitle: line,
          trailing: PillBadge(label: pill, tone: tone),
          onTap: _nothing,
        ),
      ],
    ),
  AddButton(
    icon: Icons.sort,
    label: _t(
      'Make a practice test from your notes',
      'अपने नोट्स से प्रैक्टिस टेस्ट बनाएँ',
    ),
    onPressed: _nothing,
  ),
]);

/// Everything the first page leaves out.
Widget _rest() => _page([
  const AppLogo(),
  Text(_t('Good evening, Ankit', 'शुभ संध्या, अंकित'), style: AppText.bigTitle),
  AppCard(
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          _t('Quantitative aptitude', 'क्वांटिटेटिव एप्टीट्यूड'),
          style: AppText.cardTitle,
        ),
        const SizedBox(height: 8),
        const AppProgressBar(value: 14 / 32, label: '14 of 32 topics'),
        const SizedBox(height: 8),
        Text('₹499 · ₹1,200 · 44%', style: AppText.second),
      ],
    ),
  ),
  AppListCard(
    label: _t('Updates', 'अपडेट'),
    children: [
      AppListRow(
        title: _t('Current affairs, 30 Dec', 'करंट अफेयर्स, 30 दिसंबर'),
        subtitle: _t('3 short reads', '3 छोटे लेख'),
        action: _t('Read', 'पढ़ें'),
        onTap: _nothing,
      ),
      AppListRow(
        title: _t('Live classes', 'लाइव क्लासेस'),
        leading: const Icon(Icons.videocam_outlined),
        onTap: _nothing,
      ),
    ],
  ),
  Row(
    children: [
      Expanded(
        child: OutlineBrandButton(
          label: _t('Back', 'पीछे'),
          onPressed: _nothing,
        ),
      ),
      const SizedBox(width: 10),
      Expanded(
        child: SecondaryButton(label: _t('Next', 'आगे'), onPressed: _nothing),
      ),
    ],
  ),
  EmptyState(
    icon: Icons.menu_book_outlined,
    title: _t('No subjects yet', 'अभी कोई विषय नहीं'),
    message: _t('Add your first subject.', 'अपना पहला विषय जोड़ें।'),
    action: MainButton(
      label: _t('Add a subject', 'विषय जोड़ें'),
      onPressed: _nothing,
    ),
  ),
  ErrorState(
    message: tr('Could not reach RajyaRank. Check your internet connection.'),
    onRetry: _nothing,
  ),
]);

Widget _sheetPage() => Scaffold(
  body: Builder(
    builder: (context) => Center(
      child: SecondaryButton(
        label: 'open',
        onPressed: () => showAppSheet<void>(
          context,
          title: _t('Add to My subjects', 'मेरे विषय में जोड़ें'),
          children: [
            for (final (icon, title, line) in [
              (
                Icons.sort,
                _t('Type or paste topics', 'टॉपिक लिखें या पेस्ट करें'),
                _t('One topic on each line', 'हर लाइन में एक टॉपिक'),
              ),
              (
                Icons.mic_none,
                _t('Say the topics', 'टॉपिक बोलें'),
                _t('In Hindi or English', 'हिंदी या अंग्रेज़ी में'),
              ),
            ])
              Padding(
                padding: const EdgeInsets.only(bottom: 12),
                child: AppCard(
                  color: AppColors.page,
                  padding: const EdgeInsets.symmetric(horizontal: 16),
                  child: AppListRow(
                    leading: Icon(icon, color: AppColors.link),
                    title: title,
                    subtitle: line,
                    onTap: _nothing,
                  ),
                ),
              ),
          ],
        ),
      ),
    ),
  ),
);

Future<void> _openSheet(WidgetTester tester) async {
  await tester.tap(find.text('open'));
  await tester.pump(const Duration(seconds: 1));
}

void main() {
  tearDown(() => currentLanguage = AppLanguage.en);

  testWidgets('the practice pieces fit every phone', (tester) async {
    await expectGoodLayout(tester, _practice);
    await savePictures(tester, 'ap01-practice', _practice);
  });

  testWidgets('the other pieces fit every phone', (tester) async {
    await expectGoodLayout(tester, _rest);
    await savePictures(tester, 'ap01-pieces', _rest);
  });

  testWidgets('the sheet fits every phone', (tester) async {
    await expectGoodLayout(tester, _sheetPage, open: _openSheet);
    await savePictures(tester, 'ap01-sheet', _sheetPage, open: _openSheet);
  });

  testWidgets('the tab strip says which tab was pressed', (tester) async {
    String? pressed;
    await tester.pumpWidget(
      appFrame(
        Scaffold(
          body: AppTabStrip(
            tabs: const [
              (value: 'a', label: 'One'),
              (value: 'b', label: 'Two'),
            ],
            selected: 'a',
            onSelected: (v) => pressed = v,
          ),
        ),
      ),
    );
    await tester.tap(find.text('Two'));
    expect(pressed, 'b');
  });
}
