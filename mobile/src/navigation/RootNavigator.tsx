import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { BooksScreen } from '../screens/BooksScreen';
import { BorrowingsScreen } from '../screens/BorrowingsScreen';
import { DashboardScreen } from '../screens/DashboardScreen';
import { EmailVerificationScreen } from '../screens/EmailVerificationScreen';
import { FoundationDetailsScreen } from '../screens/FoundationDetailsScreen';
import { HomeScreen } from '../screens/HomeScreen';
import { LoginOtpScreen } from '../screens/LoginOtpScreen';
import { LoginScreen } from '../screens/LoginScreen';
import { RegisterScreen } from '../screens/RegisterScreen';
import { UsersScreen } from '../screens/UsersScreen';
import { colors } from '../theme/tokens';
import type { RootStackParamList } from './types';

const Stack = createNativeStackNavigator<RootStackParamList>();

export function RootNavigator() {
  return (
    <Stack.Navigator
      initialRouteName="Home"
      screenOptions={{
        contentStyle: { backgroundColor: colors.canvas },
        headerShadowVisible: false,
        headerStyle: { backgroundColor: colors.canvas },
        headerTintColor: colors.ink,
        headerTitleStyle: { fontWeight: '700' },
      }}
    >
      <Stack.Screen
        name="Home"
        component={HomeScreen}
        options={{ headerShown: false }}
      />
      <Stack.Screen
        name="FoundationDetails"
        component={FoundationDetailsScreen}
        options={{ title: 'Project foundation' }}
      />
      <Stack.Screen name="Login" component={LoginScreen} options={{ headerShown: false }} />
      <Stack.Screen name="Register" component={RegisterScreen} options={{ headerShown: false }} />
      <Stack.Screen
        name="EmailVerification"
        component={EmailVerificationScreen}
        options={{ headerShown: false }}
      />
      <Stack.Screen name="LoginOtp" component={LoginOtpScreen} options={{ headerShown: false }} />
      <Stack.Screen name="Dashboard" component={DashboardScreen} options={{ headerShown: false, gestureEnabled: false }} />
      <Stack.Screen name="Books" component={BooksScreen} options={{ title: 'Book collection' }} />
      <Stack.Screen name="Borrowings" component={BorrowingsScreen} options={{ title: 'Borrowing activity' }} />
      <Stack.Screen name="Users" component={UsersScreen} options={{ title: 'Manage users' }} />
    </Stack.Navigator>
  );
}
