import 'package:flutter/material.dart';

import '../i18n/i18n.dart';
import '../theme/app_theme.dart';
import 'app_buttons.dart';

/// Nothing to show yet. [message] says what to do first and [action] does it.
class EmptyState extends StatelessWidget {
  const EmptyState({
    super.key,
    required this.icon,
    required this.title,
    this.message,
    this.action,
  });

  final IconData icon;
  final String title;
  final String? message;
  final Widget? action;

  @override
  Widget build(BuildContext context) =>
      _State(icon, AppColors.link, AppColors.sky, title, message, action);
}

/// A request failed. [message] is usually `apiErrorMessage(error)`.
class ErrorState extends StatelessWidget {
  const ErrorState({super.key, required this.message, required this.onRetry});

  final String message;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) => Semantics(
    liveRegion: true,
    child: _State(
      Icons.error_outline,
      AppColors.error,
      AppColors.cream,
      message,
      null,
      OutlineBrandButton(label: tr('Try again'), onPressed: onRetry),
    ),
  );
}

class _State extends StatelessWidget {
  const _State(
    this.icon,
    this.color,
    this.background,
    this.title,
    this.message,
    this.action,
  );

  final IconData icon;
  final Color color;
  final Color background;
  final String title;
  final String? message;
  final Widget? action;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 32, horizontal: 24),
    child: Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        Container(
          width: 56,
          height: 56,
          decoration: BoxDecoration(
            color: background,
            borderRadius: BorderRadius.circular(16),
          ),
          child: Icon(icon, color: color, size: 28),
        ),
        const SizedBox(height: 14),
        Text(title, textAlign: TextAlign.center, style: AppText.rowTitle),
        if (message != null) ...[
          const SizedBox(height: 4),
          Text(message!, textAlign: TextAlign.center, style: AppText.second),
        ],
        if (action != null) ...[const SizedBox(height: 16), action!],
      ],
    ),
  );
}
