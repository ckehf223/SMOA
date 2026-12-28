/** 자동 복사가 차단되면 화면에 남아 있는 같은 미리보기만 선택한다. */
export async function copyCallingText(text: string, area: HTMLTextAreaElement | null): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    if (!area?.isConnected || area.value !== text) return false;
    area.focus({ preventScroll: true });
    area.select();
    try { return document.execCommand('copy'); } catch { return false; }
  }
}
