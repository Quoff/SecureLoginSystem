import { useCallback, useEffect, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import { apiRequest } from '../api/client';
import { AppScreen } from '../components/AppScreen';
import { InlineNotice } from '../components/InlineNotice';
import { PrimaryButton } from '../components/PrimaryButton';
import { colors, radii, spacing } from '../theme/tokens';

type Borrowing = { borrowing_id: number; book_id: number; user_id?: number; full_name?: string; title: string; author: string; borrowed_at: string; due_at: string; returned_at: string | null; status: string };
type Role = 'student' | 'librarian' | 'admin';

export function BorrowingsScreen() {
  const [items, setItems] = useState<Borrowing[]>([]);
  const [role, setRole] = useState<Role>('student');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const session = await apiRequest<{ user: { role: Role } }>('/dashboard/');
      setRole(session.user.role);
      const response = await apiRequest<{ borrowings: Borrowing[] }>(session.user.role === 'admin' ? '/borrowings/all' : session.user.role === 'librarian' ? '/borrowings/all' : '/borrowings/my');
      setItems(response.borrowings);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not load borrowing records.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  async function returnBook(item: Borrowing) {
    setBusyId(item.borrowing_id); setError('');
    try { const result = await apiRequest<{ message: string }>(`/borrowings/${item.borrowing_id}/return`, { method: 'PUT' }); Alert.alert('Return processed', result.message); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not return this book.'); }
    finally { setBusyId(null); }
  }
  const isOverdue = (item: Borrowing) => item.status === 'borrowed' && new Date(item.due_at).getTime() < Date.now();
  return <AppScreen>
    <View style={styles.intro}><Text style={styles.kicker}>CIRCULATION</Text><Text style={styles.title}>{role === 'student' ? 'My borrowing' : 'Borrowing activity'}</Text><Text style={styles.sub}>{role === 'student' ? 'Keep track of due dates and your reading history.' : 'Review active loans, due dates, and returned books.'}</Text></View>
    {error ? <InlineNotice tone="warning" title="Borrowing notice" message={error} /> : null}
    {loading ? <Text style={styles.muted}>Loading borrowing activity…</Text> : null}
    {!loading && !error && !items.length ? <Text style={styles.muted}>No borrowing records yet.</Text> : null}
    {items.map((item) => { const overdue = isOverdue(item); const active = item.status === 'borrowed'; return <View key={item.borrowing_id} style={styles.card}>
      <View style={styles.row}><View style={styles.copy}><Text style={styles.bookTitle}>{item.title}</Text><Text style={styles.sub}>{item.author}{role !== 'student' && item.full_name ? ` · ${item.full_name}` : ''}</Text></View><Text style={[styles.badge, overdue ? styles.badgeRed : active ? styles.badgeBlue : styles.badgeGreen]}>{overdue ? 'OVERDUE' : active ? 'BORROWED' : 'RETURNED'}</Text></View>
      <Text style={styles.date}>Due {new Date(item.due_at).toLocaleDateString()}</Text>
      {active ? <PrimaryButton label={busyId === item.borrowing_id ? 'Processing…' : 'Mark as returned'} disabled={busyId !== null} onPress={() => void returnBook(item)} /> : item.returned_at ? <Text style={styles.date}>Returned {new Date(item.returned_at).toLocaleDateString()}</Text> : null}
    </View>; })}
    {!loading && error ? <PrimaryButton label="Try again" onPress={() => void load()} /> : null}
  </AppScreen>;
}
const styles = StyleSheet.create({ intro: { gap: 5 }, kicker: { color: colors.primary, fontSize: 10, fontWeight: '900', letterSpacing: 1.2 }, title: { color: colors.ink, fontSize: 25, fontWeight: '900' }, sub: { color: colors.muted, fontSize: 13, lineHeight: 19 }, muted: { color: colors.muted, paddingVertical: spacing.md }, card: { padding: spacing.md, gap: spacing.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line, borderRadius: radii.md }, row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: spacing.sm }, copy: { flex: 1, gap: 4 }, bookTitle: { color: colors.ink, fontSize: 15, fontWeight: '900' }, badge: { borderRadius: 999, overflow: 'hidden', paddingHorizontal: 8, paddingVertical: 5, fontSize: 9, fontWeight: '900' }, badgeRed: { backgroundColor: colors.warningSoft, color: colors.warning }, badgeBlue: { backgroundColor: colors.blueSoft, color: colors.primary }, badgeGreen: { backgroundColor: colors.successSoft, color: colors.success }, date: { color: colors.muted, fontSize: 12 }, });
