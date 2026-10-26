import { NavigationContainer } from '@react-navigation/native';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react-native';
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { apiRequest } from '../api/client';
import { RootNavigator } from '../navigation/RootNavigator';

jest.mock('../api/client', () => ({ apiRequest: jest.fn() }));

const request = jest.mocked(apiRequest);

async function renderApp() {
  return render(
    <NavigationContainer>
      <RootNavigator />
    </NavigationContainer>,
  );
}

async function press(element: Parameters<typeof fireEvent.press>[0]) {
  await act(async () => {
    fireEvent.press(element);
  });
}

async function changeText(
  element: Parameters<typeof fireEvent.changeText>[0],
  value: string,
) {
  await act(async () => {
    fireEvent.changeText(element, value);
  });
}

afterEach(() => {
  cleanup();
  request.mockReset();
});

describe('mobile authentication screens', () => {
  it('navigates between the existing home screen and registration', async () => {
    await renderApp();

    await press(screen.getByRole('button', { name: 'Create an account' }));

    expect(await screen.findByText('Create your library account')).toBeTruthy();
    expect(screen.getByLabelText('Full name')).toBeTruthy();
    expect(screen.getByLabelText('Confirm password')).toBeTruthy();

    await press(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Sign in to your library account')).toBeTruthy();
  });

  it('registers with the backend contract and verifies the returned account', async () => {
    request
      .mockResolvedValueOnce({ user_id: 42 } as never)
      .mockResolvedValueOnce({ message: 'Email verified successfully' } as never);
    await renderApp();
    await press(screen.getByRole('button', { name: 'Create an account' }));
    await screen.findByText('Create your library account');

    await changeText(screen.getByLabelText('Full name'), 'Avery Reader');
    await changeText(screen.getByLabelText('Email address'), 'avery@example.com');
    await changeText(screen.getByLabelText('Password'), 'strong-password');
    await changeText(screen.getByLabelText('Confirm password'), 'strong-password');
    await press(screen.getByRole('button', { name: 'Create account' }));

    expect(await screen.findByText('Verify your email')).toBeTruthy();
    expect(request).toHaveBeenNthCalledWith(1, '/auth/register', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({
        full_name: 'Avery Reader',
        email: 'avery@example.com',
        password: 'strong-password',
      }),
    }));

    await changeText(screen.getByLabelText('Verification code'), '123456');
    await press(screen.getByRole('button', { name: 'Verify email' }));
    expect(await screen.findByText('Email verified successfully')).toBeTruthy();
    expect(request).toHaveBeenNthCalledWith(2, '/auth/verify-email', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ user_id: 42, code: '123456' }),
    }));
  });

  it('routes an unverified login to email verification', async () => {
    request.mockResolvedValueOnce({ user_id: 7, verification_required: true } as never);
    await renderApp();
    await press(screen.getByRole('button', { name: 'Sign in' }));
    await screen.findByText('Sign in to your library account');
    await changeText(screen.getByLabelText('Email address'), 'reader@example.com');
    await changeText(screen.getByLabelText('Password'), 'password');
    await press(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByText('Verify your email')).toBeTruthy();
    expect(request).toHaveBeenCalledWith('/auth/login', expect.objectContaining({
      body: JSON.stringify({ email: 'reader@example.com', password: 'password' }),
    }));
  });

  it('keeps verified login on the separate OTP flow and uses the existing session endpoint', async () => {
    request
      .mockResolvedValueOnce({ user_id: 19, verification_required: false } as never)
      .mockResolvedValueOnce({
        user: { user_id: 19, full_name: 'Sam Reader', email: 'sam@example.com', role: 'student' },
      } as never)
      .mockResolvedValueOnce({
        user: { full_name: 'Sam Reader', role: 'student' },
        stats: { books_available: 12, active_borrowings: 1, due_soon: 0, overdue: 0, registered_accounts: null },
      } as never)
      .mockResolvedValueOnce({ books: [] } as never)
      .mockResolvedValueOnce({ categories: [] } as never)
      .mockResolvedValueOnce({ user: { role: 'student' } } as never);
    await renderApp();
    await press(screen.getByRole('button', { name: 'Sign in' }));
    await screen.findByText('Sign in to your library account');
    await changeText(screen.getByLabelText('Email address'), 'sam@example.com');
    await changeText(screen.getByLabelText('Password'), 'password');
    await press(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByText('Confirm your sign-in')).toBeTruthy();
    await changeText(screen.getByLabelText('Login code'), '654321');
    await press(screen.getByRole('button', { name: 'Verify and sign in' }));

    expect(await screen.findByText('Library at a glance')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Browse books/ })).toBeTruthy();
    await press(screen.getByRole('button', { name: /Browse books/ }));
    expect(await screen.findByText('Find your next read')).toBeTruthy();
    expect(request).toHaveBeenNthCalledWith(2, '/auth/verify-otp', expect.objectContaining({
      body: JSON.stringify({ user_id: 19, code: '654321' }),
    }));
  });
});
