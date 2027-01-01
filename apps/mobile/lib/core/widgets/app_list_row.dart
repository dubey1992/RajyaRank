import 'package:flutter/material.dart';

import '../theme/app_theme.dart';

/// A title, one line under it, and what it does at the end: a word such as
/// "Start" ([action]), a pill ([trailing]), or an arrow when neither is given.
/// The whole row can be pressed.
class AppListRow extends StatelessWidget {
  const AppListRow({
    super.key,
    required this.title,
    this.subtitle,
    this.leading,
    this.action,
    this.trailing,
    this.onTap,
  });

  final String title;
  final String? subtitle;
  final Widget? leading;
  final String? action;
  final Widget? trailing;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final end =
        trailing ??
        (action != null
            ? Text(action!, style: AppText.action)
            : onTap != null
            ? const Icon(Icons.chevron_right, size: 22, color: AppColors.field)
            : null);
    return MergeSemantics(
      child: Semantics(
        button: onTap != null,
        child: InkWell(
          onTap: onTap,
          child: ConstrainedBox(
            constraints: const BoxConstraints(minHeight: 56),
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: 9),
              child: Row(
                children: [
                  if (leading != null) ...[
                    leading!,
                    const SizedBox(width: 12),
                  ],
                  Expanded(
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(title, style: AppText.rowTitle),
                        if (subtitle != null) ...[
                          const SizedBox(height: 2),
                          Text(subtitle!, style: AppText.second),
                        ],
                      ],
                    ),
                  ),
                  if (end != null) ...[const SizedBox(width: 12), end],
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// A white card of rows with a thin line between them, and an optional small
/// heading on top.
class AppListCard extends StatelessWidget {
  const AppListCard({super.key, required this.children, this.label});

  final String? label;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) {
    const line = Divider(height: 1, thickness: 1, color: AppColors.track);
    return Material(
      color: AppColors.card,
      clipBehavior: Clip.antiAlias,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(20),
        side: const BorderSide(color: AppColors.rule),
      ),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (label != null) ...[
              Padding(
                padding: const EdgeInsets.only(top: 10, bottom: 6),
                child: Semantics(
                  header: true,
                  child: Text(label!.toUpperCase(), style: AppText.label),
                ),
              ),
              line,
            ],
            for (final (i, child) in children.indexed) ...[
              if (i > 0) line,
              child,
            ],
          ],
        ),
      ),
    );
  }
}
