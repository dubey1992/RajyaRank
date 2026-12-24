import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../auth/auth_repository.dart';
import 'i18n.dart';
import 'language_scope.dart';

/// One-tap switch to the other language, labelled in that language so it is
/// readable to someone who doesn't know the current one.
class LanguageSwitchButton extends ConsumerWidget {
  const LanguageSwitchButton({super.key, this.color});

  final Color? color;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return TextButton(
      onPressed: () => switchLanguage(context, ref),
      style: TextButton.styleFrom(foregroundColor: color),
      child: Text(isHindi ? 'English' : 'हिंदी'),
    );
  }
}

/// Changes the app's language and, for a signed-in student, tells the API so
/// emails and other messages use it too (same endpoint as the website).
void switchLanguage(BuildContext context, WidgetRef ref) {
  final next = isHindi ? AppLanguage.en : AppLanguage.hi;
  if (ref.read(authControllerProvider).status == AuthStatus.signedIn) {
    unawaited(
      ref
          .read(apiClientProvider)
          .dio
          .post('/auth/locale', data: {'locale': next.name})
          .then<void>((_) {}, onError: (_) {}),
    );
  }
  unawaited(LanguageScope.change(context, next));
}
