<script setup>
import { ref, onMounted, onUnmounted, nextTick, computed } from 'vue';
import { useApi } from '../composables/useApi.js';
import { useWebSocket } from '../composables/useWebSocket.js';
import { useDialog } from '../composables/useDialog.js';

const props = defineProps({ sessionId: String });
const api = useApi();
const dialog = useDialog();
const { connected, on, off } = useWebSocket();

const session = ref(null);
const calls = ref([]);
const workerState = ref('unknown');
const selectedCall = ref(null);
const callListEl = ref(null);
const page = ref(1);
const total = ref(0);
const LIMIT = 50;

onMounted(async () => {
  // Load session info
  session.value = await api.get(`/sessions/${props.sessionId}`);

  // Load existing calls
  const result = await api.get(`/sessions/${props.sessionId}/calls?limit=${LIMIT}&page=1`);
  calls.value = result.calls;
  total.value = result.total;

  // Get worker state
  const stateRes = await api.get(`/capture/${props.sessionId}/state`);
  workerState.value = stateRes.state;

  // WebSocket handlers
  on('call:new', handleNewCall);
  on('session:state', handleStateChange);
});

onUnmounted(() => {
  off('call:new', handleNewCall);
  off('session:state', handleStateChange);
});

function handleNewCall(msg) {
  if (msg.sessionId !== props.sessionId) return;
  calls.value.push(msg.call);
  total.value++;
  // Auto-scroll to bottom
  nextTick(() => {
    if (callListEl.value) {
      callListEl.value.scrollTop = callListEl.value.scrollHeight;
    }
  });
}

function handleStateChange(msg) {
  if (msg.sessionId !== props.sessionId) return;
  workerState.value = msg.state;
  if (session.value) {
    if (['completed', 'aborted'].includes(msg.state)) {
      session.value.status = msg.state;
    }
  }
}

async function pauseCapture() {
  await api.post(`/capture/${props.sessionId}/pause`);
}

async function resumeCapture() {
  await api.post(`/capture/${props.sessionId}/resume`);
}

async function stopCapture() {
  const ok = await dialog.confirm('キャプチャを終了しますか？', {
    title: 'キャプチャの終了',
    confirmLabel: '終了',
    variant: 'warn',
  });
  if (!ok) return;
  await api.post(`/capture/${props.sessionId}/stop`);
}

function selectCall(call) {
  selectedCall.value = selectedCall.value?.id === call.id ? null : call;
}

function methodClass(method) {
  return `badge badge-${method.toLowerCase()}`;
}

function statusColor(status) {
  if (status >= 200 && status < 300) return '#3fb950';
  if (status >= 300 && status < 400) return '#d29922';
  if (status >= 400 && status < 500) return '#f85149';
  if (status >= 500) return '#f85149';
  return '#8b949e';
}

function formatDate(d) {
  if (!d) return '-';
  return new Date(d).toLocaleTimeString('ja-JP');
}

const isActive = computed(() => ['spawning', 'ready', 'capturing', 'paused'].includes(workerState.value));
const isCapturing = computed(() => workerState.value === 'capturing');
const isPaused = computed(() => workerState.value === 'paused');

async function updateMemo(memo) {
  if (!selectedCall.value) return;
  await api.put(`/sessions/${props.sessionId}/calls/${selectedCall.value.id}/memo`, { memo });
  selectedCall.value.memo = memo;
}

async function loadPage(p) {
  const result = await api.get(`/sessions/${props.sessionId}/calls?limit=${LIMIT}&page=${p}`);
  calls.value = result.calls;
  page.value = p;
  total.value = result.total;
}

const totalPages = computed(() => Math.ceil(total.value / LIMIT));

const callSearch = ref('');
const filteredCalls = computed(() => {
  const q = callSearch.value.trim().toLowerCase();
  if (!q) return calls.value;
  return calls.value.filter(c =>
    c.url_path.toLowerCase().includes(q) ||
    c.method.toLowerCase().includes(q)
  );
});

const isPreviewTruncated = computed(() => {
  if (!selectedCall.value?.response_body_preview) return false;
  const raw = typeof selectedCall.value.response_body_preview === 'string'
    ? selectedCall.value.response_body_preview
    : JSON.stringify(selectedCall.value.response_body_preview);
  return raw.length >= 1024;
});

async function downloadResponseBody() {
  if (!selectedCall.value) return;
  const url = `/api/sessions/${props.sessionId}/calls/${selectedCall.value.id}/response-body`;
  try {
    const blob = await api.getBlob(url);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${selectedCall.value.method}_${selectedCall.value.url_path.replace(/\//g, '_')}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  } catch {
    dialog.alert('レスポンスボディのダウンロードに失敗しました');
  }
}

const jsonCopied = ref(false);

async function copyCallAsJson() {
  if (!selectedCall.value) return;
  const c = selectedCall.value;
  const data = {
    method: c.method,
    url_path: c.url_path,
    page_url: c.page_url || null,
    query_params: c.query_params || {},
    response_status: c.response_status,
    duration_ms: c.duration_ms,
    response_size_bytes: c.response_size_bytes,
    request_headers: c.request_headers || {},
    request_body: c.request_body || null,
    response_headers: c.response_headers || {},
    response_body_preview: c.response_body_preview || null,
    endpoint_pattern: c.endpointPattern || null,
    captured_at: c.captured_at,
    memo: c.memo || null,
  };
  try {
    await navigator.clipboard.writeText(JSON.stringify(data, null, 2));
    jsonCopied.value = true;
    setTimeout(() => { jsonCopied.value = false; }, 2000);
  } catch {
    dialog.alert('クリップボードへのコピーに失敗しました');
  }
}
</script>

<template>
  <div v-if="session">
    <div class="mb-8">
      <router-link :to="`/scenario/${session.scenario?.id}`" style="color: var(--color-text-muted); font-size: 13px;">
        ← {{ session.scenario?.name }}
      </router-link>
    </div>

    <div class="flex-between mb-16">
      <div>
        <h1 style="font-size: 24px;">キャプチャモニター</h1>
        <div style="font-size: 13px; color: #8b949e;">
          {{ session.memo || 'セッション' }} · {{ total }} calls
        </div>
      </div>
      <div class="flex gap-8" style="align-items: center;">
        <span :class="`status-${workerState}`" style="font-weight: 600;">
          ● {{ workerState }}
        </span>
        <button v-if="isCapturing" class="btn btn-warn" @click="pauseCapture">一時停止</button>
        <button v-if="isPaused" class="btn btn-primary" @click="resumeCapture">再開</button>
        <button v-if="isActive" class="btn btn-danger" @click="stopCapture">停止</button>
      </div>
    </div>

    <!-- Capture log -->
    <div class="flex gap-12" style="align-items: flex-start;">
      <!-- Call list -->
      <div style="flex: 1; min-width: 0;">
        <div v-if="calls.length" class="flex-between mb-8">
          <input
            v-model="callSearch"
            placeholder="URLを検索..."
            style="flex: 1; padding: 8px 12px; border-radius: 6px; border: 1px solid var(--color-border); background: var(--color-bg-input); color: var(--color-text); font-size: 14px;"
          />
          <span style="color: var(--color-text-muted); font-size: 13px; margin-left: 12px; white-space: nowrap;">
            {{ filteredCalls.length }}/{{ calls.length }} 件
          </span>
        </div>
        <div ref="callListEl" class="card" style="max-height: 70vh; overflow-y: auto; padding: 0;">
          <div v-if="!calls.length" class="empty">APIコールを待っています...</div>
          <div v-else-if="!filteredCalls.length" class="empty">一致するコールがありません</div>

          <div
            v-for="call in filteredCalls" :key="call.id"
            @click="selectCall(call)"
            :style="{
              padding: '8px 16px',
              borderBottom: '1px solid var(--color-border-row)',
              cursor: 'pointer',
              background: selectedCall?.id === call.id ? 'var(--color-bg-selected)' : 'transparent',
            }"
          >
            <div class="flex-between">
              <div class="flex gap-8" style="align-items: center; min-width: 0;">
                <span :class="methodClass(call.method)" style="flex-shrink: 0;">{{ call.method }}</span>
                <span style="font-family: monospace; font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">
                  {{ call.url_path }}
                </span>
              </div>
              <div class="flex gap-8" style="align-items: center; flex-shrink: 0;">
                <span :style="{ color: statusColor(call.response_status), fontSize: '13px' }">
                  {{ call.response_status }}
                </span>
                <span style="color: #8b949e; font-size: 12px; width: 60px; text-align: right;">
                  {{ call.duration_ms }}ms
                </span>
                <span style="color: var(--color-text-faint); font-size: 12px;">
                  {{ formatDate(call.captured_at) }}
                </span>
              </div>
            </div>
          </div>
        </div>

        <!-- Pagination -->
        <div v-if="totalPages > 1 && !isActive" class="flex gap-8 mt-12" style="justify-content: center;">
          <button class="btn" v-for="p in totalPages" :key="p"
            :style="{ background: p === page ? '#30363d' : '' }"
            @click="loadPage(p)">{{ p }}</button>
        </div>
      </div>

      <!-- Call detail panel -->
      <div v-if="selectedCall" style="width: 500px; flex-shrink: 0;">
        <div class="card" style="max-height: 70vh; overflow-y: auto;">
          <div class="flex-between mb-8">
            <h3 class="section-title" style="margin: 0;">コール詳細</h3>
            <button class="btn" @click="copyCallAsJson" style="font-size: 12px; padding: 4px 10px;">
              {{ jsonCopied ? 'コピー済み!' : 'JSONでコピー' }}
            </button>
          </div>
          <div class="mb-8">
            <span :class="methodClass(selectedCall.method)">{{ selectedCall.method }}</span>
            <span style="font-family: monospace; font-size: 13px; margin-left: 8px;">{{ selectedCall.url_path }}</span>
          </div>

          <div class="mb-8">
            <div style="color: #8b949e; font-size: 12px;">ステータス</div>
            <span :style="{ color: statusColor(selectedCall.response_status) }">{{ selectedCall.response_status }}</span>
            <span style="color: #8b949e; margin-left: 8px;">{{ selectedCall.duration_ms }}ms</span>
            <span style="color: #8b949e; margin-left: 8px;">{{ selectedCall.response_size_bytes }}B</span>
          </div>

          <div class="mb-8" v-if="selectedCall.page_url">
            <div style="color: #8b949e; font-size: 12px;">ページURL</div>
            <div style="font-size: 13px; word-break: break-all;">{{ selectedCall.page_url }}</div>
          </div>

          <div class="mb-8" v-if="selectedCall.query_params && Object.keys(selectedCall.query_params).length">
            <div style="color: #8b949e; font-size: 12px;">クエリパラメータ</div>
            <pre style="background: var(--color-bg-input); padding: 8px; border-radius: 4px; font-size: 12px; overflow-x: auto;">{{ JSON.stringify(selectedCall.query_params, null, 2) }}</pre>
          </div>

          <div class="mb-8" v-if="selectedCall.request_headers && Object.keys(selectedCall.request_headers).length">
            <div style="color: #8b949e; font-size: 12px;">リクエストヘッダー</div>
            <pre style="background: var(--color-bg-input); padding: 8px; border-radius: 4px; font-size: 12px; overflow-x: auto; max-height: 150px;">{{ JSON.stringify(selectedCall.request_headers, null, 2) }}</pre>
          </div>

          <div class="mb-8" v-if="selectedCall.request_body">
            <div style="color: #8b949e; font-size: 12px;">リクエストボディ</div>
            <pre style="background: var(--color-bg-input); padding: 8px; border-radius: 4px; font-size: 12px; overflow-x: auto; max-height: 200px;">{{ JSON.stringify(selectedCall.request_body, null, 2) }}</pre>
          </div>

          <div class="mb-8" v-if="selectedCall.response_headers && Object.keys(selectedCall.response_headers).length">
            <div style="color: #8b949e; font-size: 12px;">レスポンスヘッダー</div>
            <pre style="background: var(--color-bg-input); padding: 8px; border-radius: 4px; font-size: 12px; overflow-x: auto; max-height: 150px;">{{ JSON.stringify(selectedCall.response_headers, null, 2) }}</pre>
          </div>

          <div class="mb-8" v-if="selectedCall.response_body_preview">
            <div class="flex-between">
              <div style="color: var(--color-text-muted); font-size: 12px;">
                レスポンスボディ（プレビュー<span v-if="isPreviewTruncated"> · 1024文字で切り詰め</span>）
              </div>
              <button
                v-if="selectedCall.response_body_path"
                class="btn"
                style="font-size: 11px; padding: 2px 8px;"
                @click="downloadResponseBody"
              >フルボディをダウンロード</button>
            </div>
            <pre style="background: var(--color-bg-input); padding: 8px; border-radius: 4px; font-size: 12px; overflow-x: auto; max-height: 300px;">{{ typeof selectedCall.response_body_preview === 'string' ? selectedCall.response_body_preview : JSON.stringify(selectedCall.response_body_preview, null, 2) }}</pre>
          </div>

          <div v-if="selectedCall.endpointPattern" class="mb-8">
            <div style="color: #8b949e; font-size: 12px;">正規化パターン</div>
            <div style="font-family: monospace; font-size: 13px;">{{ selectedCall.endpointPattern }}</div>
          </div>

          <div class="mb-8">
            <div style="color: #8b949e; font-size: 12px;">メモ</div>
            <input
              :value="selectedCall.memo"
              @change="updateMemo($event.target.value)"
              placeholder="メモを入力"
              style="width: 100%; padding: 6px 10px; background: var(--color-bg-input); border: 1px solid var(--color-border); border-radius: 4px; color: var(--color-text); font-size: 13px;"
            />
          </div>
        </div>
      </div>
    </div>
  </div>
  <div v-else class="empty">読み込み中...</div>
</template>
