import { useState } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Menu } from './Menu';
import { Sheet } from './Sheet';

function Example() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open directly
      </button>
      <Menu
        label="More for the example"
        items={[{ label: 'Open from the menu', onSelect: () => setOpen(true) }]}
      />
      <Sheet open={open} onOpenChange={setOpen} title="A sheet">
        <button type="button" onClick={() => setOpen(false)}>
          Finish
        </button>
      </Sheet>
    </>
  );
}

describe('Sheet', () => {
  it('gives focus back to the button that opened it', async () => {
    const user = userEvent.setup();
    render(<Example />);
    const opener = screen.getByRole('button', { name: 'Open directly' });
    await user.click(opener);
    expect(await screen.findByRole('dialog', { name: 'A sheet' })).toBeInTheDocument();

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(opener).toHaveFocus();
  });

  it('gives focus back to the menu button when it was opened from a menu', async () => {
    const user = userEvent.setup();
    render(<Example />);
    const menuButton = screen.getByRole('button', { name: 'More for the example' });
    await user.click(menuButton);
    await user.click(await screen.findByRole('menuitem', { name: 'Open from the menu' }));
    expect(await screen.findByRole('dialog', { name: 'A sheet' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Finish' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(menuButton).toHaveFocus();
  });

  it('has a name, and a close button with a name', async () => {
    const user = userEvent.setup();
    render(<Example />);
    await user.click(screen.getByRole('button', { name: 'Open directly' }));
    const dialog = await screen.findByRole('dialog', { name: 'A sheet' });
    expect(dialog).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});
