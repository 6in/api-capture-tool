<script setup>
import { ref, computed, onMounted } from 'vue';
import { useApi } from '../composables/useApi.js';
import { useDialog } from '../composables/useDialog.js';

const props = defineProps({ id: String });
const api = useApi();
const dialog = useDialog();
const project = ref(null);
const showScenarioForm = ref(false);
const scenarioForm = ref({ name: '', goal: '', precondition: '', expected_flow: '', save_auth: false });
const endpointSearch = ref('');
const generatingSpec = ref(false);
const enrichSpec = ref(false);
const enrichModel = ref('');
const llmStatus = ref({ available: false, model: '', models: [] });

const filteredEndpoints = computed(() => {
  const eps = project.value?.endpoints || [];
  const q = endpointSearch.value.trim().toLowerCase();
  if (!q) return eps;
  return eps.filter(ep =>
    ep.method.toLowerCase().includes(q) ||
    ep.path_pattern.toLowerCase().includes(q) ||
    (ep.category || '').toLowerCase().includes(q)
  );
});

onMounted(async () => {
  project.value = await api.get(`/projects/${props.id}`);
  api.get('/openapi/llm-status').then((s) => {
    llmStatus.value = s;
    enrichModel.value = s.model || '';
  }).catch(() => {});
});

async function generateOpenApi() {
  if (generatingSpec.value) return;
  generatingSpec.value = true;
  try {
    let q = '';
    if (enrichSpec.value) {
      q = '?enrich=true';
      if (enrichModel.value) q += `&model=${encodeURIComponent(enrichModel.value)}`;
    }
    const blob = await api.getBlob(`/openapi/${props.id}${q}`);
    const slug = (project.value?.name || 'api').replace(/[^a-zA-Z0-9]+/g, '-').toLowerCase();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slug}-openapi.yaml`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  } catch (e) {
    await dialog.alert(`OpenAPI生成に失敗しました: ${e.message}`);
  } finally {
    generatingSpec.value = false;
  }
}

function previewOpenApi() {
  let url = `/api/openapi/${props.id}/viewer`;
  if (enrichSpec.value) {
    url += '?enrich=true';
    if (enrichModel.value) url += `&model=${encodeURIComponent(enrichModel.value)}`;
  }
  window.open(url, '_blank', 'noopener');
}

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
      <router-link to="/" style="color: var(--color-text-muted); font-size: 13px;">← プロジェクト一覧</router-link>
    </div>

    <div class="flex-between mb-16">
      <div>
        <h1 style="font-size: 24px;">{{ project.name }}</h1>
        <div style="color: var(--color-text-muted); font-size: 13px;">{{ project.base_url }}</div>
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
        <input v-model="scenarioForm.name" placeholder="例: プロジェクト新規登録フロー" />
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
        <div style="color: var(--color-text-muted); font-size: 12px; margin-top: 4px;">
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
          <div v-if="s.goal" style="color: var(--color-text-muted); font-size: 13px; margin-top: 4px;">{{ s.goal }}</div>
        </div>
        <button class="btn btn-danger" @click="deleteScenario(s.id)" style="font-size: 12px;">削除</button>
      </div>
    </div>

    <!-- Discovered Endpoints -->
    <div class="flex-between mt-12 mb-8">
      <h2 class="section-title" style="margin-bottom: 0;">発見済みAPI</h2>
      <div style="display: flex; align-items: center; gap: 12px;">
        <span v-if="project.endpoints?.length" style="color: var(--color-text-muted); font-size: 13px;">
          {{ filteredEndpoints.length }}/{{ project.endpoints.length }} 件
        </span>
        <label
          v-if="llmStatus.available"
          title="ローカルLLMで説明文・分類を補強"
          style="display: flex; align-items: center; gap: 4px; font-size: 12px; color: var(--color-text-muted); cursor: pointer;"
        >
          <input type="checkbox" v-model="enrichSpec" /> LLMで補強
        </label>
        <select
          v-if="llmStatus.available && enrichSpec"
          v-model="enrichModel"
          style="font-size: 12px; padding: 3px 6px; border-radius: 6px; border: 1px solid var(--color-border); background: var(--color-bg-input); color: var(--color-text);"
        >
          <option v-for="m in llmStatus.models" :key="m" :value="m">{{ m }}</option>
        </select>
        <button
          class="btn"
          style="font-size: 12px;"
          :disabled="!project.endpoints?.length"
          @click="previewOpenApi"
        >
          プレビュー
        </button>
        <button
          class="btn btn-primary"
          style="font-size: 12px;"
          :disabled="!project.endpoints?.length || generatingSpec"
          @click="generateOpenApi"
        >
          {{ generatingSpec ? '生成中...' : 'OpenAPI生成' }}
        </button>
      </div>
    </div>

    <div v-if="project.endpoints?.length" class="mb-8">
      <input
        v-model="endpointSearch"
        placeholder="APIを検索... (メソッド, パス, カテゴリ)"
        style="width: 100%; padding: 8px 12px; border-radius: 6px; border: 1px solid var(--color-border); background: var(--color-bg-input); color: var(--color-text); font-size: 14px;"
      />
    </div>

    <div v-if="!project.endpoints?.length" class="card empty">まだAPIが検出されていません</div>
    <div v-else-if="!filteredEndpoints.length" class="card empty">一致するAPIがありません</div>

    <table v-else style="width: 100%; border-collapse: collapse;">
      <thead>
        <tr style="border-bottom: 1px solid var(--color-border);">
          <th style="text-align: left; padding: 8px; color: var(--color-text-muted); font-size: 13px;">メソッド</th>
          <th style="text-align: left; padding: 8px; color: var(--color-text-muted); font-size: 13px;">パスパターン</th>
          <th style="text-align: left; padding: 8px; color: var(--color-text-muted); font-size: 13px;">カテゴリ</th>
          <th style="text-align: right; padding: 8px; color: var(--color-text-muted); font-size: 13px;">呼出回数</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="ep in filteredEndpoints" :key="ep.id" style="border-bottom: 1px solid var(--color-border-row);">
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
