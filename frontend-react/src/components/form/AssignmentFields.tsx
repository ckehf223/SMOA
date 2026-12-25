import type { Assignment } from '../../hooks/useAssignment';
import { districtKey } from '../../lib/districts';
import { Field, Select } from '../ui/basic';
import { DateInput } from '../ui/DateInput';

export function AssignmentFields({ value, dateLabel, districtLabel, employeeLabel, min, max, className, onDate }: { value: Assignment; dateLabel: string; districtLabel: string; employeeLabel: string; min?: string; max?: string; className: string; onDate?: (date: string) => void }) {
  return <div className={className}><Field label={dateLabel}><DateInput label={dateLabel} value={value.date} min={min} max={max} required onChange={date => { value.set({ date }); onDate?.(date); }} /></Field>
    <Field label={districtLabel}><Select value={value.district} required options={[['', '구역 선택'], ...value.districts.map(row => [districtKey(row), row.name] as const)]} onValue={district => value.set({ district })} /></Field>
    <Field label={employeeLabel}><Select value={value.employee} required disabled={!value.ready} options={[['', '인도자 선택'], ...value.employees.map(row => [String(row.id), row.name + (row.className ? ' · ' + row.className : '')] as const)]} onValue={employee => value.set({ employee })} /></Field></div>;
}
