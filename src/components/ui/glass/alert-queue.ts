import type { AlertButton, AlertOptions } from 'react-native';
import { create } from 'zustand';

export interface AlertRequest {
  id: number;
  title: string;
  message?: string;
  buttons: AlertButton[];
  cancelable: boolean;
  onDismiss?: () => void;
}

export const useAlertQueue = create<{ queue: AlertRequest[] }>(() => ({ queue: [] }));

let nextId = 1;

/** Same call as React Native's Alert.alert, shown as a glass sheet. */
export const Alert = {
  alert(title: string, message?: string, buttons?: AlertButton[], options?: AlertOptions) {
    const request: AlertRequest = {
      id: nextId++,
      title,
      message,
      buttons: buttons?.length ? buttons : [{ text: 'OK' }],
      cancelable: !!options?.cancelable,
      onDismiss: options?.onDismiss,
    };
    useAlertQueue.setState((state) => ({ queue: [...state.queue, request] }));
  },
};

export function removeAlert(id: number) {
  useAlertQueue.setState((state) => ({ queue: state.queue.filter((request) => request.id !== id) }));
}

/** What swiping the sheet away means: Cancel, or the only button. null means a choice is required. */
export function dismissAction(request: AlertRequest): (() => void) | null {
  const cancel = request.buttons.find((button) => button.style === 'cancel')
    ?? (request.buttons.length === 1 ? request.buttons[0] : undefined);
  if (cancel) return () => cancel.onPress?.();
  return request.cancelable ? () => request.onDismiss?.() : null;
}

/** Cancel sits last when stacked and first when side by side. */
export function arrangeButtons(buttons: AlertButton[]): { row: boolean; buttons: AlertButton[] } {
  const row = buttons.length === 2 && buttons.every((button) => (button.text ?? '').length <= 14);
  const cancel = buttons.filter((button) => button.style === 'cancel');
  const rest = buttons.filter((button) => button.style !== 'cancel');
  return { row, buttons: row ? [...cancel, ...rest] : [...rest, ...cancel] };
}
