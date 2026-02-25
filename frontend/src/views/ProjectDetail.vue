<script setup>
import { ref, onMounted } from 'vue';
import { useApi } from '../composables/useApi.js';
import { useDialog } from '../composables/useDialog.js';

const props = defineProps({ id: String });
const api = useApi();
const dialog = useDialog();
const project = ref(null);
const showScenarioForm = ref(false);
const scenarioForm = ref({ name: '', goal: '', precondition: '', expected_flow: '', save_auth: false });

onMounted(async () => {
  project.value = await api.get(`/projects/${props.id}`);
});

async function createScenario() {
  if (!scenarioForm.value.name) return;
  const s = await api.post('/scenarios', { ...scenarioForm.value, project_id: props.id });
  project.value.scenarios.unshift(s);
  scenarioForm.value = { name: '', goal: '', precondition: '', expected_flow: '', save_auth: false };
  showScenarioForm.value = false;
}

async function deleteScenario(id) {
  const ok = await dialog.confirm('このシナリオを削除しますか？', {
    title: 'シナリオの削除',
    confirmLabel: '削除',
    variant: 'danger',
  });
  if (!ok) return;
  await api.del(`/scenarios/${id}`);
  project.value.scenarios = project.value.scenarios.filter(s => s.id !== id);
}

function methodBadgeClass(method) {
  return `badge badge-${method.toLowerCase()}`;
}
</script>

<template>
  <div v-if="project">
    <div class="mb-8">
      <router-link to="/" style="color: #8b949e; font-size: 13px;">← プロジェクト一覧</router-link>
    </div>

    <div class="flex-between mb-16">
      <div>
        <h1 style="font-size: 24px;">{{ project.name }}</h1>
        <div style="color: #8b949e; font-size: 13px;">{{ project.base_url }}</div>
      </div>
    </div>

    <!-- Scenarios -->
    <div class="flex-between mb-8">
      <h2 class="section-title" style="margin-bottom: 0;">シナリオ</h2>
      <button class="btn btn-primary" @click="showScenarioForm = !showScenarioForm">
        {{ showScenarioForm ? 'キャンセル' : '+ 新規シナリオ' }}
      </button>
    </div>

    <div v-if="showScenarioForm" class="card mb-16">
      <div class="form-group">
        <label>シナリオ名</label>
        <input v-model="scenarioForm.name" placeholder="例: プロジェクト新規登録フロー" @keyup.enter="createScenario" />
      </div>
      <div class="form-group">
        <label>調査目的</label>
        <textarea v-model="scenarioForm.goal" placeholder="何を調べたいか"></textarea>
      </div>
      <div class="form-group">
        <label>前提条件</label>
        <textarea v-model="scenarioForm.precondition" placeholder="テストデータ等"></textarea>
      </div>
      <div class="form-group">
        <label>想定フロー</label>
        <textarea v-model="scenarioForm.expected_flow" placeholder="想定される画面遷移"></textarea>
      </div>
      <div class="form-group">
        <label class="toggle-label">
          <span class="toggle-switch" :class="{ active: scenarioForm.save_auth }" @click="scenarioForm.save_auth = !scenarioForm.save_auth">
            <span class="toggle-knob"></span>
          </span>
          <span>認証情報を保存する</span>
        </label>
        <div style="color: #8b949e; font-size: 12px; margin-top: 4px;">
          ONにすると、セッション終了時にCookie・ログイン状態を保存し、次回以降のセッションで自動復元します
        </div>
      </div>
      <button class="btn btn-primary" @click="createScenario">作成</button>
    </div>

    <div v-if="!project.scenarios?.length" class="card empty">シナリオがありません</div>

    <div v-for="s in project.scenarios" :key="s.id" class="card">
      <div class="flex-between">
        <div>
          <router-link :to="`/scenario/${s.id}`" style="font-weight: 600;">{{ s.name }}</router-link>
          <span :class="`status-${s.status}`" style="margin-left: 12px; font-size: 13px;">{{ s.status }}</span>
          <div v-if="s.goal" style="color: #8b949e; font-size: 13px; margin-top: 4px;">{{ s.goal }}</div>
        </div>
        <button class="btn btn-danger" @click="deleteScenario(s.id)" style="font-size: 12px;">削除</button>
      </div>
    </div>

    <!-- Discovered Endpoints -->
    <h2 class="section-title mt-12">発見済みAPI</h2>
    <div v-if="!project.endpoints?.length" class="card empty">まだAPIが検出されていません</div>

    <table v-else style="width: 100%; border-collapse: collapse;">
      <thead>
        <tr style="border-bottom: 1px solid #30363d;">
          <th style="text-align: left; padding: 8px; color: #8b949e; font-size: 13px;">メソッド</th>
          <th style="text-align: left; padding: 8px; color: #8b949e; font-size: 13px;">パスパターン</th>
          <th style="text-align: left; padding: 8px; color: #8b949e; font-size: 13px;">カテゴリ</th>
          <th style="text-align: right; padding: 8px; color: #8b949e; font-size: 13px;">呼出回数</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="ep in project.endpoints" :key="ep.id" style="border-bottom: 1px solid #21262d;">
          <td style="padding: 8px;"><span :class="methodBadgeClass(ep.method)">{{ ep.method }}</span></td>
          <td style="padding: 8px; font-family: monospace; font-size: 13px;">{{ ep.path_pattern }}</td>
          <td style="padding: 8px; font-size: 13px;">{{ ep.category }}</td>
          <td style="padding: 8px; text-align: right; font-size: 13px;">{{ ep.call_count }}</td>
        </tr>
      </tbody>
    </table>
  </div>
  <div v-else class="empty">読み込み中...</div>
</template>
