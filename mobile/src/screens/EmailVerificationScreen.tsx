import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { apiRequest } from '../api/client';
import { AuthField } from '../components/AuthField';
import { AuthPage } from '../components/AuthPage';
import { PrimaryButton } from '../components/PrimaryButton';
import type { RootStackParamList } from '../navigation/types';
import { colors, spacing } from '../theme/tokens';

type Props = NativeStackScreenProps<RootStackParamList, 'EmailVerification'>;

type VerificationResponse = { debug_code?: string; message?: string };

export function EmailVerificationScreen({ navigation, route }: Props) {
  const { userId, email } = route.params;
  const [code, setCode] = useState('');
  const [debugCode, setDebugCode] = useState(route.params.debugCode);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [verified, setVerified] = useState(false);

  async function verifyEmail() {
    if (busy) return;
    setError('');
    setMessage('');
    if (!/^\d{6}$/.test(code.trim())) {
      setError('Enter the six-digit code from your email.');
      return;
    }

    setBusy(true);
    try {
      const response = await apiRequest<{ message: string }>('/auth/verify-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: userId, code: code.trim() }),
      });
      setVerified(true);
      setMessage(response.message || 'Email verified. You can now sign in.');
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Email verification failed.');
    } finally {
      setBusy(false);
    }
  }

  async function resendCode() {
    if (busy) return;
    setError('');
    setMessage('');
    setBusy(true);
    try {
      const response = await apiRequest<VerificationResponse>('/auth/resend-email-verification', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      if (response.debug_code) setDebugCode(response.debug_code);
      setMessage(response.message || 'If the account needs verification, a new code has been sent.');
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not resend the code.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthPage title="Verify your email" description={`Enter the six-digit code sent to ${email}.`}>
      {verified ? (
        <>
          <Text accessibilityRole="alert" style={styles.notice}>{message}</Text>
          <PrimaryButton
            label="Continue to sign in"
            onPress={() => navigation.navigate('Login', { email, notice: 'Email verified. Sign in to continue.' })}
          />
        </>
      ) : (
        <>
          <AuthField label="Verification code" value={code} onChangeText={setCode} placeholder="000000" keyboardType="number-pad" maxLength={6} />
          {debugCode ? <Text style={styles.notice}>Development code: {debugCode}</Text> : null}
          {message ? <Text accessibilityRole="alert" style={styles.notice}>{message}</Text> : null}
          {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
          <PrimaryButton label={busy ? 'Verifying…' : 'Verify email'} onPress={verifyEmail} disabled={busy} />
          <Pressable accessibilityRole="button" disabled={busy} onPress={resendCode} style={styles.secondaryAction}>
            <Text style={styles.link}>{busy ? 'Please wait…' : 'Resend code'}</Text>
          </Pressable>
        </>
      )}
      <View style={styles.footer}>
        <Text style={styles.footerText}>Already verified?</Text>
        <Pressable accessibilityRole="button" onPress={() => navigation.navigate('Login', { email })}>
          <Text style={styles.link}>Back to sign in</Text>
        </Pressable>
      </View>
    </AuthPage>
  );
}

const styles = StyleSheet.create({
  error: { color: colors.warning, fontSize: 14, lineHeight: 20 },
  notice: { color: colors.primary, fontSize: 14, lineHeight: 20 },
  secondaryAction: { alignItems: 'center', padding: spacing.sm },
  footer: { alignItems: 'center', gap: spacing.xs, paddingTop: spacing.sm },
  footerText: { color: colors.muted, fontSize: 14 },
  link: { color: colors.primary, fontSize: 15, fontWeight: '700', padding: spacing.xs },
});