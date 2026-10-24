import type { ProjectStepDto } from '@chores/shared';
import { stepRows, stepRowsValid, stepsBody, stepsChanged, type StepRow } from './StepsEditor';

function step(id: string, name: string, estimatedMinutes: number | null): ProjectStepDto {
  return {
    id,
    projectId: 'p',
    name,
    notes: null,
    estimatedMinutes,
    plannedOn: null,
    position: 0,
    areaId: null,
    tagIds: [],
    memberIds: [],
    done: false,
    doneAt: null,
    doneByMemberId: null,
    subProjectId: null,
    trackedMinutes: 0,
  };
}

const initial = stepRows([step('a', 'Tape', 20), step('b', 'Paint', null)]);
const blank: StepRow = {
  key: 'new-1',
  name: '  ',
  minutes: '',
  plannedOn: '',
  done: false,
  trackedMinutes: 0,
};

describe('the steps editor', () => {
  it('sends the steps in order, new ones without an id, and drops blank new rows', () => {
    const [tape, paint] = initial as [StepRow, StepRow];
    const rows: StepRow[] = [
      { ...paint, name: ' First coat ', minutes: '45' },
      {
        key: 'new-2',
        name: 'Second coat',
        minutes: '',
        plannedOn: '',
        done: false,
        trackedMinutes: 0,
      },
      blank,
    ];
    expect(stepsBody(rows, [tape])).toEqual({
      steps: [
        { id: 'b', name: 'First coat', estimatedMinutes: 45, plannedOn: null },
        { name: 'Second coat', estimatedMinutes: null, plannedOn: null },
      ],
      removeStepIds: ['a'],
    });
  });

  it('knows when nothing changed, so nothing is sent', () => {
    expect(stepsChanged(initial, [], initial)).toBe(false);
    expect(stepsChanged(initial.toReversed(), [], initial)).toBe(true);
    expect(stepsChanged(initial.slice(1), initial.slice(0, 1), initial)).toBe(true);
    expect(stepsChanged([...initial, blank], [], initial)).toBe(true);
    const [tape] = initial as [StepRow];
    expect(
      stepsChanged([{ ...tape, plannedOn: '2026-11-01' }, ...initial.slice(1)], [], initial),
    ).toBe(true);
  });

  it('needs a name on existing steps and whole minutes', () => {
    const [tape] = initial as [StepRow];
    expect(stepRowsValid([...initial, blank])).toBe(true);
    expect(stepRowsValid([{ ...tape, name: '' }])).toBe(false);
    expect(stepRowsValid([{ ...tape, minutes: '1.5' }])).toBe(false);
  });
});
