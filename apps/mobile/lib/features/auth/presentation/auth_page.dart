import 'package:flutter/material.dart';

import '../../../core/theme/app_theme.dart';

/// One column of fields, never wider than a phone.
class AuthPage extends StatelessWidget {
  const AuthPage({super.key, this.appBar, required this.children});

  final PreferredSizeWidget? appBar;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: appBar,
    body: SafeArea(
      child: Align(
        alignment: Alignment.topCenter,
        child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(18, 18, 18, 24),
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 480),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: children,
            ),
          ),
        ),
      ),
    ),
  );
}

class AuthTitle extends StatelessWidget {
  const AuthTitle(this.title, this.message, {super.key});

  final String title;
  final String message;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(bottom: 18),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Semantics(header: true, child: Text(title, style: AppText.bigTitle)),
        const SizedBox(height: 4),
        Text(message, style: AppText.body.copyWith(color: AppColors.body)),
      ],
    ),
  );
}
