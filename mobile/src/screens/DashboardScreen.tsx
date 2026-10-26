import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { apiRequest } from '../api/client';
import { ApiRequestError } from '../api/errors';
import { AppScreen } from '../components/AppScreen';
import { InlineNotice } from '../components/InlineNotice';
import { PrimaryButton } from '../components/PrimaryButton';
import type { RootStackParamList } from '../navigation/types';
import { colors, radii, spacing } from '../theme/tokens';

type Props = NativeStackScreenProps<RootStackParamList, 'Dashboard'>;
type Role = 'student' | 'librarian' | 'admin';
type DashboardData = {
  user: { full_name: string; role: Role };
  stats: {
    books_available: number;
    active_borrowings: number;
    due_soon: number;
    overdue: number;
    registered_accounts: number | null;
  };
};
type MetricTone = 'blue' | 'purple' | 'gold' | 'red' | 'green';
const metricCardTone: Record<MetricTone, object> = {
  blue: { borderColor: '#CFE3F8' }, purple: { borderColor: '#DED8FB' },
  gold: { borderColor: '#F2DDAE' }, red: { borderColor: '#F3D1CE' }, green: { borderColor: '#CDEBDD' },
};
const metricBadgeTone: Record<MetricTone, object> = {
  blue: { backgroundColor: '#E7F2FF', color: '#245F98' }, purple: { backgroundColor: '#ECE9FF', color: '#5C4EB1' },
  gold: { backgroundColor: '#FFF0D2', color: '#8B5A12' }, red: { backgroundColor: '#FFE6E4', color: '#9A403C' }, green: { backgroundColor: '#DDF5E9', color: '#216B50' },
};

const roleLabels: Record<Role, string> = {
  student: 'Student',
  librarian: 'Librarian',
  admin: 'Administrator',
};

export function DashboardScreen({ navigation }: Props) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [loggingOut, setLoggingOut] = useState(false);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const result = await apiRequest<DashboardData>('/dashboard/');
      if (!result.user || !['student', 'librarian', 'admin'].includes(result.user.role)) {
        throw new ApiRequestError('The account role could not be verified.', 'response');
      }
      setData(result);
    } catch (requestError) {
      if (requestError instanceof ApiRequestError && requestError.status === 401) {
        navigation.reset({
          index: 0,
          routes: [{ name: 'Login', params: { notice: 'Your session expired. Sign in again.' } }],
        });
        return;
      }
      setError(requestError instanceof Error ? requestError.message : 'Could not load your dashboard.');
    } finally {
      setLoading(false);
    }
  }, [navigation]);

  useFocusEffect(useCallback(() => { void loadDashboard(); }, [loadDashboard]));

  async function signOut() {
    if (loggingOut) return;
    setLoggingOut(true);
    setError('');
    try {
      await apiRequest<{ message: string }>('/auth/logout', { method: 'POST' });
      navigation.reset({ index: 0, routes: [{ name: 'Home' }] });
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not sign out.');
    } finally {
      setLoggingOut(false);
    }
  }

  const role = data?.user.role;
  const stats = data?.stats;
  const total = Math.max(0, stats?.active_borrowings ?? 0);
  const overdue = Math.min(total, Math.max(0, stats?.overdue ?? 0));
  const dueSoon = Math.min(total - overdue, Math.max(0, stats?.due_soon ?? 0));
  const otherActive = Math.max(0, total - overdue - dueSoon);

  return (
    <AppScreen>
      <View style={styles.topbar}>
        <View>
          <Text style={styles.brand}>Dymonite Library</Text>
          <Text style={styles.caption}>YOUR LIBRARY DASHBOARD</Text>
        </View>
        <Pressable accessibilityRole="button" onPress={signOut} disabled={loggingOut} style={styles.logoutButton}>
          <Text style={styles.logoutText}>{loggingOut ? 'Signing out...' : 'Sign out'}</Text>
        </Pressable>
      </View>

      {loading && !data ? <Text style={styles.loading}>Loading your library...</Text> : null}
      {error ? <InlineNotice tone="warning" title="Dashboard notice" message={error} /> : null}
      {data ? (
        <>
          <View style={styles.welcomePanel}>
            <View style={styles.welcomeCopy}>
              <Text style={styles.kicker}>YOUR WORKSPACE</Text>
              <Text style={styles.welcomeTitle}>Welcome back, {data.user.full_name || 'Library member'}</Text>
              <Text style={styles.welcomeText}>{role === 'student'
                ? 'Find your next read and keep your borrowing on track.'
                : role === 'librarian'
                  ? 'Keep the collection organized and circulation moving.'
                  : 'Oversee library activity, people, and operations.'}</Text>
            </View>
            <View style={[styles.roleBadge, role === 'admin' ? styles.adminBadge : role === 'librarian' ? styles.librarianBadge : styles.studentBadge]}>
              <Text style={[styles.roleText, role === 'admin' ? styles.adminText : role === 'librarian' ? styles.librarianText : styles.studentText]}>{roleLabels[role!]}</Text>
            </View>
          </View>

          <View style={styles.sectionHeading}>
            <Text style={styles.sectionTitle}>Library at a glance</Text>
            <Pressable accessibilityRole="button" onPress={() => void loadDashboard()}>
              <Text style={styles.refreshText}>Refresh</Text>
            </Pressable>
          </View>

          <View style={styles.metricsGrid}>
            <MetricCard label="Available books" value={stats?.books_available} tone="blue" caption="Copies ready to borrow" />
            <MetricCard label={role === 'student' ? 'Your active loans' : 'Active loans'} value={stats?.active_borrowings} tone="purple" caption="Currently checked out" />
            <MetricCard label="Due soon" value={stats?.due_soon} tone="gold" caption="Due in the next 3 days" />
            <MetricCard label="Overdue" value={stats?.overdue} tone="red" caption="Past the due date" />
            {role === 'admin' ? <MetricCard label="Accounts" value={stats?.registered_accounts ?? undefined} tone="green" caption="Registered library users" /> : null}
          </View>

          <View style={styles.chartCard}>
            <View style={styles.chartHeading}>
              <View><Text style={styles.chartKicker}>CIRCULATION</Text><Text style={styles.chartTitle}>Loan health</Text></View>
              <Text style={styles.liveBadge}>LIVE</Text>
            </View>
            <View accessibilityRole="image" accessibilityLabel={`Active loans: ${overdue} overdue, ${dueSoon} due soon, ${otherActive} other active.`} style={styles.barTrack}>
              <View style={[styles.barSegment, styles.barOverdue, { width: `${total ? overdue / total * 100 : 0}%` }]} />
              <View style={[styles.barSegment, styles.barDue, { width: `${total ? dueSoon / total * 100 : 0}%` }]} />
              <View style={[styles.barSegment, styles.barCurrent, { width: `${total ? otherActive / total * 100 : 0}%` }]} />
            </View>
            {total === 0 ? <Text style={styles.emptyChart}>No active loans to chart yet.</Text> : null}
            <View style={styles.legendRow}>
              <Legend label="Overdue" value={overdue} color={colors.warning} />
              <Legend label="Due soon" value={dueSoon} color={colors.gold} />
              <Legend label="Other active" value={otherActive} color={colors.primary} />
            </View>
          </View>

          <Text style={styles.sectionTitle}>Quick access</Text>
          <View style={styles.actions}>
            <ActionCard title={role === 'student' ? 'Browse books' : 'Manage collection'} detail="Search titles and check availability" onPress={() => navigation.navigate('Books')} />
            <ActionCard title={role === 'student' ? 'My borrowing' : 'Circulation'} detail="Review due dates and loan activity" onPress={() => navigation.navigate('Borrowings')} />
            {role === 'admin' ? <ActionCard title="Manage users" detail="Review accounts and assigned roles" onPress={() => navigation.navigate('Users')} /> : null}
          </View>
        </>
      ) : null}
      {!loading && !data && !error ? <PrimaryButton label="Try again" onPress={() => void loadDashboard()} /> : null}
    </AppScreen>
  );
}

type MetricCardProps = { label: string; value?: number; tone: MetricTone; caption: string };
function MetricCard({ label, value, tone, caption }: MetricCardProps) {
  return (
    <View style={[styles.metricCard, metricCardTone[tone]]}>
      <Text style={[styles.metricBadge, metricBadgeTone[tone]]}>{label}</Text>
      <Text style={styles.metricValue}>{value ?? '-'}</Text>
      <Text style={styles.metricCaption}>{caption}</Text>
    </View>
  );
}

function Legend({ label, value, color }: { label: string; value: number; color: string }) {
  return <View style={styles.legendItem}><View style={[styles.legendDot, { backgroundColor: color }]} /><Text style={styles.legendLabel}>{label}</Text><Text style={styles.legendValue}>{value}</Text></View>;
}

function ActionCard({ title, detail, onPress }: { title: string; detail: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.actionCard, pressed && styles.actionPressed]}>
      <View style={styles.actionIcon}><Text style={styles.actionIconText}>{title.charAt(0)}</Text></View>
      <View style={styles.actionCopy}><Text style={styles.actionTitle}>{title}</Text><Text style={styles.actionDetail}>{detail}</Text></View>
      <Text style={styles.actionArrow}>›</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  topbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  brand: { color: colors.ink, fontSize: 19, fontWeight: '900' },
  caption: { marginTop: 4, color: colors.muted, fontSize: 10, fontWeight: '800', letterSpacing: 1.2 },
  logoutButton: { minHeight: 42, paddingHorizontal: spacing.md, borderWidth: 1, borderColor: colors.line, borderRadius: radii.sm, justifyContent: 'center', backgroundColor: colors.surface },
  logoutText: { color: colors.primary, fontSize: 13, fontWeight: '800' },
  loading: { color: colors.muted, paddingVertical: spacing.md },
  welcomePanel: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.md, padding: spacing.lg, borderRadius: radii.lg, backgroundColor: '#225E9C' },
  welcomeCopy: { flex: 1, gap: spacing.xs },
  kicker: { color: '#D7E9FC', fontSize: 10, fontWeight: '900', letterSpacing: 1.2 },
  welcomeTitle: { color: '#FFFFFF', fontSize: 24, fontWeight: '900', lineHeight: 30 },
  welcomeText: { color: '#E7F1FB', fontSize: 14, lineHeight: 20 },
  roleBadge: { borderRadius: 999, paddingVertical: 7, paddingHorizontal: 11 },
  roleText: { fontSize: 11, fontWeight: '900' },
  studentBadge: { backgroundColor: '#DFF2FF' }, studentText: { color: '#145B88' },
  librarianBadge: { backgroundColor: '#D9F5E7' }, librarianText: { color: '#19633F' },
  adminBadge: { backgroundColor: '#E7E4FF' }, adminText: { color: '#4D43A0' },
  sectionHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  sectionTitle: { color: colors.ink, fontSize: 18, fontWeight: '900' },
  refreshText: { color: colors.primary, fontWeight: '800', padding: 6 },
  metricsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  metricCard: { width: '48%', minHeight: 120, padding: spacing.md, borderWidth: 1, borderRadius: radii.md, gap: 7, backgroundColor: colors.surface },
  metricBadge: { alignSelf: 'flex-start', paddingVertical: 4, paddingHorizontal: 8, borderRadius: 999, fontSize: 10, fontWeight: '900' },
  metricValue: { color: colors.ink, fontSize: 26, fontWeight: '900' },
  metricCaption: { color: colors.muted, fontSize: 11, lineHeight: 15 },
  chartCard: { padding: spacing.lg, borderRadius: radii.md, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface, gap: spacing.md },
  chartHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  chartKicker: { color: colors.primary, fontSize: 10, fontWeight: '900', letterSpacing: 1.2 },
  chartTitle: { color: colors.ink, fontSize: 18, fontWeight: '900', marginTop: 3 },
  liveBadge: { backgroundColor: colors.successSoft, color: colors.success, overflow: 'hidden', paddingHorizontal: 9, paddingVertical: 5, borderRadius: 999, fontSize: 10, fontWeight: '900' },
  barTrack: { flexDirection: 'row', width: '100%', height: 16, borderRadius: 999, overflow: 'hidden', backgroundColor: '#EDF1F6' },
  barSegment: { height: '100%' }, barOverdue: { backgroundColor: '#DF6C68' }, barDue: { backgroundColor: '#E2A23F' }, barCurrent: { backgroundColor: '#4189D0' },
  emptyChart: { color: colors.muted, fontSize: 12 },
  legendRow: { gap: 9 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  legendDot: { width: 9, height: 9, borderRadius: 99 }, legendLabel: { color: colors.muted, fontSize: 12, flex: 1 }, legendValue: { color: colors.ink, fontSize: 13, fontWeight: '900' },
  actions: { gap: spacing.sm },
  actionCard: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md, borderWidth: 1, borderColor: colors.line, borderRadius: radii.md, backgroundColor: colors.surface },
  actionPressed: { opacity: 0.75 },
  actionIcon: { width: 42, height: 42, borderRadius: radii.sm, backgroundColor: colors.blueSoft, alignItems: 'center', justifyContent: 'center' },
  actionIconText: { color: colors.primary, fontSize: 17, fontWeight: '900' },
  actionCopy: { flex: 1, gap: 3 }, actionTitle: { color: colors.ink, fontSize: 14, fontWeight: '900' }, actionDetail: { color: colors.muted, fontSize: 12 },
  actionArrow: { color: colors.primary, fontSize: 25, fontWeight: '800' },
});
