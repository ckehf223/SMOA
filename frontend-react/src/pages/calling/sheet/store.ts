import { callsChanged, createNotionAutosave, replaceWorksheetRow } from '@legacy/calling-notion-autosave.js';
import { inlineSheetNotes } from '@legacy/calling-sheet-state.js';
import { useSyncExternalStore } from 'react';
import { api, errorMessage } from '../../../api/client';
import { toast } from '../../../components/ui/toast';
import type { Row } from '../../../types/common';
import { assignmentRevision, markAssignmentsChanged } from '../assignmentChanges';

export interface Draft { id: string; rowVersion: unknown; fields: Row; rounds: Map<string, Row>; attempts: Map<string, Row> }
export interface PendingCaller { key: string; name: string; count: number }
export interface Entry { row: Row; draft: Draft; problem: { kind: string; error?: unknown; latest?: Row; sent?: unknown } | null }
interface Autosave {
  changed(row: Row, draft: Draft, meta?: { keys?: string[]; mode?: string }): void; flush(id?: string): Promise<boolean>; retry(entry: Entry): Promise<boolean>;
  resolve(entry: Entry, keepLocal: boolean): boolean; pendingField(row: Row, name: string): boolean; blocked(): Entry[]; stop(): void; entry(id: string): Entry | undefined;
  readonly generation: number; readonly pending: number; readonly sending: boolean;
}
export interface SheetSetup { base: string; notion: boolean; opts: Row; remember: (rounds: Row[]) => void; onRoundsSaved?: () => void; affected: (body: Row) => boolean }
interface Request { params: string; page: number; size: number }

/** 표·목록·팝업이 같이 쓰는 행과 미저장 입력. 행 하나가 바뀌면 그 행만 다시 그린다. */
export class SheetStore {
  result: { items: Row[]; total: number; size: number; page: number; pendingTotal?: number; pendingView: boolean; pendingCallers: PendingCaller[] } | null = null;
  private loadedRevision = assignmentRevision;
  readonly drafts = new Map<string, Draft>();
  autosave: Autosave | null = null;
  saving = false; loading = true; fresh = true; error: unknown = null; savedButStale = false;
  /** 결과 입력 창에 아직 보내지 않은 내용이 있으면 이동 전에 확인한다. */
  attemptPending: () => boolean = () => false;
  setPage: (page: number) => void = () => {};
  private listeners = new Set<() => void>();
  private ticks = new Map<string, number>();
  private revision = 0;
  private token = 0;
  private request: AbortController | null = null;
  private want: Request | null = null;
  private shown = '';
  private deferred = false;
  private running = false;
  private timer = 0;
  private lastReconcile = 0;

  constructor(readonly setup: SheetSetup) {}

  start() {
    this.running = true;
    const { notion, opts, base, remember, onRoundsSaved, affected } = this.setup;
    if (notion && opts.canWrite) this.autosave = createNotionAutosave({
      api: { get: api.get, post: api.post }, base, drafts: this.drafts, paint: (row: Row) => this.paint(row),
      committed: (_row: Row, body: Row) => {
        if (body.rounds.length || body.attempts.length) markAssignmentsChanged();
        if (body.rounds.length) { remember(body.rounds); onRoundsSaved?.(); }
        if (affected(body)) this.scheduleReconcile();
      },
    } as unknown as Parameters<typeof createNotionAutosave>[0]) as unknown as Autosave;

    return () => { this.running = false; this.token++; this.request?.abort(); clearTimeout(this.timer); this.autosave?.stop(); this.autosave = null; };
  }
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  tick = (id: string) => this.ticks.get(id) ?? 0;
  version = () => this.revision;
  /** 행 전체가 아니라 저장 상태·목록이 바뀌었을 때만 달라진다. */
  summary = () => [this.token, this.loading, this.saving, this.fresh, !!this.error, this.result?.total, this.drafts.size, this.autosave?.pending, this.autosave?.sending, this.blocked().map(entry => entry.row.id).join()].join('|');
  private emit() { this.revision++; for (const listener of this.listeners) listener(); }
  paint(row: Row) {
    this.ticks.set(row.id, this.tick(row.id) + 1);
    if (this.deferred && !this.autosave?.pending) { this.deferred = false; queueMicrotask(() => void this.load()); }
    this.emit();
  }
  blocked = () => this.autosave?.blocked() ?? [];
  problem = (row: Row) => this.autosave?.entry(row.id)?.problem ?? null;
  draft = (row: Row) => this.drafts.get(row.id);
  get pending() { return !!(this.drafts.size || this.autosave?.pending || this.attemptPending()); }

  private applied?: Row;
  query(want: Request, applied: Row) {
    if (this.result && !this.loading && this.applied === applied && this.want?.params === want.params &&
        this.want.page === want.page && this.want.size === want.size && (this.loadedRevision === assignmentRevision || this.pending)) return;
    this.want = want; this.applied = applied;
    if (this.running) void this.load();
  }

  async load(kind: 'query' | 'saved' | 'background' = 'query'): Promise<boolean> {
    if (!this.want || !this.running) return false;
    const token = ++this.token, want = this.want, background = kind === 'background', editing = () => !!document.querySelector('.calling-sheet-module :is(dialog[open],input:focus,textarea:focus,select:focus)');
    if (this.autosave?.pending && !await this.finishEdits()) { if (token === this.token) { this.deferred = true; this.loading = false; this.emit(); } return false; }
    if (token !== this.token) return false;
    clearTimeout(this.timer); this.timer = 0;
    const generation = this.autosave?.generation;
    this.request?.abort();
    const { signal } = this.request = new AbortController();
    this.loading = !background; this.error = null;
    this.emit();
    try {
      const revision = assignmentRevision, params = new URLSearchParams(want.params);
      const pendingView = params.get('pending') === 'only';
      params.set('page', String(want.page));
      params.set('size', String(want.size));
      if (!pendingView && this.setup.base === '/api/programs/callingAssign') params.set('includePendingCount', 'true');
      const result = await api.get<Row>(`${this.setup.base}/worksheet?${params}`, { signal });
      if (token !== this.token) return false;
      if (this.autosave && (this.autosave.generation !== generation || background && editing())) {
        if (!background) toast('편집 중인 행을 유지했습니다. 편집을 마친 뒤 다시 조회합니다.', 'info');
        this.deferred = !!this.autosave.pending; this.loading = false; this.emit();
        return false;
      }
      this.fresh = true; this.savedButStale = false;
      if (want.page > 1 && !result.items.length) { this.setPage(Math.min(want.page - 1, Math.max(1, Math.ceil(result.total / result.size)))); return true; }
      this.loadedRevision = revision;
      this.result = { items: result.items, total: Number(result.total) || 0, size: result.size, page: want.page, pendingView,
        pendingTotal: result.pendingTotal, pendingCallers: result.pendingCallers ?? [] };
      this.shown = want.params; this.loading = false; this.emit();
      return true;
    } catch (error) {
      if (token !== this.token) return false;
      this.loading = false;
      if (background) toast('최신 목록을 불러오지 못해 기존 화면을 유지합니다.', 'warn');
      else { this.error = error; this.fresh = false; this.savedButStale = kind === 'saved'; }
      this.emit();
      return false;
    }
  }
  /** 화면의 행이 현재 조회 조건의 결과인지. */
  get current() { return !!this.result && this.shown === this.want?.params; }

  private scheduleReconcile() {
    if (!this.result) return;
    clearTimeout(this.timer);
    const idle = () => {
      this.timer = 0;
      if (!this.running) return;
      if (document.hidden || this.autosave?.pending || document.querySelector('.calling-sheet-module :is(dialog[open],input:focus,textarea:focus,select:focus)')) { this.timer = window.setTimeout(idle, 8000); return; }
      this.lastReconcile = Date.now();
      void this.load('background');
    };
    this.timer = window.setTimeout(idle, Math.max(8000, this.lastReconcile + 30000 - Date.now()));
  }

  draftFor(row: Row): Draft | null {
    if (this.saving) return null;
    let draft = this.drafts.get(row.id);
    if (!draft) {
      if (this.drafts.size >= 100) { toast('변경한 100개 행을 먼저 저장하세요.', 'warn'); return null; }
      draft = { id: row.id, rowVersion: row.rowVersion, fields: {}, rounds: new Map(), attempts: new Map() };
      this.drafts.set(row.id, draft);
    }
    return draft;
  }
  changed(row: Row, draft: Draft, meta?: { keys?: string[]; mode?: string }) {
    if (this.autosave) return this.autosave.changed(row, draft, meta);
    if (!Object.keys(draft.fields).length && !draft.rounds.size && !draft.attempts.size) this.drafts.delete(row.id);
    this.paint(row);
  }
  discard(row?: Row) {
    if (this.saving) return;
    const rows = this.result?.items.filter(item => this.drafts.has(item.id)) ?? [];
    if (row) this.drafts.delete(row.id); else this.drafts.clear();
    for (const item of rows) this.ticks.set(item.id, this.tick(item.id) + 1);
    this.emit();
  }
  async finishEdits() {
    if (this.saving) return false;
    if (!this.autosave?.pending) return true;
    if (await this.autosave.flush() && !this.autosave?.pending) return true;
    toast('저장하지 못한 입력이 있습니다. 자동저장 상태를 확인해 주세요.', 'warn');
    return false;
  }

  async changePending(save: () => Promise<void>) {
    if (this.saving || this.loading || !this.current || !this.fresh || !this.result?.pendingView) return;
    this.saving = true; this.emit();
    try { await save(); }
    finally {
      this.saving = false;
      await this.load('saved');
    }
  }

  /** 담당과 결과를 한 요청으로 저장한다. 실패하면 입력을 그대로 둔다. */
  async persist(row?: Row): Promise<boolean> {
    if (this.autosave) {
      const entry = row && this.autosave.entry(row.id);
      return entry?.problem?.kind === 'uncertain' ? this.autosave.retry(entry) : this.autosave.flush(row?.id);
    }
    if (this.saving) return false;
    const pending = [...this.drafts.values()].filter(draft => !row || draft.id === row.id);
    if (!pending.length) return true;
    this.saving = true; this.emit();
    const rounds = (draft: Draft) => [...draft.rounds.values()].map(({ callerName: _name, ...change }) => change);
    try {
      if (pending.some(draft => draft.attempts.size)) await api.post(this.setup.base + '/items/with-results', { items: pending.map(draft => ({ id: draft.id, rowVersion: draft.rowVersion, fields: draft.fields, rounds: rounds(draft), attempts: [...draft.attempts.values()] })) });
      else await api.post(this.setup.base + '/items/batch', { items: pending.map(draft => ({ id: draft.id, rowVersion: draft.rowVersion, ...draft.fields, ...(draft.rounds.size ? { rounds: rounds(draft) } : {}) })) });
      this.setup.remember(pending.flatMap(rounds));
      if (pending.some(draft => draft.attempts.size || draft.rounds.size)) markAssignmentsChanged();
      for (const draft of pending) this.drafts.delete(draft.id);
      this.saving = false;
      toast('콜링시트 변경을 저장했습니다.', 'success');
      await this.load('saved');
      return true;
    } catch (error) { toast(errorMessage(error), 'error'); return false; } finally { this.saving = false; this.emit(); }
  }

  /** 기본 시트의 결과는 고르는 즉시 저장한다. 작성 중인 메모와 담당 변경은 저장 단추에 남긴다. */
  async saveResult(row: Row, callResult: string): Promise<boolean> {
    if (this.saving || !this.fresh) return false;
    const draft = this.drafts.get(row.id);
    this.saving = true; this.emit();
    try {
      const saved = await api.write<Row>('PATCH', `${this.setup.base}/items/${row.id}`, { rowVersion: row.rowVersion, callResult });
      if (draft && draft.rowVersion === row.rowVersion && saved.rowVersion != null) draft.rowVersion = saved.rowVersion;
      toast('콜링 결과를 저장했습니다.', 'success');
      await this.load('saved');
      return true;
    } catch (error) { toast(errorMessage(error), 'error'); return false; } finally { this.saving = false; this.emit(); }
  }

  /** 자동저장 화면은 결과 창을 열기 전에 담당·결과가 그 사이 바뀌지 않았는지 확인한다. */
  async beforeResult(row: Row, detached = false): Promise<boolean> {
    const autosave = this.autosave;
    if (!autosave && !detached) return true;
    const current = autosave?.entry(row.id);
    if (current?.problem?.kind === 'invalid' && current.draft.attempts.size) return true;
    if (current && autosave && !await autosave.flush(row.id)) { toast('이 행의 자동저장 상태를 먼저 확인해 주세요.', 'warn'); return false; }
    const version = row.rowVersion;
    try {
      const { item } = await api.get<Row>(`${this.setup.base}/items/${row.id}/worksheet`);
      if (!this.running || !detached && !this.result?.items.includes(row) || autosave?.entry(row.id) || row.rowVersion !== version) return false;
      if (item.id !== row.id || item.rowVersion == null) throw new Error('최신 콜링 정보를 확인하지 못했습니다.');
      const moved = item.rowVersion !== version || callsChanged(row.roundRevisions, item.roundRevisions);
      if (moved || detached) replaceWorksheetRow(row, item);
      if (moved) {
        if (detached) void this.load();
        else this.paint(row);
        toast('다른 변경을 반영했습니다. 담당과 결과를 확인하고 다시 열어 주세요.', 'warn');
      }
      return !moved;
    } catch (error) { toast(errorMessage(error), 'error'); return false; }
  }

  round = (row: Row, code: string): Row | undefined => this.draft(row)?.rounds.get(code) ?? row.rounds?.find((round: Row) => round.code === code);
  callerName = (row: Row, code: string): string => { const round = this.round(row, code); return round?.remove ? '' : round?.callerName || ''; };
  assign(row: Row, code: string, member: { id: string; name: string }) {
    const saved = row.rounds?.find((round: Row) => round.code === code), draft = member.id === 'existing' ? null : this.draftFor(row);
    if (!draft) return;
    if (!this.autosave?.pendingField(row, 'round:' + code) && member.id === (saved?.callerEmployeeId || (saved?.callerName ? 'existing' : ''))) draft.rounds.delete(code);
    else draft.rounds.set(code, member.id ? { code, callerName: member.name, callerEmployeeId: member.id } : { code, remove: true });
    this.changed(row, draft);
  }
  setAttempt(row: Row, code: string, value: Row | null) {
    const draft = this.draftFor(row);
    if (!draft) return false;
    if (value) draft.attempts.set(code, value); else draft.attempts.delete(code);
    this.changed(row, draft);
    return true;
  }
  /** 원래 값으로 되돌리면 초안에서 뺀다. 이미 보낸 값은 되돌림도 수정으로 남긴다. */
  setField(row: Row, key: string, next: string, mode = 'now') {
    const draft = this.draftFor(row);
    if (!draft) return false;
    const day = key === 'manpikConfirmedAt', keys = key === 'district' ? ['regionCode', 'districtCode'] : [key], sent = keys.some(name => this.autosave?.pendingField(row, name));
    if (key === 'district') {
      const [regionCode, districtCode] = next.split('\u001f'), saved = row.districtCode ? [row.regionCode, row.districtCode].join('\u001f') : '';
      if (next === saved && !sent) { delete draft.fields.regionCode; delete draft.fields.districtCode; } else Object.assign(draft.fields, { regionCode: regionCode || null, districtCode: districtCode || null });
    } else {
      const saved = key === 'notes' ? inlineSheetNotes(row.notes) : day ? String(row[key] ?? '').slice(0, 10) : key === 'callStatus' ? statusValue(row[key]) || 'NEW' : row[key] ?? '', value = key === 'notes' ? inlineSheetNotes(next) : next;
      if (value === saved && !sent && !(key === 'phone' && !value && row.phoneLast4)) delete draft.fields[key];
      else draft.fields[key] = day ? value ? value + 'T00:00:00' : null : key === 'phone' || !this.setup.notion ? value || null : value;
    }
    this.changed(row, draft, { keys, mode });
    return true;
  }
}

export const statusValue = (value = '') => value === '신규' || value === '0차' ? 'NEW' : value || '';
export const useRow = (store: SheetStore, row: Row) => useSyncExternalStore(store.subscribe, () => store.tick(row.id));
export const useStore = (store: SheetStore) => useSyncExternalStore(store.subscribe, store.summary);
