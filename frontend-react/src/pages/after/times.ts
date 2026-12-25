export interface TimeRange { start: string; end: string }
/** 1530, 15:30, 930 을 15:30, 15:30, 09:30 으로 읽는다. 잘못된 시각은 빈 문자열. */
export function clockText(value: string): string {
  const match = /^([0-9]{1,2}):?([0-5][0-9])$/.exec(value);
  return match && Number(match[1]) <= 23 ? `${match[1].padStart(2, '0')}:${match[2]}` : '';
}
export function readTimeRanges(ranges: TimeRange[]): TimeRange[] {
  return ranges.map(range => {
    const start = clockText(range.start), end = clockText(range.end);
    if (!start || !end) throw new Error('00:00부터 23:59 사이의 시간을 입력해 주세요.');
    if (start >= end) throw new Error('종료시간은 시작시간보다 늦어야 합니다.');
    return { start, end };
  });
}
