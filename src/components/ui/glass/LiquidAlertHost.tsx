import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import * as Haptics from '@/src/utils/haptics';
import { arrangeButtons, dismissAction, removeAlert, useAlertQueue, type AlertRequest } from './alert-queue';
import { LiquidSheet } from './LiquidSheet';
import { SheetButton, SheetText } from './sheet-parts';

/** Shows queued alerts one at a time, above everything else. Mounted once in the root layout. */
export function LiquidAlertHost() {
  const request = useAlertQueue((state) => state.queue[0]);
  return request ? <AlertSheet key={request.id} request={request} /> : null;
}

function AlertSheet({ request }: { request: AlertRequest }) {
  const [open, setOpen] = useState(true);
  const dismiss = dismissAction(request);
  const { row, buttons } = arrangeButtons(request.buttons);
  const warns = request.buttons.some((button) => button.style === 'destructive');

  useEffect(() => {
    if (warns) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
  }, [warns]);

  const finish = (action?: (() => void) | null) => {
    if (!open) return;
    setOpen(false);
    action?.();
  };

  return (
    <LiquidSheet
      visible={open}
      dismissible={!!dismiss}
      onClose={() => finish(dismiss)}
      onClosed={() => removeAlert(request.id)}
      title={request.title}
    >
      {request.message ? <SheetText>{request.message}</SheetText> : null}
      <View style={[styles.buttons, row && styles.row]}>
        {buttons.map((button, index) => (
          <SheetButton
            key={index}
            label={button.text ?? 'OK'}
            style={row ? styles.equal : undefined}
            kind={button.style === 'destructive' ? 'destructive'
              : button.style === 'cancel' ? 'secondary'
              : 'primary'}
            onPress={() => finish(button.onPress as (() => void) | undefined)}
          />
        ))}
      </View>
    </LiquidSheet>
  );
}

const styles = StyleSheet.create({
  buttons: { gap: 10, marginTop: 6 },
  row: { flexDirection: 'row' },
  equal: { flex: 1 },
});
