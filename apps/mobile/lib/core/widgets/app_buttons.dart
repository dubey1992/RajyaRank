import 'package:flutter/material.dart';

import '../theme/app_theme.dart';

/// The one main action on a screen: ink on saffron. [busy] keeps its width and
/// ignores taps while the action runs.
class MainButton extends StatelessWidget {
  const MainButton({
    super.key,
    required this.label,
    required this.onPressed,
    this.icon,
    this.busy = false,
  });

  final String label;
  final VoidCallback? onPressed;
  final IconData? icon;
  final bool busy;

  @override
  Widget build(BuildContext context) => ElevatedButton(
    onPressed: busy ? null : onPressed,
    style: ElevatedButton.styleFrom(
      backgroundColor: AppColors.saffron,
      foregroundColor: AppColors.ink,
      disabledBackgroundColor: AppColors.track,
      disabledForegroundColor: AppColors.body,
      minimumSize: const Size(64, 50),
    ),
    child: busy
        ? Semantics(
            label: label,
            child: const SizedBox.square(
              dimension: 20,
              child: CircularProgressIndicator(
                strokeWidth: 2.5,
                color: AppColors.ink,
              ),
            ),
          )
        : _Label(label, icon),
  );
}

/// White on ink, for "Next" and for an action that isn't the main one.
class SecondaryButton extends StatelessWidget {
  const SecondaryButton({
    super.key,
    required this.label,
    required this.onPressed,
    this.icon,
  });

  final String label;
  final VoidCallback? onPressed;
  final IconData? icon;

  @override
  Widget build(BuildContext context) =>
      ElevatedButton(onPressed: onPressed, child: _Label(label, icon));
}

/// Ink on white with a thin line, for the choice beside or under another one.
class OutlineBrandButton extends StatelessWidget {
  const OutlineBrandButton({
    super.key,
    required this.label,
    required this.onPressed,
    this.icon,
  });

  final String label;
  final VoidCallback? onPressed;
  final IconData? icon;

  @override
  Widget build(BuildContext context) => OutlinedButton(
    onPressed: onPressed,
    style: OutlinedButton.styleFrom(backgroundColor: AppColors.card),
    child: _Label(label, icon),
  );
}

/// The dashed box that adds something to the list above it.
class AddButton extends StatelessWidget {
  const AddButton({
    super.key,
    required this.label,
    required this.onPressed,
    this.icon,
  });

  final String label;
  final VoidCallback? onPressed;
  final IconData? icon;

  @override
  Widget build(BuildContext context) => Semantics(
    button: true,
    enabled: onPressed != null,
    child: CustomPaint(
      foregroundPainter: const _DashedBorder(),
      child: Material(
        color: Colors.transparent,
        child: InkWell(
          borderRadius: BorderRadius.circular(18),
          onTap: onPressed,
          child: Container(
            constraints: const BoxConstraints(minHeight: 54),
            alignment: Alignment.center,
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
            child: DefaultTextStyle(
              style: AppText.button,
              child: IconTheme(
                data: const IconThemeData(color: AppColors.ink),
                child: _Label(label, icon),
              ),
            ),
          ),
        ),
      ),
    ),
  );
}

/// Wraps instead of overflowing when the phone's text is large.
class _Label extends StatelessWidget {
  const _Label(this.label, this.icon);

  final String label;
  final IconData? icon;

  @override
  Widget build(BuildContext context) {
    final text = Text(label, textAlign: TextAlign.center);
    if (icon == null) return text;
    return Row(
      mainAxisSize: MainAxisSize.min,
      mainAxisAlignment: MainAxisAlignment.center,
      children: [
        Icon(icon, size: 20),
        const SizedBox(width: 10),
        Flexible(child: text),
      ],
    );
  }
}

class _DashedBorder extends CustomPainter {
  const _DashedBorder();

  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()
      ..color = AppColors.outline
      ..strokeWidth = 2
      ..style = PaintingStyle.stroke;
    final path = Path()
      ..addRRect(
        RRect.fromRectAndRadius(
          (Offset.zero & size).deflate(1),
          const Radius.circular(18),
        ),
      );
    for (final line in path.computeMetrics()) {
      for (var at = 0.0; at < line.length; at += 10) {
        canvas.drawPath(line.extractPath(at, at + 6), paint);
      }
    }
  }

  @override
  bool shouldRepaint(_DashedBorder oldDelegate) => false;
}
