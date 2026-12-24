import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rajyarank_student/core/updates/app_update.dart';
import 'package:rajyarank_student/core/updates/app_update_banner.dart';

class _FakeUpdateRepository implements AppUpdateRepository {
  _FakeUpdateRepository({required this.installed, this.latest});

  final String installed;
  final String? latest;

  @override
  Future<String> installedVersion() async => installed;

  @override
  Future<AppRelease?> latestRelease() async {
    final version = latest;
    if (version == null) return null;
    return AppRelease(
      versionName: version,
      releaseNotesEn: 'Live classes and the AI tutor',
      downloadUrl: 'https://example.com/app.apk',
    );
  }
}

Future<void> _pumpBanner(
  WidgetTester tester, {
  required String installed,
  String? latest,
}) async {
  await tester.pumpWidget(
    ProviderScope(
      overrides: [
        appUpdateRepositoryProvider.overrideWithValue(
          _FakeUpdateRepository(installed: installed, latest: latest),
        ),
      ],
      child: const MaterialApp(home: Scaffold(body: AppUpdateBanner())),
    ),
  );
  await tester.pumpAndSettle();
}

void main() {
  test('compares version parts as numbers', () {
    expect(isNewerVersion('1.10.0', '1.9.9'), isTrue);
    expect(isNewerVersion('2.0', '1.9.9'), isTrue);
    expect(isNewerVersion('1.3.0', '1.3.0'), isFalse);
    expect(isNewerVersion('1.3.0+7', '1.3.0+6'), isFalse);
    expect(isNewerVersion('1.1.1', '1.3.0'), isFalse);
  });

  testWidgets('shows the banner when a newer version is published', (
    tester,
  ) async {
    await _pumpBanner(tester, installed: '1.3.0', latest: '1.4.0');
    expect(find.text('Update available: 1.4.0'), findsOneWidget);
    expect(find.text('Update'), findsOneWidget);
  });

  testWidgets('stays hidden when the app is current or ahead', (tester) async {
    await _pumpBanner(tester, installed: '1.3.0', latest: '1.1.1');
    expect(find.textContaining('Update'), findsNothing);
  });

  testWidgets('stays hidden when nothing is published', (tester) async {
    await _pumpBanner(tester, installed: '1.3.0');
    expect(find.textContaining('Update'), findsNothing);
  });
}
