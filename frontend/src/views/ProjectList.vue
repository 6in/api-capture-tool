<script setup>
import { ref, onMounted } from 'vue';
import { useApi } from '../composables/useApi.js';
import { useDialog } from '../composables/useDialog.js';

const api = useApi();
const dialog = useDialog();
const projects = ref([]);
const showForm = ref(false);
const form = ref({ name: '', base_url: '', description: '' });
const loading = ref(true);

onMounted(async () => {
  projects.value = await api.get('/projects');
  loading.value = false;
});

async function createProject() {
  if (!form.value.name || !form.value.base_url) return;
  const p = await api.post('/projects', form.value);
  projects.value.unshift(p);
  form.value = { name: '', base_url: '', description: '' };
  showForm.value = false;
}

async function deleteProject(id) {
  const ok = await dialog.confirm('このプロジェクトを削除しますか？', {
    title: 'プロジェクトの削除',
    confirmLabel: '削除',
    variant: 'danger',
  });
  if (!ok) return;
  await api.del(`/projects/${id}`);
  projects.value = projects.value.filter(p => p.id !== id);
}
</script>

<template>
  <div>
    <div class="flex-between mb-16">
      <h1 style="font-size: 24px;">プロジェクト一覧</h1>
      <button class="btn btn-primary" @click="showForm = !showForm">
        {{ showForm ? 'キャンセル' : '+ 新規プロジェクト' }}
      </button>
    </div>

    <div v-if="showForm" class="card mb-16">
      <div class="form-group">
        <label>プロジェクト名</label>
        <input v-model="form.name" placeholder="例: 設計情報管理システム" @keyup.enter="createProject" />
      </div>
      <div class="form-group">
        <label>Base URL</label>
        <input v-model="form.base_url" placeholder="https://internal.example.com" @keyup.enter="createProject" />
      </div>
      <div class="form-group">
        <label>説明</label>
        <textarea v-model="form.description" placeholder="プロジェクトの説明"></textarea>
      </div>
      <button class="btn btn-primary" @click="createProject">作成</button>
    </div>

    <div v-if="loading" class="empty">読み込み中...</div>
    <div v-else-if="!projects.length" class="empty">プロジェクトがありません。新規作成してください。</div>

    <div v-for="p in projects" :key="p.id" class="card">
      <div class="flex-between">
        <div>
          <router-link :to="`/project/${p.id}`" style="font-size: 18px; font-weight: 600;">
            {{ p.name }}
          </router-link>
          <div style="color: #8b949e; font-size: 13px; margin-top: 4px;">{{ p.base_url }}</div>
          <div v-if="p.description" style="color: #8b949e; font-size: 13px; margin-top: 4px;">
            {{ p.description }}
          </div>
        </div>
        <button class="btn btn-danger" @click="deleteProject(p.id)" style="font-size: 12px;">削除</button>
      </div>
    </div>
  </div>
</template>
