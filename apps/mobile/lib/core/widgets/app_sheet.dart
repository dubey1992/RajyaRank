import 'package:flutter/material.dart';

import '../theme/app_theme.dart';

/// Opens the white sheet that slides up with a title and [children]. It
/// scrolls when it is taller than the phone, and stays above the keyboard.
Future<T?> showAppSheet<T>(
  BuildContext context, {
  required String title,
  required List<Widget> children,
}) => showModalBottomSheet<T>(
  context: context,
  isScrollControlled: true,
  useSafeArea: true,
  backgroundColor: AppColors.card,
  barrierColor: AppColors.ink.withValues(alpha: 0.5),
  shape: const RoundedRectangleBorder(
    borderRadius: BorderRadius.vertical(top: Radius.circular(26)),
  ),
  builder: (context) => SafeArea(
    top: false,
    child: SingleChildScrollView(
      padding: EdgeInsets.fromLTRB(
        18,
        12,
        18,
        20 + MediaQuery.viewInsetsOf(context).bottom,
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Center(
            child: Container(
              width: 44,
              height: 5,
              decoration: const ShapeDecoration(
                color: AppColors.outline,
                shape: StadiumBorder(),
              ),
            ),
          ),
          const SizedBox(height: 12),
          Semantics(
            header: true,
            child: Text(title, style: AppText.pageTitle),
          ),
          const SizedBox(height: 14),
          ...children,
        ],
      ),
    ),
  ),
);
