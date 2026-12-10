import { describe, expect, it } from 'vitest';

import { tabsToClose } from '../../app/close-after-move';
import type { Moved } from '../../app/close-after-move';
import type { TabView } from '../../src/domains/status';

const WORKING = { waiting: false };
const STOPPED = { waiting: true, stopped: true as const };
const ASKED = { waiting: true, message: 'Claude needs your permission to use Bash' };

function tab(ticket: string, session: TabView['session']): TabView {
  return {
    task: { ticket, stage: 'ready', finished: false } as TabView['task'],
    title: ticket,
    workspace: ticket,
    windows: [],
    current: false,
    status: 'working',
    detail: '',
    ...(session !== undefined ? { session } : {}),
  };
}

describe('closing a tab after Move', () => {
  it('closes a moved tab once its agent worked on and then stopped', () => {
    const moved: Moved = new Map([['ABC-1', false]]);

    expect(tabsToClose(moved, [tab('ABC-1', WORKING)])).toEqual({ close: [], forget: [] });
    expect(tabsToClose(moved, [tab('ABC-1', STOPPED)])).toEqual({ close: ['ABC-1'], forget: [] });
  });

  it('keeps a moved tab open while its agent only asks something', () => {
    const moved: Moved = new Map([['ABC-1', true]]);

    expect(tabsToClose(moved, [tab('ABC-1', ASKED)])).toEqual({ close: [], forget: [] });
    expect(tabsToClose(moved, [tab('ABC-1', STOPPED)])).toEqual({ close: ['ABC-1'], forget: [] });
  });

  it('does not close on a stop left over from before the move', () => {
    expect(tabsToClose(new Map([['ABC-1', false]]), [tab('ABC-1', STOPPED)])).toEqual({ close: [], forget: [] });
  });

  it('waits for a session it has not heard from, and forgets a tab that is already gone', () => {
    const moved: Moved = new Map([['ABC-1', true], ['ABC-3', true]]);

    expect(tabsToClose(moved, [tab('ABC-1', undefined)])).toEqual({ close: [], forget: ['ABC-3'] });
  });

  it('leaves tabs alone that were never moved', () => {
    expect(tabsToClose(new Map(), [tab('ABC-1', STOPPED)])).toEqual({ close: [], forget: [] });
  });
});
