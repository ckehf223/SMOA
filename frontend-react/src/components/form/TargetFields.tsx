import type { ReactNode } from 'react';
import type { Row } from '../../types/common';
import { Field, Select, type Option } from '../ui/basic';
import { FormDate } from './FormDate';

export const milestones = [['manpikDate', '만픽일'], ['findADate', '찾A일'], ['habBDate', '합B일'], ['habADate', '합A(육따)일'], ['youngTtaDate', '영따일'], ['bokshinDate', '복신일'], ['cardReceivedDate', '신카접수일'], ['centerRegisteredDate', '센터등록일']] as const;
const named = (names: string[]): Row[] => names.map(name => ({ code: name, name }));
export const codeOptions = (rows: Row[] | undefined, value: string): Option[] => { const pairs = (rows ?? []).map(row => [String(row.code ?? row.id), row.name] as const); return [['', '미입력'], ...pairs, ...(value && !pairs.some(([code]) => code === value) ? [[value, value] as const] : [])]; };

/** 대상자 등록과 신청 재상신이 함께 쓰는 입력 항목. */
export function TargetInformation({ person, options, maskedPhone }: { person: Row; options: Row; maskedPhone?: boolean }): ReactNode {
  const text = (name: string, label: string, attributes: Record<string, unknown> = {}) => <Field label={label}><input name={name} defaultValue={person[name] ?? ''} {...attributes} /></Field>;
  const choice = (name: string, label: string, rows?: Row[], fallback: string[] = []) => <Field label={label}><Select name={name} defaultValue={person[name] || ''} options={codeOptions(rows?.length ? rows : named(fallback), person[name] || '')} /></Field>;
  return <>{text('foundTime', '시간', { type: 'time' })}{choice('type1', '분류1', options.type1)}{choice('type2', '분류2', options.type2, ['노방', '소셜링', '온라인', '세미나', '기타'])}
    {text('place', '찾기 장소', { maxLength: 80 })}{text('tool', '사용 도구', { maxLength: 100 })}{text('name', '대상자명 *', { required: true, maxLength: 100 })}
    {maskedPhone ? <Field label="연락처 뒤 4자리"><input value={person.phoneLast4 || ''} readOnly aria-label="연락처 뒤 4자리" /></Field> : text('phone', '휴대폰 번호', { type: 'tel', autoComplete: 'off', maxLength: 30 })}
    {choice('gender', '성별', options.genders, ['남', '여', '기타'])}{text('age', '나이', { maxLength: 50 })}{text('residence', '거주지', { maxLength: 120 })}</>;
}
export function Milestones({ person = {}, limits }: { person?: Row; limits: (key: string) => { min?: string; max?: string; readOnly?: boolean } }) {
  return <fieldset className="target-editor-milestones"><legend>단계별 최초 도달일</legend><div className="grid2">{milestones.map(([key, label]) => <Field key={key} label={label}><FormDate name={key} label={label} initial={person[key] || ''} {...limits(key)} /></Field>)}</div></fieldset>;
}
