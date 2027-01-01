import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/auth/auth_repository.dart';
import '../../../core/i18n/i18n.dart';
import '../../../core/i18n/language_switch.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/validation/password_rules.dart';
import '../../../core/widgets/app_buttons.dart';
import '../../../core/widgets/app_field.dart';
import '../../../core/widgets/app_logo.dart';
import '../../../core/widgets/app_tab_strip.dart';
import 'auth_page.dart';

/// Ends where the fields end, and is still 48 high.
final _linkAtEdge = TextButton.styleFrom(
  minimumSize: const Size(48, 48),
  padding: const EdgeInsets.only(left: 12),
);

/// `/login` and `/signup`: one screen, opened on its own tab. What was typed
/// stays when the student changes tab.
class SignInScreen extends ConsumerStatefulWidget {
  const SignInScreen({super.key, this.createAccount = false});

  final bool createAccount;

  @override
  ConsumerState<SignInScreen> createState() => _SignInScreenState();
}

class _SignInScreenState extends ConsumerState<SignInScreen> {
  final _form = GlobalKey<FormState>();
  final _email = TextEditingController();
  final _password = TextEditingController();
  final _code = TextEditingController();
  final _newPassword = TextEditingController();

  /// Where the sign-up code went, once it was asked for.
  String? _sentTo;
  bool _busy = false;
  String? _error;

  @override
  void didUpdateWidget(SignInScreen old) {
    super.didUpdateWidget(old);
    if (old.createAccount != widget.createAccount) _error = null;
  }

  @override
  void dispose() {
    _email.dispose();
    _password.dispose();
    _code.dispose();
    _newPassword.dispose();
    super.dispose();
  }

  Future<void> _send(Future<void> Function(AuthController auth) action) async {
    if (_busy || !_form.currentState!.validate()) return;
    final onCreate = widget.createAccount;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await action(ref.read(authControllerProvider.notifier));
    } catch (error) {
      HapticFeedback.mediumImpact();
      // Not under the other tab, if the student has moved on.
      if (mounted && onCreate == widget.createAccount) {
        setState(() => _error = apiErrorMessage(error));
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _signIn() => _send(
    (auth) => auth.login(email: _email.text.trim(), password: _password.text),
  );

  void _askForCode() => _send((auth) async {
    final email = _email.text.trim();
    await auth.requestSignup(email);
    if (mounted) setState(() => _sentTo = email);
  });

  void _createAccount() => _send(
    (auth) => auth.verifySignup(
      email: _sentTo!,
      code: _code.text,
      password: _newPassword.text,
    ),
  );

  @override
  Widget build(BuildContext context) {
    final create = widget.createAccount;
    return AuthPage(
      children: [
        SizedBox(
          height: 50,
          child: Row(
            children: [
              const AppLogo(size: 36),
              const Spacer(),
              // A new language starts the page again, and the code with it.
              if (_sentTo == null) const LanguagePill(),
            ],
          ),
        ),
        const SizedBox(height: 16),
        AppTabStrip<bool>(
          tabs: [
            (value: false, label: tr('Sign in')),
            (value: true, label: tr('Create account')),
          ],
          selected: create,
          onSelected: (create) => context.go(create ? '/signup' : '/login'),
        ),
        const SizedBox(height: 18),
        AutofillGroup(
          key: ValueKey(create),
          child: Form(
            key: _form,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: create ? _createFields() : _signInFields(),
            ),
          ),
        ),
      ],
    );
  }

  List<Widget> _signInFields() => [
    AuthTitle(tr('Welcome back'), tr('Sign in to continue your learning.')),
    EmailField(controller: _email, textInputAction: TextInputAction.next),
    const SizedBox(height: 16),
    PasswordField(
      label: tr('Password'),
      controller: _password,
      validator: (value) =>
          value == null || value.isEmpty ? tr('Enter your password') : null,
      onSubmitted: _signIn,
    ),
    Align(
      alignment: Alignment.centerRight,
      child: TextButton(
        style: _linkAtEdge,
        onPressed: () => context.push('/forgot-password'),
        child: Text(tr('Forgot password?')),
      ),
    ),
    const SizedBox(height: 10),
    if (_error != null) FormError(_error!),
    MainButton(label: tr('Sign in'), busy: _busy, onPressed: _signIn),
  ];

  List<Widget> _createFields() => [
    AuthTitle(
      tr('Create your account'),
      tr('Create a free account to get started.'),
    ),
    if (_sentTo == null)
      EmailField(controller: _email, onSubmitted: _askForCode)
    else ...[
      Row(
        children: [
          Expanded(
            child: Text(
              tr('Code sent to {0}', args: [_sentTo]),
              style: AppText.body,
            ),
          ),
          TextButton(
            style: _linkAtEdge,
            onPressed: _busy
                ? null
                : () => setState(() {
                    _sentTo = null;
                    _error = null;
                    _code.clear();
                  }),
            child: Text(tr('Change')),
          ),
        ],
      ),
      const SizedBox(height: 8),
      CodeField(controller: _code),
      const SizedBox(height: 16),
      PasswordField(
        label: tr('Create a password'),
        controller: _newPassword,
        isNew: true,
        validator: (value) => isValidPassword(value ?? '')
            ? null
            : tr('Password does not meet all requirements.'),
        onSubmitted: _createAccount,
      ),
    ],
    const SizedBox(height: 22),
    if (_error != null) FormError(_error!),
    MainButton(
      label: _sentTo == null
          ? tr('Send verification code')
          : tr('Create account'),
      busy: _busy,
      onPressed: _sentTo == null ? _askForCode : _createAccount,
    ),
  ];
}
