import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/i18n/i18n.dart';
import '../../../core/auth/auth_repository.dart';
import '../../../core/theme/app_theme.dart';
import '../data/account_models.dart';
import '../data/account_repository.dart';

class EditProfileScreen extends ConsumerStatefulWidget {
  const EditProfileScreen({super.key, required this.profile});

  final ProfileData profile;

  @override
  ConsumerState<EditProfileScreen> createState() => _EditProfileScreenState();
}

class _EditProfileScreenState extends ConsumerState<EditProfileScreen> {
  late final _displayNameController = TextEditingController(
    text: widget.profile.displayName ?? '',
  );
  late final _fullNameController = TextEditingController(
    text: widget.profile.fullName ?? '',
  );
  bool _saving = false;
  String? _error;

  @override
  void dispose() {
    _displayNameController.dispose();
    _fullNameController.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      await ref
          .read(accountRepositoryProvider)
          .updateProfile(
            displayName: _displayNameController.text.trim(),
            fullName: _fullNameController.text.trim(),
          );
      ref.invalidate(profileProvider);
      if (mounted) Navigator.of(context).pop(true);
    } catch (error) {
      setState(() => _error = apiErrorMessage(error));
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(tr('Edit Profile'))),
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(20),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            TextField(
              controller: _fullNameController,
              decoration: InputDecoration(labelText: tr('Full name')),
            ),
            const SizedBox(height: 14),
            TextField(
              controller: _displayNameController,
              decoration: InputDecoration(labelText: tr('Display name')),
            ),
            const SizedBox(height: 14),
            TextField(
              enabled: false,
              controller: TextEditingController(text: widget.profile.email ?? ''),
              decoration: InputDecoration(labelText: tr('Email')),
            ),
            if (widget.profile.phone != null) ...[
              const SizedBox(height: 14),
              TextField(
                enabled: false,
                controller: TextEditingController(text: widget.profile.phone),
                decoration: InputDecoration(labelText: tr('Phone')),
              ),
            ],
            if (_error != null) ...[
              const SizedBox(height: 14),
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: AppColors.danger.withValues(alpha: 0.08),
                  borderRadius: BorderRadius.circular(10),
                ),
                child: Text(_error!, style: const TextStyle(color: AppColors.danger)),
              ),
            ],
            const SizedBox(height: 20),
            ElevatedButton(
              onPressed: _saving ? null : _save,
              child: _saving
                  ? const SizedBox(
                      width: 20,
                      height: 20,
                      child: CircularProgressIndicator(
                        strokeWidth: 2.4,
                        color: Colors.white,
                      ),
                    )
                  : Text(tr('Save')),
            ),
          ],
        ),
      ),
    );
  }
}
