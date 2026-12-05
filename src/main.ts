import { createApp } from 'vue';
import { createPinia } from 'pinia';
import router from './plugins/router';
import './style.css';
import App from './App.vue';
import { useAuthStore } from './stores/auth.ts';

const app = createApp(App);
const pinia = createPinia();

app.use(pinia);
app.use(router);

const bootstrap = async () => {
    const auth = useAuthStore();
    // Views are loaded on demand: wait for the first route, so App sees its meta when it mounts.
    // A failed navigation still mounts the app.
    await Promise.all([auth.init(), router.isReady().catch(() => undefined)]);
    app.mount('#app');
};

void bootstrap();
