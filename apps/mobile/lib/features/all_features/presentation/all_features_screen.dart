import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/i18n/i18n.dart';
import '../../../core/navigation/home_place.dart';
import '../../../core/navigation/student_menu.dart';
import '../../../core/theme/app_theme.dart';

/// A reference catalogue of every feature in the app — the mobile mirror
/// of web's authenticated `/explore` page, opened from the ☰ menu.
class AllFeaturesScreen extends ConsumerWidget {
  const AllFeaturesScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final menu = ref.watch(studentMenuProvider);
    void open(String path) => openPage(context, path);

    final groups = <(String, List<_Feature>)>[
      (
        tr('Plan your prep'),
        [
          if (menu.shows('study-plan')) _Feature('🗺', tr('Study Plan'), tr('Type your own topics or pick a course for a day-by-day schedule — mark tasks done or reschedule anytime.'), onTap: () => open('/study-plan')),
          if (menu.shows('live-classes')) _Feature('📹', tr('Live Classes'), tr('Join the live classes of your courses.'), onTap: () => open('/live-classes')),
          if (menu.myBatch)
            _Feature('🏫', tr('My Batch'), tr('Your enrolled batch, attendance, and join-by-code.'), onTap: () => open('/my-batch')),
        ],
      ),
      (
        tr('Practice & test yourself'),
        [
          if (menu.shows('my-quizzes')) _Feature('📝', tr('My Practice Tests'), tr('Type questions or bulk-paste many at once, then take your test for an instant score with explanations.'), onTap: () => open('/my-quizzes')),
          // The student's own practice, so it goes with My Practice Tests.
          if (menu.shows('my-quizzes')) _Feature('📄', tr('My Papers'), tr('Upload a PDF paper you already have, answer alongside it, and get auto-scored if you add an answer key.'), onTap: () => open('/my-papers')),
          if (menu.shows('pyq')) _Feature('🕘', tr('Previous Year Questions'), tr("RajyaRank's verified library of real past exam papers."), onTap: () => open('/pyq')),
          if (menu.tests)
            _Feature('✅', tr('Tests & Practice'), tr('Mock tests published by your institute.'), onTap: () => open('/tests')),
        ],
      ),
      (
        tr('Track progress'),
        [
          if (menu.shows('revision')) _Feature('🔁', tr('Revision'), tr('Your weak topics, surfaced automatically.'), onTap: () => open('/revision')),
          _Feature('📊', tr('Dashboard'), tr('Study streak, weekly goal, readiness score.'), onTap: () => open('/dashboard')),
        ],
      ),
      (
        tr('Content'),
        [
          if (menu.shows('current-affairs')) _Feature('📰', tr('Current Affairs'), tr('Daily updates, written for exam relevance.'), onTap: () => open('/current-affairs')),
          if (menu.shows('my-courses')) _Feature('📚', tr('My Courses'), tr("Courses you've bought or received from your institute."), onTap: () => open('/my-courses')),
          _Feature('🛍', tr('Individual Content'), tr("Don't need a whole course? Buy just the lesson, test, or pack you actually need."), onTap: () => open('/content')),
          _Feature('❤️', tr('Wishlist'), tr('Courses you have saved to buy later.'), onTap: () => open('/wishlist')),
        ],
      ),
      (
        tr('Get help'),
        [
          if (!menu.isOff('student_tutor') && menu.shows('tutor'))
            _Feature('🤖', tr('Tutor'), tr('Ask RajyaRank AI Tutor a question, in Hindi or English.'), onTap: () => open('/tutor')),
          if (menu.shows('doubts')) _Feature('❓', tr('My Doubts'), tr('Ask a question and get it answered.'), onTap: () => open('/doubts')),
          _Feature('🎧', tr('Help & Support'), tr('FAQs and contact options.'), onTap: () => open('/support')),
        ],
      ),
    ];

    return Scaffold(
      appBar: AppBar(title: Text(tr('Everything in RajyaRank'))),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          for (final (title, features) in groups)
            if (features.isNotEmpty) ...[
            Text(title.toUpperCase(), style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w800, color: AppColors.muted, letterSpacing: 0.4)),
            const SizedBox(height: 8),
            GridView(
              shrinkWrap: true,
              physics: const NeverScrollableScrollPhysics(),
              gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
                crossAxisCount: 2,
                mainAxisSpacing: 10,
                crossAxisSpacing: 10,
                // Fixed height, not a ratio: a ratio cut the third line in half on narrow phones.
                // Room for a title of two lines and three lines of text.
                mainAxisExtent: 36 + MediaQuery.textScalerOf(context).scale(130),
              ),
              children: [for (final f in features) _FeatureCard(feature: f)],
            ),
            const SizedBox(height: 20),
          ],
        ],
      ),
    );
  }
}

class _Feature {
  _Feature(this.icon, this.title, this.description, {required this.onTap});
  final String icon;
  final String title;
  final String description;
  final VoidCallback onTap;
}

class _FeatureCard extends StatelessWidget {
  const _FeatureCard({required this.feature});
  final _Feature feature;

  @override
  Widget build(BuildContext context) {
    return InkWell(
      borderRadius: BorderRadius.circular(14),
      onTap: feature.onTap,
      child: Container(
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: AppColors.line),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(feature.icon, style: const TextStyle(fontSize: 22)),
            const SizedBox(height: 6),
            Text(feature.title, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13)),
            const SizedBox(height: 2),
            Expanded(
              child: Text(
                feature.description,
                maxLines: 3,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(fontSize: 10.5, color: AppColors.muted),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
