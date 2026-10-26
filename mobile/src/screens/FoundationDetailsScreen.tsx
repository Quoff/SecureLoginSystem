import { StyleSheet, Text } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { AppScreen } from '../components/AppScreen';
import { InfoCard } from '../components/InfoCard';
import { InlineNotice } from '../components/InlineNotice';
import { PrimaryButton } from '../components/PrimaryButton';
import { API_BASE_URL } from '../api/config';
import type { RootStackParamList } from '../navigation/types';
import { colors, spacing } from '../theme/tokens';

type Navigation = NativeStackNavigationProp<RootStackParamList, 'FoundationDetails'>;

export function FoundationDetailsScreen() {
  const navigation = useNavigation<Navigation>();

  return (
    <AppScreen>
      <Text style={styles.heading}>Built as a separate Android client</Text>
      <Text style={styles.intro}>
        This screen documents the current foundation. It makes no API calls and
        does not sign in or store a session.
      </Text>

      <InfoCard title="API configuration" eyebrow="Public endpoint">
        <Text style={styles.body}>{API_BASE_URL}</Text>
        <Text style={styles.body}>
          The address is public app configuration. Server credentials and database
          access stay on the backend.
        </Text>
      </InfoCard>

      <InfoCard title="Account security" eyebrow="Existing backend">
        <Text style={styles.body}>
          Registration verifies email ownership. Login uses a separate emailed
          one-time code, then keeps the authenticated session in an HTTP-only cookie.
        </Text>
      </InfoCard>

      <InlineNotice
        tone="warning"
        title="No library records loaded"
        message="Fine and audit features are deferred. This foundation displays no fabricated library data."
      />

      <PrimaryButton label="Back to overview" onPress={() => navigation.goBack()} />
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  heading: {
    marginTop: spacing.md,
    color: colors.ink,
    fontSize: 28,
    fontWeight: '800',
    lineHeight: 34,
  },
  intro: {
    color: colors.muted,
    fontSize: 16,
    lineHeight: 24,
  },
  body: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 21,
  },
});