import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:speech_to_text/speech_to_text.dart';

/// Why speaking gave no text.
enum SpeechProblem { unavailable, nothingHeard, failed }

final speechInputProvider = Provider<SpeechInput>((ref) {
  final input = SpeechInput();
  ref.onDispose(input.cancel);
  return input;
});

/// Speech-to-text splits the name into everyday words. The same rule as
/// `fixBrandName` in packages/contracts/src/speech-text.ts.
String fixBrandName(String heard) =>
    heard.replaceAll(RegExp(r'\b(?:rajya\s*rank(?:ed)?|raj\s+rank)\b', caseSensitive: false), 'RajyaRank');

/// Turns one spoken phrase into text with the phone's own speech recognition.
/// RajyaRank never receives the sound. The phone may send it to its maker.
class SpeechInput {
  final _speech = SpeechToText();

  /// Exactly one of [onText] and [onProblem] is called, then [onEnd]. After
  /// [cancel], none of them is.
  Future<void> listen({
    required bool hindi,
    required void Function(String text) onText,
    required void Function(SpeechProblem problem) onProblem,
    required void Function() onEnd,
  }) async {
    var finished = false;
    void finish(void Function() report) {
      if (finished) return;
      finished = true;
      _forget = null;
      report();
      onEnd();
    }

    _forget = () => finished = true;
    try {
      // Asks for the microphone the first time.
      final ready = await _speech.initialize();
      if (finished) return;
      if (!ready) return finish(() => onProblem(SpeechProblem.unavailable));
      // Set on every call: initialize() keeps the listeners it was first given.
      _speech.errorListener = (error) => finish(
        () => onProblem(switch (error.errorMsg) {
          'error_no_match' || 'error_speech_timeout' => SpeechProblem.nothingHeard,
          'error_permission' => SpeechProblem.unavailable,
          _ => SpeechProblem.failed,
        }),
      );
      _speech.statusListener = (status) {
        if (status == SpeechToText.doneStatus) finish(() => onProblem(SpeechProblem.nothingHeard));
      };
      await _speech.listen(
        onResult: (result) {
          final text = result.recognizedWords.trim();
          if (result.finalResult && text.isNotEmpty) finish(() => onText(fixBrandName(text)));
        },
        listenOptions: SpeechListenOptions(
          partialResults: false,
          cancelOnError: true,
          localeId: hindi ? 'hi_IN' : 'en_IN',
          listenFor: const Duration(seconds: 20),
          pauseFor: const Duration(seconds: 4),
        ),
      );
    } catch (_) {
      finish(() => onProblem(SpeechProblem.failed));
    }
  }

  void Function()? _forget;

  /// Ends the phrase and uses what was heard so far.
  Future<void> stop() => _speech.stop();

  void cancel() {
    _forget?.call();
    _forget = null;
    _speech.cancel();
  }
}
