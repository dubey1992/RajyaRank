import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/i18n/i18n.dart';
import '../../../core/auth/auth_repository.dart';
import '../../../core/theme/app_theme.dart';
import '../../wishlist/data/wishlist_repository.dart';
import '../data/course_models.dart';
import '../data/course_repository.dart';
import 'course_marketing_detail.dart';

/// Branches between web's two course-detail concepts, matched to whichever
/// this app's single `/courses/:id` route needs: the progress-aware
/// curriculum view (web's `/my-courses/{id}`) when the student already owns
/// the course, else the public pre-purchase marketing view (web's
/// `/courses/{id}`) — same content for anonymous and signed-in-not-yet-
/// enrolled visitors, matching `_isCoursesBrowsing` in app_router.dart.
class CourseDetailScreen extends ConsumerWidget {
  const CourseDetailScreen({super.key, required this.courseId});

  final String courseId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final authStatus = ref.watch(authControllerProvider).status;
    final signedIn = authStatus == AuthStatus.signedIn;

    if (!signedIn) {
      return Scaffold(
        appBar: AppBar(title: Text(tr('Course'))),
        body: CourseMarketingDetail(courseId: courseId, signedIn: false),
      );
    }

    final owned = ref.watch(myCoursesProvider);
    return owned.when(
      loading: () => Scaffold(
        appBar: AppBar(title: Text(tr('Course'))),
        body: const Center(child: CircularProgressIndicator()),
      ),
      error: (error, _) => Scaffold(
        appBar: AppBar(title: Text(tr('Course'))),
        body: CourseMarketingDetail(courseId: courseId, signedIn: true),
      ),
      data: (list) {
        final isOwned = list.any((c) => c.courseId == courseId);
        if (!isOwned) {
          return Scaffold(
            appBar: AppBar(title: Text(tr('Course'))),
            body: CourseMarketingDetail(courseId: courseId, signedIn: true),
          );
        }
        return _OwnedCourseDetail(courseId: courseId);
      },
    );
  }
}

class _OwnedCourseDetail extends ConsumerWidget {
  const _OwnedCourseDetail({required this.courseId});

  final String courseId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final detail = ref.watch(courseCurriculumProvider(courseId));
    final wishlistIds = ref.watch(wishlistCourseIdsProvider);
    final wishlisted = wishlistIds.maybeWhen(
      data: (ids) => ids.contains(courseId),
      orElse: () => false,
    );

    return Scaffold(
      appBar: AppBar(
        title: Text(tr('Course')),
        actions: [
          IconButton(
            tooltip: wishlisted ? tr('Remove from wishlist') : tr('Add to wishlist'),
            icon: Icon(wishlisted ? Icons.favorite : Icons.favorite_border),
            onPressed: () async {
              await ref.read(wishlistRepositoryProvider).toggle(courseId);
              ref.invalidate(wishlistCourseIdsProvider);
            },
          ),
        ],
      ),
      body: detail.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (error, _) => Center(
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: Text(apiErrorMessage(error), textAlign: TextAlign.center),
          ),
        ),
        data: (course) => ListView(
          padding: const EdgeInsets.all(16),
          children: [
            Text(course.title, style: Theme.of(context).textTheme.titleLarge),
            if (course.desc != null && course.desc!.isNotEmpty) ...[
              const SizedBox(height: 6),
              Text(
                course.desc!,
                style: const TextStyle(color: AppColors.muted),
              ),
            ],
            const SizedBox(height: 12),
            ClipRRect(
              borderRadius: BorderRadius.circular(6),
              child: LinearProgressIndicator(
                value: course.percentComplete / 100,
                minHeight: 8,
                backgroundColor: AppColors.line,
                color: AppColors.teal500,
              ),
            ),
            const SizedBox(height: 6),
            Text(
              tr('{0}/{1} lessons · {2}%', args: [course.lessonsCompleted, course.lessonsTotal, course.percentComplete]),
              style: const TextStyle(color: AppColors.muted, fontSize: 12),
            ),
            const SizedBox(height: 20),
            for (final module in course.modules)
              _ModuleTile(
                module: module,
                onLessonTap: (lesson) =>
                    _openLesson(context, lesson, ref, courseId),
              ),
          ],
        ),
      ),
    );
  }

  void _openLesson(
    BuildContext context,
    StudentCourseLesson lesson,
    WidgetRef ref,
    String courseId,
  ) {
    if (!lesson.accessible) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(tr('Unlock this course to access this lesson.')),
        ),
      );
      return;
    }
    context.push('/learn/${lesson.lessonId}');
  }
}

class _ModuleTile extends StatelessWidget {
  const _ModuleTile({required this.module, required this.onLessonTap});

  final StudentCourseModule module;
  final ValueChanged<StudentCourseLesson> onLessonTap;

  @override
  Widget build(BuildContext context) {
    return Card(
      margin: const EdgeInsets.only(bottom: 10),
      clipBehavior: Clip.antiAlias,
      child: ExpansionTile(
        title: Text(
          module.name,
          style: const TextStyle(fontWeight: FontWeight.w600),
        ),
        subtitle: Text(tr('{0} lessons', args: [module.lessons.length])),
        children: [
          for (final lesson in module.lessons)
            ListTile(
              leading: Icon(_lessonIcon(lesson), color: _lessonIconColor(lesson)),
              title: Text(lesson.title),
              trailing: Text(
                _ctaLabel(lesson),
                style: const TextStyle(
                  color: AppColors.navy900,
                  fontWeight: FontWeight.w600,
                  fontSize: 13,
                ),
              ),
              onTap: () => onLessonTap(lesson),
            ),
        ],
      ),
    );
  }

  IconData _lessonIcon(StudentCourseLesson lesson) {
    if (!lesson.accessible) return Icons.lock_outline;
    if (lesson.status == LessonProgressStatus.completed) {
      return Icons.check_circle;
    }
    final type = lesson.lessonType.toUpperCase();
    if (type == 'PDF' || type == 'DOCUMENT') return Icons.picture_as_pdf_outlined;
    if (type == 'QUIZ' || type == 'TEST') return Icons.quiz_outlined;
    return Icons.play_circle_outline;
  }

  Color _lessonIconColor(StudentCourseLesson lesson) {
    if (!lesson.accessible) return AppColors.muted;
    if (lesson.status == LessonProgressStatus.completed) {
      return AppColors.success;
    }
    return AppColors.navy800;
  }

  String _ctaLabel(StudentCourseLesson lesson) {
    if (!lesson.accessible) return tr('Unlock');
    return switch (lesson.status) {
      LessonProgressStatus.completed => tr('Review'),
      LessonProgressStatus.inProgress => tr('Continue'),
      LessonProgressStatus.none => tr('Start'),
    };
  }
}
