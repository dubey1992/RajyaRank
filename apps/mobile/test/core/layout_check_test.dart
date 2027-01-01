import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rajyarank_student/core/theme/app_theme.dart';

import '../support/layout_check.dart';

/// The layout check is only worth having if it fails when it should.
void main() {
  Future<String> problems(WidgetTester tester, Widget body) async {
    try {
      await expectGoodLayout(tester, () => Scaffold(body: body));
    } on TestFailure catch (failure) {
      return failure.message!;
    }
    return '';
  }

  testWidgets('a good screen passes', (tester) async {
    expect(await problems(tester, const Text('Good')), '');
  });

  testWidgets('short words in readable colours pass', (tester) async {
    final found = await problems(
      tester,
      Column(
        children: [
          for (final color in [AppColors.ink, AppColors.body, AppColors.link])
            for (final word in ['I', 'Me', 'Go', 'हाँ'])
              Text(word, style: AppText.second.copyWith(color: color)),
        ],
      ),
    );
    expect(found, '');
  });

  testWidgets('overflow fails', (tester) async {
    final found = await problems(
      tester,
      const Row(children: [SizedBox(width: 380, height: 50)]),
    );
    expect(found, contains('360 wide'));
    expect(found, contains('overflowed'));
    expect(found, isNot(contains('390 wide')));
  });

  testWidgets('text cut off by a low box fails', (tester) async {
    final found = await problems(
      tester,
      const SizedBox(height: 30, width: 100, child: Text('one two three four')),
    );
    expect(found, contains('cut-off text: "one two three four"'));
  });

  testWidgets('a problem below the first screenful fails', (tester) async {
    final found = await problems(
      tester,
      ListView(
        children: const [
          SizedBox(height: 3000),
          Text('tiny', style: TextStyle(fontSize: 11)),
        ],
      ),
    );
    expect(found, contains('text of 11.0: "tiny"'));
  });

  testWidgets('a small control fails', (tester) async {
    final found = await problems(
      tester,
      Center(
        child: Semantics(
          button: true,
          label: 'small',
          child: GestureDetector(
            onTap: () {},
            child: const SizedBox.square(dimension: 30),
          ),
        ),
      ),
    );
    expect(found, contains('44'));
  });

  // Away from the edge of the phone, where Flutter's check skips them.
  Widget buttons(double height) => ListView(
    padding: const EdgeInsets.all(8),
    children: [
      for (var i = 0; i < 40; i++)
        Align(
          alignment: Alignment.centerLeft,
          child: Semantics(
            button: true,
            label: 'button $i',
            child: GestureDetector(
              onTap: () {},
              child: SizedBox(width: 100, height: height),
            ),
          ),
        ),
    ],
  );

  testWidgets('a small control in a page that scrolls fails', (tester) async {
    final found = await problems(tester, buttons(40));
    for (final i in [0, 20, 39]) {
      expect(found, contains('button $i"'));
    }
  });

  testWidgets('a good control half under the top bar passes', (tester) async {
    final found = await problems(
      tester,
      Column(
        children: [
          const SizedBox(height: 70),
          Expanded(child: buttons(50)),
          const SizedBox(height: 70),
        ],
      ),
    );
    expect(found, '');
  });

  testWidgets('an icon button with no label fails', (tester) async {
    final found = await problems(
      tester,
      Center(
        child: IconButton(onPressed: () {}, icon: const Icon(Icons.search)),
      ),
    );
    expect(found, contains('label'));
  });

  testWidgets('weak contrast fails', (tester) async {
    final found = await problems(
      tester,
      const Center(
        child: Text(
          'Too pale to read',
          style: TextStyle(color: AppColors.outline),
        ),
      ),
    );
    expect(found, contains('contrast'));
  });
}
