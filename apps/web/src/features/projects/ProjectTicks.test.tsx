import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import type { ProjectDetailDto, ProjectStepDto, ProjectSupplyDto } from '@chores/shared';
import { ApiError, api } from '@/lib/apiClient';
import { renderApp } from '@/test/render';
import { useProject } from './api';
import { StepsSection } from './StepsSection';
import { SuppliesSection } from './SuppliesSection';

// Each step has a timer button, which needs the running timers. Not what is tested here.
vi.mock('./TimeButton', () => ({ TimeButton: () => null }));

const step = (id: string, name: string, done = false) =>
  ({
    id,
    name,
    projectId: 'p1',
    notes: null,
    estimatedMinutes: null,
    trackedMinutes: 0,
    plannedOn: null,
    subProjectId: null,
    memberIds: [],
    tagIds: [],
    done,
  }) as unknown as ProjectStepDto;

const supply = (id: string, name: string, have = false) =>
  ({
    id,
    name,
    projectId: 'p1',
    stepId: null,
    quantity: null,
    store: null,
    notes: null,
    costCents: null,
    have,
  }) as unknown as ProjectSupplyDto;

/** The project with its first step and supply ticked, or with nothing ticked. */
const projectWith = (ticked: boolean) =>
  ({
    id: 'p1',
    name: 'Homelab',
    archivedAt: null,
    isTemplate: false,
    stepCount: 2,
    stepsDone: ticked ? 1 : 0,
    steps: [step('s1', 'Rack', ticked), step('s2', 'Cables')],
    supplies: [supply('u1', 'Screws', ticked), supply('u2', 'Labels')],
  }) as unknown as ProjectDetailDto;

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

const refusal = new ApiError(409, 'CONFLICT', 'It could not be saved.');

afterEach(() => vi.restoreAllMocks());

describe.each([
  {
    list: 'StepsSection',
    Section: StepsSection,
    first: 'Rack done',
    second: 'Cables done',
    count: (n: number) => `${n} of 2 done`,
    reply: step('s1', 'Rack', true),
  },
  {
    list: 'SuppliesSection',
    Section: SuppliesSection,
    first: 'Got Screws',
    second: 'Got Labels',
    count: (n: number) => `${n} of 2 got`,
    reply: supply('u1', 'Screws', true),
  },
])('ticks in $list', ({ Section, first, second, count, reply }) => {
  const box = (name: string) => screen.getByRole('checkbox', { name });

  /** The section on a page that loads its project, as the real one does. */
  async function renderPage() {
    const fetchProject = vi.fn(() => Promise.resolve(projectWith(false)));
    vi.spyOn(api, 'get').mockImplementation((path: string) =>
      path === '/projects/p1' ? (fetchProject() as Promise<never>) : Promise.resolve([] as never),
    );
    function Page() {
      const { data } = useProject('p1');
      return data ? <Section project={data} /> : null;
    }
    renderApp(<Page />);
    await screen.findByText(count(0));
    return fetchProject;
  }

  it('show in the press itself, before the server answers', () => {
    vi.spyOn(api, 'patch').mockReturnValue(new Promise(() => {}));
    renderApp(<Section project={projectWith(false)} />);

    // fireEvent does not wait, so this is what the person sees straight after a press.
    fireEvent.click(box(first));
    expect(box(first)).toBeChecked();
    expect(screen.getByText(count(1))).toBeInTheDocument();

    fireEvent.click(box(second));
    expect(box(first)).toBeChecked();
    expect(box(second)).toBeChecked();
    expect(screen.getByText(count(2))).toBeInTheDocument();

    fireEvent.click(box(first));
    expect(box(first)).not.toBeChecked();
    expect(screen.getByText(count(1))).toBeInTheDocument();
  });

  it('stay put from the press until the project has been fetched again', async () => {
    const fetchProject = await renderPage();
    const saved = deferred<typeof reply>();
    const refetched = deferred<ProjectDetailDto>();
    vi.spyOn(api, 'patch').mockReturnValue(saved.promise);
    fetchProject.mockReturnValue(refetched.promise);

    fireEvent.click(box(first));
    // Every redraw from here on, so a tick that goes away for a moment is caught.
    const seen = new Set<boolean>();
    const observer = new MutationObserver(() => seen.add(screen.queryByText(count(1)) !== null));
    observer.observe(document.body, { subtree: true, childList: true, characterData: true });

    const settle = () => new Promise((resolve) => setTimeout(resolve, 50));
    saved.resolve(reply);
    await waitFor(() => expect(fetchProject).toHaveBeenCalledTimes(2));
    await settle();
    expect(box(first)).toBeChecked();

    refetched.resolve(projectWith(true));
    await settle();
    expect(box(first)).toBeChecked();
    expect(screen.getByText(count(1))).toBeInTheDocument();
    observer.disconnect();
    expect(seen).not.toContain(false);
  });

  it('follow the project again once saved, such as when someone else unticks it', async () => {
    const fetchProject = await renderPage();
    vi.spyOn(api, 'patch').mockResolvedValue(reply);

    fireEvent.click(box(first));
    expect(box(first)).toBeChecked();
    // By the time the project is fetched again, the tick has been taken back.
    await waitFor(() => expect(fetchProject).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(box(first)).not.toBeChecked());
    expect(screen.getByText(count(0))).toBeInTheDocument();
  });

  it('are undone with a message for each one the server refuses', async () => {
    vi.spyOn(api, 'patch').mockRejectedValue(refusal);
    renderApp(<Section project={projectWith(false)} />);

    fireEvent.click(box(first));
    fireEvent.click(box(second));
    expect(screen.getByText(count(2))).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText(count(0))).toBeInTheDocument());
    expect(box(first)).not.toBeChecked();
    expect(box(second)).not.toBeChecked();
    expect((await screen.findAllByText('It could not be saved.')).length).toBeGreaterThan(0);
  });

  it('keep the latest press when an earlier one on the same box is answered', async () => {
    const earlier = deferred<typeof reply>();
    vi.spyOn(api, 'patch')
      .mockReturnValueOnce(earlier.promise)
      .mockReturnValue(new Promise(() => {}));
    renderApp(<Section project={projectWith(true)} />);

    fireEvent.click(box(first));
    fireEvent.click(box(first));
    fireEvent.click(box(first));
    expect(box(first)).not.toBeChecked();
    earlier.reject(refusal);
    await screen.findByText('It could not be saved.');
    expect(box(first)).not.toBeChecked();
  });
});
