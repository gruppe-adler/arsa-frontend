<script setup lang="ts">
import { computed, useId, watch } from 'vue';
import type { PropType } from 'vue';
import InfoTooltip from './InfoTooltip.vue';

const props = defineProps({
    readonly: Boolean,
    name: String,
    tooltip: String,
    options: { type: Array as PropType<{ value: string; label: string }[]>, required: true },
    /** Shown when nothing is checked. At least one option has to be. */
    emptyMessage: { type: String, default: 'Select at least one.' },
    fieldId: String
});
const emit = defineEmits<{ violation: [isViolating: boolean] }>();
const model = defineModel<string[]>({ required: true });

const idPrefix = useId();

const isEmpty = computed(() => model.value.length === 0);
watch(isEmpty, value => emit('violation', value), { immediate: true });

function toggle(value: string, checked: boolean) {
    // Built from the options, so the order doesn't depend on the order of the clicks.
    model.value = props.options.map(o => o.value).filter(v => (v === value ? checked : model.value.includes(v)));
}
</script>

<template>
    <div class="form-input-container" :data-field-id="fieldId">
        <div class="form-input-label">
            <span :id="`${idPrefix}-name`">{{ name }}</span>
            <InfoTooltip v-if="tooltip" :content="tooltip" />
        </div>
        <div>
            <div
                class="checkbox-group"
                role="group"
                :aria-labelledby="`${idPrefix}-name`"
                :aria-describedby="isEmpty ? `${idPrefix}-error` : undefined"
            >
                <label
                    v-for="option in options"
                    :key="option.value"
                    :for="`${idPrefix}-${option.value}`"
                    class="checkbox-option"
                    :class="{ disabled: props.readonly }"
                >
                    <input
                        :id="`${idPrefix}-${option.value}`"
                        type="checkbox"
                        class="checkbox"
                        :checked="model.includes(option.value)"
                        :disabled="props.readonly"
                        @change="toggle(option.value, ($event.target as HTMLInputElement).checked)"
                    />
                    {{ option.label }}
                </label>
            </div>
            <p v-if="isEmpty" :id="`${idPrefix}-error`" class="checkbox-group-error">{{ emptyMessage }}</p>
        </div>
    </div>
</template>

<style scoped>
.checkbox-group {
    display: flex;
    flex-wrap: wrap;
    gap: 8px 20px;
}
.checkbox-option {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
    color: var(--ink);
    cursor: pointer;
}
.checkbox-option .checkbox {
    margin: 0;
}
.checkbox-option.disabled {
    color: var(--ink-3);
    cursor: not-allowed;
}
.checkbox-group-error {
    margin: 6px 0 0;
    font-size: 12px;
    color: var(--red);
}
</style>
