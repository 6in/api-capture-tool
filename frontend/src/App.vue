<script setup>
import { useRouter } from 'vue-router';
import { useDialog } from './composables/useDialog.js';
import { useTheme } from './composables/useTheme.js';

const router = useRouter();
const dialog = useDialog();
const { theme, toggle: toggleTheme } = useTheme();
</script>

<template>
  <div class="app">
    <header class="header">
      <router-link to="/" class="logo">API Capture Tool</router-link>
      <button class="theme-toggle" @click="toggleTheme" :title="theme === 'dark' ? 'ライトモードに切替' : 'ダークモードに切替'">
        {{ theme === 'dark' ? '☀️' : '🌙' }}
      </button>
    </header>
    <main class="main">
      <router-view />
    </main>

    <!-- Global dialog -->
    <Teleport to="body">
      <div v-if="dialog.visible.value" class="dialog-overlay" @click.self="dialog.handleCancel()">
        <div class="dialog-box">
          <div class="dialog-title">{{ dialog.title.value }}</div>
          <div class="dialog-message">{{ dialog.message.value }}</div>
          <div class="dialog-actions">
            <button
              v-if="dialog.cancelLabel.value"
              class="btn"
              @click="dialog.handleCancel()"
            >{{ dialog.cancelLabel.value }}</button>
            <button
              class="btn"
              :class="{
                'btn-danger': dialog.variant.value === 'danger',
                'btn-warn': dialog.variant.value === 'warn',
                'btn-primary': dialog.variant.value === 'default',
              }"
              @click="dialog.handleConfirm()"
            >{{ dialog.confirmLabel.value }}</button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style>
/* Theme definitions */
:root,
[data-theme="dark"] {
  --color-bg-body: #0f1117;
  --color-bg-surface: #161b22;
  --color-bg-input: #0d1117;
  --color-bg-selected: #1c2128;
  --color-bg-btn: #21262d;
  --color-border: #30363d;
  --color-border-row: #21262d;
  --color-text: #e6edf3;
  --color-text-muted: #8b949e;
  --color-text-faint: #484f58;
  --color-link: #58a6ff;
  --color-overlay: rgba(0, 0, 0, 0.6);
  --color-shadow: rgba(0, 0, 0, 0.5);
}

[data-theme="light"] {
  --color-bg-body: #f6f8fa;
  --color-bg-surface: #ffffff;
  --color-bg-input: #f0f2f5;
  --color-bg-selected: #e8ecf0;
  --color-bg-btn: #e9ecef;
  --color-border: #d0d7de;
  --color-border-row: #e8ecf0;
  --color-text: #1f2328;
  --color-text-muted: #656d76;
  --color-text-faint: #8b949e;
  --color-link: #0969da;
  --color-overlay: rgba(0, 0, 0, 0.3);
  --color-shadow: rgba(0, 0, 0, 0.15);
}

* { margin: 0; padding: 0; box-sizing: border-box; }
body {
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
  background: var(--color-bg-body);
  color: var(--color-text);
  line-height: 1.5;
}
a { color: var(--color-link); text-decoration: none; }
a:hover { text-decoration: underline; }
.app { min-height: 100vh; }
.header {
  background: var(--color-bg-surface);
  border-bottom: 1px solid var(--color-border);
  padding: 12px 24px;
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.logo {
  font-size: 18px;
  font-weight: 700;
  color: var(--color-text);
}
.logo:hover { text-decoration: none; }
.theme-toggle {
  background: none;
  border: 1px solid var(--color-border);
  border-radius: 6px;
  padding: 4px 10px;
  cursor: pointer;
  font-size: 16px;
  line-height: 1;
  transition: background 0.15s;
}
.theme-toggle:hover {
  background: var(--color-bg-btn);
}
.main { padding: 24px; max-width: 1400px; margin: 0 auto; }

/* Shared styles */
.card {
  background: var(--color-bg-surface);
  border: 1px solid var(--color-border);
  border-radius: 8px;
  padding: 20px;
  margin-bottom: 16px;
}
.btn {
  padding: 8px 16px;
  border-radius: 6px;
  border: 1px solid var(--color-border);
  background: var(--color-bg-btn);
  color: var(--color-text);
  cursor: pointer;
  font-size: 14px;
  transition: background 0.15s;
}
.btn:hover { background: var(--color-border); }
.btn-primary { background: #238636; border-color: #238636; color: #fff; }
.btn-primary:hover { background: #2ea043; }
.btn-danger { background: #da3633; border-color: #da3633; color: #fff; }
.btn-danger:hover { background: #f85149; }
.btn-warn { background: #9e6a03; border-color: #9e6a03; color: #fff; }
.btn-warn:hover { background: #bb8009; }

.form-group { margin-bottom: 12px; }
.form-group label { display: block; margin-bottom: 4px; font-size: 13px; color: var(--color-text-muted); }
.form-group input, .form-group textarea, .form-group select {
  width: 100%;
  padding: 8px 12px;
  border-radius: 6px;
  border: 1px solid var(--color-border);
  background: var(--color-bg-input);
  color: var(--color-text);
  font-size: 14px;
}
.form-group textarea { resize: vertical; min-height: 60px; }

.badge {
  display: inline-block;
  padding: 2px 8px;
  border-radius: 12px;
  font-size: 12px;
  font-weight: 600;
}
.badge-get { background: #1a7f37; color: #fff; }
.badge-post { background: #1f6feb; color: #fff; }
.badge-put { background: #9e6a03; color: #fff; }
.badge-delete { background: #da3633; color: #fff; }
.badge-patch { background: #8957e5; color: #fff; }
.badge-options { background: var(--color-border); color: var(--color-text-muted); }
.badge-head { background: var(--color-border); color: var(--color-text-muted); }

.status-active { color: #3fb950; }
.status-paused { color: #d29922; }
.status-completed { color: var(--color-text-muted); }
.status-aborted { color: #f85149; }
.status-draft { color: var(--color-text-muted); }
.status-in_progress { color: var(--color-link); }

.section-title {
  font-size: 16px;
  font-weight: 600;
  margin-bottom: 12px;
  color: var(--color-text);
}

/* Toggle switch */
.toggle-label {
  display: flex;
  align-items: center;
  gap: 10px;
  cursor: pointer;
  color: var(--color-text);
  font-size: 14px;
}
.toggle-switch {
  position: relative;
  display: inline-block;
  width: 40px;
  height: 22px;
  background: var(--color-border);
  border-radius: 11px;
  transition: background 0.2s;
  flex-shrink: 0;
}
.toggle-switch.active {
  background: #238636;
}
.toggle-knob {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 18px;
  height: 18px;
  background: var(--color-text);
  border-radius: 50%;
  transition: transform 0.2s;
}
.toggle-switch.active .toggle-knob {
  transform: translateX(18px);
}
.auth-badge {
  display: inline-block;
  padding: 3px 10px;
  background: #1a3a1a;
  border: 1px solid #238636;
  border-radius: 12px;
  font-size: 12px;
  color: #3fb950;
}

/* Dialog */
.dialog-overlay {
  position: fixed;
  inset: 0;
  background: var(--color-overlay);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1000;
  animation: fadeIn 0.15s ease;
}
.dialog-box {
  background: var(--color-bg-surface);
  border: 1px solid var(--color-border);
  border-radius: 12px;
  padding: 24px;
  min-width: 360px;
  max-width: 480px;
  box-shadow: 0 8px 32px var(--color-shadow);
  animation: slideIn 0.15s ease;
}
.dialog-title {
  font-size: 16px;
  font-weight: 600;
  margin-bottom: 12px;
  color: var(--color-text);
}
.dialog-message {
  font-size: 14px;
  color: var(--color-text-muted);
  line-height: 1.6;
  margin-bottom: 20px;
}
.dialog-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
@keyframes fadeIn {
  from { opacity: 0; }
  to { opacity: 1; }
}
@keyframes slideIn {
  from { opacity: 0; transform: scale(0.95) translateY(-8px); }
  to { opacity: 1; transform: scale(1) translateY(0); }
}

.empty { color: var(--color-text-muted); font-style: italic; padding: 20px; text-align: center; }

.flex { display: flex; }
.flex-between { display: flex; justify-content: space-between; align-items: center; }
.gap-8 { gap: 8px; }
.gap-12 { gap: 12px; }
.mb-16 { margin-bottom: 16px; }
.mb-8 { margin-bottom: 8px; }
.mt-12 { margin-top: 12px; }
</style>
