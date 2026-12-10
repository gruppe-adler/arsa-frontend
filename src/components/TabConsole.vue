<script setup lang="ts">
import { computed, nextTick, ref, useId, watch } from 'vue';
import { postRconCommand } from '../api/backend';
import { useLiveStore } from '../stores/live';
import { ApiError } from '../utils/fetcher';
import Dialog from './Dialog.vue';

const props = defineProps<{ serverId: string; isRunning: boolean }>();

const liveStore = useLiveStore();

const NOT_CONNECTED = "RCON isn't connected: the server is stopped, or still starting. After a start this takes a few seconds.";

type Line =
    | { kind: 'command'; key: string; time: Date; command: string; state: 'pending' | 'done' | 'failed'; text: string }
    | { kind: 'message'; key: string; time: Date; text: string };

/** Commands with their responses, and the messages the server sent on its own, in order */
const lines = computed((): Line[] => {
    const commands: Line[] = (liveStore.console[props.serverId] ?? []).map((entry, i) => ({
        kind: 'command',
        key: `c${i}-${entry.sentAt.getTime()}`,
        time: entry.sentAt,
        command: entry.command,
        state: entry.state,
        text: entry.state === 'failed' ? (entry.error ?? 'Failed') : (entry.output ?? '')
    }));
    const messages: Line[] = (liveStore.rconMessages[props.serverId] ?? []).map((message, i) => ({
        kind: 'message',
        key: `m${i}-${message.receivedAt.getTime()}`,
        time: message.receivedAt,
        text: message.message
    }));
    return [...commands, ...messages].sort((a, b) => a.time.getTime() - b.time.getTime());
});

const command = ref('');
const commandInputId = useId();
const output = ref<HTMLElement | null>(null);
const input = ref<HTMLInputElement | null>(null);

// Position in the history while browsing it with the up/down keys; null when not browsing.
let historyIndex: number | null = null;
let draft = '';

/** Commands with a button; the ones that change something ask first */
const quickCommands = [
    { command: '#players', label: 'Players' },
    { command: '#ban list', label: 'Ban list' }
];

const pending = computed(() => (liveStore.console[props.serverId] ?? []).some(entry => entry.state === 'pending'));

async function sendInput() {
    const text = command.value.trim();
    if (!text) {
        return;
    }
    command.value = '';
    historyIndex = null;
    await send(text);
}

async function send(text: string) {
    const entry = liveStore.addConsoleEntry(props.serverId, text);
    try {
        const result = await postRconCommand(props.serverId, { command: text }, { silentStatuses: [400, 403, 503] });
        if (result.status === 200) {
            entry.output = result.data.output;
            entry.state = 'done';
        }
    } catch (error) {
        entry.state = 'failed';
        if (error instanceof ApiError && error.status === 503) {
            entry.error = NOT_CONNECTED;
        } else {
            entry.error = error instanceof Error ? error.message : String(error);
        }
    }
}

function browseHistory(step: -1 | 1, event: KeyboardEvent) {
    const history = liveStore.commandHistory[props.serverId] ?? [];
    if (history.length === 0) {
        return;
    }
    event.preventDefault();
    if (historyIndex === null) {
        if (step === 1) {
            return;
        }
        draft = command.value;
        historyIndex = history.length;
    }
    historyIndex += step;
    if (historyIndex < 0) {
        historyIndex = 0;
    }
    if (historyIndex >= history.length) {
        historyIndex = null;
        command.value = draft;
        return;
    }
    command.value = history[historyIndex];
}

function clear() {
    liveStore.clearConsole(props.serverId);
}

watch(
    // New lines, answered commands, and the offline notice when the server stops
    [
        () => lines.value.length + lines.value.filter(line => line.kind === 'command' && line.state === 'pending').length,
        () => props.isRunning
    ],
    async () => {
        await nextTick();
        if (output.value) {
            output.value.scrollTop = output.value.scrollHeight;
        }
    },
    { immediate: true }
);
</script>

<template>
    <div class="tab-actions">
        <span class="hint">
            Runs a command on the server as admin, e.g. <code>#players</code>, <code>#ban list</code> or <code>#restart</code>.
            <code>#shutdown</code> stops the server.
        </span>
        <span class="stretch"></span>
        <button class="btn" :disabled="lines.length === 0" @click="clear">Clear</button>
    </div>

    <div class="quick-commands">
        <button
            v-for="quick in quickCommands"
            :key="quick.command"
            class="btn"
            type="button"
            :disabled="!isRunning"
            :title="quick.command"
            @click="send(quick.command)"
        >
            {{ quick.label }}
        </button>
        <Dialog
            triggerLabel="Restart scenario"
            triggerClass="btn"
            :disabled="!isRunning"
            titleLabel="Restart the scenario?"
            description="Sends #restart: the scenario reloads inside the running server, which takes about 10 seconds. Players are taken back in automatically."
            cancelLabel="Cancel"
            handleLabel="Restart"
            :handleFunction="() => send('#restart')"
        />
        <Dialog
            triggerLabel="Shut down"
            triggerClass="btn btn-danger"
            :disabled="!isRunning"
            titleLabel="Shut the server down?"
            description="Sends #shutdown: the server stops and all players are disconnected. Start it again from ARSA."
            cancelLabel="Cancel"
            handleLabel="Shut down"
            :handleFunction="() => send('#shutdown')"
        />
    </div>

    <div class="console">
        <div ref="output" class="console-output mono" @click="input?.focus()">
            <div v-if="isRunning && lines.length === 0" class="console-state">No commands sent yet.</div>
            <template v-for="line in lines" :key="line.key">
                <div v-if="line.kind === 'command'" class="console-entry">
                    <div class="console-command">
                        <span class="time">{{ line.time.toLocaleTimeString() }}</span>
                        <span class="prompt">&gt;</span>
                        {{ line.command }}
                    </div>
                    <div v-if="line.state === 'pending'" class="console-response muted waiting">
                        <span class="spinner" aria-hidden="true"></span>Waiting for the server…
                    </div>
                    <div v-else-if="line.state === 'failed'" class="console-response failed">{{ line.text }}</div>
                    <div v-else-if="line.text.trim() === ''" class="console-response muted">Command sent</div>
                    <div v-else class="console-response">{{ line.text }}</div>
                </div>
                <div v-else class="console-entry console-message">
                    <span class="time">{{ line.time.toLocaleTimeString() }}</span>
                    <span class="muted">server:</span>
                    {{ line.text }}
                </div>
            </template>
            <div v-if="!isRunning" class="console-state offline">Server is offline. Start it to use the console.</div>
        </div>
        <form class="console-input" @submit.prevent="sendInput">
            <span class="prompt mono">&gt;</span>
            <label class="sr-only" :for="commandInputId">RCON command</label>
            <input
                :id="commandInputId"
                ref="input"
                v-model="command"
                class="mono"
                type="text"
                placeholder="#players"
                autocomplete="off"
                spellcheck="false"
                :disabled="!isRunning"
                @keydown.up="browseHistory(-1, $event)"
                @keydown.down="browseHistory(1, $event)"
            />
            <button class="btn btn-primary" type="submit" :disabled="!isRunning || command.trim() === ''">
                <span v-if="pending" class="spinner" aria-hidden="true"></span>
                Send
            </button>
        </form>
    </div>
</template>

<style scoped>
.tab-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 20px;
}
.hint {
    font-size: 12.5px;
    color: var(--ink-3);
}
.hint code {
    font-size: 12px;
}

.quick-commands {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-bottom: 12px;
}

.spinner {
    display: inline-block;
    width: 11px;
    height: 11px;
    border: 1.5px solid currentColor;
    border-right-color: transparent;
    border-radius: 50%;
    animation: spin 0.7s linear infinite;
    flex-shrink: 0;
}
.waiting {
    display: flex;
    align-items: center;
    gap: 8px;
}
@keyframes spin {
    to {
        transform: rotate(360deg);
    }
}
@media (prefers-reduced-motion: reduce) {
    .spinner {
        animation-duration: 2.5s;
    }
}

.console {
    border: 1px solid var(--line);
    border-radius: var(--radius-lg);
    overflow: hidden;
    background: var(--bg);
}
.console-output {
    height: 420px;
    overflow-y: auto;
    padding: 16px 20px;
    font-size: 12.5px;
    line-height: 1.55;
    background: var(--bg-soft);
}
.console-state {
    color: var(--ink-3);
}
.console-entry + .console-state.offline {
    margin-top: 14px;
}
.console-entry + .console-entry {
    margin-top: 10px;
}
.console-command {
    color: var(--ink);
    font-weight: 600;
}
.console-response {
    color: var(--ink-2);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    padding-left: 2ch;
}
.console-response.failed {
    color: var(--red);
}
.console-message {
    color: var(--ink-2);
}
.time {
    color: var(--ink-4);
    font-weight: 400;
    margin-right: 8px;
}
.prompt {
    color: var(--ink-3);
}
.muted {
    color: var(--ink-3);
}

.console-input {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 10px 12px 10px 20px;
    border-top: 1px solid var(--line);
}
.console-input input {
    flex: 1;
    border: none;
    outline: none;
    background: transparent;
    font-size: 13px;
    color: var(--ink);
}
.console-input input:disabled {
    cursor: not-allowed;
}
</style>
