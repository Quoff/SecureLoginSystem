import { useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { apiRequest } from '../api/client';
import { AuthField } from '../components/AuthField';
import { AuthPage } from '../components/AuthPage';
import { PrimaryButton } from '../components/PrimaryButton';
import type { RootStackParamList } from '../navigation/types';
import { colors } from '../theme/tokens';

type Props = NativeStackScreenProps<RootStackParamList, 'LoginOtp'>;
type LibraryRole = 'student' | 'librarian' | 'admin';
type LoginResponse = { user: { user_id: number; role: LibraryRole } };

export function LoginOtpScreen({ navigation, route }: Props) {
  const { userId } = route.params;
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function verifyCode() {
    if (busy) return;
    setError('');
    if (!/^\d{6}$/.test(code.trim())) {
      setError('Enter the six-digit code from your email.');
      return;
    }

    setBusy(true);
    try {
      const response = await apiRequest<LoginResponse>('/auth/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: userId, code: code.trim() }),
      });
      if (!response.user?.user_id || !['student', 'librarian', 'admin'].includes(response.user.role)) {
        throw new Error('The server did not confirm a supported library account.');
      }

      navigation.reset({ index: 0, routes: [{ name: 'Dashboard' }] });
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not verify the code.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthPage title="Confirm your sign-in" description="Enter the separate login code sent to your email. It expires after 60 seconds.">
      <AuthField label="Login code" value={code} onChangeText={setCode} placeholder="000000" keyboardType="number-pad" maxLength={6} />
      {route.params.debugCode ? <Text style={styles.notice}>Development code: {route.params.debugCode}</Text> : null}
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      <PrimaryButton label={busy ? 'Verifying...' : 'Verify and sign in'} onPress={verifyCode} disabled={busy} />
      <PrimaryButton label="Back to sign in" onPress={() => navigation.navigate('Login')} disabled={busy} />
    </AuthPage>
  );
}

const styles = StyleSheet.create({
  error: { color: colors.warning, fontSize: 14, lineHeight: 20 },
  notice: { color: colors.primary, fontSize: 14, lineHeight: 20 },
});
