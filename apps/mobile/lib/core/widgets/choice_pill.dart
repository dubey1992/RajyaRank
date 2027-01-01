import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../theme/app_theme.dart';

/// Pills to choose one from, side by side on as many lines as they need.
class ChoicePills<T> extends StatelessWidget {
  const ChoicePills({
    super.key,
    required this.options,
    required this.selected,
    required this.onSelected,
  });

  final List<({T value, String label})> options;
  final T? selected;
  final ValueChanged<T> onSelected;

  @override
  Widget build(BuildContext context) => Wrap(
    spacing: 8,
    runSpacing: 8,
    children: [for (final option in options) _pill(option)],
  );

  Widget _pill(({T value, String label}) option) {
    final chosen = option.value == selected;
    void choose() {
      HapticFeedback.selectionClick();
      onSelected(option.value);
    }

    return Semantics(
      button: true,
      selected: chosen,
      inMutuallyExclusiveGroup: true,
      child: Material(
        color: chosen ? AppColors.ink : AppColors.card,
        clipBehavior: Clip.antiAlias,
        shape: StadiumBorder(
          side: BorderSide(color: chosen ? AppColors.ink : AppColors.outline),
        ),
        child: InkWell(
          onTap: choose,
          child: Container(
            constraints: const BoxConstraints(minHeight: 44),
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
            child: Text(
              option.label,
              style: AppText.rowTitle.copyWith(
                color: chosen ? Colors.white : AppColors.ink,
              ),
            ),
          ),
        ),
      ),
    );
  }
}
