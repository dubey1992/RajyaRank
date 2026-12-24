import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:package_info_plus/package_info_plus.dart';

import '../i18n/i18n.dart';
import '../auth/auth_repository.dart';

/// Hand-ported from `MobileAppLatestReleaseView` (packages/contracts).
class AppRelease {
  AppRelease({
    required this.versionName,
    required this.releaseNotes,
    required this.downloadUrl,
  });

  factory AppRelease.fromJson(Map<String, dynamic> json) {
    return AppRelease(
      versionName: json['versionName'] as String,
      releaseNotes: localized(json, 'releaseNotes'),
      downloadUrl: json['downloadUrl'] as String,
    );
  }

  final String versionName;
  final String? releaseNotes;
  final String downloadUrl;
}

/// Compares numerically, part by part, so 1.10.0 counts as newer than 1.9.0.
bool isNewerVersion(String candidate, String installed) {
  List<int> parts(String version) => version
      .split('+')
      .first
      .split('.')
      .map((part) => int.tryParse(part) ?? 0)
      .toList();
  final a = parts(candidate);
  final b = parts(installed);
  for (var i = 0; i < a.length || i < b.length; i++) {
    final left = i < a.length ? a[i] : 0;
    final right = i < b.length ? b[i] : 0;
    if (left != right) return left > right;
  }
  return false;
}

class AppUpdateRepository {
  AppUpdateRepository(this._ref);
  final Ref _ref;

  Future<String> installedVersion() async =>
      (await PackageInfo.fromPlatform()).version;

  Future<AppRelease?> latestRelease() async {
    final api = _ref.read(apiClientProvider);
    final response = await api.dio.get('/app-releases/android/latest');
    final data = response.data['data'] as Map<String, dynamic>?;
    return data == null ? null : AppRelease.fromJson(data);
  }
}

final appUpdateRepositoryProvider = Provider(
  (ref) => AppUpdateRepository(ref),
);

/// The published release when it is newer than the installed app, else null.
final availableUpdateProvider = FutureProvider<AppRelease?>((ref) async {
  final repository = ref.watch(appUpdateRepositoryProvider);
  final release = await repository.latestRelease();
  if (release == null) return null;
  final installed = await repository.installedVersion();
  return isNewerVersion(release.versionName, installed) ? release : null;
});
