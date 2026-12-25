import { useEffect } from 'react';
import { create } from 'zustand';
import { errorMessage } from '../../api/client';

interface ToastState { id: number; message: string; kind: string; show: (message: string, kind?: string) => void; hide: () => void }
const useToast = create<ToastState>(set => ({
  id: 0, message: '', kind: 'info',
  show: (message, kind = 'info') => set(state => ({ id: state.id + 1, message, kind })),
  hide: () => set({ message: '' }),
}));
export const toast = (message: string, kind?: string) => useToast.getState().show(message, kind);
export const toastError = (error: unknown) => toast(errorMessage(error), 'error');

export function Toast() {
  const { id, message, kind, hide } = useToast();
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(hide, 5000);
    return () => clearTimeout(timer);
  }, [id, message, hide]);
  return <div className={`toast ${kind}`} role="status" aria-live="polite" hidden={!message}>{message}</div>;
}
