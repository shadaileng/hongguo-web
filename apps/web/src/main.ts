import { createApp } from 'vue';
import App from './App.vue';
import router from './router';
import { pinia } from './stores/pinia';
import { useSettingsStore } from './stores/settings';
import './style.css';

const app = createApp(App);
app.use(pinia);
app.use(router);

useSettingsStore(pinia).applyTheme();

app.mount('#app');
