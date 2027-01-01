import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/i18n/i18n.dart';
import '../../../core/i18n/language_switch.dart';
import '../../../core/auth/auth_repository.dart';
import '../../../core/navigation/student_me.dart';
import '../../../core/navigation/student_menu.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/widgets/app_buttons.dart';
import '../../../core/widgets/app_card.dart';
import '../../../core/widgets/confirm_logout.dart';
import '../../onboarding/data/onboarding_repository.dart';
import '../../support/data/support_models.dart';
import '../../support/data/support_repository.dart';
import '../data/account_models.dart';
import '../data/account_repository.dart';
import 'change_password_screen.dart';
import 'edit_profile_screen.dart';
import 'study_goals_screen.dart';

class AccountScreen extends ConsumerWidget {
  const AccountScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final profile = ref.watch(profileProvider);
    final menu = ref.watch(studentMenuProvider);

    return Scaffold(
      appBar: AppBar(title: Text(tr('Account'))),
      body: profile.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (error, _) => Center(
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: Text(apiErrorMessage(error), textAlign: TextAlign.center),
          ),
        ),
        data: (data) => ListView(
          padding: const EdgeInsets.all(16),
          children: [
            AppCard(
              variant: AppCardVariant.hero,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      CircleAvatar(
                        radius: 26,
                        backgroundColor: Colors.white24,
                        child: Text(
                          _initialOf(
                            data.fullName?.isNotEmpty ?? false
                                ? data.fullName
                                : data.displayName,
                          ),
                          style: const TextStyle(
                            color: Colors.white,
                            fontWeight: FontWeight.w800,
                            fontSize: 20,
                          ),
                        ),
                      ),
                      const SizedBox(width: 14),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              (data.fullName?.isNotEmpty ?? false)
                                  ? data.fullName!
                                  : (data.displayName ?? tr('Student')),
                              style: const TextStyle(
                                color: Colors.white,
                                fontWeight: FontWeight.w800,
                                fontSize: 18,
                              ),
                            ),
                            if (data.email != null) ...[
                              const SizedBox(height: 2),
                              Text(
                                data.email!,
                                style: const TextStyle(color: Colors.white70),
                              ),
                            ],
                            if (data.phone != null) ...[
                              const SizedBox(height: 2),
                              Text(
                                data.phone!,
                                style: const TextStyle(color: Colors.white70),
                              ),
                            ],
                          ],
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 14),
                  OutlineBrandButton(
                    label: tr('Edit profile'),
                    onPressed: () async {
                      final saved = await Navigator.of(context).push<bool>(
                        MaterialPageRoute(
                          builder: (_) => EditProfileScreen(profile: data),
                        ),
                      );
                      if (saved != true) return;
                      ref.invalidate(profileProvider);
                      await ref.read(studentMeProvider.notifier).refresh();
                    },
                  ),
                ],
              ),
            ),
            const SizedBox(height: 12),
            _InstitutionCard(profile: data),
            const SizedBox(height: 12),
            AppCard(
              padding: EdgeInsets.zero,
              child: ListTile(
                title: Text(tr('Study goals')),
                subtitle: Text(tr('Target exam, qualification, daily time')),
                trailing: const Icon(Icons.chevron_right),
                onTap: () async {
                  final goals = await ref.read(studyGoalsProvider.future);
                  if (!context.mounted) return;
                  final saved = await Navigator.of(context).push<bool>(
                    MaterialPageRoute(
                      builder: (_) => StudyGoalsScreen(goals: goals),
                    ),
                  );
                  if (saved != true) return;
                  ref.invalidate(studyGoalsProvider);
                  // The class decides the age group, and so the menu.
                  await ref.read(studentMeProvider.notifier).refresh();
                },
              ),
            ),
            const SizedBox(height: 12),
            AppCard(
              padding: EdgeInsets.zero,
              child: Column(
                children: [
                  ListTile(
                    leading: const Icon(Icons.translate),
                    title: Text(tr('Language')),
                    subtitle: Text(isHindi ? 'हिंदी' : 'English'),
                    trailing: const LanguageSwitchButton(),
                    onTap: () => switchLanguage(context, ref),
                  ),
                  const Divider(height: 1),
                  ListTile(
                    leading: const Icon(Icons.receipt_long_outlined),
                    title: Text(tr('Order history')),
                    trailing: const Icon(Icons.chevron_right),
                    onTap: () => context.push('/account/orders'),
                  ),
                  const Divider(height: 1),
                  ListTile(
                    leading: const Icon(Icons.credit_card_outlined),
                    title: Text(tr('Saved cards')),
                    trailing: const Icon(Icons.chevron_right),
                    onTap: () => context.push('/account/cards'),
                  ),
                  const Divider(height: 1),
                  ListTile(
                    leading: const Icon(Icons.workspace_premium_outlined),
                    title: Text(tr('Plans & courses')),
                    trailing: const Icon(Icons.chevron_right),
                    onTap: () => context.push('/pricing'),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 12),
            AppCard(
              padding: EdgeInsets.zero,
              child: Column(
                children: [
                  if (menu.shows('pyq')) ...[
                  ListTile(
                    leading: const Icon(Icons.history_edu_outlined),
                    title: Text(tr('Previous Year Questions')),
                    trailing: const Icon(Icons.chevron_right),
                    onTap: () => context.push('/pyq'),
                  ),
                  const Divider(height: 1),
                  ],
                  if (menu.shows('doubts')) ...[
                  ListTile(
                    leading: const Icon(Icons.help_outline),
                    title: Text(tr('Doubts')),
                    trailing: const Icon(Icons.chevron_right),
                    onTap: () => context.push('/doubts'),
                  ),
                  const Divider(height: 1),
                  ],
                  if (menu.shows('current-affairs')) ...[
                  ListTile(
                    leading: const Icon(Icons.newspaper_outlined),
                    title: Text(tr('Current Affairs')),
                    trailing: const Icon(Icons.chevron_right),
                    onTap: () => context.push('/current-affairs'),
                  ),
                  const Divider(height: 1),
                  ],
                  ListTile(
                    leading: const Icon(Icons.favorite_border),
                    title: Text(tr('Wishlist')),
                    trailing: const Icon(Icons.chevron_right),
                    onTap: () => context.push('/wishlist'),
                  ),
                  const Divider(height: 1),
                  ListTile(
                    leading: const Icon(Icons.support_agent_outlined),
                    title: Text(tr('Support')),
                    trailing: const Icon(Icons.chevron_right),
                    onTap: () => context.push('/support'),
                  ),
                ],
              ),
            ),
            if (data.hasPassword) ...[
              const SizedBox(height: 12),
              AppCard(
                padding: EdgeInsets.zero,
                child: ListTile(
                  leading: const Icon(Icons.lock_outline),
                  title: Text(tr('Change password')),
                  trailing: const Icon(Icons.chevron_right),
                  onTap: () => Navigator.of(context).push(
                    MaterialPageRoute(
                      builder: (_) => const ChangePasswordScreen(),
                    ),
                  ),
                ),
              ),
            ],
            const SizedBox(height: 20),
            OutlinedButton(
              onPressed: () => confirmLogout(context, ref),
              style: OutlinedButton.styleFrom(
                foregroundColor: AppColors.danger,
              ),
              child: Text(tr('Sign out')),
            ),
            TextButton(
              onPressed: () => showLicensePage(
                context: context,
                applicationName: 'RajyaRank',
              ),
              child: Text(tr('Open-source licences')),
            ),
            const SizedBox(height: 24),
            const Divider(),
            const SizedBox(height: 12),
            Text(
              tr('Danger zone'),
              style: TextStyle(
                fontWeight: FontWeight.w700,
                color: AppColors.danger,
              ),
            ),
            const SizedBox(height: 6),
            Text(
              tr('Deleting your account removes your name, email, and phone number permanently and signs you out everywhere. Order and payment records are kept for legal/accounting reasons.'),
              style: TextStyle(color: AppColors.muted, fontSize: 12.5),
            ),
            const SizedBox(height: 10),
            OutlinedButton(
              onPressed: () => _requestAccountDeletion(context, ref),
              style: OutlinedButton.styleFrom(
                foregroundColor: AppColors.danger,
              ),
              child: Text(tr('Delete my account')),
            ),
          ],
        ),
      ),
    );
  }
}

String _initialOf(String? name) {
  final trimmed = name?.trim() ?? '';
  return trimmed.isNotEmpty ? trimmed[0].toUpperCase() : 'S';
}

/// Doesn't delete anything itself — files an ACCOUNT_DELETION support ticket
/// (same infra every other ticket category uses) so staff can verify and
/// action it via `StudentsService.deleteAccount`. Matches the "delete from
/// your profile page, or via our Contact page" process the public privacy
/// policy already promises.
Future<void> _requestAccountDeletion(
  BuildContext context,
  WidgetRef ref,
) async {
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
  if (confirmed != true) return;

  try {
    await ref
        .read(supportRepositoryProvider)
        .createTicket(
          category: TicketCategory.accountDeletion,
          subject: 'Account deletion request',
          bodyText:
              'I would like to permanently delete my RajyaRank account and '
              'all associated personal data.',
        );
    if (context.mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            tr("Request received — we'll process it within a few business days."),
          ),
        ),
      );
    }
  } catch (error) {
    if (context.mounted) {
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(apiErrorMessage(error))));
    }
  }
}

class _InstitutionCard extends ConsumerStatefulWidget {
  const _InstitutionCard({required this.profile});
  final ProfileData profile;

  @override
  ConsumerState<_InstitutionCard> createState() => _InstitutionCardState();
}

class _InstitutionCardState extends ConsumerState<_InstitutionCard> {
  final _codeController = TextEditingController();
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _codeController.dispose();
    super.dispose();
  }

  Future<void> _join() async {
    final code = _codeController.text.trim();
    if (code.isEmpty) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ref.read(onboardingRepositoryProvider).joinInstitution(code);
      ref.invalidate(profileProvider);
      await ref.read(studentMeProvider.notifier).refresh();
    } catch (error) {
      setState(() => _error = apiErrorMessage(error));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _leave() async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(tr('Leave institution')),
        content: Text(
          tr("Leave {0}? You'll lose access to any institute-only courses.", args: [widget.profile.institution?.name ?? tr('this institution')]),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(context).pop(false),
            child: Text(tr('Cancel')),
          ),
          TextButton(
            onPressed: () => Navigator.of(context).pop(true),
            child: Text(tr('Leave')),
          ),
        ],
      ),
    );
    if (confirmed != true) return;
    setState(() => _busy = true);
    try {
      await ref.read(accountRepositoryProvider).leaveInstitution();
      ref.invalidate(profileProvider);
      await ref.read(studentMeProvider.notifier).refresh();
    } catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(apiErrorMessage(error))));
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final institution = widget.profile.institution;
    return AppCard(
      child: institution != null
          ? Row(
              children: [
                const Icon(Icons.apartment, color: AppColors.navy800),
                const SizedBox(width: 10),
                Expanded(child: Text(institution.name)),
                _busy
                    ? const SizedBox(
                        width: 18,
                        height: 18,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    : TextButton(onPressed: _leave, child: Text(tr('Leave'))),
              ],
            )
          : Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  tr('Joining through an institute?'),
                  style: TextStyle(fontWeight: FontWeight.w600),
                ),
                const SizedBox(height: 8),
                Row(
                  children: [
                    Expanded(
                      child: TextField(
                        controller: _codeController,
                        textCapitalization: TextCapitalization.characters,
                        decoration: InputDecoration(
                          labelText: tr('Access code'),
                        ),
                      ),
                    ),
                    const SizedBox(width: 10),
                    OutlinedButton(
                      onPressed: _busy ? null : _join,
                      child: _busy
                          ? const SizedBox(
                              width: 16,
                              height: 16,
                              child: CircularProgressIndicator(strokeWidth: 2),
                            )
                          : Text(tr('Join')),
                    ),
                  ],
                ),
                if (_error != null) ...[
                  const SizedBox(height: 8),
                  Text(
                    _error!,
                    style: const TextStyle(color: AppColors.danger),
                  ),
                ],
              ],
            ),
    );
  }
}
