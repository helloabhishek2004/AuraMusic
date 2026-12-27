import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

registerHooks({
  load(url, context, nextLoad) {
    if (!url.endsWith('.ts')) return nextLoad(url, context);
    const { outputText } = ts.transpileModule(readFileSync(fileURLToPath(url), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    return { format: 'module', source: outputText, shortCircuit: true };
  },
});
const { Alert, arrangeButtons, dismissAction, removeAlert, useAlertQueue } = await import('../src/components/ui/glass/alert-queue.ts');
const { closeDuration, rubberBand, shouldDismiss } = await import('../src/components/ui/glass/sheet-motion.ts');

test('Sheets close on a flick or a long pull, and stay for small or upward ones', () => {
  assert.equal(shouldDismiss(20, 0, 400), false);
  assert.equal(shouldDismiss(260, 0, 400), true);
  assert.equal(shouldDismiss(40, 2500, 400), true);
  assert.equal(shouldDismiss(260, -800, 400), false);
});

test('Closing is quick at any speed and pulling past the edge meets resistance', () => {
  assert.equal(closeDuration(400, 0), 240);
  assert.equal(closeDuration(400, 9000), 120);
  assert.ok(rubberBand(50, 60) < 50 && rubberBand(500, 60) < 60);
});

test('Alerts queue in order, even when one button opens the next alert', () => {
  Alert.alert('First', 'Body', [{ text: 'Go', onPress: () => Alert.alert('Second') }]);
  const [first] = useAlertQueue.getState().queue;
  dismissAction(first)();
  assert.deepEqual(useAlertQueue.getState().queue.map((item) => item.title), ['First', 'Second']);
  removeAlert(first.id);
  assert.deepEqual(useAlertQueue.getState().queue[0].buttons, [{ text: 'OK' }]);
  removeAlert(useAlertQueue.getState().queue[0].id);
});

test('Swiping an alert away means Cancel, and never picks a real choice', () => {
  const calls = [];
  const cancel = { text: 'Cancel', style: 'cancel', onPress: () => calls.push('cancel') };
  const remove = { text: 'Delete', style: 'destructive', onPress: () => calls.push('delete') };
  dismissAction({ buttons: [remove, cancel], cancelable: false })();
  assert.deepEqual(calls, ['cancel']);
  assert.equal(dismissAction({ buttons: [remove, { text: 'Keep' }], cancelable: false }), null);
  assert.deepEqual(arrangeButtons([remove, cancel]), { row: true, buttons: [cancel, remove] });
  assert.equal(arrangeButtons([{ text: 'A much longer choice' }, cancel]).buttons.at(-1), cancel);
});
