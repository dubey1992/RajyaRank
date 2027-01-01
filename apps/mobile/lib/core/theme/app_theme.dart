import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import 'app_colors.dart';
import 'app_text.dart';

export 'app_colors.dart';
export 'app_text.dart';

class AppTheme {
  AppTheme._();

  /// Built again on a language change: Hindi lines are taller.
  static ThemeData light() {
    final textTheme = TextTheme(
      displayLarge: AppText.bigTitle,
      displayMedium: AppText.bigTitle,
      displaySmall: AppText.bigTitle,
      headlineLarge: AppText.bigTitle,
      headlineMedium: AppText.bigTitle,
      headlineSmall: AppText.pageTitle,
      titleLarge: AppText.cardTitle,
      titleMedium: AppText.rowTitle.copyWith(fontWeight: FontWeight.w700),
      titleSmall: AppText.tab,
      bodyLarge: AppText.body,
      // Text with no style of its own. 14 until AP-07, because the screens
      // that haven't been redone yet are laid out for it.
      bodyMedium: AppText.second.copyWith(color: AppColors.ink),
      bodySmall: AppText.second.copyWith(fontSize: 13),
      labelLarge: AppText.tab,
      labelMedium: AppText.label.copyWith(letterSpacing: 0),
      labelSmall: AppText.label.copyWith(letterSpacing: 0),
    );
    final colorScheme =
        ColorScheme.fromSeed(
          seedColor: AppColors.ink,
          primary: AppColors.ink,
          onPrimary: Colors.white,
          secondary: AppColors.saffron,
          onSecondary: AppColors.ink,
          tertiary: AppColors.green,
          error: AppColors.error,
          surface: AppColors.card,
          onSurface: AppColors.ink,
          onSurfaceVariant: AppColors.body,
          outline: AppColors.field,
          outlineVariant: AppColors.rule,
        ).copyWith(
          primaryContainer: AppColors.sky,
          onPrimaryContainer: AppColors.ink,
          secondaryContainer: AppColors.cream,
          onSecondaryContainer: AppColors.amber,
        );
    OutlineInputBorder field(Color color, [double width = 1]) =>
        OutlineInputBorder(
          borderRadius: BorderRadius.circular(14),
          borderSide: BorderSide(color: color, width: width),
        );

    return ThemeData(
      useMaterial3: true,
      colorScheme: colorScheme,
      scaffoldBackgroundColor: AppColors.page,
      fontFamily: AppText.sans,
      fontFamilyFallback: AppText.fallback,
      textTheme: textTheme,
      dividerTheme: const DividerThemeData(color: AppColors.rule),
      appBarTheme: AppBarTheme(
        backgroundColor: AppColors.card,
        foregroundColor: AppColors.ink,
        // Stays white when the page scrolls under it.
        surfaceTintColor: Colors.transparent,
        centerTitle: false,
        elevation: 0,
        scrolledUnderElevation: 0,
        shape: const Border(bottom: BorderSide(color: AppColors.rule)),
        titleTextStyle: AppText.cardTitle,
        systemOverlayStyle: lightPageStatusBar,
      ),
      navigationBarTheme: NavigationBarThemeData(
        height: 68,
        elevation: 0,
        backgroundColor: AppColors.card,
        surfaceTintColor: Colors.transparent,
        indicatorColor: AppColors.cream,
        iconTheme: WidgetStateProperty.resolveWith(
          (states) => IconThemeData(
            size: 24,
            color: states.contains(WidgetState.selected)
                ? AppColors.amber
                : AppColors.body,
          ),
        ),
        labelTextStyle: WidgetStateProperty.resolveWith(
          (states) => AppText.label.copyWith(
            letterSpacing: 0,
            color: states.contains(WidgetState.selected)
                ? AppColors.amber
                : AppColors.body,
          ),
        ),
      ),
      elevatedButtonTheme: ElevatedButtonThemeData(
        style: ElevatedButton.styleFrom(
          backgroundColor: AppColors.ink,
          foregroundColor: Colors.white,
          elevation: 0,
          minimumSize: const Size(64, 48),
          padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 12),
          shape: const StadiumBorder(),
          textStyle: AppText.button,
        ),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          foregroundColor: AppColors.ink,
          minimumSize: const Size(64, 48),
          side: const BorderSide(color: AppColors.outline),
          shape: const StadiumBorder(),
          textStyle: AppText.button,
        ),
      ),
      textButtonTheme: TextButtonThemeData(
        style: TextButton.styleFrom(
          foregroundColor: AppColors.link,
          textStyle: AppText.tab,
        ),
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: AppColors.card,
        hintStyle: AppText.body.copyWith(color: AppColors.body),
        border: field(AppColors.field),
        enabledBorder: field(AppColors.field),
        focusedBorder: field(AppColors.ink, 2),
        errorBorder: field(AppColors.error),
        focusedErrorBorder: field(AppColors.error, 2),
        contentPadding: const EdgeInsets.symmetric(
          horizontal: 14,
          vertical: 14,
        ),
      ),
      cardTheme: CardThemeData(
        color: AppColors.card,
        elevation: 0,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(20),
          side: const BorderSide(color: AppColors.rule),
        ),
      ),
    );
  }

  /// Light icons, for a page with a dark top bar such as a live class.
  static const statusBar = SystemUiOverlayStyle(
    statusBarColor: AppColors.ink,
    statusBarIconBrightness: Brightness.light,
    statusBarBrightness: Brightness.dark,
  );

  /// Dark icons, for every other page.
  static const lightPageStatusBar = SystemUiOverlayStyle(
    statusBarColor: Colors.transparent,
    statusBarIconBrightness: Brightness.dark,
    statusBarBrightness: Brightness.light,
  );
}
