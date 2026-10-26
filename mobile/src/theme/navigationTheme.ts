import { DefaultTheme } from '@react-navigation/native';
import { colors } from './tokens';

export const navigationTheme = {
  ...DefaultTheme,
  colors: {
    ...DefaultTheme.colors,
    background: colors.canvas,
    card: colors.canvas,
    text: colors.ink,
    primary: colors.primary,
    border: colors.line,
    notification: colors.accent,
  },
};