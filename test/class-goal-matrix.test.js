import test from 'node:test';
import assert from 'node:assert/strict';
import { classGoalMatrix } from '../frontend/assets/modules/class-goal-matrix.js';

const options = ['3B', '0B', '2B', '1B', '기타'].map(value => ({ value, label: value.replace('B', '반') }));
const metrics = [{ key: 'findings', label: '찾B' }, { key: 'manpik', label: '만픽' }, { key: 'activities', label: '활동' }];

test('class goal matrix uses three class rows, stage order, and distinct missing cells', () => {
  const result = classGoalMatrix([
    { className: '3반', stage: '만픽', target: 8, actual: 4 },
    { className: '1반', stage: '찾B', target: 10, actual: 15 },
    { className: '0반', stage: '찾B', target: 999, actual: 999 },
  ], options, '', metrics);
  assert.deepEqual(result.stages, ['찾B', '만픽']);
  assert.deepEqual(result.rows.map(row => row.className), ['1반', '2반', '3반']);
  assert.deepEqual(result.rows[0].cells, [{ target: 10, actual: 15, rate: 150 }, { target: null, actual: null, rate: null }]);
  assert.deepEqual(result.rows[2].cells[1], { target: 8, actual: 4, rate: 50 });
});

test('class filter and allowed options constrain matrix rows', () => {
  const goals = [{ className: '1반', stage: '찾B', target: 10, actual: 5 }];
  assert.deepEqual(classGoalMatrix(goals, options, '2B', metrics).rows.map(row => row.className), ['2반']);
  assert.equal(classGoalMatrix(goals, options.filter(option => option.value === '2B'), '', metrics).hasGoals, false);
  assert.deepEqual(classGoalMatrix(goals, options, '__unclassified__', metrics).rows, []);
});

test('zero targets and zero actuals differ from missing goals without infinite rates', () => {
  const result = classGoalMatrix([
    { className: '1반', stage: '찾B', target: 0, actual: 3 },
    { className: '2반', stage: '찾B', target: 5, actual: 0 },
  ], options, '', metrics);
  assert.deepEqual(result.rows.map(row => row.cells[0]), [
    { target: 0, actual: 3, rate: null }, { target: 5, actual: 0, rate: 0 }, { target: null, actual: null, rate: null },
  ]);
});

test('configured class labels and goal stage labels are preserved when pivoting', () => {
  const result = classGoalMatrix([{ className: '첫째반', stage: '수강신청서', target: 4, actual: 3 }],
    [{ value: '1B', label: '첫째반' }], '', metrics);
  assert.deepEqual(result.stages, ['수강신청서']);
  assert.deepEqual(result.rows, [{ className: '1반', cells: [{ target: 4, actual: 3, rate: 75 }] }]);
  assert.deepEqual(classGoalMatrix([], options, '', metrics).stages, ['찾B', '만픽']);
});
