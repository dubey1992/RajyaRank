import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';

/// Adds the bundled fonts to Flutter's licence page.
void registerFontLicences() {
  LicenseRegistry.addLicense(() async* {
    for (final (font, file) in const [
      ('Bricolage Grotesque', 'BricolageGrotesque'),
      ('Inter', 'Inter'),
      ('Noto Sans Devanagari', 'NotoSansDevanagari'),
    ]) {
      yield LicenseEntryWithLineBreaks([
        font,
      ], await rootBundle.loadString('assets/fonts/licences/$file-OFL.txt'));
    }
  });
}
