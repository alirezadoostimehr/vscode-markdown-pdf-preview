import {strict as assert} from 'node:assert';
import {test} from 'node:test';

import {LineMap} from '../src/viewer/line_map';

void test('interpolate wrapped lines and gaps in both directions', () => {
  const map = new LineMap(
    [
      {line: 0, top: 20},
      {line: 1, top: 60},
      {line: 4, top: 240},
      {line: 5, top: 260},
    ],
    6,
    300,
  );
  assert.equal(map.top(2), 120);
  assert.equal(map.top(4.5), 250);
  assert.equal(map.line(250), 4.5);
  assert.equal(map.hit(225), 1);
  assert.equal(map.hit(241), 4);
  assert.equal(map.hit(400), 5);
});

void test('handle shared baselines, duplicate blocks and an empty file', () => {
  const map = new LineMap(
    [
      {line: 1, top: 20},
      {line: 1, top: 23},
      {line: 2, top: 19},
      {line: 3, top: 40},
    ],
    4,
    60,
  );
  assert.equal(map.top(1), 20);
  assert.equal(map.top(2), 20);
  assert.equal(map.line(30), 2.5);
  assert.equal(map.hit(0), 1);
  const empty = new LineMap([], 1, 0);
  assert.equal(empty.top(0), 0);
  assert.equal(empty.hit(0), 0);
});
