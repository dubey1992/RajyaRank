import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/i18n/i18n.dart';
import '../../../core/navigation/student_me.dart';
import '../../../core/auth/auth_repository.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/widgets/app_card.dart';
import '../../../core/widgets/empty_state.dart';
import '../data/batch_models.dart';
import '../data/batch_repository.dart';

class MyBatchScreen extends ConsumerStatefulWidget {
  const MyBatchScreen({super.key});

  @override
  ConsumerState<MyBatchScreen> createState() => _MyBatchScreenState();
}

class _MyBatchScreenState extends ConsumerState<MyBatchScreen> {
  String? _selectedBatchId;
  final _joinCodeController = TextEditingController();
  bool _joining = false;
  String? _joinError;
  String? _joinMessage;

  @override
  void dispose() {
    _joinCodeController.dispose();
    super.dispose();
  }

  // Mirrors JOIN_CODE_CHARS in apps/api/src/batches/batches.service.ts — no 0/O/1/I.
  static final _joinCodeRe = RegExp(r'^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$');

  Future<void> _join() async {
    final code = _joinCodeController.text.trim().toUpperCase();
    if (code.isEmpty) return;
    if (!_joinCodeRe.hasMatch(code)) {
      setState(() => _joinError = tr("That doesn't look like a valid join code (6 characters, e.g. AB23CD)."));
      return;
    }
    setState(() {
      _joining = true;
      _joinError = null;
    });
    try {
      final membership = await joinBatchByCode(ref, code);
      _joinCodeController.clear();
      ref.invalidate(myBatchesProvider);
      unawaited(ref.read(studentMeProvider.notifier).refresh());
      if (mounted) {
        setState(() {
          _joinMessage = tr('Joined the batch successfully!');
          _selectedBatchId = membership.batchId;
        });
      }
    } catch (error) {
      if (mounted) setState(() => _joinError = apiErrorMessage(error));
    } finally {
      if (mounted) setState(() => _joining = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final batchesAsync = ref.watch(myBatchesProvider);
    return Scaffold(
      appBar: AppBar(title: Text(tr('My Batch'))),
      body: RefreshIndicator(
        onRefresh: () async => ref.invalidate(myBatchesProvider),
        child: batchesAsync.when(
          data: (batches) {
            if (batches.isNotEmpty &&
                (_selectedBatchId == null ||
                    !batches.any((b) => b.id == _selectedBatchId))) {
              _selectedBatchId = batches.first.id;
            }
            final selected = batches.isEmpty
                ? null
                : batches.firstWhere(
                    (b) => b.id == _selectedBatchId,
                    orElse: () => batches.first,
                  );

            return ListView(
              padding: const EdgeInsets.all(16),
              children: [
                if (batches.length > 1) ...[
                  _BatchSwitcher(
                    batches: batches,
                    selectedId: _selectedBatchId,
                    onSelect: (id) => setState(() => _selectedBatchId = id),
                  ),
                  const SizedBox(height: 14),
                ],
                if (selected != null)
                  _BatchCard(batch: selected)
                else
                  EmptyState(
                    icon: Icons.groups_outlined,
                    title: tr("You're not in a batch yet"),
                    message: tr('Enter the join code your teacher or institute gave you below.'),
                  ),
                const SizedBox(height: 16),
                _JoinByCodeCard(
                  hasBatches: batches.isNotEmpty,
                  controller: _joinCodeController,
                  submitting: _joining,
                  error: _joinError,
                  message: _joinMessage,
                  onSubmit: _join,
                ),
                if (selected != null) ...[
                  const SizedBox(height: 16),
                  _AttendanceSection(batchId: selected.id),
                ],
              ],
            );
          },
          loading: () => const Center(child: CircularProgressIndicator()),
          error: (e, _) => Center(
            child: Text(
              apiErrorMessage(e),
              style: TextStyle(color: AppColors.muted),
            ),
          ),
        ),
      ),
    );
  }
}

String _modeLabel(String mode) => switch (mode) {
  'ONLINE' => tr('Online'),
  'HYBRID' => tr('Hybrid'),
  _ => tr('Offline'),
};

String _statusLabel(String status) => switch (status) {
  'DRAFT' => tr('Draft'),
  'ADMISSIONS_OPEN' => tr('Admissions open'),
  'RUNNING' => tr('Running'),
  'COMPLETED' => tr('Completed'),
  'ARCHIVED' => tr('Archived'),
  _ => status,
};

class _BatchSwitcher extends StatelessWidget {
  const _BatchSwitcher({
    required this.batches,
    required this.selectedId,
    required this.onSelect,
  });

  final List<BatchView> batches;
  final String? selectedId;
  final ValueChanged<String> onSelect;

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      height: 40,
      child: ListView.separated(
        scrollDirection: Axis.horizontal,
        itemCount: batches.length,
        separatorBuilder: (_, _) => const SizedBox(width: 8),
        itemBuilder: (context, i) {
          final b = batches[i];
          final active = b.id == selectedId;
          return GestureDetector(
            onTap: () => onSelect(b.id),
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 14),
              alignment: Alignment.center,
              decoration: BoxDecoration(
                color: active ? AppColors.navy900 : Colors.white,
                borderRadius: BorderRadius.circular(12),
                border: active ? null : Border.all(color: AppColors.line),
              ),
              child: Text(
                b.name,
                style: TextStyle(
                  color: active ? Colors.white : AppColors.navy900,
                  fontWeight: FontWeight.w800,
                  fontSize: 12,
                ),
              ),
            ),
          );
        },
      ),
    );
  }
}

class _BatchCard extends StatelessWidget {
  const _BatchCard({required this.batch});

  final BatchView batch;

  @override
  Widget build(BuildContext context) {
    return ClipRRect(
      borderRadius: BorderRadius.circular(22),
      child: Container(
        decoration: BoxDecoration(
          color: Colors.white,
          border: Border.all(color: AppColors.line),
          borderRadius: BorderRadius.circular(22),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(18),
              decoration: const BoxDecoration(gradient: AppGradients.hero),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                        decoration: BoxDecoration(
                          color: Colors.white.withValues(alpha: 0.15),
                          borderRadius: BorderRadius.circular(999),
                          border: Border.all(color: Colors.white.withValues(alpha: 0.2)),
                        ),
                        child: Text(
                          batch.code,
                          style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 10),
                        ),
                      ),
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                        decoration: BoxDecoration(
                          color: Colors.white.withValues(alpha: 0.15),
                          borderRadius: BorderRadius.circular(999),
                        ),
                        child: Text(
                          _statusLabel(batch.status),
                          style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 10),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 10),
                  Text(
                    batch.name,
                    style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w900, fontSize: 19),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    batch.courseTitle,
                    style: TextStyle(color: Colors.white.withValues(alpha: 0.75), fontSize: 12),
                  ),
                ],
              ),
            ),
            Padding(
              padding: const EdgeInsets.all(16),
              child: Wrap(
                spacing: 24,
                runSpacing: 12,
                children: [
                  _InfoTile(label: tr('MODE'), value: _modeLabel(batch.mode)),
                  if (batch.room != null) _InfoTile(label: tr('ROOM'), value: batch.room!),
                  _InfoTile(label: tr('STUDENTS'), value: '${batch.studentCount}'),
                  if (batch.joinCode != null)
                    _InfoTile(label: tr('JOIN CODE'), value: batch.joinCode!, mono: true),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _InfoTile extends StatelessWidget {
  const _InfoTile({required this.label, required this.value, this.mono = false});

  final String label;
  final String value;
  final bool mono;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: [
        Text(
          label,
          style: const TextStyle(fontSize: 9, fontWeight: FontWeight.w800, color: AppColors.muted, letterSpacing: 0.4),
        ),
        const SizedBox(height: 2),
        Text(
          value,
          style: TextStyle(
            fontSize: 14,
            fontWeight: FontWeight.w900,
            color: AppColors.navy950,
            fontFamily: mono ? 'monospace' : null,
            letterSpacing: mono ? 2 : null,
          ),
        ),
      ],
    );
  }
}

class _JoinByCodeCard extends StatelessWidget {
  const _JoinByCodeCard({
    required this.hasBatches,
    required this.controller,
    required this.submitting,
    required this.error,
    required this.message,
    required this.onSubmit,
  });

  final bool hasBatches;
  final TextEditingController controller;
  final bool submitting;
  final String? error;
  final String? message;
  final VoidCallback onSubmit;

  @override
  Widget build(BuildContext context) {
    return AppCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            hasBatches ? tr('Join another batch') : tr('Join a batch'),
            style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 14),
          ),
          const SizedBox(height: 12),
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: TextField(
                  controller: controller,
                  textCapitalization: TextCapitalization.characters,
                  maxLength: 6,
                  decoration: InputDecoration(
                    labelText: tr('Batch join code'),
                    hintText: tr('e.g. AB23CD'),
                    counterText: '',
                  ),
                  onSubmitted: (_) => onSubmit(),
                ),
              ),
              const SizedBox(width: 10),
              Padding(
                padding: const EdgeInsets.only(top: 4),
                child: ElevatedButton(
                  onPressed: submitting ? null : onSubmit,
                  child: submitting
                      ? const SizedBox(
                          width: 18,
                          height: 18,
                          child: CircularProgressIndicator(strokeWidth: 2.4, color: Colors.white),
                        )
                      : Text(tr('Join')),
                ),
              ),
            ],
          ),
          if (error != null) ...[const SizedBox(height: 10), _ErrorBanner(message: error!)],
          if (message != null) ...[
            const SizedBox(height: 10),
            Text(
              message!,
              style: const TextStyle(color: AppColors.success, fontWeight: FontWeight.w700, fontSize: 12),
            ),
          ],
        ],
      ),
    );
  }
}

class _ErrorBanner extends StatelessWidget {
  const _ErrorBanner({required this.message});

  final String message;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: AppColors.danger.withValues(alpha: 0.08),
        borderRadius: BorderRadius.circular(10),
      ),
      child: Text(message, style: const TextStyle(color: AppColors.danger)),
    );
  }
}

class _AttendanceSection extends ConsumerWidget {
  const _AttendanceSection({required this.batchId});

  final String batchId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final attendance = ref.watch(batchAttendanceProvider(batchId));
    return AppCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text(tr('Attendance'), style: TextStyle(fontWeight: FontWeight.w800, fontSize: 14)),
              attendance.maybeWhen(
                data: (a) => a.totalSessions > 0
                    ? Text(
                        tr('{0}/{1} present · {2}%', args: [a.presentCount, a.totalSessions, a.percentPresent]),
                        style: TextStyle(
                          fontWeight: FontWeight.w800,
                          fontSize: 12,
                          color: a.percentPresent < 75 ? AppColors.danger : AppColors.success,
                        ),
                      )
                    : const SizedBox.shrink(),
                orElse: () => const SizedBox.shrink(),
              ),
            ],
          ),
          const SizedBox(height: 14),
          attendance.when(
            data: (a) => _AttendanceHeatmap(days: a.days),
            loading: () => const Padding(
              padding: EdgeInsets.symmetric(vertical: 24),
              child: Center(child: CircularProgressIndicator()),
            ),
            error: (e, _) => Text(
              apiErrorMessage(e),
              style: TextStyle(color: AppColors.muted),
            ),
          ),
        ],
      ),
    );
  }
}

enum _CellStatus { present, absent, late, leave, upcoming, unmarked, cancelled, empty }

const _weekdayLabels = ['Mon', '', 'Wed', '', 'Fri', '', 'Sun'];

DateTime _startOfWeekMonday(DateTime d) {
  final date = DateTime(d.year, d.month, d.day);
  return date.subtract(Duration(days: date.weekday - DateTime.monday));
}

String _dayKey(DateTime d) => '${d.year}-${d.month}-${d.day}';

_CellStatus _cellStatusFor(StudentAttendanceDay? day) {
  if (day == null) return _CellStatus.empty;
  if (day.derivedStatus == 'CANCELLED') return _CellStatus.cancelled;
  if (day.derivedStatus == 'SCHEDULED') return _CellStatus.upcoming;
  switch (day.status) {
    case 'PRESENT':
      return _CellStatus.present;
    case 'ABSENT':
      return _CellStatus.absent;
    case 'LATE':
      return _CellStatus.late;
    case 'LEAVE':
      return _CellStatus.leave;
    default:
      return _CellStatus.unmarked;
  }
}

Color _cellColor(_CellStatus s) {
  switch (s) {
    case _CellStatus.present:
      return AppColors.success;
    case _CellStatus.late:
      return AppColors.warning;
    case _CellStatus.absent:
      return AppColors.danger;
    case _CellStatus.leave:
      return AppColors.teal500;
    case _CellStatus.unmarked:
      return AppColors.line;
    case _CellStatus.cancelled:
    case _CellStatus.empty:
      return AppColors.surfaceSoft;
    case _CellStatus.upcoming:
      return Colors.white;
  }
}

String _cellLabel(_CellStatus s) {
  switch (s) {
    case _CellStatus.present:
      return tr('Present');
    case _CellStatus.late:
      return tr('Late');
    case _CellStatus.absent:
      return tr('Absent');
    case _CellStatus.leave:
      return tr('Leave', note: 'attendance');
    case _CellStatus.unmarked:
      return tr('Not marked');
    case _CellStatus.cancelled:
      return tr('Cancelled');
    case _CellStatus.upcoming:
      return tr('Upcoming');
    case _CellStatus.empty:
      return tr('No class');
  }
}

const _monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

String _formatCellDate(DateTime d) => '${d.day} ${tr(_monthNames[d.month - 1])} ${d.year}';

/// GitHub-contribution-style grid: one column per week (oldest → newest,
/// left → right), one row per weekday (Mon → Sun) — mirrors
/// apps/web/components/AttendanceHeatmap.tsx so the feature reads the same
/// on every platform. A batch usually meets on only some weekdays, so an
/// empty cell ("no class") is expected, not styled as a miss.
class _AttendanceHeatmap extends StatelessWidget {
  const _AttendanceHeatmap({required this.days});

  final List<StudentAttendanceDay> days;

  @override
  Widget build(BuildContext context) {
    if (days.isEmpty) {
      return Text(
        tr('No sessions scheduled yet.'),
        style: TextStyle(color: AppColors.muted, fontSize: 13),
      );
    }

    final byDay = <String, StudentAttendanceDay>{
      for (final d in days) _dayKey(d.startsAt.toLocal()): d,
    };
    final localDates = days.map((d) => d.startsAt.toLocal()).toList();
    final earliest = _startOfWeekMonday(localDates.reduce((a, b) => a.isBefore(b) ? a : b));
    final latest = localDates.reduce((a, b) => a.isAfter(b) ? a : b);

    final weeks = <List<DateTime>>[];
    var cursor = earliest;
    while (!cursor.isAfter(latest)) {
      final week = <DateTime>[];
      for (var i = 0; i < 7; i++) {
        week.add(cursor);
        cursor = cursor.add(const Duration(days: 1));
      }
      weeks.add(week);
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Column(
                children: [
                  for (final label in _weekdayLabels)
                    SizedBox(
                      height: 16,
                      width: 28,
                      child: Text(
                        tr(label),
                        style: const TextStyle(fontSize: 9, fontWeight: FontWeight.w800, color: AppColors.muted),
                      ),
                    ),
                ],
              ),
              for (final week in weeks)
                Padding(
                  padding: const EdgeInsets.only(left: 3),
                  child: Column(
                    children: [
                      for (final date in week)
                        Padding(
                          padding: const EdgeInsets.only(bottom: 3),
                          child: _HeatmapCell(status: _cellStatusFor(byDay[_dayKey(date)]), date: date),
                        ),
                    ],
                  ),
                ),
            ],
          ),
        ),
        const SizedBox(height: 12),
        Wrap(
          spacing: 14,
          runSpacing: 6,
          children: [
            _Legend(color: AppColors.success, label: tr('Present')),
            _Legend(color: AppColors.warning, label: tr('Late')),
            _Legend(color: AppColors.danger, label: tr('Absent')),
            _Legend(color: AppColors.teal500, label: tr('Leave', note: 'attendance')),
            _Legend(color: AppColors.line, label: tr('Not marked')),
            _Legend(color: Colors.white, label: tr('Upcoming'), bordered: true),
          ],
        ),
      ],
    );
  }
}

class _HeatmapCell extends StatelessWidget {
  const _HeatmapCell({required this.status, required this.date});

  final _CellStatus status;
  final DateTime date;

  @override
  Widget build(BuildContext context) {
    return Tooltip(
      message: '${_formatCellDate(date)} — ${_cellLabel(status)}',
      child: Container(
        width: 14,
        height: 14,
        decoration: BoxDecoration(
          color: _cellColor(status),
          borderRadius: BorderRadius.circular(3),
          border: Border.all(color: AppColors.line, width: 0.6),
        ),
      ),
    );
  }
}

class _Legend extends StatelessWidget {
  const _Legend({required this.color, required this.label, this.bordered = false});

  final Color color;
  final String label;
  final bool bordered;

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Container(
          width: 11,
          height: 11,
          decoration: BoxDecoration(
            color: color,
            borderRadius: BorderRadius.circular(3),
            border: bordered ? Border.all(color: AppColors.line) : null,
          ),
        ),
        const SizedBox(width: 5),
        Text(label, style: const TextStyle(fontSize: 10.5, color: AppColors.muted)),
      ],
    );
  }
}
