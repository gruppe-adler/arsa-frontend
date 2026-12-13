<script setup lang="ts">
import { ref, useId, watch } from 'vue';
import InfoTooltip from './InfoTooltip.vue';

// Links the label to its field.
const controlId = useId();

const props = defineProps({
    readonly: Boolean,
    name: String,
    tooltip: String,
    minVal: Number,
    maxVal: Number,
    /** A valid value outside of minVal and maxVal. */
    alsoAllowed: Number,
    fieldId: String
});

const emit = defineEmits<{ violation: [isViolating: boolean] }>();

const model = defineModel<number>({ required: true });

// Decoupled from `model` so a blank/partial input (e.g. mid-typing "-5") never
// writes a non-numeric value into the number-typed model.
const raw = ref(String(model.value));

watch(model, value => {
    if (Number(raw.value) !== value) {
        raw.value = String(value);
    }
});

const violation = ref(false);

const style = ref('');

watch(
    raw,
    value => {
        const numeric = value === '' ? NaN : Number(value);
        const invalid =
            !Number.isFinite(numeric) ||
            (numeric !== props.alsoAllowed &&
                ((props.minVal !== undefined && numeric < props.minVal) || (props.maxVal !== undefined && numeric > props.maxVal)));

        if (!invalid) {
            model.value = numeric;
        }

        if (invalid) {
            style.value = 'background: rgba(255,0,0,0.5);';
            if (!violation.value) {
                violation.value = true;
                emit('violation', true);
            }
        } else {
            style.value = '';
            if (violation.value) {
                violation.value = false;
                emit('violation', false);
            }
        }
    },
    { immediate: true }
);
</script>

<template>
    <div class="form-input-container" :data-field-id="fieldId">
        <div class="form-input-label">
            <label :for="controlId">{{ name }}</label>
            <InfoTooltip v-if="tooltip" :content="tooltip" />
        </div>
        <input
            :id="controlId"
            v-model="raw"
            class="form-custom-input"
            type="number"
            :min="minVal"
            :max="maxVal"
            step="1"
            :disabled="props.readonly"
            :style="style"
        />
    </div>
</template>

<style scoped></style>
