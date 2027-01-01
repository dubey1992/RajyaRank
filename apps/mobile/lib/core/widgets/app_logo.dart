import 'package:flutter/material.dart';

import '../theme/app_theme.dart';

/// The book and arrow, drawn from the website's LogoMark
/// (packages/ui/src/components.tsx).
class LogoMark extends StatelessWidget {
  const LogoMark({super.key, this.size = 36});

  final double size;

  @override
  Widget build(BuildContext context) => Semantics(
    label: 'RajyaRank',
    image: true,
    child: CustomPaint(size: Size.square(size), painter: const _LogoPainter()),
  );
}

/// The mark and the name. The name doesn't grow with the phone's text size:
/// it is part of the logo.
class AppLogo extends StatelessWidget {
  const AppLogo({super.key, this.size = 34, this.onDark = false});

  final double size;
  final bool onDark;

  @override
  Widget build(BuildContext context) => Semantics(
    label: 'RajyaRank',
    image: true,
    excludeSemantics: true,
    child: Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        LogoMark(size: size),
        SizedBox(width: size * 0.26),
        LogoName(fontSize: size * 0.56, onDark: onDark),
      ],
    ),
  );
}

/// The name alone, for under a large [LogoMark].
class LogoName extends StatelessWidget {
  const LogoName({super.key, required this.fontSize, this.onDark = false});

  final double fontSize;
  final bool onDark;

  @override
  Widget build(BuildContext context) => Text.rich(
    TextSpan(
      text: 'Rajya',
      children: [
        TextSpan(
          text: 'Rank',
          style: TextStyle(color: onDark ? AppColors.saffron : AppColors.amber),
        ),
      ],
    ),
    textScaler: TextScaler.noScaling,
    style: AppText.pageTitle.copyWith(
      fontSize: fontSize,
      color: onDark ? Colors.white : AppColors.ink,
    ),
  );
}

class _LogoPainter extends CustomPainter {
  const _LogoPainter();

  @override
  void paint(Canvas canvas, Size size) {
    canvas.scale(size.width / 512);
    Paint fill(int color) => Paint()..color = Color(color);
    Paint stroke(int color, double width) => Paint()
      ..color = Color(color)
      ..style = PaintingStyle.stroke
      ..strokeWidth = width
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round;

    canvas.drawRRect(
      RRect.fromLTRBR(0, 0, 512, 512, const Radius.circular(136)),
      fill(0xFF0B2F4F),
    );
    canvas.drawPath(
      Path()
        ..moveTo(112, 314)
        ..lineTo(112, 189)
        ..cubicTo(112, 168.013, 129.013, 151, 150, 151)
        ..lineTo(238, 151)
        ..lineTo(238, 365)
        ..cubicTo(214.789, 340.805, 181.734, 327, 147, 327)
        ..lineTo(125, 327)
        ..cubicTo(117.82, 327, 112, 321.18, 112, 314)
        ..close(),
      fill(0xFFFFFFFF),
    );
    canvas.drawPath(
      Path()
        ..moveTo(400, 314)
        ..lineTo(400, 189)
        ..cubicTo(400, 168.013, 382.987, 151, 362, 151)
        ..lineTo(274, 151)
        ..lineTo(274, 365)
        ..cubicTo(297.211, 340.805, 330.266, 327, 365, 327)
        ..lineTo(387, 327)
        ..cubicTo(394.18, 327, 400, 321.18, 400, 314)
        ..close(),
      fill(0xFFE8F7F4),
    );
    canvas.drawLine(
      const Offset(256, 359),
      const Offset(256, 151),
      stroke(0xFFB9D5E6, 16),
    );
    canvas.drawPath(
      Path()
        ..moveTo(201, 273)
        ..lineTo(257, 217)
        ..lineTo(298, 258)
        ..lineTo(371, 185)
        ..moveTo(323, 185)
        ..lineTo(371, 185)
        ..lineTo(371, 233),
      stroke(0xFFF97316, 30),
    );
    canvas.drawCircle(const Offset(144, 112), 14, fill(0xFF0EA58A));
    canvas.drawCircle(const Offset(400, 112), 9, fill(0xFFF97316));
  }

  @override
  bool shouldRepaint(_LogoPainter oldDelegate) => false;
}
