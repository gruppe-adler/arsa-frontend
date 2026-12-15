<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, useId, watch } from 'vue';
import { Mod } from '../api/model';
import { useToast } from '../composables/useToast.ts';
import { useWorkshopStore } from '../stores/workshop';
import { modFieldErrors, ModTextField } from '../utils/modValidation';

const props = defineProps<{
    mod: Mod;
    /** The ids of the other mods in the list. */
    takenIds: string[];
}>();
const emit = defineEmits<{ save: [mod: Mod]; cancel: []; violation: [isViolating: boolean] }>();

const { toast } = useToast();
const workshopStore = useWorkshopStore();

const fields: ModTextField[] = ['modId', 'name', 'version'];
const idPrefix = useId();
const rowEl = ref<HTMLElement | null>(null);

// The row is keyed by modId, so `mod` is the same mod for as long as this component lives.
const original: Record<ModTextField, string> = {
    modId: props.mod.modId,
    name: props.mod.name,
    version: props.mod.version ?? ''
};
const draft = reactive({ ...original });

const isDirty = computed(() => fields.some(field => draft[field].trim() !== original[field]));

const editedMod = computed<Mod>(() => ({
    ...props.mod,
    modId: draft.modId.trim(),
    name: draft.name.trim(),
    version: draft.version.trim() || undefined
}));

const errors = computed(() => {
    const found = modFieldErrors(editedMod.value);
    // A value that was already in the list doesn't keep the other fields from being changed.
    const errorOf = (field: ModTextField) => (draft[field].trim() === original[field] ? undefined : found[field]);
    const isTaken = props.takenIds.includes(editedMod.value.modId);
    return {
        modId: isTaken ? 'This mod is already in the list.' : errorOf('modId'),
        name: errorOf('name'),
        version: errorOf('version')
    };
});
const hasErrors = computed(() => Object.values(errors.value).some(Boolean));

// An unfinished edit counts as a violation, so the form can't be saved without it.
watch(isDirty, value => emit('violation', value));
onBeforeUnmount(() => {
    if (isDirty.value) emit('violation', false);
});

onMounted(() => {
    rowEl.value?.scrollIntoView({ block: 'nearest' });
    rowEl.value?.querySelector('input')?.focus({ preventScroll: true });
});

function save() {
    if (hasErrors.value) return;
    if (isDirty.value) emit('save', editedMod.value);
    else emit('cancel');
}

// Another id usually means another mod, so take over its name as well.
async function onPaste(field: ModTextField, event: ClipboardEvent) {
    const pasted = event.clipboardData?.getData('text')?.trim() ?? '';
    if (field !== 'modId' || !/^[0-9A-F]{16}$/.test(pasted)) return;

    try {
        const detail = await workshopStore.getDetail(pasted);
        if (detail?.asset.name && draft.modId.trim() === pasted) draft.name = detail.asset.name;
    } catch {
        toast.error('Could not resolve mod name', `Could not look up a name for ${pasted}. Enter it manually.`);
    }
}
</script>

<template>
    <!-- Escape stops here, so it doesn't also close the expanded mods table. -->
    <div ref="rowEl" class="mod-edit" data-field-id="mods.edit" @keydown.esc.stop="emit('cancel')">
        <div v-for="field in fields" :key="field" class="mod-edit-field">
            <label :for="`${idPrefix}-${field}`">{{ field }}</label>
            <div>
                <input
                    :id="`${idPrefix}-${field}`"
                    v-model="draft[field]"
                    class="input"
                    type="text"
                    :placeholder="field === 'version' ? 'Latest' : undefined"
                    :aria-invalid="!!errors[field]"
                    :aria-describedby="errors[field] ? `${idPrefix}-${field}-error` : undefined"
                    @keydown.enter.prevent="save"
                    @paste="onPaste(field, $event)"
                />
                <p v-if="errors[field]" :id="`${idPrefix}-${field}-error`" class="mod-edit-error">{{ errors[field] }}</p>
            </div>
        </div>
        <div class="mod-edit-foot">
            <span v-if="isDirty" class="mod-edit-note">Apply or cancel this edit before saving.</span>
            <div class="btn-group">
                <button class="btn" type="button" :disabled="hasErrors" @click="save">Apply</button>
                <button class="btn" type="button" @click="emit('cancel')">Cancel</button>
            </div>
        </div>
    </div>
</template>

<style scoped>
.mod-edit {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 10px;
    border-bottom: 1px solid var(--line);
    background: var(--bg-soft);
    /* Keeps the row clear of the sticky filter and header when it's scrolled into view. */
    scroll-margin-top: 80px;
}
.mod-edit:last-child {
    border-bottom: none;
}
.mod-edit-field {
    display: grid;
    grid-template-columns: 80px 1fr;
    gap: 4px 12px;
    align-items: baseline;
}
.mod-edit-field label {
    font-family: 'Geist Mono', ui-monospace, monospace;
    font-size: 12px;
    color: var(--ink-2);
}
.mod-edit-error {
    margin: 4px 0 0;
    font-size: 12px;
    color: var(--red);
}
.mod-edit-foot {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 8px 12px;
}
.mod-edit-note {
    font-size: 12px;
    color: var(--ink-3);
}
</style>
