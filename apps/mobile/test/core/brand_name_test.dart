import 'package:flutter_test/flutter_test.dart';
import 'package:rajyarank_student/core/speech/speech_input.dart';

void main() {
  test('spoken "rajya rank" becomes RajyaRank, and nothing else changes', () {
    expect(fixBrandName('hey Rajya Rank help'), 'hey RajyaRank help');
    expect(fixBrandName('raj rank'), 'RajyaRank');
    expect(fixBrandName('rajyaranked'), 'RajyaRank');
    expect(fixBrandName('what is my rank'), 'what is my rank');
  });
}
