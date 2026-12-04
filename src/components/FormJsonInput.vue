<script setup lang="ts">
import { ref, watch } from 'vue';
import InfoTooltip from './InfoTooltip.vue';

const props = defineProps({
    readonly: Boolean,
    name: String,
    tooltip: String,
    placeholder: String,
    fieldId: String
});

const emit = defineEmits<{ violation: [isViolating: boolean] }>();

const model = defineModel<object>({ required: true });
// The text as typed, kept by the parent: switching settings tabs unmounts this field, and invalid
// text never reaches the model. Without it, an invalid edit would be dropped without a word.
const draft = defineModel<string>('draft');

const missionHeader = ref<string>(draft.value ?? JSON.stringify(model.value, null, 2));

// The parent keeps the violation while the field is unmounted, so it isn't reported again here.
const invalid = ref(parseObject(missionHeader.value) === undefined);

function parseObject(text: string): object | undefined {
    try {
        const parsed: unknown = JSON.parse(text);
        return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? parsed : undefined;
    } catch {
        return undefined;
    }
}

// Only valid JSON objects are written back to the model; anything else is reported as a violation.
watch(missionHeader, text => {
    draft.value = text;
    const parsed = parseObject(text);
    if (parsed) {
        model.value = parsed;
    }
    if (invalid.value !== !parsed) {
        invalid.value = !parsed;
        emit('violation', invalid.value);
    }
});
</script>

<template>
    <div class="form-input-container" :data-field-id="fieldId">
        <label class="form-input-label">
            {{ name }}
            <InfoTooltip v-if="tooltip" :content="tooltip" />
        </label>
        <textarea
            v-model="missionHeader"
            class="json-input"
            rows="5"
            :style="invalid ? 'background: rgba(255,0,0,0.5);' : ''"
            :disabled="props.readonly"
        />
    </div>
</template>

<style scoped>
.json-input {
    resize: none;
    overflow-y: scroll;
}
</style>
