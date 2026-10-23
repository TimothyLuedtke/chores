import { screen } from '@testing-library/react';
import { renderApp } from '@/test/render';
import { PageHeader } from './Page';

describe('PageHeader', () => {
  it('can show the app’s mark on a phone in place of the title, still named for screen readers', () => {
    const { container } = renderApp(<PageHeader title="Chores" brandOnPhone />);
    const heading = screen.getByRole('heading', { level: 1 });
    // Both are there; the screen size decides which shows.
    expect(heading.querySelector('.sm\\:hidden svg')).toBeInTheDocument();
    expect(heading.querySelector('.sm\\:hidden .sr-only')).toHaveTextContent('Chores');
    expect(heading.querySelector('.hidden.sm\\:inline')).toHaveTextContent('Chores');
    expect(document.title).toBe('Chores – Chores');
    // Each mark clips with its own id, so a hidden copy elsewhere cannot hide it.
    const clip = container.querySelector('clipPath')?.id;
    expect(clip).toMatch(/^brand-dish-[\w-]+$/);
    expect(container.querySelector(`[clip-path="url(#${clip})"]`)).toBeInTheDocument();
  });

  it('shows the title as words everywhere otherwise', () => {
    renderApp(<PageHeader title="Reports" />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Reports');
    expect(screen.getByRole('heading', { level: 1 }).querySelector('svg')).toBeNull();
  });
});
