<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, useId, watch } from 'vue';
import type { PropType } from 'vue';
import InfoTooltip from './InfoTooltip.vue';
import { useToast } from '../composables/useToast.ts';

const { toast } = useToast();

const props = defineProps({
    readonly: Boolean,
    name: String,
    tooltip: String,
    optionalParam: Boolean,
    /** An entry must match at least one of these. */
    regEx: Array as PropType<string[]>,
    /** Shown when an entry matches none of the regEx patterns. */
    formatHint: { type: String, default: 'This entry has the wrong format.' },
    /** Display names by entry, shown in front of the entry itself. */
    entryNames: Object as PropType<Record<string, string>>,
    fieldId: String
});
const emit = defineEmits<{ violation: [isViolating: boolean] }>();
const model = defineModel<string[] | undefined>({ required: true });

const labelId = useId();
const inputId = useId();
const editInputId = useId();
const errorId = useId();

const items = computed(() => model.value ?? []);
const newItem = ref('');
const listEl = ref<HTMLElement | null>(null);

function setItems(next: string[]) {
    model.value = props.optionalParam && next.length === 0 ? undefined : next;
}

/** Why `value` can't be an entry, or null if it can. `ownIndex` is the entry being edited. */
function problemWith(value: string, ownIndex = -1): string | null {
    if (value === '') return 'Enter a value.';
    if (items.value.some((item, index) => index !== ownIndex && item === value)) return 'This entry is already in the list.';
    if (props.regEx && !props.regEx.some(pattern => new RegExp(pattern).test(value))) return props.formatHint;
    return null;
}

function addItem() {
    const value = newItem.value.trim();
    const problem = problemWith(value);
    if (problem) {
        toast.error('Entry not added', problem);
        return;
    }
    setItems([...items.value, value]);
    newItem.value = '';
}

const editing = ref<{ index: number; original: string; draft: string } | null>(null);
const isDirty = computed(() => !!editing.value && editing.value.draft.trim() !== editing.value.original);
const editProblem = computed(() => (editing.value && isDirty.value ? problemWith(editing.value.draft.trim(), editing.value.index) : null));

// An unfinished edit counts as a violation, so the form can't be saved without it.
watch(isDirty, value => emit('violation', value));
onBeforeUnmount(() => {
    if (isDirty.value) emit('violation', false);
});

// The list was replaced from outside (another server, a config import): the edit has no entry anymore.
watch(items, value => {
    if (editing.value && value[editing.value.index] !== editing.value.original) editing.value = null;
});

async function startEdit(index: number) {
    editing.value = { index, original: items.value[index], draft: items.value[index] };
    await nextTick();
    document.getElementById(editInputId)?.focus();
}

async function stopEdit() {
    const index = editing.value?.index;
    editing.value = null;
    await nextTick();
    listEl.value?.querySelector<HTMLElement>(`[data-edit-index="${index}"]`)?.focus();
}

function saveEdit() {
    if (!editing.value || editProblem.value) return;
    if (isDirty.value) {
        const { index, draft } = editing.value;
        setItems(items.value.map((item, i) => (i === index ? draft.trim() : item)));
    }
    stopEdit();
}

function removeItem(index: number) {
    if (editing.value?.index === index) editing.value = null;
    else if (editing.value && editing.value.index > index) editing.value.index--;
    setItems(items.value.filter((_item, i) => i !== index));
}
</script>

<template>
    <div class="form-input-container" :data-field-id="fieldId">
        <div class="form-input-label">
            <label :id="labelId" :for="inputId">{{ name }}</label>
            <InfoTooltip v-if="tooltip" :content="tooltip" />
        </div>
        <div class="entries-wrap">
            <ul ref="listEl" class="entries" :aria-labelledby="labelId">
                <li v-if="items.length === 0" class="entries-empty">No entries.</li>
                <li v-for="(item, index) in items" :key="index" class="entry">
                    <template v-if="editing?.index === index">
                        <div class="entry-edit">
                            <label class="sr-only" :for="editInputId">Edit {{ entryNames?.[item] ?? item }}</label>
                            <input
                                :id="editInputId"
                                v-model="editing.draft"
                                type="text"
                                :aria-invalid="!!editProblem"
                                :aria-describedby="isDirty ? errorId : undefined"
                                @keydown.enter.prevent="saveEdit"
                                @keydown.esc.stop="stopEdit"
                            />
                            <p v-if="isDirty" :id="errorId" class="entry-note" :class="{ error: editProblem }">
                                {{ editProblem ?? 'Apply or cancel this edit before saving.' }}
                            </p>
                        </div>
                        <div class="btn-group">
                            <button class="btn" type="button" :disabled="!!editProblem" @click="saveEdit">Apply</button>
                            <button class="btn" type="button" @click="stopEdit">Cancel</button>
                        </div>
                    </template>
                    <template v-else>
                        <span class="entry-text">
                            <span v-if="entryNames?.[item]" class="entry-name">{{ entryNames[item] }}</span>
                            <span class="entry-value">{{ item }}</span>
                        </span>
                        <span v-if="!props.readonly" class="entry-actions">
                            <button
                                type="button"
                                class="entry-btn"
                                title="Edit"
                                :aria-label="`Edit ${entryNames?.[item] ?? item}`"
                                :data-edit-index="index"
                                @click="startEdit(index)"
                            >
                                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                    <path d="M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
                                </svg>
                            </button>
                            <button
                                type="button"
                                class="entry-btn entry-btn-danger"
                                title="Delete"
                                :aria-label="`Delete ${entryNames?.[item] ?? item}`"
                                @click="removeItem(index)"
                            >
                                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                    <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" />
                                </svg>
                            </button>
                        </span>
                    </template>
                </li>
            </ul>
            <div class="entries-add">
                <input :id="inputId" v-model="newItem" type="text" :disabled="props.readonly" @keydown.enter.prevent="addItem" />
                <button class="btn" type="button" :disabled="props.readonly" @click="addItem">Add</button>
            </div>
            <slot />
        </div>
    </div>
</template>

<style scoped>
.entries-wrap {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
}
.entries {
    /* Contains the absolutely positioned .sr-only label, so it scrolls and clips with the list. */
    position: relative;
    max-height: 240px;
    margin: 0;
    padding: 0;
    overflow-y: auto;
    list-style: none;
    border: 1px solid var(--line-strong);
    border-radius: var(--radius);
    background: var(--bg);
}
.entries-empty {
    padding: 10px;
    font-size: 12.5px;
    color: var(--ink-4);
}
.entry {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 5px 6px 5px 10px;
    border-bottom: 1px solid var(--line);
}
.entry:last-child {
    border-bottom: none;
}
.entry-text {
    display: flex;
    flex: 1;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 2px 8px;
    min-width: 0;
    font-size: 13px;
    color: var(--ink);
}
.entry-value {
    min-width: 0;
    overflow-wrap: anywhere;
    font-family: 'Geist Mono', ui-monospace, monospace;
}
.entry-name + .entry-value {
    font-size: 11.5px;
    color: var(--ink-3);
}
.entry-edit {
    flex: 1;
    min-width: 0;
}
.entry-note {
    margin: 4px 0 0;
    font-size: 12px;
    color: var(--ink-3);
}
.entry-note.error {
    color: var(--red);
}
.entry-actions {
    display: flex;
    flex-shrink: 0;
    gap: 4px;
}
.entry-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    border: 1px solid transparent;
    border-radius: var(--radius);
    background: transparent;
    color: var(--ink-3);
    cursor: pointer;
}
.entry-btn:hover {
    background: var(--bg-soft);
    color: var(--ink);
}
.entry-btn-danger:hover {
    color: var(--red);
    background: color-mix(in oklab, var(--red), transparent 90%);
}
.entries-add {
    display: flex;
    gap: 8px;
    align-items: center;
}
.entries-add input {
    flex: 1;
    min-width: 0;
}
</style>
