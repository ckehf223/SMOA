import { useState, type ComponentProps } from 'react';
import { DateInput } from '../ui/DateInput';

/** 저장할 때 폼에서 값을 읽는 날짜 입력. */
export function FormDate({ initial = '', ...rest }: { initial?: string } & Omit<ComponentProps<typeof DateInput>, 'value' | 'onChange'>) {
  const [value, setValue] = useState(initial);
  return <DateInput {...rest} value={value} onChange={setValue} />;
}
