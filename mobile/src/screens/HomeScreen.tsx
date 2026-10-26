import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { AppScreen } from '../components/AppScreen';
import { InfoCard } from '../components/InfoCard';
import { InlineNotice } from '../components/InlineNotice';
import { PrimaryButton } from '../components/PrimaryButton';
import type { RootStackParamList } from '../navigation/types';
import { colors, radii, spacing } from '../theme/tokens';

type Navigation = NativeStackNavigationProp<RootStackParamList, 'Home'>;

export function HomeScreen() {
  const navigation = useNavigation<Navigation>();

  return (
    <AppScreen>
      <View style={styles.brandRow}>
        <View style={styles.brandMark}>
          <Text style={styles.brandMarkText}>DL</Text>
        </View>
        <View>
          <Text style={styles.brandName}>Dymonite Library</Text>
          <Text style={styles.brandCaption}>YOUR LIBRARY, ON THE GO</Text>
        </View>
      </View>

      <View style={styles.hero}>
        <Text style={styles.kicker}>Dymonite Library</Text>
        <Text style={styles.title}>Discover more. Read further.</Text>
        <Text style={styles.description}>
          Browse the collection, manage your books, and keep every due date in view.
        </Text>
      </View>

      <InlineNotice
        title="Your library, securely connected"
        message="Email verification and a separate sign-in code protect your library account."
      />

      <View style={styles.actions}>
        <PrimaryButton label="Sign in" onPress={() => navigation.navigate('Login')} />
        <Pressable
          accessibilityRole="button"
          onPress={() => navigation.navigate('Register')}
          style={styles.secondaryAction}
        >
          <Text style={styles.secondaryActionText}>Create an account</Text>
        </Pressable>
      </View>

      <InfoCard title="Everything in one place" eyebrow="Made for readers">
        <Text style={styles.cardText}>Explore available titles and book details</Text>
        <Text style={styles.cardText}>Track active loans, due dates, and history</Text>
      </InfoCard>
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginTop: spacing.sm,
  },
  brandMark: {
    width: 48,
    height: 48,
    borderRadius: radii.md,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandMarkText: {
    color: colors.surface,
    fontWeight: '800',
    fontSize: 16,
  },
  brandName: {
    color: colors.ink,
    fontSize: 17,
    fontWeight: '800',
  },
  brandCaption: {
    marginTop: 3,
    color: colors.muted,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1,
  },
  hero: {
    paddingVertical: spacing.xl,
    gap: spacing.md,
  },
  actions: {
    gap: spacing.sm,
  },
  secondaryAction: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryActionText: {
    color: colors.primary,
    fontSize: 15,
    fontWeight: '700',
  },
  kicker: {
    color: colors.primary,
    fontSize: 14,
    fontWeight: '800',
    textTransform: 'uppercase',
  },
  title: {
    maxWidth: 460,
    color: colors.ink,
    fontSize: 34,
    fontWeight: '800',
    lineHeight: 40,
  },
  description: {
    color: colors.muted,
    fontSize: 16,
    lineHeight: 24,
  },
  cardText: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 20,
  },
});
