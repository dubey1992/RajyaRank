import 'package:flutter/material.dart';

import '../i18n/i18n.dart';
import '../theme/app_theme.dart';

/// True when the student says yes. The caller sends the request.
Future<bool> confirmAccountDeletion(BuildContext context) async {
  final confirmed = await showDialog<bool>(
    context: context,
    builder: (context) => AlertDialog(
      title: Text(tr('Delete your account?')),
      content: Text(
        tr("This permanently removes your name, email, and phone number, and signs you out of every device. It can't be undone. We'll process the request within a few business days."),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(false),
          child: Text(tr('Cancel')),
        ),
        TextButton(
          onPressed: () => Navigator.of(context).pop(true),
          child: Text(
            tr('Delete my account'),
            style: TextStyle(color: AppColors.danger),
          ),
        ),
      ],
    ),
  );
  return confirmed == true;
}
