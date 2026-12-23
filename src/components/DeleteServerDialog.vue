<script setup lang="ts">
import { computed, ref } from 'vue';
import Dialog from './Dialog.vue';
import { useServersStore } from '../stores/servers';
import { useSettingsStore } from '../stores/settings';

const props = defineProps<{ uuid?: string; name: string }>();
const emit = defineEmits<{ deleted: [permanent: boolean] }>();

const serversStore = useServersStore();
const settingsStore = useSettingsStore();

// Archiving is the default; deleting for good has to be picked.
const permanent = ref(false);

function onOpen(open: boolean) {
    if (open) {
        permanent.value = false;
        // For the retention in the description; the default is shown if this fails.
        settingsStore.load().catch(() => null);
    }
}

const description = computed(() => {
    if (permanent.value) {
        return 'The server is stopped and deleted with its profile, logs and bans. This cannot be undone.';
    }
    const days = settingsStore.archiveRetentionDays;
    const kept = days > 0 ? `for ${days} day${days === 1 ? '' : 's'}` : 'until someone deletes it there';
    return `The server is stopped and moved to the archive, where it can be restored ${kept}. Its profile, logs and bans are kept; its downloaded mods are removed and download again when it starts.`;
});

async function onDelete() {
    if (!props.uuid) {
        return;
    }
    const deletedPermanently = permanent.value;
    try {
        if (await serversStore.delete(props.uuid, deletedPermanently)) {
            emit('deleted', deletedPermanently);
        }
    } catch {
        // customFetch already showed the error as a toast
    }
}
</script>

<template>
    <Dialog
        :triggerLabel="'Delete'"
        :titleLabel="`Delete ${props.name}`"
        :description="description"
        :cancelLabel="'Cancel'"
        :handleLabel="permanent ? 'Delete permanently' : 'Move to archive'"
        :disabled="!props.uuid"
        :handleFunction="onDelete"
        @update:open="onOpen"
    >
        <label class="delete-permanently">
            <input v-model="permanent" type="checkbox" />
            Delete permanently instead of archiving
        </label>
    </Dialog>
</template>

<style scoped>
.delete-permanently {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 20px;
    font-size: 14px;
    color: var(--ink-2);
    cursor: pointer;
}
</style>
