import { createRouter, createWebHistory } from 'vue-router';
import ProjectList from './views/ProjectList.vue';
import ProjectDetail from './views/ProjectDetail.vue';
import ScenarioDetail from './views/ScenarioDetail.vue';
import CaptureMonitor from './views/CaptureMonitor.vue';

const routes = [
  { path: '/', component: ProjectList },
  { path: '/project/:id', component: ProjectDetail, props: true },
  { path: '/scenario/:id', component: ScenarioDetail, props: true },
  { path: '/capture/:sessionId', component: CaptureMonitor, props: true },
];

export default createRouter({
  history: createWebHistory(),
  routes,
});
