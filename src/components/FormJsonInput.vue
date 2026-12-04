<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue';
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

const missionHeader = ref<string>(JSON.stringify(model.value, null, 2));

const invalid = ref(false);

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
    if (parsed) {
        model.value = parsed;
    }
    if (invalid.value !== !parsed) {
        invalid.value = !parsed;
        emit('violation', invalid.value);
    }
});

// Invalid text never reaches the model, so it is gone once the field is unmounted (another settings
// tab), and the field shows the last valid value when it comes back. Its violation goes with it, or
// the form couldn't be saved anymore.
onBeforeUnmount(() => {
    if (invalid.value) {
        emit('violation', false);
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
