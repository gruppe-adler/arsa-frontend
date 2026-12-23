<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import FormNumberInput from './FormNumberInput.vue';
import { useSettingsStore } from '../stores/settings';
import { useToast } from '../composables/useToast';

/** Ten years; anything longer is better said with 0, which keeps archived servers until someone deletes them. */
const MAX_RETENTION_DAYS = 3650;

const settingsStore = useSettingsStore();
const { toast } = useToast();

const days = ref(settingsStore.archiveRetentionDays);
const invalid = ref(false);
const busy = ref(false);

onMounted(async () => {
    await settingsStore.load().catch(() => null);
    days.value = settingsStore.archiveRetentionDays;
});

const changed = computed(() => days.value !== settingsStore.archiveRetentionDays);

async function save() {
    busy.value = true;
    try {
        await settingsStore.update({ archiveRetentionDays: days.value });
        toast.info('Archive retention saved');
    } catch {
        // customFetch already showed the error as a toast
    } finally {
        busy.value = false;
    }
}
</script>

<template>
    <div class="card card-wide">
        <div class="card-eyebrow">Servers</div>
        <h3>Archive</h3>
        <p>
            Deleted servers go to the archive with their settings, profile, logs and bans, and can be restored from there. After this many
            days they are deleted for good, which is checked every hour. 0 keeps them until someone deletes them in the archive.
        </p>
        <div class="card-foot">
            <FormNumberInput
                v-model="days"
                :name="'keep deleted servers for (days)'"
                :minVal="0"
                :maxVal="MAX_RETENTION_DAYS"
                :readonly="busy"
                @violation="v => (invalid = v)"
            />
            <button class="btn btn-primary" type="button" :disabled="busy || invalid || !changed" @click="save">Save</button>
            <RouterLink class="archive-link" to="/archived-servers">Open the archive</RouterLink>
        </div>
    </div>
</template>

<style scoped>
.card {
    border: 1px solid var(--line);
    border-radius: var(--radius-lg);
    padding: 28px;
    background: var(--bg);
}
.card-wide {
    grid-column: 1 / -1;
}
.card-eyebrow {
    font-size: 11.5px;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--ink-3);
    font-weight: 600;
    margin-bottom: 14px;
}
.card h3 {
    font-size: 17px;
    margin: 0 0 6px;
    font-weight: 600;
    letter-spacing: -0.01em;
}
.card p {
    margin: 0 0 20px;
    color: var(--ink-3);
    font-size: 13.5px;
    max-width: 80ch;
}
.card-foot {
    display: flex;
    align-items: flex-end;
    flex-wrap: wrap;
    gap: 16px;
}
.archive-link {
    font-size: 13px;
    color: var(--indigo);
    text-decoration: none;
    font-weight: 500;
    padding-bottom: 8px;
}
.archive-link:hover {
    text-decoration: underline;
}
</style>
