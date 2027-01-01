import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/auth/auth_repository.dart';
import '../../../core/i18n/i18n.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/validation/password_rules.dart';
import '../../../core/widgets/app_buttons.dart';
import '../../../core/widgets/app_field.dart';
import 'auth_page.dart';

enum _Step { email, code, done }

/// Mirrors apps/web/app/[locale]/forgot-password/page.tsx: a single screen,
/// no emailed link — a 6-digit code by email, then the code and a new password.
class ForgotPasswordScreen extends ConsumerStatefulWidget {
  const ForgotPasswordScreen({super.key});

  @override
  ConsumerState<ForgotPasswordScreen> createState() =>
      _ForgotPasswordScreenState();
}

class _ForgotPasswordScreenState extends ConsumerState<ForgotPasswordScreen> {
  final _form = GlobalKey<FormState>();
  final _email = TextEditingController();
  final _code = TextEditingController();
  final _password = TextEditingController();
  _Step _step = _Step.email;
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _email.dispose();
    _code.dispose();
    _password.dispose();
    super.dispose();
  }

  Future<void> _send() async {
    if (_busy || !_form.currentState!.validate()) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    final auth = ref.read(authControllerProvider.notifier);
    final email = _email.text.trim();
    try {
      if (_step == _Step.email) {
        await auth.forgotPassword(email);
      } else {
        await auth.resetPassword(
          email: email,
          code: _code.text,
          password: _password.text,
        );
      }
      if (mounted) setState(() => _step = _Step.values[_step.index + 1]);
    } catch (error) {
      if (mounted) setState(() => _error = apiErrorMessage(error));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => AuthPage(
    appBar: AppBar(),
    children: [
      Form(
        key: _form,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: switch (_step) {
            _Step.email => [
              AuthTitle(
                tr('Reset your password'),
                tr(
                  "Enter the email on your account and we'll send you a verification code.",
                ),
              ),
              EmailField(controller: _email, onSubmitted: _send),
              const SizedBox(height: 22),
              if (_error != null) FormError(_error!),
              MainButton(label: tr('Send code'), busy: _busy, onPressed: _send),
            ],
            _Step.code => [
              AuthTitle(
                tr('Enter your code'),
                tr(
                  'If that email exists, a code has been sent to {0}. Enter the code and a new password below.',
                  args: [_email.text.trim()],
                ),
              ),
              CodeField(controller: _code),
              const SizedBox(height: 16),
              PasswordField(
                label: tr('New password'),
                controller: _password,
                isNew: true,
                validator: (value) => isValidPassword(value ?? '')
                    ? null
                    : tr('Password does not meet all requirements.'),
                onSubmitted: _send,
              ),
              const SizedBox(height: 22),
              if (_error != null) FormError(_error!),
              MainButton(
                label: tr('Reset password'),
                busy: _busy,
                onPressed: _send,
              ),
            ],
            _Step.done => [
              const Align(
                alignment: Alignment.centerLeft,
                child: Icon(
                  Icons.check_circle_outline,
                  size: 44,
                  color: AppColors.green,
                ),
              ),
              const SizedBox(height: 14),
              AuthTitle(
                tr('Password reset'),
                tr(
                  'Your password has been reset. You can now sign in with your new password.',
                ),
              ),
              MainButton(
                label: tr('Go to login'),
                onPressed: () => context.go('/login'),
              ),
            ],
          },
        ),
      ),
    ],
  );
}
