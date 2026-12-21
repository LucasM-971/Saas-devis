import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { ChatThread } from './ChatThread';

it('réserve le clavier au choix courant et conserve la saisie libre', async () => {
  const user = userEvent.setup();
  const onSend = vi.fn();
  const props = {
    messages: [
      { id: '1', role: 'bot' as const, content: 'Travaux ?', buttons: ['Murs'] },
      { id: '2', role: 'user' as const, content: 'Murs' },
      { id: '3', role: 'bot' as const, content: 'Lieu ?', buttons: ['Salon'] },
    ],
    onInput: vi.fn(), onSend, input: 'Cuisine',
  };
  const { rerender } = render(<ChatThread {...props} busy />);
  expect(screen.getByText('Salon')).toBeDisabled();
  rerender(<ChatThread {...props} busy={false} />);
  expect(screen.getByRole('button', { name: 'Murs' })).toBeDisabled();
  await user.tab();
  expect(screen.getByText('Salon')).toHaveFocus();
  await user.keyboard('{Enter}');
  expect(onSend).toHaveBeenCalledWith('Salon');
  await user.click(screen.getByRole('textbox'));
  await user.keyboard('{Enter}');
  expect(onSend).toHaveBeenLastCalledWith('Cuisine');
  rerender(<ChatThread {...props} busy={false} inputDisabled />);
  expect(screen.getByText('Salon')).toBeDisabled();
});
