import 'package:flutter/material.dart';

import '../theme/app_theme.dart';

/// `standard` is the white card with a thin line. `hero` is the dark panel
/// for the one thing that matters most on a screen.
enum AppCardVariant { standard, hero }

class AppCard extends StatelessWidget {
  const AppCard({
    super.key,
    required this.child,
    this.variant = AppCardVariant.standard,
    this.color,
    this.padding = const EdgeInsets.all(16),
    this.onTap,
  });

  final Widget child;
  final AppCardVariant variant;

  /// A soft background such as [AppColors.sky], shown without the line.
  final Color? color;

  final EdgeInsetsGeometry padding;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final hero = variant == AppCardVariant.hero;
    return Material(
      color: color ?? (hero ? AppColors.ink : AppColors.card),
      clipBehavior: Clip.antiAlias,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(20),
        side: hero || color != null
            ? BorderSide.none
            : const BorderSide(color: AppColors.rule),
      ),
      child: InkWell(
        onTap: onTap,
        child: Padding(padding: padding, child: child),
      ),
    );
  }
}
