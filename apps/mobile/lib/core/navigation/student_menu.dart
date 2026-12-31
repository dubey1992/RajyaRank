import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../auth/auth_repository.dart';

/// Which menu items only an institute's student sees, and the items the
/// student's age group sees. [visible] is null when every item shows.
typedef StudentMenu = ({bool tests, bool myBatch, Set<String>? visible});

/// Null while the answer is on its way: everything shows until then.
extension StudentMenuShows on StudentMenu? {
  /// [key] is a StudentMenuItemKey from packages/contracts.
  bool shows(String key) => this?.visible?.contains(key) ?? true;
}

/// The rule itself is studentMenu() in packages/contracts; the API sends its
/// answer with the profile. An older API doesn't, and a failed request can't:
/// everything is then shown, as before.
final studentMenuProvider = FutureProvider<StudentMenu>((ref) async {
  // Asked again when another student signs in.
  ref.watch(authControllerProvider);
  try {
    final response = await ref.watch(apiClientProvider).dio.get('/auth/me');
    final me = response.data['data'] as Map<String, dynamic>;
    final menu = me['studentMenu'];
    final keys = me['studentMenuVisibleKeys'];
    final visible = keys is List ? keys.whereType<String>().toSet() : null;
    if (menu is Map) return (tests: menu['tests'] != false, myBatch: menu['myBatch'] != false, visible: visible);
  } catch (_) {}
  return (tests: true, myBatch: true, visible: null);
});
