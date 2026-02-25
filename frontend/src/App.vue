<script setup>
import { useRouter } from 'vue-router';
const router = useRouter();
</script>

<template>
  <div class="app">
    <header class="header">
      <router-link to="/" class="logo">API Capture Tool</router-link>
    </header>
    <main class="main">
      <router-view />
    </main>
  </div>
</template>

<style>
* { margin: 0; padding: 0; box-sizing: border-box; }
body {
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
  background: #0f1117;
  color: #e6edf3;
  line-height: 1.5;
}
a { color: #58a6ff; text-decoration: none; }
a:hover { text-decoration: underline; }
.app { min-height: 100vh; }
.header {
  background: #161b22;
  border-bottom: 1px solid #30363d;
  padding: 12px 24px;
}
.logo {
  font-size: 18px;
  font-weight: 700;
  color: #e6edf3;
}
.logo:hover { text-decoration: none; }
.main { padding: 24px; max-width: 1400px; margin: 0 auto; }

/* Shared styles */
.card {
  background: #161b22;
  border: 1px solid #30363d;
  border-radius: 8px;
  padding: 20px;
  margin-bottom: 16px;
}
.btn {
  padding: 8px 16px;
  border-radius: 6px;
  border: 1px solid #30363d;
  background: #21262d;
  color: #e6edf3;
  cursor: pointer;
  font-size: 14px;
  transition: background 0.15s;
}
.btn:hover { background: #30363d; }
.btn-primary { background: #238636; border-color: #238636; }
.btn-primary:hover { background: #2ea043; }
.btn-danger { background: #da3633; border-color: #da3633; }
.btn-danger:hover { background: #f85149; }
.btn-warn { background: #9e6a03; border-color: #9e6a03; }
.btn-warn:hover { background: #bb8009; }

.form-group { margin-bottom: 12px; }
.form-group label { display: block; margin-bottom: 4px; font-size: 13px; color: #8b949e; }
.form-group input, .form-group textarea, .form-group select {
  width: 100%;
  padding: 8px 12px;
  border-radius: 6px;
  border: 1px solid #30363d;
  background: #0d1117;
  color: #e6edf3;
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
.badge-options { background: #30363d; color: #8b949e; }
.badge-head { background: #30363d; color: #8b949e; }

.status-active { color: #3fb950; }
.status-paused { color: #d29922; }
.status-completed { color: #8b949e; }
.status-aborted { color: #f85149; }
.status-draft { color: #8b949e; }
.status-in_progress { color: #58a6ff; }

.section-title {
  font-size: 16px;
  font-weight: 600;
  margin-bottom: 12px;
  color: #e6edf3;
}

.empty { color: #8b949e; font-style: italic; padding: 20px; text-align: center; }

.flex { display: flex; }
.flex-between { display: flex; justify-content: space-between; align-items: center; }
.gap-8 { gap: 8px; }
.gap-12 { gap: 12px; }
.mb-16 { margin-bottom: 16px; }
.mb-8 { margin-bottom: 8px; }
.mt-12 { margin-top: 12px; }
</style>
