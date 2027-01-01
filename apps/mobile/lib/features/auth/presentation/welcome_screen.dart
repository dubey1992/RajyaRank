import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/i18n/i18n.dart';
import '../../../core/i18n/language_switch.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/widgets/app_buttons.dart';
import '../../../core/widgets/app_logo.dart';
import '../data/welcome_facts.dart';

/// The first screen of a signed-out student.
class WelcomeScreen extends ConsumerWidget {
  const WelcomeScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final facts =
        ref.watch(welcomeFactsProvider).valueOrNull ?? const WelcomeFacts();
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: AppTheme.statusBar,
      child: Scaffold(
        backgroundColor: AppColors.ink,
        body: SafeArea(
          child: LayoutBuilder(
            builder: (context, box) => SingleChildScrollView(
              child: Center(
                // At least as tall as the phone, so the buttons sit at the
                // bottom; taller, and it scrolls, with large text.
                child: Container(
                  constraints: BoxConstraints(
                    minHeight: box.maxHeight,
                    maxWidth: 480,
                  ),
                  padding: const EdgeInsets.fromLTRB(22, 18, 22, 16),
                  child: Column(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      const Align(
                        alignment: Alignment.centerRight,
                        child: LanguagePill(),
                      ),
                      Padding(
                        padding: const EdgeInsets.symmetric(vertical: 24),
                        child: _Promise(facts),
                      ),
                      const _WaysIn(),
                    ],
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _Promise extends StatelessWidget {
  const _Promise(this.facts);

  final WelcomeFacts facts;

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      Container(
        foregroundDecoration: BoxDecoration(
          borderRadius: BorderRadius.circular(23),
          border: Border.all(color: Colors.white30),
        ),
        child: const LogoMark(size: 86),
      ),
      const SizedBox(height: 14),
      const LogoName(fontSize: 26, onDark: true),
      const SizedBox(height: 16),
      Text(
        tr('Study any class or exam, at your own pace'),
        style: AppText.bigTitle.copyWith(
          fontSize: 34,
          height: isHindi ? 1.35 : 1.18,
          color: Colors.white,
        ),
      ),
      const SizedBox(height: 18),
      if (facts.freeDays != null)
        _Line(tr('{0} free days, no card needed', args: [facts.freeDays])),
      _Line(tr('A daily plan, in Hindi or English')),
      // The app's tutor is asked by typing. AP-11 adds voice and photos.
      if (facts.tutorLive) _Line(tr('Ask RajyaRank AI Tutor by typing')),
    ],
  );
}

class _Line extends StatelessWidget {
  const _Line(this.text);

  final String text;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(bottom: 11),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const Padding(
          padding: EdgeInsets.only(top: 1),
          child: Icon(Icons.check, size: 22, color: AppColors.inkDone),
        ),
        const SizedBox(width: 10),
        Expanded(
          child: Text(
            text,
            style: AppText.body.copyWith(color: AppColors.inkSoft),
          ),
        ),
      ],
    ),
  );
}

class _WaysIn extends StatelessWidget {
  const _WaysIn();

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      MainButton(
        label: tr('Create a free account'),
        onPressed: () => context.go('/signup'),
      ),
      const SizedBox(height: 16),
      OutlinedButton(
        onPressed: () => context.go('/login'),
        style: OutlinedButton.styleFrom(
          foregroundColor: Colors.white,
          minimumSize: const Size(64, 50),
          side: const BorderSide(color: AppColors.inkLabel),
        ),
        child: Text(tr('Sign in')),
      ),
      const SizedBox(height: 14),
      TextButton(
        onPressed: () => context.go('/explore'),
        style: TextButton.styleFrom(
          foregroundColor: AppColors.inkSoft,
          minimumSize: const Size(64, 48),
        ),
        child: Text(tr('See courses first')),
      ),
    ],
  );
}
