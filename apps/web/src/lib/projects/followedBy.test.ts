import { describe, expect, it } from 'vitest';
import { followedByMap, splitAccountIds } from './followedBy';

const projects = [
  { id: 'trading', name: 'Trading', accounts: [{ id: 'schwab' }, { id: 'apex' }] },
  { id: 'cars', name: 'Cars' },
  { id: 'holdings', name: 'Fidelity holdings', accounts: [{ id: 'fidelity' }] },
];

describe('followedByMap', () => {
  it('maps every followed account to the project that follows it', () => {
    const m = followedByMap(projects);
    expect(m.get('schwab')).toEqual({ projectId: 'trading', projectName: 'Trading' });
    expect(m.get('fidelity')).toEqual({ projectId: 'holdings', projectName: 'Fidelity holdings' });
    expect(m.has('nothing')).toBe(false);
  });

  it('leaves out the project being edited, whose own accounts are not a move', () => {
    const m = followedByMap(projects, 'trading');
    expect(m.has('schwab')).toBe(false);
    expect(m.has('fidelity')).toBe(true);
  });
});

describe('splitAccountIds', () => {
  it('links free accounts and moves the ones another project follows', () => {
    const split = splitAccountIds(['schwab', 'new-ira', 'fidelity'], followedByMap(projects));
    expect(split.link).toEqual(['new-ira']);
    expect(split.move).toEqual([
      { accountId: 'schwab', fromProjectId: 'trading', fromProjectName: 'Trading' },
      { accountId: 'fidelity', fromProjectId: 'holdings', fromProjectName: 'Fidelity holdings' },
    ]);
  });

  it('is all links when nothing is followed elsewhere', () => {
    expect(splitAccountIds(['a', 'b'], new Map())).toEqual({ link: ['a', 'b'], move: [] });
  });
});
