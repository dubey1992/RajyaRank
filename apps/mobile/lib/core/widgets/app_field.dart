import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../i18n/i18n.dart';
import '../theme/app_theme.dart';
import 'password_checklist.dart';

/// A text field with its name above it.
class AppField extends StatelessWidget {
  const AppField({
    super.key,
    required this.label,
    required this.controller,
    this.hint,
    this.keyboardType,
    this.autofillHints,
    this.inputFormatters,
    this.obscure = false,
    this.enabled = true,
    this.autofocus = false,
    this.suffix,
    this.style,
    this.textInputAction,
    this.textCapitalization = TextCapitalization.none,
    this.validator,
    this.onSubmitted,
  });

  final String label;
  final TextEditingController controller;
  final String? hint;
  final TextInputType? keyboardType;
  final List<String>? autofillHints;
  final List<TextInputFormatter>? inputFormatters;
  final bool obscure;
  final bool enabled;
  final bool autofocus;
  final Widget? suffix;
  final TextStyle? style;
  final TextInputAction? textInputAction;
  final TextCapitalization textCapitalization;
  final FormFieldValidator<String>? validator;
  final VoidCallback? onSubmitted;

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      ExcludeSemantics(child: Text(label, style: AppText.tab)),
      const SizedBox(height: 6),
      Semantics(
        label: label,
        child: TextFormField(
          controller: controller,
          keyboardType: keyboardType,
          autofillHints: autofillHints,
          inputFormatters: inputFormatters,
          obscureText: obscure,
          enabled: enabled,
          autofocus: autofocus,
          style: style ?? AppText.body,
          textInputAction: textInputAction,
          textCapitalization: textCapitalization,
          decoration: InputDecoration(
            hintText: hint,
            suffixIcon: suffix,
            errorStyle: AppText.second.copyWith(color: AppColors.error),
            errorMaxLines: 3,
          ),
          validator: validator,
          onFieldSubmitted: onSubmitted == null ? null : (_) => onSubmitted!(),
        ),
      ),
    ],
  );
}

/// Same check as the website's sign-in pages.
String? emailProblem(String? value) =>
    RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$').hasMatch(value?.trim() ?? '')
    ? null
    : tr('Please enter a valid email address.');

class EmailField extends StatelessWidget {
  const EmailField({
    super.key,
    required this.controller,
    this.textInputAction,
    this.onSubmitted,
  });

  final TextEditingController controller;
  final TextInputAction? textInputAction;
  final VoidCallback? onSubmitted;

  @override
  Widget build(BuildContext context) => AppField(
    label: tr('Email'),
    controller: controller,
    hint: 'you@example.com',
    keyboardType: TextInputType.emailAddress,
    autofillHints: const [AutofillHints.username, AutofillHints.email],
    textInputAction: textInputAction,
    validator: emailProblem,
    onSubmitted: onSubmitted,
  );
}

/// A password with a button to show it. [isNew] adds the list of rules.
class PasswordField extends StatefulWidget {
  const PasswordField({
    super.key,
    required this.label,
    required this.controller,
    required this.validator,
    required this.onSubmitted,
    this.isNew = false,
  });

  final String label;
  final TextEditingController controller;
  final FormFieldValidator<String> validator;
  final VoidCallback onSubmitted;
  final bool isNew;

  @override
  State<PasswordField> createState() => _PasswordFieldState();
}

class _PasswordFieldState extends State<PasswordField> {
  bool _hidden = true;

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      AppField(
        label: widget.label,
        controller: widget.controller,
        obscure: _hidden,
        autofillHints: [
          widget.isNew ? AutofillHints.newPassword : AutofillHints.password,
        ],
        suffix: IconButton(
          tooltip: _hidden ? tr('Show password') : tr('Hide password'),
          icon: Icon(
            _hidden ? Icons.visibility_outlined : Icons.visibility_off_outlined,
          ),
          onPressed: () => setState(() => _hidden = !_hidden),
        ),
        validator: widget.validator,
        onSubmitted: widget.onSubmitted,
      ),
      if (widget.isNew) ...[
        const SizedBox(height: 10),
        ValueListenableBuilder(
          valueListenable: widget.controller,
          builder: (_, value, _) => PasswordChecklist(password: value.text),
        ),
      ],
    ],
  );
}

/// The 6 digits from the email. The keyboard offers them, and a pasted
/// "123 456" or a whole sentence leaves only the digits.
class CodeField extends StatelessWidget {
  const CodeField({super.key, required this.controller});

  final TextEditingController controller;

  @override
  Widget build(BuildContext context) => AppField(
    label: tr('Verification code'),
    controller: controller,
    keyboardType: TextInputType.number,
    autofillHints: const [AutofillHints.oneTimeCode],
    autofocus: true,
    inputFormatters: [
      FilteringTextInputFormatter.digitsOnly,
      LengthLimitingTextInputFormatter(6),
    ],
    style: AppText.bigNumber.copyWith(letterSpacing: 8),
    textInputAction: TextInputAction.next,
    validator: (value) => value?.length == 6
        ? null
        : tr('Enter the 6-digit code from your email.'),
  );
}

/// What the server said no to, above the button. Read aloud when it appears.
class FormError extends StatelessWidget {
  const FormError(this.message, {super.key});

  final String message;

  @override
  Widget build(BuildContext context) => Semantics(
    liveRegion: true,
    child: Container(
      margin: const EdgeInsets.only(bottom: 14),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: AppColors.cream,
        borderRadius: BorderRadius.circular(14),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Icon(Icons.error_outline, size: 20, color: AppColors.error),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              message,
              style: AppText.second.copyWith(color: AppColors.error),
            ),
          ),
        ],
      ),
    ),
  );
}
