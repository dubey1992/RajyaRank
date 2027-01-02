import 'dart:async';

import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../auth/auth_repository.dart';

/// How the one student plan stands, `PlanAccessView` in packages/contracts.
typedef PlanAccess = ({
  /// FREE, FREE_ENDED, ACTIVE, GRACE or ENDED.
  String state,
  bool paused,
  DateTime? endsAt,
  bool renews,
  DateTime? freeUntil,
});

/// A new sign-up our team hasn't opened yet, `MyApproval` in packages/contracts.
typedef Approval = ({
  bool rejected,

  /// The number the student left for a call.
  String? contactPhone,
});

/// The signed-in student, as `GET /auth/me` describes them.
class StudentMe {
  StudentMe.fromJson(Map<String, dynamic> json)
    : name = json['displayName'] as String?,
      instituteName = json['orgName'] as String?,
      // studentMenu() in packages/contracts is this same rule, for an API too
      // old to send its answer.
      tests = _flag(json['studentMenu'], 'tests') ?? json['orgId'] != null,
      myBatch = _flag(json['studentMenu'], 'myBatch') ?? json['orgId'] != null,
      visibleKeys = _strings(json['studentMenuVisibleKeys']),
      planAccess = _plan(json['planAccess']),
      approval = _approval(json['approval']),
      parentConsentNeeded = json['parentConsentNeeded'] == true,
      ageUnknown = json['ageUnknown'] == true,
      _paused = _strings(json['pausedFeatures']) ?? const {},
      _known = _strings(json['knownFeatures']);

  final String? name;
  final String? instituteName;
  final bool tests;
  final bool myBatch;

  /// The menu items of the student's age group. Null shows every item.
  final Set<String>? visibleKeys;
  final PlanAccess? planAccess;

  /// Null for everyone whose account is open, and from an older API.
  final Approval? approval;
  final bool parentConsentNeeded;
  final bool ageUnknown;
  final Set<String> _paused;
  final Set<String>? _known;

  /// offFeatures() in packages/contracts: switched off for this student, or
  /// not built yet on the server the app talks to.
  bool isOff(String feature) =>
      _paused.contains(feature) || !(_known?.contains(feature) ?? true);

  static bool? _flag(Object? menu, String key) {
    final value = menu is Map ? menu[key] : null;
    return value is bool ? value : null;
  }

  static Set<String>? _strings(Object? list) =>
      list is List ? list.whereType<String>().toSet() : null;

  static Approval? _approval(Object? approval) => approval is Map
      ? (
          rejected: approval['status'] == 'REJECTED',
          contactPhone: approval['contactPhone'] as String?,
        )
      : null;

  static PlanAccess? _plan(Object? plan) {
    if (plan is! Map) return null;
    DateTime? date(String key) => DateTime.tryParse('${plan[key]}');
    return (
      state: '${plan['state']}',
      paused: plan['paused'] == true,
      endsAt: date('endsAt'),
      renews: plan['renews'] == true,
      freeUntil: date('freeUntil'),
    );
  }
}

/// [me] is the last answer, null before the first one. [failed] is about the
/// last request.
typedef StudentMeState = ({StudentMe? me, bool failed});

/// Asks `/auth/me` once for each signed-in student, for the whole app. Call
/// [StudentMeController.refresh] after anything that changes the answer, such
/// as joining an institute.
final studentMeProvider = NotifierProvider<StudentMeController, StudentMeState>(
  StudentMeController.new,
);

class StudentMeController extends Notifier<StudentMeState> {
  static const _staleAfter = Duration(minutes: 5);

  /// Replaced in tests.
  @visibleForTesting
  DateTime Function() clock = DateTime.now;

  /// Goes up with every request and every sign in or out. An answer that
  /// arrives after that is for an older question, maybe another student's.
  int _asked = 0;

  /// The newest request that is over. Behind [_asked] while one is on its way.
  int _answered = 0;
  DateTime? _lastAsked;

  @override
  StudentMeState build() {
    final asked = ++_asked;
    ref.onDispose(() => _asked++);
    if (ref.watch(authControllerProvider).status == AuthStatus.signedIn) {
      final listener = AppLifecycleListener(
        onResume: () {
          final last = _lastAsked;
          if (state.me?.approval != null ||
              last == null ||
              clock().difference(last) >= _staleAfter) {
            unawaited(refresh());
          }
        },
      );
      ref.onDispose(listener.dispose);
      // Any page can be the first to hear that the account isn't open.
      final api = ref.watch(apiClientProvider);
      api.onAccountNotOpen = () {
        if (state.me?.approval == null) unawaited(refreshIfIdle());
      };
      ref.onDispose(() => api.onAccountNotOpen = null);
      scheduleMicrotask(() {
        if (_asked == asked) unawaited(refresh());
      });
    }
    return (me: null, failed: false);
  }

  /// For a check nobody pressed a button for: it never replaces a request that
  /// is still on its way.
  Future<void> refreshIfIdle() async {
    if (_asked == _answered) await refresh();
  }

  Future<void> refresh() async {
    final asked = ++_asked;
    _lastAsked = clock();
    StudentMe? me;
    try {
      final response = await ref.read(apiClientProvider).dio.get('/auth/me');
      me = StudentMe.fromJson(response.data['data'] as Map<String, dynamic>);
    } catch (_) {
      // The last answer stays.
    }
    if (_asked != asked) return;
    _answered = asked;
    state = (me: me ?? state.me, failed: me == null);
  }
}
