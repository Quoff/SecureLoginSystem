import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { apiRequest } from '../api/client';
import { ApiRequestError } from '../api/errors';
import { AuthField } from '../components/AuthField';
import { AuthPage } from '../components/AuthPage';
import { PrimaryButton } from '../components/PrimaryButton';
import type { RootStackParamList } from '../navigation/types';
import { colors, spacing } from '../theme/tokens';

type Props = NativeStackScreenProps<RootStackParamList, 'Register'>;

type RegisterResponse = {
  user_id: number;
  debug_code?: string;
};

export function RegisterScreen({ navigation }: Props) {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function createAccount() {
    if (busy) return;
    setError('');

    if (!fullName.trim() || !email.trim() || !password || !confirmation) {
      setError('Complete all fields to create your account.');
      return;
    }
    if (password !== confirmation) {
      setError('The passwords do not match.');
      return;
    }

    setBusy(true);
    try {
      const response = await apiRequest<RegisterResponse>('/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          full_name: fullName.trim(),
          email: email.trim(),
          password,
        }),
      });

      if (!Number.isInteger(response.user_id)) {
        throw new ApiRequestError('The server did not confirm account creation.', 'response');
      }

      navigation.navigate('EmailVerification', {
        userId: response.user_id,
        email: email.trim(),
        debugCode: response.debug_code,
      });
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Registration failed. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthPage title="Create your library account" description="We’ll send an email code to verify your address.">
      <AuthField label="Full name" value={fullName} onChangeText={setFullName} placeholder="Your name" autoCapitalize="words" />
      <AuthField label="Email address" value={email} onChangeText={setEmail} placeholder="you@example.com" keyboardType="email-address" />
      <AuthField label="Password" value={password} onChangeText={setPassword} placeholder="Create a password" secureTextEntry autoCapitalize="none" />
      <AuthField label="Confirm password" value={confirmation} onChangeText={setConfirmation} placeholder="Enter the password again" secureTextEntry autoCapitalize="none" />
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      <PrimaryButton label={busy ? 'Creating account…' : 'Create account'} onPress={createAccount} disabled={busy} />
      <View style={styles.footer}>
        <Text style={styles.footerText}>Already have an account?</Text>
        <Pressable accessibilityRole="button" onPress={() => navigation.navigate('Login')}>
          <Text style={styles.link}>Sign in</Text>
        </Pressable>
      </View>
    </AuthPage>
  );
}

const styles = StyleSheet.create({
  error: { color: colors.warning, fontSize: 14, lineHeight: 20 },
  footer: { alignItems: 'center', gap: spacing.xs, paddingTop: spacing.sm },
  footerText: { color: colors.muted, fontSize: 14 },
  link: { color: colors.primary, fontSize: 15, fontWeight: '700', padding: spacing.xs },
});