import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../auth/auth_repository.dart';

/// Which menu items only an institute's student sees.
typedef StudentMenu = ({bool tests, bool myBatch});

/// The rule itself is studentMenu() in packages/contracts; the API sends its
/// answer with the profile. An older API doesn't, and a failed request can't:
/// everything is then shown, as before.
final studentMenuProvider = FutureProvider<StudentMenu>((ref) async {
  // Asked again when another student signs in.
  ref.watch(authControllerProvider);
  try {
    final response = await ref.watch(apiClientProvider).dio.get('/auth/me');
    final menu = (response.data['data'] as Map<String, dynamic>)['studentMenu'];
    if (menu is Map) return (tests: menu['tests'] != false, myBatch: menu['myBatch'] != false);
  } catch (_) {}
  return (tests: true, myBatch: true);
});
