import 'package:flutter/material.dart';

import '../theme/app_theme.dart';

/// The tabs inside a page, such as My subjects, Study plan and Courses. They
/// share the width; when the words don't fit, the strip scrolls sideways.
class AppTabStrip<T> extends StatelessWidget {
  const AppTabStrip({
    super.key,
    required this.tabs,
    required this.selected,
    required this.onSelected,
  });

  final List<({T value, String label})> tabs;
  final T selected;
  final ValueChanged<T> onSelected;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.all(4),
    decoration: BoxDecoration(
      color: AppColors.card,
      borderRadius: BorderRadius.circular(18),
    ),
    child: LayoutBuilder(
      builder: (context, box) => SingleChildScrollView(
        scrollDirection: Axis.horizontal,
        child: ConstrainedBox(
          constraints: BoxConstraints(minWidth: box.maxWidth),
          child: IntrinsicWidth(
            child: Row(
              children: [for (final tab in tabs) Expanded(child: _tab(tab))],
            ),
          ),
        ),
      ),
    ),
  );

  Widget _tab(({T value, String label}) tab) {
    final chosen = tab.value == selected;
    return Semantics(
      button: true,
      selected: chosen,
      inMutuallyExclusiveGroup: true,
      child: Material(
        color: chosen ? AppColors.ink : AppColors.card,
        borderRadius: BorderRadius.circular(14),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: () => onSelected(tab.value),
          child: Container(
            constraints: const BoxConstraints(minHeight: 44),
            alignment: Alignment.center,
            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
            child: Text(
              tab.label,
              maxLines: 1,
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
