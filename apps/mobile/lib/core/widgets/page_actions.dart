import 'package:flutter/material.dart';

/// A page inside a tab with what can be done on it in a row above [child].
/// These were icons in the page's own top bar, which the tabs now share.
class PageWithActions extends StatelessWidget {
  const PageWithActions({
    super.key,
    required this.actions,
    required this.child,
  });

  /// One with no [VoidCallback] is busy or not possible now.
  final List<({IconData icon, String label, VoidCallback? onPressed})> actions;
  final Widget child;

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      Padding(
        padding: const EdgeInsets.fromLTRB(8, 4, 8, 0),
        child: Wrap(
          alignment: WrapAlignment.end,
          children: [
            for (final action in actions)
              TextButton.icon(
                onPressed: action.onPressed,
                icon: Icon(action.icon, size: 20),
                label: Text(action.label),
              ),
          ],
        ),
      ),
      Expanded(child: child),
    ],
  );
}
