<script setup>
import { ref, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { useApi } from '../composables/useApi.js';
import { useDialog } from '../composables/useDialog.js';

const props = defineProps({ id: String });
const api = useApi();
const dialog = useDialog();
const router = useRouter();
const scenario = ref(null);
const editing = ref(false);
const editForm = ref({});
const sessionMemo = ref('');
const starting = ref(false);

onMounted(async () => {
  scenario.value = await api.get(`/scenarios/${props.id}`);
});

function startEdit() {
  editForm.value = {
    name: scenario.value.name,
    goal: scenario.value.goal,
    precondition: scenario.value.precondition,
    expected_flow: scenario.value.expected_flow,
    findings: scenario.value.findings,
    save_auth: scenario.value.save_auth || false,
  };
  editing.value = true;
}

async function saveEdit() {
  const updated = await api.put(`/scenarios/${props.id}`, editForm.value);
  Object.assign(scenario.value, updated);
  editing.value = false;
}

async function startCapture() {
  if (starting.value) return;
  starting.value = true;
  try {
    const session = await api.post('/capture/start', {
      scenario_id: props.id,
      memo: sessionMemo.value,
    });
    router.push(`/capture/${session.id}`);
  } catch (err) {
    dialog.alert(err.message);
    starting.value = false;
  }
}

async function deleteSession(sessionId) {
  const ok = await dialog.confirm('このセッションを削除しますか？キャプチャしたコール履歴もすべて削除されます。');
  if (!ok) return;
  await api.del(`/sessions/${sessionId}`);
  scenario.value.sessions = scenario.value.sessions.filter(s => s.id !== sessionId);
}

function formatDate(d) {
  if (!d) return '-';
  return new Date(d).toLocaleString('ja-JP');
}
</script>

<template>
  <div v-if="scenario">
    <div class="mb-8">
      <router-link :to="`/project/${scenario.project?.id}`" style="color: var(--color-text-muted); font-size: 13px;">
        ← {{ scenario.project?.name }}
      </router-link>
    </div>

    <div class="flex-between mb-16">
      <div>
        <h1 style="font-size: 24px;">{{ scenario.name }}</h1>
        <span :class="`status-${scenario.status}`" style="font-size: 13px;">{{ scenario.status }}</span>
      </div>
      <div class="flex gap-8">
        <button class="btn" @click="startEdit" v-if="!editing">編集</button>
      </div>
    </div>

    <!-- Edit mode -->
    <div v-if="editing" class="card mb-16">
      <div class="form-group">
        <label>シナリオ名</label>
        <input v-model="editForm.name" />
      </div>
      <div class="form-group">
        <label>調査目的</label>
        <textarea v-model="editForm.goal"></textarea>
      </div>
      <div class="form-group">
        <label>前提条件</label>
        <textarea v-model="editForm.precondition"></textarea>
      </div>
      <div class="form-group">
        <label>想定フロー</label>
        <textarea v-model="editForm.expected_flow"></textarea>
      </div>
      <div class="form-group">
        <label>Findings（調査結果）</label>
        <textarea v-model="editForm.findings" rows="4"></textarea>
      </div>
      <div class="form-group">
        <label class="toggle-label">
          <span class="toggle-switch" :class="{ active: editForm.save_auth }" @click="editForm.save_auth = !editForm.save_auth">
            <span class="toggle-knob"></span>
          </span>
          <span>認証情報を保存する</span>
        </label>
        <div style="color: var(--color-text-muted); font-size: 12px; margin-top: 4px;">
          ONにすると、セッション終了時にCookie・ログイン状態を保存し、次回以降のセッションで自動復元します
        </div>
      </div>
      <div class="flex gap-8">
        <button class="btn btn-primary" @click="saveEdit">保存</button>
        <button class="btn" @click="editing = false">キャンセル</button>
      </div>
    </div>

    <!-- Scenario info -->
    <div v-else class="card mb-16">
      <div v-if="scenario.goal" class="mb-8">
        <div style="color: var(--color-text-muted); font-size: 13px;">調査目的</div>
        <div style="white-space: pre-wrap;">{{ scenario.goal }}</div>
      </div>
      <div v-if="scenario.precondition" class="mb-8">
        <div style="color: var(--color-text-muted); font-size: 13px;">前提条件</div>
        <div style="white-space: pre-wrap;">{{ scenario.precondition }}</div>
      </div>
      <div v-if="scenario.expected_flow" class="mb-8">
        <div style="color: var(--color-text-muted); font-size: 13px;">想定フロー</div>
        <div style="white-space: pre-wrap;">{{ scenario.expected_flow }}</div>
      </div>
      <div v-if="scenario.findings" class="mb-8">
        <div style="color: var(--color-text-muted); font-size: 13px;">Findings</div>
        <div style="white-space: pre-wrap;">{{ scenario.findings }}</div>
      </div>
      <div v-if="scenario.save_auth" class="mb-8">
        <span class="auth-badge">🔐 認証情報を保存</span>
      </div>
    </div>

    <!-- Start capture -->
    <div class="card mb-16">
      <h3 class="section-title">キャプチャ開始</h3>
      <div class="form-group">
        <label>セッションメモ</label>
        <input v-model="sessionMemo" placeholder="このセッションの狙い" />
      </div>
      <button class="btn btn-primary" @click="startCapture" :disabled="starting">
        {{ starting ? '起動中...' : 'ブラウザを起動してキャプチャ開始' }}
      </button>
    </div>

    <!-- Session history -->
    <h2 class="section-title">セッション履歴</h2>
    <div v-if="!scenario.sessions?.length" class="card empty">まだセッションがありません</div>

    <div v-for="s in scenario.sessions" :key="s.id" class="card">
      <div class="flex-between">
        <div>
          <router-link :to="`/capture/${s.id}`" style="font-weight: 600;">
            セッション {{ formatDate(s.started_at) }}
          </router-link>
          <span :class="`status-${s.status}`" style="margin-left: 12px; font-size: 13px;">{{ s.status }}</span>
          <div style="color: #8b949e; font-size: 13px; margin-top: 2px;">
            {{ s.call_count }} calls
            <span v-if="s.memo"> · {{ s.memo }}</span>
          </div>
        </div>
        <button class="btn" style="font-size: 12px; color: var(--color-danger, #f85149);" @click="deleteSession(s.id)">削除</button>
      </div>
    </div>
  </div>
  <div v-else class="empty">読み込み中...</div>
</template>
