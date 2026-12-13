import assert from 'node:assert/strict';
import test from 'node:test';
import { cumulativeExportScope } from '../frontend/assets/modules/daily-cumulative-export-scope.js';

test('a cumulative export always sends the same single report day for both API bounds', () => {
  assert.deepEqual(cumulativeExportScope('2026-12-13'),{from:'2026-12-13',to:'2026-12-13',regionCode:'',districtCode:''});
  assert.deepEqual(cumulativeExportScope('2026-12-14','["L3","G2"]'),{from:'2026-12-14',to:'2026-12-14',regionCode:'L3',districtCode:'G2'});
  assert.deepEqual(cumulativeExportScope('2026-12-15','["L3",""]'),{from:'2026-12-15',to:'2026-12-15',regionCode:'L3',districtCode:''});
});

test('an empty, invalid or multi-day value cannot silently become a cumulative period', () => {
  for (const value of ['',null,'2026-02-30','2026-13-01','2026-12-13/2026-12-14','2026-12-13T09:00'])
    assert.throws(()=>cumulativeExportScope(value),/일보 일자/);
  assert.equal(cumulativeExportScope('2028-02-29').from,'2028-02-29');
  for (const value of ['bad','null','["L3","G1","G2"]','["L3",null]'])
    assert.throws(()=>cumulativeExportScope('2026-12-13',value),/반영 범위/);
});
