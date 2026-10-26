import { fireEvent, render, screen } from '@testing-library/react-native';
import { describe, expect, it, jest } from '@jest/globals';
import { InlineNotice } from './InlineNotice';
import { PrimaryButton } from './PrimaryButton';

describe('foundation components', () => {
  it('shows an informational notice without loading app data', async () => {
    await render(
      <InlineNotice
        title="Foundation stage"
        message="Authentication is not enabled yet."
      />,
    );

    expect(screen.getByText('Foundation stage')).toBeTruthy();
    expect(screen.getByText('Authentication is not enabled yet.')).toBeTruthy();
  });

  it('calls the supplied action when its button is pressed', async () => {
    const onPress = jest.fn();
    await render(<PrimaryButton label="Open details" onPress={onPress} />);

    fireEvent.press(screen.getByRole('button', { name: 'Open details' }));

    expect(onPress).toHaveBeenCalledTimes(1);
  });
});