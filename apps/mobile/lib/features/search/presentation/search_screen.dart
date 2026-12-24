import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/i18n/i18n.dart';
import '../../../core/auth/auth_repository.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/widgets/empty_state.dart';
import '../data/search_models.dart';

class SearchScreen extends ConsumerStatefulWidget {
  const SearchScreen({super.key});

  @override
  ConsumerState<SearchScreen> createState() => _SearchScreenState();
}

class _SearchScreenState extends ConsumerState<SearchScreen> {
  final _controller = TextEditingController();
  Timer? _debounce;
  SearchResults? _results;
  bool _loading = false;
  String? _error;

  @override
  void dispose() {
    _controller.dispose();
    _debounce?.cancel();
    super.dispose();
  }

  void _onChanged(String value) {
    _debounce?.cancel();
    final term = value.trim();
    if (term.length < 2) {
      setState(() {
        _results = null;
        _error = null;
      });
      return;
    }
    _debounce = Timer(const Duration(milliseconds: 350), () => _search(term));
  }

  Future<void> _search(String term) async {
    setState(() => _loading = true);
    try {
      final api = ref.read(apiClientProvider);
      final response = await api.dio.get(
        '/search',
        queryParameters: {'q': term},
      );
      if (!mounted) return;
      setState(() {
        _results = SearchResults.fromJson(
          response.data['data'] as Map<String, dynamic>,
        );
        _error = null;
      });
    } catch (error) {
      if (mounted) setState(() => _error = apiErrorMessage(error));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: TextField(
          controller: _controller,
          autofocus: true,
          onChanged: _onChanged,
          // The app's global InputDecorationTheme (app_theme.dart) fills every
          // text field white by default — this field never overrode that, so
          // white-on-white made typed text invisible even though it was being
          // entered correctly. Explicit dark text/cursor here, plus a rounded
          // shape so it reads as a search pill rather than a stray white box.
          style: const TextStyle(color: AppColors.ink),
          cursorColor: AppColors.ink,
          decoration: InputDecoration(
            hintText: tr('Search exams and courses…'),
            hintStyle: const TextStyle(color: AppColors.muted),
            prefixIcon: const Icon(
              Icons.search,
              color: AppColors.muted,
              size: 20,
            ),
            filled: true,
            fillColor: Colors.white,
            contentPadding: const EdgeInsets.symmetric(vertical: 12),
            border: OutlineInputBorder(
              borderRadius: BorderRadius.circular(10),
              borderSide: BorderSide.none,
            ),
          ),
        ),
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _error != null
          ? Center(child: Text(_error!, textAlign: TextAlign.center))
          : (_results == null)
          ? Center(
              child: Padding(
                padding: EdgeInsets.all(24),
                child: Text(
                  tr('Type at least 2 characters to search.'),
                  style: TextStyle(color: AppColors.muted),
                ),
              ),
            )
          : _results!.isEmpty
          ? Center(
              child: EmptyState(
                icon: Icons.search_off_rounded,
                title: tr('No results found'),
                message: tr('Try a different search term.'),
              ),
            )
          : ListView(
              padding: const EdgeInsets.all(16),
              children: [
                if (_results!.exams.isNotEmpty) ...[
                  Text(tr('Exams'), style: Theme.of(context).textTheme.titleMedium),
                  const SizedBox(height: 8),
                  for (final exam in _results!.exams)
                    Card(
                      margin: const EdgeInsets.only(bottom: 8),
                      child: ListTile(
                        leading: const Icon(
                          Icons.flag_outlined,
                          color: AppColors.navy800,
                        ),
                        title: Text(exam.name),
                      ),
                    ),
                  const SizedBox(height: 16),
                ],
                if (_results!.courses.isNotEmpty) ...[
                  Text(
                    tr('Courses'),
                    style: Theme.of(context).textTheme.titleMedium,
                  ),
                  const SizedBox(height: 8),
                  for (final course in _results!.courses)
                    Card(
                      margin: const EdgeInsets.only(bottom: 8),
                      child: ListTile(
                        leading: const Icon(
                          Icons.menu_book_outlined,
                          color: AppColors.navy800,
                        ),
                        title: Text(course.title),
                        onTap: () => context.push('/courses/${course.id}'),
                      ),
                    ),
                ],
              ],
            ),
    );
  }
}
