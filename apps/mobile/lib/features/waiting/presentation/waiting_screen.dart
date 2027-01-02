import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../core/auth/auth_repository.dart';
import '../../../core/i18n/i18n.dart';
import '../../../core/i18n/language_switch.dart';
import '../../../core/navigation/student_me.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/widgets/app_buttons.dart';
import '../../../core/widgets/app_card.dart';
import '../../../core/widgets/app_field.dart';
import '../../../core/widgets/app_logo.dart';
import '../../../core/widgets/confirm_account_deletion.dart';
import '../../../core/widgets/confirm_logout.dart';
import '../../auth/presentation/auth_page.dart';
import '../data/waiting_repository.dart';

/// SUPPORT_PHONE in packages/contracts.
const _phone = '+919205313831';
const _phoneText = '+91 92053 13831';

/// Shown in place of the whole app while our team hasn't opened the account.
/// The router leaves it as soon as `/auth/me` says the account is open.
class WaitingScreen extends ConsumerStatefulWidget {
  const WaitingScreen({super.key});

  @override
  ConsumerState<WaitingScreen> createState() => _WaitingScreenState();
}

class _WaitingScreenState extends ConsumerState<WaitingScreen> {
  static const _checkEvery = Duration(seconds: 30);

  late final Timer _timer;
  bool _checking = false;
  String? _answer;

  @override
  void initState() {
    super.initState();
    _timer = Timer.periodic(_checkEvery, (_) {
      final phone = WidgetsBinding.instance.lifecycleState;
      if (phone == null || phone == AppLifecycleState.resumed) {
        unawaited(ref.read(studentMeProvider.notifier).refreshIfIdle());
      }
    });
  }

  @override
  void dispose() {
    _timer.cancel();
    super.dispose();
  }

  Future<void> _checkAgain() async {
    setState(() {
      _checking = true;
      _answer = null;
    });
    await ref.read(studentMeProvider.notifier).refresh();
    if (!mounted) return;
    setState(() {
      _checking = false;
      _answer = ref.read(studentMeProvider).failed
          ? _couldNotCheck
          : tr('Still waiting for approval.');
    });
  }

  String get _couldNotCheck => tr(
    'We couldn’t check. Look at your internet connection and try again.',
  );

  @override
  Widget build(BuildContext context) {
    final (:me, :failed) = ref.watch(studentMeProvider);
    final approval = me?.approval;
    return AuthPage(
      appBar: AppBar(
        automaticallyImplyLeading: false,
        title: const AppLogo(),
        actions: const [LanguagePill(), SizedBox(width: 12)],
      ),
      children: [
        if (me != null && approval != null) ...[
          _Message(name: me.name, rejected: approval.rejected),
          if (!approval.rejected) ...[
            const SizedBox(height: 16),
            _NumberBox(saved: approval.contactPhone),
            const SizedBox(height: 16),
            ..._check(_answer),
          ],
          const SizedBox(height: 8),
          const _Leave(),
        ] else if (me == null && (failed || _checking)) ...[
          const SizedBox(height: 24),
          ..._check(_checking ? null : _couldNotCheck),
          const SizedBox(height: 8),
          const _SignOut(),
        ] else
          const Padding(
            padding: EdgeInsets.only(top: 120),
            child: Center(child: CircularProgressIndicator()),
          ),
      ],
    );
  }

  List<Widget> _check(String? answer) => [
    OutlineBrandButton(
      label: tr('Check again'),
      icon: Icons.refresh,
      onPressed: _checking ? null : _checkAgain,
    ),
    if (answer != null)
      Padding(
        padding: const EdgeInsets.only(top: 10),
        child: Semantics(
          liveRegion: true,
          child: Text(
            answer,
            textAlign: TextAlign.center,
            style: AppText.second.copyWith(color: AppColors.body),
          ),
        ),
      ),
  ];
}

class _Message extends StatelessWidget {
  const _Message({required this.name, required this.rejected});

  final String? name;
  final bool rejected;

  Future<void> _open(BuildContext context, String link) async {
    final messenger = ScaffoldMessenger.of(context);
    var opened = false;
    try {
      opened = await launchUrl(
        Uri.parse(link),
        mode: LaunchMode.externalApplication,
      );
    } catch (_) {
      // No app on this phone for it.
    }
    if (opened) return;
    messenger.showSnackBar(
      SnackBar(
        content: Text(
          tr('This didn’t open. Our number is {0}.', args: [_phoneText]),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final name = this.name?.trim() ?? '';
    final message = [
      tr('Hello RajyaRank! I have made an account on RajyaRank.'),
      if (name.isNotEmpty) tr('My name is {0}.', args: [name]),
    ].join(' ');
    return AppCard(
      padding: const EdgeInsets.all(20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (name.isNotEmpty) ...[
            Text(
              tr('Hello, {0}', args: [name]),
              style: AppText.tab.copyWith(color: AppColors.body),
            ),
            const SizedBox(height: 4),
          ],
          Semantics(
            header: true,
            child: Text(
              rejected
                  ? tr('Your account hasn’t been opened')
                  : tr('Your account is waiting for approval'),
              style: AppText.bigTitle,
            ),
          ),
          if (!rejected) ...[
            const SizedBox(height: 8),
            Text(
              tr(
                'We’ll talk to you, open your account and show you what to do next.',
              ),
              style: AppText.body.copyWith(color: AppColors.body),
            ),
          ],
          const SizedBox(height: 20),
          MainButton(
            label: tr('Call {0}', args: [_phoneText]),
            icon: Icons.call_outlined,
            onPressed: () => _open(context, 'tel:$_phone'),
          ),
          const SizedBox(height: 12),
          ElevatedButton(
            onPressed: () => _open(
              context,
              'https://wa.me/${_phone.substring(1)}'
              '?text=${Uri.encodeComponent(message)}',
            ),
            style: ElevatedButton.styleFrom(
              backgroundColor: AppColors.whatsApp,
              foregroundColor: AppColors.ink,
              minimumSize: const Size(64, 50),
            ),
            child: Text(tr('Write on WhatsApp'), textAlign: TextAlign.center),
          ),
        ],
      ),
    );
  }
}

class _NumberBox extends ConsumerStatefulWidget {
  const _NumberBox({required this.saved});

  final String? saved;

  @override
  ConsumerState<_NumberBox> createState() => _NumberBoxState();
}

class _NumberBoxState extends ConsumerState<_NumberBox> {
  late final _number = TextEditingController(text: widget.saved);
  late String? _saved = widget.saved;
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _number.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    if (_busy) return;
    final number = numberToCall(_number.text);
    if (number == null) return setState(() => _error = _notANumber);
    setState(() {
      _busy = true;
      _error = null;
    });
    String? error;
    try {
      await ref.read(waitingRepositoryProvider).saveNumber(number);
    } catch (problem) {
      // The API knows more about numbers than the app does.
      error = apiErrorCode(problem) == 'VALIDATION_FAILED'
          ? _notANumber
          : tr('The number wasn’t saved. Try again in a minute.');
    }
    if (!mounted) return;
    setState(() {
      _busy = false;
      _error = error;
      if (error == null) _saved = number;
    });
  }

  String get _notANumber => tr(
    'Enter a 10-digit mobile number, or + and the country code for a number outside India.',
  );

  @override
  Widget build(BuildContext context) => AppCard(
    padding: const EdgeInsets.all(20),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        // Without `container` the field below would take in this text, and the
        // messages under it, as part of its own name.
        Semantics(
          container: true,
          header: true,
          child: Text(
            tr('Leave your mobile number and we’ll call you'),
            style: AppText.cardTitle,
          ),
        ),
        const SizedBox(height: 14),
        AppField(
          label: tr('Mobile number'),
          controller: _number,
          keyboardType: TextInputType.phone,
          autofillHints: const [AutofillHints.telephoneNumber],
          textInputAction: TextInputAction.done,
          enabled: !_busy,
          onSubmitted: _save,
        ),
        const SizedBox(height: 14),
        if (_error case final error?)
          Semantics(container: true, child: FormError(error)),
        ValueListenableBuilder(
          valueListenable: _number,
          builder: (_, value, _) =>
              _saved != null && numberToCall(value.text) == _saved
              ? const _NumberSaved()
              : SecondaryButton(
                  label: tr('Save number'),
                  onPressed: _busy ? null : _save,
                ),
        ),
      ],
    ),
  );
}

class _NumberSaved extends StatelessWidget {
  const _NumberSaved();

  @override
  Widget build(BuildContext context) => Semantics(
    container: true,
    liveRegion: true,
    child: Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: AppColors.mint,
        borderRadius: BorderRadius.circular(14),
      ),
      child: Row(
        children: [
          const Icon(Icons.check, size: 20, color: AppColors.green),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              tr('Number saved. We’ll call you on it.'),
              style: AppText.tab.copyWith(color: AppColors.green),
            ),
          ),
        ],
      ),
    ),
  );
}

class _SignOut extends ConsumerWidget {
  const _SignOut();

  @override
  Widget build(BuildContext context, WidgetRef ref) => TextButton(
    style: TextButton.styleFrom(
      foregroundColor: AppColors.ink,
      minimumSize: const Size(48, 48),
    ),
    onPressed: () => confirmLogout(context, ref),
    child: Text(tr('Sign out')),
  );
}

/// The two ways out of the account.
class _Leave extends ConsumerStatefulWidget {
  const _Leave();

  @override
  ConsumerState<_Leave> createState() => _LeaveState();
}

class _LeaveState extends ConsumerState<_Leave> {
  bool _asked = false;

  Future<void> _delete() async {
    if (!await confirmAccountDeletion(context) || !mounted) return;
    final messenger = ScaffoldMessenger.of(context);
    String answer;
    try {
      await ref.read(waitingRepositoryProvider).askForDeletion();
      answer = tr(
        "Request received — we'll process it within a few business days.",
      );
      if (mounted) setState(() => _asked = true);
    } catch (error) {
      answer = apiErrorMessage(error);
    }
    messenger.showSnackBar(SnackBar(content: Text(answer)));
  }

  @override
  Widget build(BuildContext context) => Wrap(
    alignment: WrapAlignment.center,
    spacing: 8,
    children: [
      const _SignOut(),
      if (!_asked)
        TextButton(
          style: TextButton.styleFrom(
            foregroundColor: AppColors.body,
            minimumSize: const Size(48, 48),
          ),
          onPressed: _delete,
          child: Text(tr('Delete my account')),
        ),
    ],
  );
}
