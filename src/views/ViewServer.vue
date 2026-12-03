<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useServersStore } from '../stores/servers';
import { defaultServer } from '../utils/defaults';
import Loading from '../components/Loading.vue';
import NotFound from '../components/NotFound.vue';
import ConfigForm from '../components/ConfigForm.vue';
import TabStats from '../components/TabStats.vue';
import TabSize from '../components/TabSize.vue';
import TabLogs from '../components/TabLogs.vue';
import { Server } from '../api/model';
import { SettingOrModTab } from '../utils/type';
import TabProfile from '../components/TabProfile.vue';
import TabPlayers from '../components/TabPlayers.vue';
import TabConsole from '../components/TabConsole.vue';
import { useAuthStore } from '../stores/auth';
import { useLiveStore } from '../stores/live';

const route = useRoute();
const router = useRouter();
const loading = ref(true);
const found = ref(false);
const inputViolationCounter = ref(0);
const serversStore = useServersStore();
const liveStore = useLiveStore();
const isAdmin = useAuthStore().hasRole(import.meta.env.VITE_API_ADMIN_ROLE);
const server = ref<Server>(defaultServer);
const tabs = [
    { key: 'settings', label: 'Settings' },
    { key: 'mods', label: 'Mods' },
    { key: 'players', label: 'Players' },
    ...(isAdmin ? [{ key: 'console', label: 'Console' }] : []),
    { key: 'stats', label: 'Stats' },
    { key: 'size', label: 'Size' },
    { key: 'logs', label: 'Logs' },
    { key: 'profiles', label: 'Profile files' }
];
const validTabs = tabs.map(tab => tab.key);
const activeTab = ref<string>(validTabs.includes(route.query.tab as string) ? (route.query.tab as string) : 'settings');
const liveStatus = computed(() => (server.value.uuid ? liveStore.status[server.value.uuid] : undefined));

serversStore.getAll().then(() => {
    const result = serversStore.servers.find(i => i.uuid === route.params.id);
    if (result) {
        server.value = result;
        found.value = true;
    }
    loading.value = false;
});

// Updates arrive every 10 s over the WebSocket; load once so the count shows right away.
watch(
    () => [server.value.uuid, server.value.isRunning] as const,
    ([uuid, running]) => {
        if (uuid && running) {
            liveStore.load(uuid);
        }
    }
);

function onClone() {
    const clone = { ...server.value, name: server.value.name + ' Duplicate', uuid: '' };
    serversStore.add(clone).then(() => router.push('/servers-list'));
}

const isFormTab = computed(() => activeTab.value === 'settings' || activeTab.value === 'mods');
</script>

<template>
    <Loading v-if="loading" />
    <NotFound v-else-if="!found" />
    <main v-else class="form-container">
        <div class="breadcrumb">
            <a @click="router.push('/servers-list')">Servers</a>
            <span class="sep">/</span>
            <span>{{ server.name }}</span>
        </div>

        <div class="server-detail-header">
            <h1>
                {{ server.name }}
                <span v-if="server.isRunning" class="badge"><span class="dot green"></span>Online</span>
                <span v-if="server.isRunning && liveStatus" class="badge players-badge" title="Players online, from A2S">
                    {{ liveStatus.playerCount }} / {{ liveStatus.maxPlayers }} players
                </span>
                <span v-else class="badge offline"><span class="dot"></span>Offline</span>
            </h1>
            <div class="header-actions">
                <button class="btn" type="button" @click="onClone">Clone</button>
            </div>
        </div>

        <div class="tabs">
            <button
                v-for="tab in tabs"
                :key="tab.key"
                class="tab-btn"
                :class="{ active: activeTab === tab.key }"
                type="button"
                @click="activeTab = tab.key"
            >
                {{ tab.label }}
            </button>
        </div>

        <ConfigForm
            v-if="isFormTab"
            v-model:inputViolationCounter="inputViolationCounter"
            v-model:server="server"
            readonly
            :tab="activeTab as SettingOrModTab"
        />
        <TabPlayers v-else-if="activeTab === 'players'" :serverId="server.uuid ?? ''" :isRunning="server.isRunning" />
        <TabConsole v-else-if="activeTab === 'console'" :serverId="server.uuid ?? ''" :isRunning="server.isRunning" />
        <TabStats v-else-if="activeTab === 'stats'" :serverId="server.uuid ?? ''" :isRunning="server.isRunning" />
        <TabSize v-else-if="activeTab === 'size'" :serverId="server.uuid ?? ''" />
        <TabLogs v-else-if="activeTab === 'logs'" :serverId="server.uuid ?? ''" />
        <TabProfile v-else-if="activeTab === 'profiles'" :serverId="server.uuid ?? ''" />
    </main>
</template>

<style scoped>
.breadcrumb {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
    color: var(--ink-3);
    margin-bottom: 10px;
}
.breadcrumb a {
    color: var(--ink-3);
    text-decoration: none;
    cursor: pointer;
}
.breadcrumb a:hover {
    color: var(--ink);
}
.breadcrumb .sep {
    color: var(--ink-4);
}

.server-detail-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 12px 24px;
    margin-bottom: 32px;
}
.server-detail-header h1 {
    font-size: 26px;
    font-weight: 600;
    letter-spacing: -0.02em;
    margin: 0;
    display: flex;
    align-items: center;
    gap: 12px;
}
.players-badge {
    color: var(--ink-2);
    background: var(--bg-soft);
    border-color: var(--line);
}
.header-actions {
    display: flex;
    align-items: center;
    gap: 8px;
}

.tabs {
    display: flex;
    gap: 2px;
    flex-wrap: wrap;
    border-bottom: 1px solid var(--line);
    margin-bottom: 36px;
}
.tab-btn {
    appearance: none;
    background: none;
    border: none;
    font: inherit;
    font-size: 13.5px;
    font-weight: 500;
    color: var(--ink-3);
    padding: 10px 14px;
    margin-bottom: -1px;
    border-bottom: 2px solid transparent;
    cursor: pointer;
}
.tab-btn:hover {
    color: var(--ink);
}
.tab-btn.active {
    color: var(--ink);
    border-bottom-color: var(--ink);
}

@media (max-width: 480px) {
    .server-detail-header h1 {
        font-size: 20px;
    }
    .header-actions {
        flex-wrap: wrap;
    }
}
</style>
