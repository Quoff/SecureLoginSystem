import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { apiRequest } from '../api/client';
import { ApiRequestError } from '../api/errors';
import { AuthField } from '../components/AuthField';
import { AuthPage } from '../components/AuthPage';
import { PrimaryButton } from '../components/PrimaryButton';
import type { RootStackParamList } from '../navigation/types';
import { colors, spacing } from '../theme/tokens';

type Props = NativeStackScreenProps<RootStackParamList, 'Login'>;

type LoginResponse = {
  user_id: number;
  verification_required: boolean;
  debug_code?: string;
};

export function LoginScreen({ navigation, route }: Props) {
  const [email, setEmail] = useState(route.params?.email ?? '');
  const [password, setPassword] = useState('');
  const [notice, setNotice] = useState(route.params?.notice ?? '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (route.params?.email) setEmail(route.params.email);
    if (route.params?.notice) setNotice(route.params.notice);
  }, [route.params?.email, route.params?.notice]);

  async function signIn() {
    if (busy) return;
    setError('');
    setNotice('');

    if (!email.trim() || !password) {
      setError('Enter your email address and password.');
      return;
    }

    setBusy(true);
    try {
      const response = await apiRequest<LoginResponse>('/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), password }),
      });

      if (!Number.isInteger(response.user_id) || typeof response.verification_required !== 'boolean') {
        throw new ApiRequestError('The server returned an incomplete sign-in response.', 'response');
      }

      if (response.verification_required) {
        navigation.navigate('EmailVerification', {
          userId: response.user_id,
          email: email.trim(),
          debugCode: response.debug_code,
        });
      } else {
        navigation.navigate('LoginOtp', {
          userId: response.user_id,
          debugCode: response.debug_code,
        });
      }
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Sign-in failed. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthPage title="Sign in to your library account" description="Enter your account details to continue.">
      {notice ? <Text accessibilityRole="alert" style={styles.notice}>{notice}</Text> : null}
      <AuthField label="Email address" value={email} onChangeText={setEmail} placeholder="you@example.com" keyboardType="email-address" />
      <AuthField label="Password" value={password} onChangeText={setPassword} placeholder="Your password" secureTextEntry autoCapitalize="none" />
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      <PrimaryButton label={busy ? 'Signing in…' : 'Sign in'} onPress={signIn} disabled={busy} />
      <View style={styles.footer}>
        <Text style={styles.footerText}>New to Secure Library?</Text>
        <Pressable accessibilityRole="button" onPress={() => navigation.navigate('Register')}>
          <Text style={styles.link}>Create an account</Text>
        </Pressable>
      </View>
    </AuthPage>
  );
}

const styles = StyleSheet.create({
  error: { color: colors.warning, fontSize: 14, lineHeight: 20 },
  notice: { color: colors.primary, fontSize: 14, lineHeight: 20 },
  footer: { alignItems: 'center', gap: spacing.xs, paddingTop: spacing.sm },
  footerText: { color: colors.muted, fontSize: 14 },
  link: { color: colors.primary, fontSize: 15, fontWeight: '700', padding: spacing.xs },
});