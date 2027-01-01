import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../auth/auth_repository.dart';
import '../theme/app_theme.dart';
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

/// Both languages side by side, as on the website: for a screen where nothing
/// else is set yet.
class LanguagePill extends ConsumerWidget {
  const LanguagePill({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) => Container(
    padding: const EdgeInsets.all(3),
    decoration: const ShapeDecoration(
      color: AppColors.page,
      shape: StadiumBorder(),
    ),
    child: Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        for (final (language, short, name) in const [
          (AppLanguage.en, 'EN', 'English'),
          (AppLanguage.hi, 'हिं', 'हिंदी'),
        ])
          _half(context, ref, language, short, name),
      ],
    ),
  );

  Widget _half(
    BuildContext context,
    WidgetRef ref,
    AppLanguage language,
    String short,
    String name,
  ) {
    final chosen = language == currentLanguage;
    return Semantics(
      button: true,
      selected: chosen,
      inMutuallyExclusiveGroup: true,
      label: name,
      excludeSemantics: true,
      onTap: chosen ? null : () => switchLanguage(context, ref),
      child: Material(
        color: chosen ? AppColors.ink : AppColors.page,
        shape: const StadiumBorder(),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: chosen ? null : () => switchLanguage(context, ref),
          child: Container(
            constraints: const BoxConstraints(minWidth: 58, minHeight: 44),
            alignment: Alignment.center,
            child: Text(
              short,
              style: AppText.tab.copyWith(
                color: chosen ? Colors.white : AppColors.ink,
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// Changes the app's language and, for a signed-in student, tells the API so
/// emails and other messages use it too (same endpoint as the website).
void switchLanguage(BuildContext context, WidgetRef ref) {
  final next = isHindi ? AppLanguage.en : AppLanguage.hi;
  pageToReopen = GoRouter.maybeOf(context)
      ?.routerDelegate
      .currentConfiguration
      .uri
      .toString();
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
