<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import type { PropType } from 'vue';
import Combobox from './Combobox.vue';
import FormMultiSelectModInput from './FormMultiSelectModInput.vue';
import { useServersStore } from '../stores/servers';
import type { PlayerIdentityId } from '../api/model';

const serversStore = useServersStore();

const props = defineProps({
    readonly: Boolean,
    name: String,
    tooltip: String,
    optionalParam: Boolean,
    regEx: Array as PropType<string[]>,
    formatHint: String,
    fieldId: String
});
const emit = defineEmits<{ violation: [isViolating: boolean] }>();
const model = defineModel<string[] | undefined>({ required: true });

const knownPlayers = ref<PlayerIdentityId[]>([]);
const selectedPlayer = ref<string>('');

// Create a mapping of player names for display
const playerNameMap = computed(() => {
    const map: Record<string, string> = {};
    knownPlayers.value.forEach(player => {
        map[player.identityId] = player.name;
    });
    return map;
});

// Get list of player names for the combobox
const playerNames = computed(() => {
    return knownPlayers.value.map(p => p.name);
});

function addPlayerFromCombobox() {
    // Find the player by name
    const player = knownPlayers.value.find(p => p.name === selectedPlayer.value);
    const admins = model.value ?? [];
    if (player && !admins.includes(player.identityId)) {
        model.value = [...admins, player.identityId];
        selectedPlayer.value = '';
    }
}

onMounted(async () => {
    const players = await serversStore.getKnownPlayers();
    if (players) {
        knownPlayers.value = players;
    }
});
</script>

<template>
    <FormMultiSelectModInput
        v-model="model"
        :name="name"
        :tooltip="tooltip"
        :optionalParam="optionalParam"
        :regEx="regEx"
        :formatHint="formatHint"
        :entryNames="playerNameMap"
        :readonly="props.readonly"
        :fieldId="fieldId"
        @violation="v => emit('violation', v)"
    >
        <div class="player-selector-controls">
            <Combobox
                v-model="selectedPlayer"
                :options="playerNames"
                :readonly="props.readonly"
                placeholder="Search players..."
                label="Search known players"
            />
            <button class="btn" type="button" :disabled="props.readonly || !selectedPlayer" @click="addPlayerFromCombobox()">
                Add Player
            </button>
        </div>
    </FormMultiSelectModInput>
</template>

<style scoped>
.player-selector-controls {
    display: flex;
    gap: 8px;
    align-items: center;
}
.player-selector-controls :deep(div) {
    flex: 1;
}
</style>
