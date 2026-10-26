import { useCallback, useEffect, useState } from 'react';
import { Alert, StyleSheet, Text, TextInput, View } from 'react-native';
import { apiRequest } from '../api/client';
import { ApiRequestError } from '../api/errors';
import { AppScreen } from '../components/AppScreen';
import { InlineNotice } from '../components/InlineNotice';
import { PrimaryButton } from '../components/PrimaryButton';
import { colors, radii, spacing } from '../theme/tokens';

type Role = 'student' | 'librarian' | 'admin';
type User = { user_id: number; full_name: string; email: string; role: Role; two_factor_enabled: boolean; created_at: string };
const roles: Role[] = ['student', 'librarian', 'admin'];

export function UsersScreen() {
  const [users, setUsers] = useState<User[]>([]);
  const [selfId, setSelfId] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordMessage, setPasswordMessage] = useState('');
  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [current, result] = await Promise.all([
        apiRequest<{ user: { user_id: number; role: Role } }>('/dashboard/'),
        apiRequest<{ users: User[] }>('/admin/users'),
      ]);
      if (current.user.role !== 'admin') throw new ApiRequestError('Administrator access is required.', 'http', 403);
      setSelfId(current.user.user_id); setUsers(result.users);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not load user accounts.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  async function changeRole(user: User, role: Role) {
    setBusyId(user.user_id); setError('');
    try {
      const result = await apiRequest<{ message: string; user: User }>(`/admin/users/${user.user_id}/role`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ role }) });
      setUsers((current) => current.map((item) => item.user_id === user.user_id ? { ...item, role: result.user.role } : item));
      Alert.alert('Role updated', result.message);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not update this role.'); }
    finally { setBusyId(null); }
  }
  function confirmRoleChange(user: User, role: Role) {
    Alert.alert('Change account role?', `Set ${user.full_name}'s role to ${role}? Their existing sessions will be ended.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: `Set ${role}`, onPress: () => { void changeRole(user, role); } },
    ]);
  }
  async function changeOwnPassword() {
    setError(''); setPasswordMessage('');
    if (newPassword.length < 12 || newPassword.length > 128) { setError('Use a new password between 12 and 128 characters.'); return; }
    if (newPassword !== confirmPassword) { setError('The new password and confirmation do not match.'); return; }
    setPasswordBusy(true);
    try {
      const result = await apiRequest<{ message: string }>('/auth/change-password', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
      });
      setCurrentPassword(''); setNewPassword(''); setConfirmPassword(''); setPasswordMessage(result.message);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not update your password.'); }
    finally { setPasswordBusy(false); }
  }
  return <AppScreen>
    <View style={styles.intro}><Text style={styles.kicker}>ADMINISTRATION</Text><Text style={styles.title}>Manage accounts</Text><Text style={styles.sub}>Review registered users and update roles through the protected admin service.</Text></View>
    {error ? <InlineNotice tone="warning" title="Account management notice" message={error} /> : null}
    <View style={styles.card}>
      <Text style={styles.sectionTitle}>Update your password</Text>
      <Text style={styles.meta}>Confirm your current password. Your other signed-in sessions will be ended.</Text>
      <TextInput accessibilityLabel="Current password" placeholder="Current password" secureTextEntry value={currentPassword} onChangeText={setCurrentPassword} style={styles.input} autoComplete="current-password" />
      <TextInput accessibilityLabel="New password" placeholder="New password (12–128 characters)" secureTextEntry value={newPassword} onChangeText={setNewPassword} style={styles.input} autoComplete="new-password" />
      <TextInput accessibilityLabel="Confirm new password" placeholder="Confirm new password" secureTextEntry value={confirmPassword} onChangeText={setConfirmPassword} style={styles.input} autoComplete="new-password" />
      {passwordMessage ? <Text style={styles.success}>{passwordMessage}</Text> : null}
      <PrimaryButton label={passwordBusy ? 'Updating…' : 'Update password'} disabled={passwordBusy} onPress={() => void changeOwnPassword()} />
    </View>
    {loading ? <Text style={styles.muted}>Loading accounts…</Text> : null}
    {!loading && !error && !users.length ? <Text style={styles.muted}>There are no user accounts to show.</Text> : null}
    {users.map((user) => <View key={user.user_id} style={styles.card}>
      <View style={styles.row}><View style={styles.copy}><Text style={styles.name}>{user.full_name}</Text><Text style={styles.email}>{user.email}</Text></View><Text style={[styles.badge, user.role === 'admin' ? styles.admin : user.role === 'librarian' ? styles.librarian : styles.student]}>{user.role.toUpperCase()}</Text></View>
      <Text style={styles.meta}>{user.two_factor_enabled ? 'Two-factor enabled' : 'Two-factor not enabled'} · Joined {new Date(user.created_at).toLocaleDateString()}</Text>
      {user.user_id === selfId ? <Text style={styles.self}>Your account role cannot be changed here.</Text> : <View style={styles.roleActions}>{roles.filter((role) => role !== user.role).map((role) => <View key={role} style={styles.roleButton}><PrimaryButton label={busyId === user.user_id ? 'Updating…' : `Set ${role}`} disabled={busyId !== null} onPress={() => confirmRoleChange(user, role)} /></View>)}</View>}
    </View>)}
    {!loading && error ? <PrimaryButton label="Try again" onPress={() => void load()} /> : null}
  </AppScreen>;
}
const styles = StyleSheet.create({ intro: { gap: 5 }, kicker: { color: colors.primary, fontSize: 10, fontWeight: '900', letterSpacing: 1.2 }, title: { color: colors.ink, fontSize: 25, fontWeight: '900' }, sectionTitle: { color: colors.ink, fontSize: 17, fontWeight: '900' }, sub: { color: colors.muted, fontSize: 13, lineHeight: 19 }, muted: { color: colors.muted, paddingVertical: spacing.md }, card: { padding: spacing.md, gap: spacing.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line, borderRadius: radii.md }, input: { minHeight: 46, paddingHorizontal: spacing.md, borderWidth: 1, borderColor: colors.line, borderRadius: radii.sm, backgroundColor: colors.canvas, color: colors.ink }, row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: spacing.sm }, copy: { flex: 1, gap: 4 }, name: { color: colors.ink, fontSize: 15, fontWeight: '900' }, email: { color: colors.muted, fontSize: 12 }, badge: { borderRadius: 999, overflow: 'hidden', paddingHorizontal: 8, paddingVertical: 5, fontSize: 9, fontWeight: '900' }, admin: { backgroundColor: colors.accentSoft, color: colors.accent }, librarian: { backgroundColor: colors.successSoft, color: colors.success }, student: { backgroundColor: colors.blueSoft, color: colors.primary }, meta: { color: colors.muted, fontSize: 11 }, success: { color: colors.success, fontSize: 12, fontWeight: '700' }, self: { color: colors.primary, fontSize: 12, fontWeight: '700' }, roleActions: { gap: spacing.xs }, roleButton: { minWidth: 125 }, });
