import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { apiRequest } from '../api/client';
import { ApiRequestError } from '../api/errors';
import { AppScreen } from '../components/AppScreen';
import { InlineNotice } from '../components/InlineNotice';
import { PrimaryButton } from '../components/PrimaryButton';
import { colors, radii, spacing } from '../theme/tokens';

type Book = { book_id: number; title: string; author: string; publisher: string | null; year_published: number | null; isbn: string | null; category_name: string; category_id: number; quantity: number; available_quantity: number };
type Category = { category_id: number; category_name: string };
type BookDraft = { title: string; author: string; publisher: string; year_published: string; isbn: string; category_id: number | null; quantity: string };
const emptyDraft: BookDraft = { title: '', author: '', publisher: '', year_published: '', isbn: '', category_id: null, quantity: '1' };

export function BooksScreen() {
  const [books, setBooks] = useState<Book[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [role, setRole] = useState('');
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyBook, setBusyBook] = useState<number | null>(null);
  const [draft, setDraft] = useState<BookDraft>(emptyDraft);
  const [editingBookId, setEditingBookId] = useState<number | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [catalog, categoryResult, dashboard] = await Promise.all([
        apiRequest<{ books: Book[] }>('/books'),
        apiRequest<{ categories: Category[] }>('/books/categories'),
        apiRequest<{ user: { role: string } }>('/dashboard/'),
      ]);
      setBooks(catalog.books); setCategories(categoryResult.categories); setRole(dashboard.user.role);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not load the catalog.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const filtered = useMemo(() => {
    const term = search.trim().toLocaleLowerCase();
    return books.filter((book) => `${book.title} ${book.author} ${book.category_name}`.toLocaleLowerCase().includes(term));
  }, [books, search]);

  async function borrow(book: Book) {
    setBusyBook(book.book_id); setError('');
    try {
      const result = await apiRequest<{ message: string }>('/borrowings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ book_id: book.book_id }) });
      Alert.alert('Borrowing confirmed', result.message);
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not borrow this book.'); }
    finally { setBusyBook(null); }
  }
  function beginEdit(book?: Book) {
    setEditingBookId(book?.book_id ?? null);
    setDraft(book ? {
      title: book.title, author: book.author, publisher: book.publisher ?? '',
      year_published: book.year_published == null ? '' : String(book.year_published),
      isbn: book.isbn ?? '', category_id: book.category_id, quantity: String(book.quantity),
    } : { ...emptyDraft, category_id: categories[0]?.category_id ?? null });
    setFormOpen(true);
  }
  async function saveBook() {
    const quantity = Number(draft.quantity);
    const year = draft.year_published.trim() ? Number(draft.year_published) : null;
    if (!draft.title.trim() || !draft.author.trim() || !draft.category_id || !Number.isInteger(quantity) || quantity < 0 || (year !== null && (!Number.isInteger(year) || year < 0))) {
      setError('Enter a title, author, category, and valid whole-number quantity and publication year.'); return;
    }
    setSaving(true); setError('');
    try {
      const body = { title: draft.title, author: draft.author, publisher: draft.publisher, isbn: draft.isbn, category_id: draft.category_id, quantity, year_published: year };
      const path = editingBookId ? `/books/${editingBookId}` : '/books';
      const result = await apiRequest<{ message: string }>(path, { method: editingBookId ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      Alert.alert('Collection updated', result.message);
      setFormOpen(false); setEditingBookId(null); await load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save this book.'); }
    finally { setSaving(false); }
  }
  const updateDraft = (key: keyof BookDraft, value: string | number | null) => setDraft((current) => ({ ...current, [key]: value }));

  return <AppScreen>
    <View style={styles.intro}><Text style={styles.kicker}>THE COLLECTION</Text><Text style={styles.title}>Find your next read</Text><Text style={styles.sub}>Search the catalog and check live copy availability.</Text></View>
    {(role === 'librarian' || role === 'admin') ? <PrimaryButton label={formOpen ? 'Close book form' : '＋ Add a book'} onPress={() => formOpen ? setFormOpen(false) : beginEdit()} /> : null}
    {formOpen ? <View style={styles.bookCard}>
      <Text style={styles.formTitle}>{editingBookId ? 'Edit book details' : 'Add to collection'}</Text>
      <TextInput accessibilityLabel="Book title" placeholder="Title" value={draft.title} onChangeText={(value) => updateDraft('title', value)} style={styles.formInput} />
      <TextInput accessibilityLabel="Book author" placeholder="Author" value={draft.author} onChangeText={(value) => updateDraft('author', value)} style={styles.formInput} />
      <Text style={styles.categoryLabel}>Choose a category</Text>
      <View style={styles.categories}>{categories.map((category) => <Pressable key={category.category_id} accessibilityRole="button" accessibilityState={{ selected: draft.category_id === category.category_id }} onPress={() => updateDraft('category_id', category.category_id)} style={[styles.categoryChip, draft.category_id === category.category_id && styles.categorySelected]}><Text style={[styles.categoryChipText, draft.category_id === category.category_id && styles.categorySelectedText]}>{category.category_name}</Text></Pressable>)}</View>
      <TextInput accessibilityLabel="Publisher" placeholder="Publisher (optional)" value={draft.publisher} onChangeText={(value) => updateDraft('publisher', value)} style={styles.formInput} />
      <TextInput accessibilityLabel="ISBN" placeholder="ISBN (optional)" value={draft.isbn} onChangeText={(value) => updateDraft('isbn', value)} style={styles.formInput} />
      <View style={styles.formRow}><TextInput accessibilityLabel="Publication year" placeholder="Year" keyboardType="number-pad" value={draft.year_published} onChangeText={(value) => updateDraft('year_published', value)} style={[styles.formInput, styles.formHalf]} /><TextInput accessibilityLabel="Copy quantity" placeholder="Copies" keyboardType="number-pad" value={draft.quantity} onChangeText={(value) => updateDraft('quantity', value)} style={[styles.formInput, styles.formHalf]} /></View>
      <PrimaryButton label={saving ? 'Saving…' : editingBookId ? 'Save book changes' : 'Add book'} disabled={saving} onPress={() => void saveBook()} />
    </View> : null}
    <TextInput accessibilityLabel="Search books" placeholder="Search title, author, or category" value={search} onChangeText={setSearch} style={styles.search} />
    {error ? <InlineNotice tone="warning" title="Catalog notice" message={error} /> : null}
    {loading ? <Text style={styles.muted}>Loading catalog…</Text> : null}
    {!loading && !error && filtered.length === 0 ? <Text style={styles.muted}>No books match your search.</Text> : null}
    {filtered.map((book) => <View key={book.book_id} style={styles.bookCard}>
      <View style={styles.bookHeading}><View style={styles.bookCopy}><Text style={styles.bookTitle}>{book.title}</Text><Text style={styles.author}>by {book.author}</Text></View><Text style={[styles.availability, book.available_quantity ? styles.available : styles.unavailable]}>{book.available_quantity ? `${book.available_quantity} available` : 'Checked out'}</Text></View>
      <Text style={styles.category}>{book.category_name || categories.find((item) => item.category_id === book.category_id)?.category_name || 'Library book'}{book.year_published ? ` · ${book.year_published}` : ''}</Text>
      {book.publisher ? <Text style={styles.detail}>{book.publisher}</Text> : null}
      {role === 'student' ? <PrimaryButton label={busyBook === book.book_id ? 'Requesting…' : 'Borrow this book'} disabled={!book.available_quantity || busyBook !== null} onPress={() => void borrow(book)} /> : null}
      {(role === 'librarian' || role === 'admin') ? <Pressable accessibilityRole="button" onPress={() => beginEdit(book)} style={styles.editButton}><Text style={styles.editText}>Edit book details <Text aria-hidden={true}>›</Text></Text></Pressable> : null}
    </View>)}
    {!loading && error ? <PrimaryButton label="Try again" onPress={() => void load()} /> : null}
  </AppScreen>;
}

const styles = StyleSheet.create({ intro: { gap: 5 }, kicker: { color: colors.primary, fontSize: 10, fontWeight: '900', letterSpacing: 1.2 }, title: { color: colors.ink, fontSize: 25, fontWeight: '900' }, sub: { color: colors.muted, fontSize: 13, lineHeight: 19 }, search: { minHeight: 48, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line, borderRadius: radii.sm, paddingHorizontal: spacing.md, color: colors.ink }, muted: { color: colors.muted, paddingVertical: spacing.md }, bookCard: { padding: spacing.md, gap: spacing.sm, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line, borderRadius: radii.md }, formTitle: { color: colors.ink, fontSize: 17, fontWeight: '900' }, formInput: { minHeight: 46, backgroundColor: colors.canvas, borderWidth: 1, borderColor: colors.line, borderRadius: radii.sm, paddingHorizontal: spacing.md, color: colors.ink }, formRow: { flexDirection: 'row', gap: spacing.sm }, formHalf: { flex: 1 }, categoryLabel: { color: colors.muted, fontSize: 12, fontWeight: '800' }, categories: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs }, categoryChip: { paddingVertical: 7, paddingHorizontal: 10, borderRadius: 999, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface }, categorySelected: { borderColor: colors.primary, backgroundColor: colors.blueSoft }, categoryChipText: { color: colors.muted, fontSize: 11, fontWeight: '700' }, categorySelectedText: { color: colors.primary }, editButton: { alignSelf: 'flex-start', minHeight: 40, justifyContent: 'center', paddingHorizontal: 4 }, editText: { color: colors.primary, fontWeight: '800' }, bookHeading: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.sm }, bookCopy: { flex: 1, gap: 4 }, bookTitle: { color: colors.ink, fontSize: 16, fontWeight: '900' }, author: { color: colors.muted, fontSize: 13 }, availability: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 5, overflow: 'hidden', fontSize: 10, fontWeight: '900' }, available: { backgroundColor: colors.successSoft, color: colors.success }, unavailable: { backgroundColor: colors.warningSoft, color: colors.warning }, category: { color: colors.primary, fontSize: 12, fontWeight: '800' }, detail: { color: colors.muted, fontSize: 12 },
});
