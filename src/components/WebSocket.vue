<script setup lang="ts">
import { useWebSocket } from '@vueuse/core';
import { watch } from 'vue';
import { useServersStore } from '../stores/servers';
import { useLogsStore } from '../stores/logs';
import {
    ArsStatusUpdate,
    CreateImageFinished,
    CreateImageProgress,
    IsRunningUpdate,
    LogUpdate,
    PlayerCountUpdate,
    PlayersUpdate,
    RconMessage,
    ScenariosUpdateFinished,
    ServerStatusUpdate
} from '../utils/interfaces';
import { useAuthStore } from '../stores/auth';
import { useScenarioStore } from '../stores/scenarios';
import { useLiveStore } from '../stores/live';
import { useToast } from '../composables/useToast';

const serversStore = useServersStore();
const logsStore = useLogsStore();
const authStore = useAuthStore();
const scenarioStore = useScenarioStore();
const liveStore = useLiveStore();
const { toast } = useToast();

async function updateArsStatus() {
    if (!authStore.isAuthenticated) {
        return;
    }

    const result = await serversStore.getArsStatus();
    serversStore.arsStatus = result;
}

const api = import.meta.env.VITE_API_URL || 'localhost:3000';
const wsProtocol = import.meta.env.VITE_API_WEBSOCKET_PROTOCOL || 'ws';

let ws: ReturnType<typeof useWebSocket> | undefined;
let retryCount = 0;
const MAX_RETRIES = 5;

async function connectWebSocket() {
    if (!authStore.isAuthenticated) {
        return;
    }

    if (ws) {
        return;
    }

    ws = useWebSocket(`${wsProtocol}://${api}/ws`, {
        heartbeat: {
            message: 'ping',
            // vueuse >=15: default scheduler is a 1000ms interval
            pongTimeout: 1000
        },
        autoReconnect: true,
        onDisconnected(_, event) {
            // 4001: the backend closed it because the session ended (signed out, or the access role
            // was taken away). Stop reconnecting, and reload so the app signs in again.
            if (event.code === 4001) {
                ws?.close();
                window.location.reload();
                return;
            }

            if (retryCount >= MAX_RETRIES) {
                return;
            }

            retryCount++;
            setTimeout(connectWebSocket, Math.min(1000 * 2 ** retryCount, 30000));
        },
        onConnected() {
            retryCount = 0; // reset on successful connection
        }
    });

    watch(ws.data, value => {
        if (value !== 'pong' && typeof value === 'string') {
            const update: ServerStatusUpdate = JSON.parse(value);
            if (update.type !== 'createImageProgress') {
                // logsStore.addServerStatusUpdate(update);
            }
            if (update.type === 'logUpdate') {
                const logUpdate = update as LogUpdate;
                logsStore.updateLog(logUpdate.log);
            } else if (update.type === 'isRunningUpdate') {
                const isRunningUpdate: IsRunningUpdate = update as IsRunningUpdate;
                serversStore.isRunningUpdate(isRunningUpdate.uuid, isRunningUpdate.isRunning);
            } else if (update.type === 'arsStatusUpdate') {
                const arsStatusUpdate: ArsStatusUpdate = update as ArsStatusUpdate;
                serversStore.arsStatus = arsStatusUpdate.arsStatus;
            } else if (update.type === 'playerCountUpdate') {
                const playerCountUpdate: PlayerCountUpdate = update as PlayerCountUpdate;
                serversStore.playerCountUpdate(playerCountUpdate.uuid, playerCountUpdate.playerCount);
            } else if (update.type === 'playersUpdate') {
                const playersUpdate = update as PlayersUpdate;
                liveStore.update(playersUpdate.uuid, playersUpdate.status);
                serversStore.playerCountUpdate(playersUpdate.uuid, playersUpdate.status.playerCount);
            } else if (update.type === 'rconMessage') {
                const rconMessage = update as RconMessage;
                liveStore.addRconMessage(rconMessage.uuid, rconMessage.message);
            } else if (update.type === 'createImageProgress') {
                const createImageProgress: CreateImageProgress = update as CreateImageProgress;
                logsStore.updatePullLog(createImageProgress.info);
                if (createImageProgress.info.errorDetailMessage) {
                    toast.error(createImageProgress.info.errorDetailMessage);
                }
            } else if (update.type === 'createImageFinished') {
                const createImageFinished: CreateImageFinished = update as CreateImageFinished;
                logsStore.clearPullLog(createImageFinished.pullId);
            } else if (update.type === 'scenariosUpdateFinished') {
                const finished = update as ScenariosUpdateFinished;
                scenarioStore.finishUpdate(finished.branch);
                if (finished.success) {
                    toast.info(`Updated ${finished.branch} scenarios`, `${finished.count} scenarios found`);
                } else {
                    toast.error(`Updating ${finished.branch} scenarios failed`, finished.error ?? undefined);
                }
            }
        }
    });
}

watch(
    () => authStore.isAuthenticated,
    async isAuthenticated => {
        if (!isAuthenticated) {
            return;
        }

        await updateArsStatus();
        await connectWebSocket();
    },
    { immediate: true }
);
</script>

<template><div></div></template>
