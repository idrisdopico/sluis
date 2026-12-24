import { describe, expect, it } from 'vitest';

import { detailsOption } from '../../src/cli/details-option';

describe('detailsOption', () => {
  it('takes the text after --details whole, wherever it stands', () => {
    expect(detailsOption(['Why so slow', '--details', 'line one\nline two'])).toEqual({ rest: ['Why so slow'], details: 'line one\nline two' });
    expect(detailsOption(['--details', 'first', 'typed'])).toEqual({ rest: ['typed'], details: 'first' });
  });

  it('leaves the arguments alone without it, and drops a --details with nothing after it', () => {
    expect(detailsOption(['Why', 'so', 'slow'])).toEqual({ rest: ['Why', 'so', 'slow'] });
    expect(detailsOption(['typed', '--details'])).toEqual({ rest: ['typed'] });
  });
});
