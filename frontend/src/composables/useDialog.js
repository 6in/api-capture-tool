import { ref } from 'vue';

// Global dialog state (singleton)
const visible = ref(false);
const title = ref('');
const message = ref('');
const confirmLabel = ref('OK');
const cancelLabel = ref('キャンセル');
const variant = ref('default'); // 'default' | 'danger' | 'warn'
let resolvePromise = null;

export function useDialog() {
  function confirm(msg, options = {}) {
    title.value = options.title || '確認';
    message.value = msg;
    confirmLabel.value = options.confirmLabel || 'OK';
    cancelLabel.value = options.cancelLabel || 'キャンセル';
    variant.value = options.variant || 'default';
    visible.value = true;

    return new Promise((resolve) => {
      resolvePromise = resolve;
    });
  }

  function alert(msg, options = {}) {
    title.value = options.title || 'エラー';
    message.value = msg;
    confirmLabel.value = options.confirmLabel || 'OK';
    cancelLabel.value = '';
    variant.value = options.variant || 'default';
    visible.value = true;

    return new Promise((resolve) => {
      resolvePromise = () => resolve(true);
    });
  }

  function handleConfirm() {
    visible.value = false;
    if (resolvePromise) resolvePromise(true);
    resolvePromise = null;
  }

  function handleCancel() {
    visible.value = false;
    if (resolvePromise) resolvePromise(false);
    resolvePromise = null;
  }

  return {
    visible,
    title,
    message,
    confirmLabel,
    cancelLabel,
    variant,
    confirm,
    alert,
    handleConfirm,
    handleCancel,
  };
}
