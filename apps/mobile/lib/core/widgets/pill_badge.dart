import 'package:flutter/material.dart';

import '../theme/app_theme.dart';

/// done = right or finished, warning = wrong or due, info = can be started,
/// quiet = not answered.
enum PillTone { done, warning, info, quiet }

class PillBadge extends StatelessWidget {
  const PillBadge({
    super.key,
    required this.label,
    this.tone = PillTone.done,
    this.icon,
  });

  final String label;
  final PillTone tone;
  final IconData? icon;

  @override
  Widget build(BuildContext context) {
    final (background, color) = switch (tone) {
      PillTone.done => (AppColors.mint, AppColors.green),
      PillTone.warning => (AppColors.cream, AppColors.amber),
      PillTone.info => (AppColors.sky, AppColors.link),
      PillTone.quiet => (AppColors.track, AppColors.body),
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 4),
      decoration: ShapeDecoration(
        color: background,
        shape: const StadiumBorder(),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (icon != null) ...[
            Icon(icon, size: 14, color: color),
            const SizedBox(width: 4),
          ],
          Flexible(
            child: Text(
              label,
              style: AppText.tab.copyWith(fontSize: 13, color: color),
            ),
          ),
        ],
      ),
    );
  }
}
