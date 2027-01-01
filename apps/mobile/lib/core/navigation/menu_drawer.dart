import 'dart:math';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../i18n/i18n.dart';
import '../theme/app_theme.dart';
import '../widgets/app_logo.dart';
import 'home_place.dart';
import 'student_menu.dart';

/// The ☰ menu. [current] is the page behind it.
class MenuDrawer extends ConsumerWidget {
  const MenuDrawer({super.key, required this.current});

  final HomePlace current;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final menu = ref.watch(studentMenuProvider);
    void open(String path) {
      Scaffold.of(context).closeDrawer();
      if (path != current.path) openPage(context, path);
    }

    return Drawer(
      width: min(MediaQuery.sizeOf(context).width * 0.78, 340),
      backgroundColor: AppColors.ink,
      shape: const RoundedRectangleBorder(),
      // The clock and battery are over the menu's ink, not the white page.
      child: AnnotatedRegion<SystemUiOverlayStyle>(
        value: AppTheme.statusBar.copyWith(statusBarColor: Colors.transparent),
        child: SafeArea(
          child: ListView(
            padding: const EdgeInsets.fromLTRB(12, 8, 12, 16),
            children: [
              Row(
                children: [
                  const SizedBox(width: 8),
                  const AppLogo(size: 40, onDark: true),
                  const Spacer(),
                  IconButton(
                    onPressed: Scaffold.of(context).closeDrawer,
                    tooltip: tr('Close menu'),
                    color: Colors.white,
                    icon: const Icon(Icons.close),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              _Line(
                label: tr('Home'),
                chosen: current == HomePlace.home,
                onTap: () => open(HomePlace.home.path),
              ),
              for (final group in studentNavGroups(menu)) ...[
                _Heading(group.label),
                for (final item in group.items)
                  _Line(
                    label: item.label,
                    institute: item.institute,
                    chosen: item.path == current.path,
                    onTap: () => open(item.path),
                  ),
              ],
              const Padding(
                padding: EdgeInsets.symmetric(vertical: 8),
                child: Divider(color: AppColors.inkLine, height: 1),
              ),
              for (final item in studentFooterLinks(menu))
                _Line(label: item.label, onTap: () => open(item.path)),
            ],
          ),
        ),
      ),
    );
  }
}

class _Heading extends StatelessWidget {
  const _Heading(this.text);
  final String text;

  @override
  Widget build(BuildContext context) => Semantics(
    header: true,
    label: text,
    excludeSemantics: true,
    child: Padding(
      padding: const EdgeInsets.fromLTRB(12, 14, 12, 4),
      child: Text(
        text.toUpperCase(),
        style: AppText.label.copyWith(color: AppColors.inkLabel),
      ),
    ),
  );
}

class _Line extends StatelessWidget {
  const _Line({
    required this.label,
    required this.onTap,
    this.chosen = false,
    this.institute = false,
  });

  final String label;
  final VoidCallback onTap;
  final bool chosen;
  final bool institute;

  @override
  Widget build(BuildContext context) => Semantics(
    button: true,
    selected: chosen,
    child: Material(
      color: chosen ? AppColors.inkChosen : AppColors.ink,
      borderRadius: BorderRadius.circular(12),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: Container(
          constraints: const BoxConstraints(minHeight: 46),
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
          child: Row(
            children: [
              Expanded(
                child: Text(
                  label,
                  style: AppText.rowTitle.copyWith(
                    fontSize: 15,
                    color: AppColors.inkText,
                  ),
                ),
              ),
              if (institute)
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 9,
                    vertical: 2,
                  ),
                  decoration: BoxDecoration(
                    color: AppColors.inkLine,
                    borderRadius: BorderRadius.circular(99),
                  ),
                  child: Text(
                    tr('Institute'),
                    style: AppText.label.copyWith(
                      color: AppColors.inkSoft,
                      letterSpacing: 0,
                    ),
                  ),
                ),
            ],
          ),
        ),
      ),
    ),
  );
}
