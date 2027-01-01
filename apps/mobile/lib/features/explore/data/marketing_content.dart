import 'package:flutter/material.dart';

import '../../../core/i18n/i18n.dart';

/// What the website's home page lists under "A complete preparation system".
/// No mock tests: RajyaRank publishes none (see CLAUDE.md).
List<({IconData icon, String title, String text})> appFeatures() => [
  (
    icon: Icons.calendar_today_outlined,
    title: tr('Daily study plan'),
    text: tr(
      'What to study each day: lessons, practice, current affairs and revision.',
    ),
  ),
  (
    icon: Icons.play_circle_outline,
    title: tr('Short concept videos'),
    text: tr('Chapter-wise videos that run on low data, with resume playback.'),
  ),
  (
    icon: Icons.description_outlined,
    title: tr('Protected notes'),
    text: tr(
      'Course-linked PDFs, bookmarks and revision-friendly short notes.',
    ),
  ),
  (
    icon: Icons.history,
    title: tr('Revision centre'),
    text: tr('Wrong questions, bookmarks and pending lessons in one place.'),
  ),
  (
    icon: Icons.notifications_outlined,
    title: tr('Exam alerts'),
    text: tr(
      'Official notices, admit cards, answer keys and important-date reminders.',
    ),
  ),
  (
    icon: Icons.chat_bubble_outline,
    title: tr('Doubt support'),
    text: tr('Ask by text or image; a teacher or RajyaRank expert answers.'),
  ),
];

/// EXAM_CHIPS on the website's home page. One is shown when any of its exams
/// is in the catalogue.
const _examGroups = <(List<String>, String hi, String en)>[
  (['UPSC_CSE'], 'UPSC', 'UPSC'),
  (['SSC_CGL', 'SSC_CHSL'], 'SSC CGL', 'SSC CGL'),
  (['RRB_NTPC', 'RRB_GROUP_D'], 'रेलवे', 'Railways'),
  (['IBPS_PO', 'IBPS_CLERK'], 'IBPS', 'IBPS'),
  (['SBI_PO', 'SBI_CLERK'], 'SBI', 'SBI'),
  (['BPSC_CCE', 'BPSC_PT'], 'BPSC', 'BPSC'),
  (['UP_PSC_CCE'], 'UPPSC', 'UPPSC'),
  (['MP_PSC_CCE'], 'MPPSC', 'MPPSC'),
  (['BPSSC_SI'], 'बिहार पुलिस SI', 'Bihar Police SI'),
  (['UPSC_NDA'], 'NDA', 'NDA'),
  (['CTET'], 'CTET', 'CTET'),
  (['BPSC_TRE'], 'शिक्षक भर्ती TRE', 'Teaching TRE'),
];

List<String> examNames(Set<String> inCatalogue) => [
  for (final (codes, hi, en) in _examGroups)
    if (codes.any(inCatalogue.contains)) isHindi ? hi : en,
];
