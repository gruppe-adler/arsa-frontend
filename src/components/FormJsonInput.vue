<script setup lang="ts">
import { onMounted, ref, useId, watch } from 'vue';
import InfoTooltip from './InfoTooltip.vue';

// Links the label to its field.
const controlId = useId();

const props = defineProps({
    readonly: Boolean,
    name: String,
    tooltip: String,
    placeholder: String,
    fieldId: String
});

const emit = defineEmits<{ violation: [isViolating: boolean] }>();

const model = defineModel<object>({ required: true });
// Invalid text as typed, kept by the parent: switching settings tabs unmounts this field, and
// invalid text never reaches the model. Without it, an invalid edit would be dropped without a word.
// The parent drops it when the model is replaced from outside, e.g. by a config upload.
const draft = defineModel<string>('draft');

const missionHeader = ref<string>(draft.value ?? format(model.value));
const invalid = ref(parseObject(missionHeader.value) === undefined);

// Also when it mounts invalid, e.g. a stored `null` or `[]`, so Save is blocked until it's fixed.
// Setting a violation the parent already has, or clearing one it doesn't, changes nothing.
onMounted(() => emit('violation', invalid.value));

// A missing value shows as the default, `{}`, instead of an empty field. `null` stays, as invalid.
function format(value: object | undefined): string {
    return JSON.stringify(value === undefined ? {} : value, null, 2);
}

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
    const parsed = parseObject(text);
    draft.value = parsed ? undefined : text;
    if (parsed) {
        model.value = parsed;
    }
    if (invalid.value !== !parsed) {
        invalid.value = !parsed;
        emit('violation', invalid.value);
    }
});

// The model replaced from outside, e.g. by a config upload: show it instead of the text typed
// before. Writes from the watcher above already match the text.
watch(model, value => {
    const parsed = parseObject(missionHeader.value);
    if (parsed && JSON.stringify(parsed) === JSON.stringify(value)) {
        return;
    }
    missionHeader.value = format(value);
    // The parent dropped the violation along with the old text, so report the new text's, even
    // if it is as invalid as the old one was.
    emit('violation', parseObject(missionHeader.value) === undefined);
});
</script>

<template>
    <div class="form-input-container" :data-field-id="fieldId">
        <div class="form-input-label">
            <label :for="controlId">{{ name }}</label>
            <InfoTooltip v-if="tooltip" :content="tooltip" />
        </div>
        <textarea
            :id="controlId"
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
