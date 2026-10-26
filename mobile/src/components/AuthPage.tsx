import type { PropsWithChildren } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { AppScreen } from './AppScreen';
import { colors, radii, spacing } from '../theme/tokens';

type AuthPageProps = PropsWithChildren<{
  title: string;
  description: string;
}>;

export function AuthPage({ title, description, children }: AuthPageProps) {
  return (
    <AppScreen>
      <View style={styles.brandRow}>
        <View style={styles.brandMark}>
          <Text style={styles.brandMarkText}>DL</Text>
        </View>
        <View>
          <Text style={styles.brandName}>Dymonite Library</Text>
          <Text style={styles.brandCaption}>YOUR LIBRARY ACCOUNT</Text>
        </View>
      </View>

      <View style={styles.heading}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.description}>{description}</Text>
      </View>

      <View style={styles.form}>{children}</View>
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
    width: 44,
    height: 44,
    borderRadius: radii.md,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: colors.primaryDark,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.18,
    shadowRadius: 10,
    elevation: 3,
  },
  brandMarkText: {
    color: colors.surface,
    fontSize: 15,
    fontWeight: '800',
  },
  brandName: {
    color: colors.ink,
    fontSize: 17,
    fontWeight: '800',
  },
  brandCaption: {
    marginTop: 3,
    color: colors.muted,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1,
  },
  heading: {
    gap: spacing.sm,
    paddingTop: spacing.lg,
  },
  title: {
    color: colors.ink,
    fontSize: 30,
    fontWeight: '800',
    lineHeight: 36,
  },
  description: {
    color: colors.muted,
    fontSize: 15,
    lineHeight: 22,
  },
  form: {
    gap: spacing.md,
  },
});
