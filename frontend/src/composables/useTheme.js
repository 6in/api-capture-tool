import { ref, watch } from 'vue';

const STORAGE_KEY = 'api-capture-theme';
const current = ref(localStorage.getItem(STORAGE_KEY) || 'dark');

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
}

// Apply on load
applyTheme(current.value);

watch(current, (val) => {
  localStorage.setItem(STORAGE_KEY, val);
  applyTheme(val);
});

export function useTheme() {
  function toggle() {
    current.value = current.value === 'dark' ? 'light' : 'dark';
  }

  return { theme: current, toggle };
}
