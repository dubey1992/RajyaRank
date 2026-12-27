# RajyaRank student app (Flutter)

## Release a new version

Only on the machine that has RajyaRank's release key. From `apps/mobile`, in Git Bash:

1. Raise `version` in `pubspec.yaml`. Both parts go up, for example `1.3.0+6` to `1.3.1+7`.
2. Build one APK for 32-bit and 64-bit phones. Don't add `--target-platform`: v1.1.1 held the app for 64-bit phones only, and it crashes on 32-bit ones.

   ```
   flutter build apk --release
   ```

3. Check it. Publish only if this ends with "All checks passed."

   ```
   scripts/check-apk.sh build/app/outputs/flutter-apk/app-release.apk
   ```

4. Install it on a real phone over the version that is live, sign in, and open a lesson.
5. Upload and publish it in the admin portal, under Mobile Releases.

The release key and `key.properties` stay outside this repo. Without them a release build stops.
