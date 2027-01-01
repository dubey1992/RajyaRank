import 'package:flutter/widgets.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'i18n.dart';

const _languageKey = 'rr_language';

/// The page a language change was made on. The app starts again after one, and
/// the router opens here instead of on Home.
String? pageToReopen;

/// Applies the student's saved language, or Hindi when the phone itself is
/// set to Hindi. Never blocks startup for long: a slow or failing read just
/// means the phone's language is used.
Future<void> loadLanguage() async {
  final phone = WidgetsBinding.instance.platformDispatcher.locale.languageCode;
  currentLanguage = phone == 'hi' ? AppLanguage.hi : AppLanguage.en;
  try {
    final prefs = await SharedPreferences.getInstance().timeout(
      const Duration(seconds: 2),
    );
    final saved = prefs.getString(_languageKey);
    if (saved != null) {
      currentLanguage = saved == 'hi' ? AppLanguage.hi : AppLanguage.en;
    }
  } catch (_) {
    // Keep the phone's language.
  }
}

/// Restarts the widget tree below it when the language changes, so every
/// screen, constant widget and already-fetched title is rebuilt.
class LanguageScope extends StatefulWidget {
  const LanguageScope({super.key, required this.builder});

  final WidgetBuilder builder;

  static Future<void> change(BuildContext context, AppLanguage language) async {
    if (language == currentLanguage) return;
    final state = context.findAncestorStateOfType<_LanguageScopeState>();
    currentLanguage = language;
    state?._restart();
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString(_languageKey, language.name);
    } catch (_) {
      // The choice still applies until the app is closed.
    }
  }

  @override
  State<LanguageScope> createState() => _LanguageScopeState();
}

class _LanguageScopeState extends State<LanguageScope> {
  Key _key = UniqueKey();

  void _restart() => setState(() => _key = UniqueKey());

  @override
  Widget build(BuildContext context) => KeyedSubtree(
    key: _key,
    child: Builder(builder: widget.builder),
  );
}
