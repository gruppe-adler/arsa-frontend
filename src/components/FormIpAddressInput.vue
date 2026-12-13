<script setup lang="ts">
import { ref, useId, watch } from 'vue';
import { isIPv4 } from 'is-ip';
import { useServersStore } from '../stores/servers';
import InfoTooltip from './InfoTooltip.vue';

// Links the label to its field.
const controlId = useId();

const serversStore = useServersStore();

const props = defineProps({
    readonly: Boolean,
    tooltip: String,
    name: String,
    fieldId: String,
    /** Allows an empty field, and says in it what empty means. */
    emptyPlaceholder: String
});

const emit = defineEmits<{ violation: [isViolating: boolean] }>();

const model = defineModel<string>({ required: true });

const violation = ref(false);

const style = ref('');

watch(
    model,
    value => {
        const allowedEmpty = props.emptyPlaceholder !== undefined && value === '';
        if (!allowedEmpty && !isIPv4(value)) {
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

async function getPublicIp(): Promise<void> {
    model.value = await serversStore.getPublicIp();
}
</script>

<template>
    <div class="form-input-container" :data-field-id="fieldId">
        <div class="form-input-label">
            <label :for="controlId">{{ name }}</label>
            <InfoTooltip v-if="tooltip" :content="tooltip" />
        </div>
        <div class="form-custom-input">
            <input
                :id="controlId"
                v-model="model"
                class="ip-address-input"
                type="text"
                :placeholder="emptyPlaceholder"
                :disabled="props.readonly"
                :style="style"
            />
            <button class="form-input-button" type="button" :disabled="props.readonly" @click="getPublicIp">Auto</button>
        </div>
    </div>
</template>

<style scoped>
.ip-address-input {
    flex-grow: 1;
}
</style>
