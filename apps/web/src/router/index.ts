import { createRouter, createWebHistory } from 'vue-router';
import SchemaPage from '../components/SchemaPage.vue';

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    { path: '/', name: 'home', component: SchemaPage, props: { schemaId: 'home' } },
    { path: '/catalog', name: 'catalog', component: SchemaPage, props: { schemaId: 'catalog' } },
    { path: '/search', name: 'search', component: SchemaPage, props: { schemaId: 'search' } },
    { path: '/detail/:id', name: 'detail', component: SchemaPage, props: { schemaId: 'detail' } },
    { path: '/play/:id/:vid', name: 'play', component: SchemaPage, props: { schemaId: 'play' } },
    { path: '/library', name: 'library', component: SchemaPage, props: { schemaId: 'library' } },
    { path: '/history', redirect: () => ({ path: '/library', query: { tab: 'history' } }) },
    { path: '/editor', name: 'editor', component: SchemaPage, props: { schemaId: 'editor' } },
    { path: '/settings', name: 'settings', component: SchemaPage, props: { schemaId: 'settings' } },
    { path: '/login', name: 'login', component: SchemaPage, props: { schemaId: 'login' } },
    { path: '/register', name: 'register', component: SchemaPage, props: { schemaId: 'register' } },
    { path: '/account', name: 'account', component: SchemaPage, props: { schemaId: 'account' } },
    { path: '/admin', name: 'admin', component: SchemaPage, props: { schemaId: 'admin' } },
    { path: '/community', name: 'community', component: SchemaPage, props: { schemaId: 'community' } },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
  scrollBehavior(_to, _from, savedPosition) {
    return savedPosition ?? { top: 0 };
  },
});

export default router;
