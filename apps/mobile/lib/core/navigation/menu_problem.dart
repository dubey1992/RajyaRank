import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../i18n/i18n.dart';
import '../theme/app_theme.dart';
import 'student_me.dart';

/// Shown when the menu couldn't be loaded even once: Tests and My batch are
/// hidden then, and an institute's student needs a way to get them.
class MenuProblem extends ConsumerWidget {
  const MenuProblem({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final state = ref.watch(studentMeProvider);
    if (!state.failed || state.me != null) return const SizedBox.shrink();
    return Container(
      color: AppColors.cream,
      padding: const EdgeInsets.fromLTRB(16, 2, 8, 2),
      child: Row(
        children: [
          Expanded(
            child: Text(
              tr('Your menu couldn’t be loaded.'),
              style: AppText.second.copyWith(color: AppColors.amber),
            ),
          ),
          TextButton(
            onPressed: ref.read(studentMeProvider.notifier).refresh,
            child: Text(tr('Try again')),
          ),
        ],
      ),
    );
  }
}
