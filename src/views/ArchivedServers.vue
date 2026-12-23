<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import prettyBytes from 'pretty-bytes';
import Loading from '../components/Loading.vue';
import EmptyState from '../components/EmptyState.vue';
import Dialog from '../components/Dialog.vue';
import { useArchiveStore } from '../stores/archive';
import { useSettingsStore } from '../stores/settings';
import { useToast } from '../composables/useToast';
import { ArchivedServerResponse } from '../api/model';

const router = useRouter();
const archiveStore = useArchiveStore();
const settingsStore = useSettingsStore();
const { toast } = useToast();

const loading = ref(true);
// The server a restore or delete is running for
const busy = ref<string | null>(null);

Promise.all([archiveStore.load(), settingsStore.load()])
    .catch(() => null)
    .finally(() => (loading.value = false));

const retentionNote = computed(() => {
    const days = settingsStore.archiveRetentionDays;
    if (days === 0) {
        return 'Deleted servers are kept until they are deleted here.';
    }
    return `Deleted servers are kept for ${days} day${days === 1 ? '' : 's'}, then deleted for good.`;
});

function formatDate(value: string): string {
    return new Date(value).toLocaleString();
}

function deletedLine(server: ArchivedServerResponse): string {
    const by = server.archivedBy ? ` by ${server.archivedBy}` : '';
    return `Deleted ${formatDate(server.archivedAt)}${by}`;
}

function expiryLine(server: ArchivedServerResponse): string {
    return server.expiresAt ? `Deleted for good ${new Date(server.expiresAt).toLocaleDateString()}` : 'Kept until deleted here';
}

async function restore(server: ArchivedServerResponse) {
    busy.value = server.uuid;
    try {
        if (await archiveStore.restore(server.uuid)) {
            toast.info(`${server.name} restored`, 'It is back in the server list, stopped.');
        }
    } catch {
        // The request already showed the error.
    } finally {
        busy.value = null;
    }
}

async function remove(server: ArchivedServerResponse) {
    busy.value = server.uuid;
    try {
        if (await archiveStore.remove(server.uuid)) {
            toast.info(`${server.name} deleted for good`);
        }
    } catch {
        // The request already showed the error.
    } finally {
        busy.value = null;
    }
}
</script>

<template>
    <Loading v-if="loading" />
    <main v-else class="page-main">
        <div class="breadcrumb">
            <a @click="router.push('/servers-list')">Servers</a>
            <span class="sep">/</span>
            <span>Archive</span>
        </div>

        <div class="page-header">
            <h1>Archived servers</h1>
            <p>
                Deleted servers with their settings, profile, logs and bans. Restoring one puts it back in the server list, stopped; its
                mods download again when it starts. {{ retentionNote }}
            </p>
        </div>

        <div v-if="archiveStore.servers.length > 0" class="archive-table">
            <div v-for="server in archiveStore.servers" :key="server.uuid" class="archive-row">
                <div class="archive-name">
                    <span class="name">{{ server.name }}</span>
                    <span class="mono uuid">{{ server.uuid }}</span>
                </div>
                <div class="archive-meta">
                    <span>{{ deletedLine(server) }}</span>
                    <span class="muted">{{ prettyBytes(server.size) }} · {{ expiryLine(server) }}</span>
                </div>
                <div class="archive-actions">
                    <button class="btn" type="button" :disabled="busy !== null" @click="restore(server)">Restore</button>
                    <Dialog
                        :disabled="busy !== null"
                        :triggerLabel="'Delete permanently'"
                        :titleLabel="`Delete ${server.name} permanently`"
                        :description="'The server is deleted with its profile, logs and bans. This cannot be undone.'"
                        :cancelLabel="'Cancel'"
                        :handleLabel="'Delete permanently'"
                        :handleFunction="() => remove(server)"
                    />
                </div>
            </div>
        </div>
        <EmptyState v-else message="No archived servers. Deleted servers show up here." />
    </main>
</template>

<style scoped>
.page-main {
    max-width: 1280px;
    margin: 0 auto;
    padding: 48px var(--gutter) 96px;
}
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
.page-header {
    margin-bottom: 32px;
}
.page-header h1 {
    font-size: 28px;
    font-weight: 600;
    letter-spacing: -0.02em;
    margin: 0 0 6px;
}
.page-header p {
    margin: 0;
    color: var(--ink-3);
    font-size: 14px;
    max-width: 72ch;
}

.archive-table {
    border: 1px solid var(--line);
    border-radius: var(--radius-lg);
    overflow: hidden;
    background: var(--bg);
}
.archive-row {
    display: grid;
    grid-template-columns: minmax(220px, 1fr) 1fr auto;
    gap: 24px;
    align-items: center;
    padding: 16px 24px;
    border-bottom: 1px solid var(--line);
}
.archive-row:last-child {
    border-bottom: none;
}
.archive-row:hover {
    background: var(--bg-soft);
}
.archive-name,
.archive-meta {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
}
.name {
    font-weight: 500;
}
.uuid {
    font-size: 12px;
    color: var(--ink-3);
    overflow: hidden;
    text-overflow: ellipsis;
}
.archive-meta {
    font-size: 13px;
    color: var(--ink-2);
}
.muted {
    color: var(--ink-3);
}
.archive-actions {
    display: flex;
    gap: 8px;
}

@media (max-width: 720px) {
    .archive-row {
        grid-template-columns: 1fr;
        gap: 8px;
        padding: 12px 16px;
    }
}
</style>
