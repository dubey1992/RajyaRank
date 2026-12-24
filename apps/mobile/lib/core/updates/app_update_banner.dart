import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:url_launcher/url_launcher.dart';

import '../i18n/i18n.dart';
import '../auth/auth_repository.dart';
import '../theme/app_theme.dart';
import '../widgets/app_card.dart';
import 'app_update.dart';

/// Tells a student a newer APK is published. Renders nothing while loading,
/// on error, or when the app is current, so it never gets in the way.
class AppUpdateBanner extends ConsumerStatefulWidget {
  const AppUpdateBanner({super.key});

  @override
  ConsumerState<AppUpdateBanner> createState() => _AppUpdateBannerState();
}

class _AppUpdateBannerState extends ConsumerState<AppUpdateBanner> {
  bool _opening = false;

  Future<void> _download() async {
    setState(() => _opening = true);
    String? failure;
    try {
      // The signed download link expires after 10 minutes, so the one fetched
      // when the dashboard loaded may already be dead.
      final release = await ref
          .read(appUpdateRepositoryProvider)
          .latestRelease();
      final opened =
          release != null &&
          await launchUrl(
            Uri.parse(release.downloadUrl),
            mode: LaunchMode.externalApplication,
          );
      if (!opened) failure = tr('Could not open the download. Please try again.');
    } catch (error) {
      failure = apiErrorMessage(error);
    }
    if (!mounted) return;
    setState(() => _opening = false);
    if (failure != null) {
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(failure)));
    }
  }

  @override
  Widget build(BuildContext context) {
    final release = ref.watch(availableUpdateProvider).valueOrNull;
    if (release == null) return const SizedBox.shrink();
    final notes = release.releaseNotes;

    return Padding(
      padding: const EdgeInsets.only(bottom: 16),
      child: AppCard(
        child: Row(
          children: [
            const Icon(Icons.system_update, color: AppColors.orange600),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    tr('Update available: {0}', args: [release.versionName]),
                    style: const TextStyle(fontWeight: FontWeight.w800),
                  ),
                  if (notes != null && notes.isNotEmpty)
                    Text(
                      notes,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        color: AppColors.muted,
                        fontSize: 12,
                      ),
                    ),
                ],
              ),
            ),
            const SizedBox(width: 8),
            TextButton(
              onPressed: _opening ? null : _download,
              child: Text(_opening ? tr('Opening…') : tr('Update')),
            ),
          ],
        ),
      ),
    );
  }
}
