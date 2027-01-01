import 'package:flutter/material.dart';

import '../i18n/i18n.dart';
import 'app_colors.dart';

/// Every text style of the new look. Hindi letters come from Noto Sans
/// Devanagari through the fallback, and get more room between lines.
class AppText {
  AppText._();

  static const display = 'Bricolage Grotesque';
  static const sans = 'Inter';
  static const fallback = ['Noto Sans Devanagari'];

  static TextStyle _style(
    double size,
    FontWeight weight, {
    Color color = AppColors.ink,
    String family = sans,
    double height = 1.45,
    double hindiHeight = 1.55,
    double spacing = 0,
  }) => TextStyle(
    fontFamily: family,
    fontFamilyFallback: fallback,
    fontSize: size,
    fontWeight: weight,
    color: color,
    height: isHindi ? hindiHeight : height,
    letterSpacing: spacing,
    // Hindi letters hang from their top line; even spacing lifts them off the
    // middle of a button.
    leadingDistribution: isHindi
        ? TextLeadingDistribution.proportional
        : TextLeadingDistribution.even,
  );

  /// The font file starts at its narrowest cut (96); the website uses 14.
  static TextStyle _title(double size) =>
      _style(
        size,
        FontWeight.w800,
        family: display,
        height: 1.25,
        hindiHeight: 1.5,
      ).copyWith(
        fontVariations: const [
          FontVariation('opsz', 14),
          FontVariation('wght', 800),
        ],
      );

  /// Greeting, sign in and start screens.
  static TextStyle get bigTitle => _title(28);

  /// Title in the top bar of a tab, and of a dark card or a sheet.
  static TextStyle get pageTitle => _title(23);

  /// The big number in a small box, such as "18 left".
  static TextStyle get bigNumber => _title(23);

  /// Title of a card, and of a screen opened from another one.
  static TextStyle get cardTitle => _style(18, FontWeight.w700, height: 1.35);

  static TextStyle get rowTitle => _style(16, FontWeight.w600, height: 1.35);
  static TextStyle get body => _style(16, FontWeight.w400);
  static TextStyle get button => _style(16, FontWeight.w800, height: 1.3);

  /// The line under a title.
  static TextStyle get second =>
      _style(14, FontWeight.w400, color: AppColors.body);

  /// "Start", "Open" and "Read" at the end of a row.
  static TextStyle get action =>
      _style(14, FontWeight.w700, color: AppColors.link);

  /// Tabs in a strip and pills.
  static TextStyle get tab => _style(14, FontWeight.w700, height: 1.3);

  /// Small heading over a list. English is shown in capitals.
  static TextStyle get label => _style(
    12.5,
    FontWeight.w700,
    color: AppColors.body,
    spacing: isHindi ? 0 : 0.6,
  );
}
