import 'package:flutter/material.dart';

import '../theme/app_theme.dart';

/// [value] runs from 0 to 1. [label] is read out, such as "14 of 32 topics".
class AppProgressBar extends StatelessWidget {
  const AppProgressBar({super.key, required this.value, required this.label});

  final double value;
  final String label;

  @override
  Widget build(BuildContext context) => LinearProgressIndicator(
    value: value.clamp(0, 1).toDouble(),
    minHeight: 8,
    color: AppColors.green,
    backgroundColor: AppColors.track,
    borderRadius: BorderRadius.circular(99),
    semanticsLabel: label,
  );
}
