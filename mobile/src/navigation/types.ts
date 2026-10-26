export type RootStackParamList = {
  Home: undefined;
  FoundationDetails: undefined;
  Login: { email?: string; notice?: string } | undefined;
  Register: undefined;
  EmailVerification: {
    userId: number;
    email: string;
    debugCode?: string;
  };
  LoginOtp: { userId: number; debugCode?: string };
  Dashboard: undefined;
  Books: undefined;
  Borrowings: undefined;
  Users: undefined;
};
