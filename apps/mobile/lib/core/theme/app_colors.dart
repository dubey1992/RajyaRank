import 'package:flutter/material.dart';

/// The website's `site` colours (packages/ui/src/tailwind-preset.ts).
class AppColors {
  AppColors._();

  /// Text, dark panels and the chosen tab in a strip.
  static const ink = Color(0xFF0B1736);

  /// The one main action on a screen. Text on it is [ink], never white.
  static const saffron = Color(0xFFFF8A2A);

  /// Small headings on [ink].
  static const saffronSoft = Color(0xFFFFB877);

  /// Text on [ink] that isn't the title.
  static const inkSoft = Color(0xFFC8D1EA);

  /// The ☰ menu, on [ink].
  static const inkText = Color(0xFFE3E8F5);
  static const inkLabel = Color(0xFF9FADD6);
  static const inkChosen = Color(0xFF1B2C66);
  static const inkLine = Color(0xFF22336B);

  /// A tick on [ink].
  static const inkDone = Color(0xFF7FE3B5);

  /// Chosen item in the bottom bar, small headings and warnings.
  static const amber = Color(0xFFA84A06);
  static const cream = Color(0xFFFFF1E3);

  static const link = Color(0xFF2B4BB8);
  static const sky = Color(0xFFEAF0FF);

  /// Done, right and progress.
  static const green = Color(0xFF106B44);
  static const mint = Color(0xFFDDF5EA);

  static const error = Color(0xFFA3341F);

  /// The WhatsApp button. Text on it is [ink]: white is too faint to read.
  static const whatsApp = Color(0xFF25D366);

  static const page = Color(0xFFF6F7FB);
  static const card = Color(0xFFFFFFFF);
  static const rule = Color(0xFFE6E9F1);

  /// An empty progress bar and the lines inside a card.
  static const track = Color(0xFFEEF1F7);

  /// Round white buttons and dashed "add" buttons.
  static const outline = Color(0xFFC9CFDC);

  static const body = Color(0xFF4A5470);

  /// Border of a text field. Too pale for text.
  static const field = Color(0xFF7C86A0);

  // The old names, on the new colours, for screens that haven't been redone
  // yet. AP-07 removes them. Old orange was used for text and under white
  // text, so it becomes [amber]: saffron is too bright for both.
  static const navy100 = sky;
  static const navy800 = link;
  static const navy900 = ink;
  static const navy950 = ink;
  static const orange100 = cream;
  static const orange500 = amber;
  static const orange600 = amber;
  static const teal100 = mint;
  static const teal500 = green;
  static const teal600 = green;
  static const muted = body;
  static const line = rule;
  static const surfaceSoft = page;
  static const success = green;
  static const danger = error;
  static const warning = amber;
}

/// Old gradients and shadows, now flat. AP-07 removes them.
class AppGradients {
  AppGradients._();

  static const hero = LinearGradient(colors: [AppColors.ink, AppColors.ink]);
  static const orange = LinearGradient(
    colors: [AppColors.amber, AppColors.amber],
  );

  static List<BoxShadow> softShadow(Color color) => const [];
  static const cardShadow = <BoxShadow>[];
}
