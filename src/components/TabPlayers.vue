<script setup lang="ts">
import { computed, onBeforeUnmount, ref, useId, watch } from 'vue';
import { getRconBans, getRconPlayers, postRconBan, postRconKick, postRconUnban } from '../api/backend';
import { BanEntry, RconPlayer } from '../api/model';
import { useAuthStore } from '../stores/auth';
import { useLiveStore } from '../stores/live';
import { useToast } from '../composables/useToast';
import { ApiError } from '../utils/fetcher';
import Dialog from './Dialog.vue';

const props = defineProps<{ serverId: string; isRunning: boolean }>();

const authStore = useAuthStore();
const liveStore = useLiveStore();
const { toast } = useToast();
const isAdmin = computed(() => authStore.hasRole(import.meta.env.VITE_API_ADMIN_ROLE));

/** How long to wait before asking again while RCON isn't connected yet */
const RCON_RETRY_MS = 5_000;
/** The server takes a moment until a kicked or banned player is gone from `#players` */
const RELOAD_AFTER_ACTION_MS = 1_500;
const MAX_REASON_LENGTH = 200;
/** How often to look again while A2S counts more players than `#players` lists, e.g. during a join */
const MAX_CATCH_UP_RELOADS = 6;
/** How often the time left on bans is counted down */
const CLOCK_TICK_MS = 30_000;

const liveStatus = computed(() => liveStore.status[props.serverId]);

type ListState = 'loading' | 'ready' | 'offline' | 'connecting' | 'failed';
const players = ref<RconPlayer[]>([]);
const listState = ref<ListState>('loading');
const updatedAt = ref('');
/** Players A2S counts that `#players` doesn't list yet */
const connecting = computed(() => {
    const count = liveStatus.value?.playerCount;
    return listState.value === 'ready' && count !== undefined ? Math.max(0, count - players.value.length) : 0;
});

let retryTimer: ReturnType<typeof setTimeout> | undefined;
let reloadTimer: ReturnType<typeof setTimeout> | undefined;
let request = 0;
let catchUpReloads = 0;

async function loadPlayers() {
    clearTimeout(retryTimer);
    const current = ++request;
    if (!props.isRunning) {
        players.value = [];
        listState.value = 'offline';
        return;
    }
    try {
        const result = await getRconPlayers(props.serverId, { silentStatuses: [503] });
        if (current !== request || result.status !== 200) {
            return;
        }
        players.value = result.data;
        listState.value = 'ready';
        updatedAt.value = new Date().toLocaleTimeString();
        // A joining player is counted by A2S before `#players` lists them, and the count won't change again.
        if (connecting.value > 0 && catchUpReloads < MAX_CATCH_UP_RELOADS) {
            catchUpReloads++;
            retryTimer = setTimeout(loadPlayers, RCON_RETRY_MS);
        }
    } catch (error) {
        if (current !== request) {
            return;
        }
        if (error instanceof ApiError && error.status === 503) {
            // Stopped meanwhile, or RCON is still connecting after a start.
            listState.value = 'connecting';
            retryTimer = setTimeout(loadPlayers, RCON_RETRY_MS);
        } else {
            // customFetch already showed the error.
            listState.value = 'failed';
        }
    }
}

function reloadSoon() {
    clearTimeout(reloadTimer);
    reloadTimer = setTimeout(loadPlayers, RELOAD_AFTER_ACTION_MS);
}

watch(
    [() => props.serverId, () => props.isRunning],
    () => {
        listState.value = 'loading';
        loadPlayers();
    },
    { immediate: true }
);
// The list isn't pushed, so it's reloaded whenever the A2S count changes.
watch(
    () => liveStatus.value?.playerCount,
    (count, previous) => {
        if (count !== undefined && previous !== undefined && count !== previous) {
            catchUpReloads = 0;
            loadPlayers();
        }
    }
);
onBeforeUnmount(() => {
    request++;
    clearTimeout(retryTimer);
    clearTimeout(reloadTimer);
    clearInterval(clockTimer);
});

function showOutput(output: string, fallback: string) {
    toast.info(output.trim() || fallback);
}

async function kick(player: RconPlayer) {
    try {
        const result = await postRconKick(props.serverId, { playerId: player.playerId });
        if (result.status === 200) {
            showOutput(result.data.output, `Kick sent for ${player.name}`);
        }
    } catch {
        // customFetch already showed the error.
    }
    reloadSoon();
}

const banDurations = [
    { label: '1 hour', secs: 3_600 },
    { label: '1 day', secs: 86_400 },
    { label: '1 week', secs: 604_800 },
    { label: '30 days', secs: 2_592_000 },
    { label: 'Permanent', secs: 0 }
];
const banDurationSecs = ref(86_400);
const banReason = ref('');
const banReasonValid = computed(() => banReason.value.length <= MAX_REASON_LENGTH);

async function ban(player: RconPlayer) {
    const reason = banReason.value.trim();
    try {
        const result = await postRconBan(props.serverId, {
            playerId: player.playerId,
            durationSecs: banDurationSecs.value,
            reason: reason || null
        });
        if (result.status === 200) {
            showOutput(result.data.output, `Ban sent for ${player.name}`);
            banReason.value = '';
        }
    } catch {
        // customFetch already showed the error.
    }
    reloadSoon();
    if (bans.value !== null) {
        loadBanList();
    }
}

// Reforger lists identity id and name only; the backend adds what ARSA recorded when it made the ban.
const bans = ref<BanEntry[] | null>(null);
const banListLoading = ref(false);
const now = ref(Date.now());
const clockTimer = setInterval(() => (now.value = Date.now()), CLOCK_TICK_MS);

async function loadBanList() {
    banListLoading.value = true;
    try {
        const result = await getRconBans(props.serverId);
        if (result.status === 200) {
            bans.value = result.data;
            now.value = Date.now();
        }
    } catch {
        // customFetch already showed the error.
    } finally {
        banListLoading.value = false;
    }
}

/** "3 days", "5 h 20 min", "12 min" */
function formatSpan(secs: number): string {
    const minutes = Math.max(1, Math.round(secs / 60));
    const days = Math.floor(minutes / 1_440);
    const hours = Math.floor((minutes % 1_440) / 60);
    const rest = minutes % 60;
    if (days >= 2) return `${days} days`;
    if (days === 1) return hours > 0 ? `1 day ${hours} h` : '1 day';
    if (hours > 0) return rest > 0 ? `${hours} h ${rest} min` : `${hours} h`;
    return `${rest} min`;
}

function durationLabel(secs: number): string {
    if (secs === 0) return 'Permanent';
    return banDurations.find(d => d.secs === secs)?.label ?? formatSpan(secs);
}

function timeLeft(expiresAt: string): string {
    const secs = (new Date(expiresAt).getTime() - now.value) / 1_000;
    return secs > 0 ? `${formatSpan(secs)} left` : 'Expired';
}

function formatTime(time: string): string {
    return new Date(time).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

const unbanId = ref('');
const unbanInputId = useId();
const banDurationId = useId();
const banReasonId = useId();
const unbanIdValid = computed(() => /^[A-Za-z0-9-]+$/.test(unbanId.value.trim()));

async function unban(identityId: string) {
    try {
        const result = await postRconUnban(props.serverId, { identityId });
        if (result.status === 200) {
            // The server answers "Ban removed!" even for ids that weren't banned.
            toast.info('Unban sent', identityId);
            if (unbanId.value.trim() === identityId) {
                unbanId.value = '';
            }
        }
    } catch {
        // customFetch already showed the error.
    }
    loadBanList();
}

watch(
    () => props.isRunning,
    running => {
        if (!running) {
            bans.value = null;
        }
    }
);
</script>

<template>
    <div class="tab-actions">
        <span class="player-count">
            <template v-if="liveStatus">
                <strong>{{ liveStatus.playerCount }}</strong> / {{ liveStatus.maxPlayers }} players online
            </template>
            <template v-else-if="isRunning">Waiting for the server to answer…</template>
            <template v-else>Server is offline</template>
        </span>
        <span v-if="connecting > 0" class="muted">({{ connecting }} still connecting)</span>
        <span class="stretch"></span>
        <span v-if="updatedAt && listState === 'ready'" class="timestamp">List updated {{ updatedAt }}</span>
        <button class="btn" :disabled="!isRunning" @click="loadPlayers">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M21 12a9 9 0 1 1-3-6.7M21 3v6h-6" />
            </svg>
            Refresh
        </button>
    </div>

    <div v-if="listState === 'ready' && players.length > 0" class="data-table">
        <div class="table-row table-head" :class="{ 'with-actions': isAdmin }">
            <span>#</span>
            <span>Name</span>
            <span>Player UID</span>
            <span v-if="isAdmin"></span>
        </div>
        <div v-for="player in players" :key="player.playerId" class="table-row" :class="{ 'with-actions': isAdmin }">
            <span class="mono muted">{{ player.playerId }}</span>
            <span class="player-name">{{ player.name }}</span>
            <span class="mono player-uid">{{ player.uid }}</span>
            <span v-if="isAdmin" class="row-actions">
                <Dialog
                    triggerLabel="Kick"
                    triggerClass="btn btn-small"
                    :titleLabel="`Kick ${player.name}`"
                    description="Removes the player from the server. They can join again right away."
                    cancelLabel="Cancel"
                    handleLabel="Kick"
                    :handleFunction="() => kick(player)"
                />
                <Dialog
                    triggerLabel="Ban"
                    triggerClass="btn btn-small btn-danger"
                    :titleLabel="`Ban ${player.name}`"
                    description="Removes the player from the server and blocks them from joining for the chosen time."
                    cancelLabel="Cancel"
                    handleLabel="Ban"
                    :handleDisabled="!banReasonValid"
                    :handleFunction="() => ban(player)"
                >
                    <div class="dialog-fields">
                        <label class="dialog-field" :for="banDurationId">
                            <span>Duration</span>
                            <select :id="banDurationId" v-model.number="banDurationSecs" class="select-input">
                                <option v-for="duration in banDurations" :key="duration.secs" :value="duration.secs">
                                    {{ duration.label }}
                                </option>
                            </select>
                        </label>
                        <label class="dialog-field" :for="banReasonId">
                            <span>Reason <span class="muted">(optional, shown to the player)</span></span>
                            <input :id="banReasonId" v-model="banReason" class="input" type="text" :maxlength="MAX_REASON_LENGTH" />
                        </label>
                    </div>
                </Dialog>
            </span>
        </div>
    </div>
    <div v-else class="empty-box">
        <span v-if="listState === 'loading'">Loading…</span>
        <span v-else-if="listState === 'offline'">Server is offline. Start it to see who's playing.</span>
        <span v-else-if="listState === 'connecting'">
            RCON isn't connected yet. After a start this takes a few seconds; trying again shortly.
        </span>
        <span v-else-if="listState === 'failed'">The player list couldn't be loaded.</span>
        <span v-else>No players on the server.</span>
    </div>

    <section v-if="isAdmin && isRunning" class="bans">
        <div class="tab-actions">
            <h2>Bans</h2>
            <span class="stretch"></span>
            <button class="btn" :disabled="banListLoading" @click="loadBanList">
                {{ bans === null ? 'Show ban list' : 'Refresh' }}
            </button>
        </div>
        <div v-if="bans !== null && bans.length > 0" class="data-table">
            <div class="table-row table-head ban-row">
                <span>Player</span>
                <span>Reason</span>
                <span>Banned</span>
                <span>Ends</span>
                <span></span>
            </div>
            <div v-for="entry in bans" :key="entry.identityId" class="table-row ban-row">
                <span class="ban-player">
                    <span class="player-name">{{ entry.name || '—' }}</span>
                    <span class="mono player-uid">{{ entry.identityId }}</span>
                </span>
                <template v-if="entry.record">
                    <span :class="{ muted: !entry.record.reason }">{{ entry.record.reason || 'No reason given' }}</span>
                    <span class="ban-meta">
                        <span>{{ formatTime(entry.record.bannedAt) }}</span>
                        <span class="muted">by {{ entry.record.bannedBy ?? 'unknown' }}</span>
                    </span>
                    <span class="ban-meta">
                        <template v-if="entry.record.expiresAt">
                            <span>{{ timeLeft(entry.record.expiresAt) }}</span>
                            <span class="muted"
                                >{{ durationLabel(entry.record.durationSecs) }}, until {{ formatTime(entry.record.expiresAt) }}</span
                            >
                        </template>
                        <span v-else>Permanent</span>
                    </span>
                </template>
                <span v-else class="muted ban-unknown"
                    >Banned outside ARSA (in game or by another tool), so reason and duration aren't known.</span
                >
                <span class="row-actions">
                    <button class="btn btn-small" @click="unban(entry.identityId)">Unban</button>
                </span>
            </div>
        </div>
        <div v-else-if="bans !== null" class="empty-box">No players are banned on this server.</div>
        <form class="unban-form" @submit.prevent="unbanIdValid && unban(unbanId.trim())">
            <label class="sr-only" :for="unbanInputId">Identity ID to unban</label>
            <input :id="unbanInputId" v-model="unbanId" class="input mono" type="text" placeholder="Identity ID" />
            <button class="btn" type="submit" :disabled="!unbanIdValid">Unban</button>
        </form>
        <p class="hint">Reason, duration and admin are only known for bans made in ARSA.</p>
    </section>
</template>

<style scoped>
.tab-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    margin-bottom: 20px;
}
.player-count {
    font-size: 14px;
    color: var(--ink-2);
}
.player-count strong {
    color: var(--ink);
}
.timestamp,
.muted {
    font-size: 12.5px;
    color: var(--ink-3);
}

.data-table {
    border: 1px solid var(--line);
    border-radius: var(--radius-lg);
    overflow: hidden;
    background: var(--bg);
}
.table-row {
    display: grid;
    grid-template-columns: 48px 1fr 2fr;
    gap: 24px;
    padding: 12px 24px;
    border-bottom: 1px solid var(--line);
    font-size: 13.5px;
    align-items: center;
}
.table-row.with-actions {
    grid-template-columns: 48px 1fr 2fr auto;
}
.table-row:last-child {
    border-bottom: none;
}
.table-row:not(.table-head):hover {
    background: var(--bg-soft);
}
.table-head {
    font-size: 11.5px;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    font-weight: 600;
    color: var(--ink-3);
    background: var(--bg-soft);
}
.player-name {
    font-weight: 500;
    color: var(--ink);
}
.player-uid {
    color: var(--ink-2);
    font-size: 12px;
    overflow-wrap: anywhere;
}
.row-actions {
    display: flex;
    gap: 6px;
    justify-content: flex-end;
}
:deep(.btn-small) {
    font-size: 12px;
    padding: 4px 10px;
}

.dialog-fields {
    display: flex;
    flex-direction: column;
    gap: 14px;
    margin-bottom: 20px;
}
.dialog-field {
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-size: 13px;
    color: var(--ink-2);
}

.empty-box {
    border: 1px solid var(--line);
    border-radius: var(--radius-lg);
    padding: 40px 24px;
    text-align: center;
    color: var(--ink-3);
    font-size: 14px;
    background: var(--bg);
}

.bans {
    margin-top: 40px;
}
.bans h2 {
    font-size: 16px;
    font-weight: 600;
    margin: 0;
}
.ban-row {
    /* A fixed actions column, so the header lines up with the rows */
    grid-template-columns: minmax(270px, 1.2fr) 1fr 1fr 1fr 72px;
}
.ban-player,
.ban-meta {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
}
.ban-unknown {
    grid-column: span 3;
}
.unban-form {
    display: flex;
    gap: 8px;
    margin-top: 16px;
    max-width: 520px;
}
.unban-form .input {
    flex: 1;
}
.hint {
    font-size: 12.5px;
    color: var(--ink-3);
    margin: 8px 0 0;
}

@media (max-width: 640px) {
    .table-row,
    .table-row.with-actions {
        grid-template-columns: 1fr;
        gap: 4px;
    }
    .table-head {
        display: none;
    }
    .row-actions {
        justify-content: flex-start;
    }
}
</style>
