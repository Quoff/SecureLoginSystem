import { StyleSheet, Text, View } from 'react-native';
import { colors, radii, spacing } from '../theme/tokens';

type InlineNoticeProps = {
  title: string;
  message: string;
  tone?: 'info' | 'warning';
};

export function InlineNotice({ title, message, tone = 'info' }: InlineNoticeProps) {
  const warning = tone === 'warning';

  return (
    <View
      accessibilityRole="summary"
      style={[styles.notice, warning ? styles.warning : styles.info]}
    >
      <Text style={[styles.title, warning && styles.warningText]}>{title}</Text>
      <Text style={[styles.message, warning && styles.warningText]}>{message}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  notice: {
    padding: spacing.md,
    gap: spacing.xs,
    borderRadius: radii.sm,
    borderWidth: 1,
  },
  info: {
    backgroundColor: colors.accentSoft,
    borderColor: colors.accent,
  },
  warning: {
    backgroundColor: colors.warningSoft,
    borderColor: '#E6B3A6',
  },
  title: {
    color: colors.ink,
    fontSize: 14,
    fontWeight: '700',
  },
  message: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 20,
  },
  warningText: {
    color: colors.warning,
  },
});