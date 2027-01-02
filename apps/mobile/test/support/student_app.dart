import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rajyarank_student/core/router/app_router.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'api_stand_in.dart';
import 'layout_check.dart';

/// The app with its real links, opened at [at].
class StudentApp extends ConsumerStatefulWidget {
  const StudentApp({super.key, this.at = '/dashboard'});

  final String at;

  @override
  ConsumerState<StudentApp> createState() => _StudentAppState();
}

class _StudentAppState extends ConsumerState<StudentApp> {
  @override
  void initState() {
    super.initState();
    if (widget.at != '/dashboard') ref.read(appRouterProvider).go(widget.at);
  }

  @override
  Widget build(BuildContext context) =>
      Router.withConfig(config: ref.watch(appRouterProvider));
}

/// Call in `setUp`: the phone remembers a signed-in student.
void rememberStudent() {
  FlutterSecureStorage.setMockInitialValues({
    'rr_access_token': 'access',
    'rr_refresh_token': 'refresh',
  });
  SharedPreferences.setMockInitialValues({});
}

/// Call in `setUp`: nobody is signed in.
void forgetStudent() {
  FlutterSecureStorage.setMockInitialValues({});
  SharedPreferences.setMockInitialValues({});
}

/// `/auth/me` for a student of an institute, or of none.
Map<String, Object?> studentMe({
  bool institute = false,
  List<String>? visible,
  List<String> paused = const [],
  List<String>? known,
  Map<String, Object?>? approval,
}) => {
  'displayName': 'Ankit',
  'orgId': institute ? 'org-1' : null,
  'orgName': institute ? 'Bright Academy' : null,
  'studentMenu': {'tests': institute, 'myBatch': institute},
  'studentMenuVisibleKeys': visible,
  'pausedFeatures': paused,
  'knownFeatures': known,
  'approval': approval,
};

/// Every answer the tabs need, with [me] for `/auth/me`.
ApiStandIn studentApi(Object? me) => ApiStandIn({
  '/auth/me': me,
  '/auth/me/profile': {
    'displayName': 'Ankit',
    'fullName': 'Ankit Kumar',
    'email': 'ankit@example.com',
  },
  '/student/dashboard': {
    'greetingName': 'Ankit',
    'targetExam': {'nameEn': 'SBI PO', 'nameHi': 'SBI PO'},
    'examCountdownDays': 38,
    'studyStreakDays': 3,
    'streakWeek': [false, false, true, false, true, true, true],
    'studyTimeMinutes': 95,
    'avgTestScorePercent': 64,
    'testsAttempted': 5,
    'onboarded': true,
  },
  '/student/readiness': <String, dynamic>{},
  '/student/mistake-dna': <String, dynamic>{},
  '/student/revision': <String, dynamic>{},
  '/student/study-plan/access-status': <String, dynamic>{},
  '/agent/tutor-status': <String, dynamic>{},
  '/app-releases/android/latest': null,
});

Future<ProviderContainer> openStudentApp(
  WidgetTester tester,
  ApiStandIn api, {
  String at = '/dashboard',
}) async {
  tester.view.physicalSize = const Size(390, 1600);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  // A new app each time, never the last one with its old state.
  await tester.pumpWidget(const SizedBox());
  await tester.pumpWidget(
    appFrame(StudentApp(at: at), overrides: [api.asOverride]),
  );
  await settle(tester);
  return ProviderScope.containerOf(tester.element(find.byType(StudentApp)));
}

/// Not pumpAndSettle: a loading circle never settles.
Future<void> settle(WidgetTester tester) async {
  for (var i = 0; i < 8; i++) {
    await tester.pump(const Duration(milliseconds: 100));
  }
}
