import { defineStore } from 'pinia';
import {
    getServers,
    getServer,
    addServer,
    updateServer,
    startServer,
    stopServer,
    deleteServer,
    isRunning,
    getLogs,
    getLog,
    deleteLog,
    getPublicIp,
    getArsStatus,
    getKnownPlayers,
    editProfileFile,
    getStats,
    getSize,
    getCrashReportsLog,
    getProfileFilesForServer,
    getProfileFileForServer
} from '../utils/api';
import { assertValidConfig } from '../utils/configValidation';
import {
    ArsStatus,
    Branch,
    DockerStats,
    FileContentResponse,
    LogFileChunkResponse,
    ProfileFileListResponse,
    PublishedImageVersion,
    LogType,
    PlayerIdentityId,
    ResultLogs,
    ResultSize,
    Server
} from '../api/model';
import { getImageVersion, getImageVersions, postPullImage } from '../api/backend';
import type { FetchOptions } from '../utils/fetcher';
import { useLiveStore } from './live';

interface State {
    servers: Server[];
    publicIp: string;
    arsStatus: ArsStatus;
}

export const useServersStore = defineStore('servers', {
    state: (): State => {
        return {
            servers: [],
            publicIp: '',
            arsStatus: ArsStatus.Unknown
        };
    },
    actions: {
        async getAll(): Promise<void> {
            this.servers = await getServers();
        },
        async get(uuid: string): Promise<Server> {
            return await getServer(uuid);
        },
        async add(server: Server): Promise<string> {
            assertValidConfig(server.config);
            return await addServer(server);
        },
        async update(server: Server): Promise<boolean> {
            assertValidConfig(server.config);
            return await updateServer(server);
        },
        async start(uuid: string): Promise<boolean> {
            const result = await startServer(uuid);
            if (result) {
                const server = this.servers.find(i => i.uuid === uuid);
                if (server) server.isRunning = true;
            }
            return result;
        },
        async stop(uuid: string): Promise<boolean> {
            const result = await stopServer(uuid);
            if (result) {
                this.markStopped(uuid);
            }
            return result;
        },
        /** Archives the server, or deletes it and its files for good when `permanent`. */
        async delete(uuid: string, permanent = false): Promise<boolean> {
            return await deleteServer(uuid, permanent);
        },
        async isRunning(uuid: string): Promise<boolean> {
            return await isRunning(uuid);
        },
        async getLogs(uuid: string, options?: FetchOptions): Promise<ResultLogs> {
            return await getLogs(uuid, options);
        },
        async getLog(
            uuid: string,
            log: string,
            file: LogType,
            offset?: number,
            head?: string,
            options?: FetchOptions
        ): Promise<LogFileChunkResponse> {
            return await getLog(uuid, log, file, offset, head, options);
        },
        async getCrashReportsLog(uuid: string): Promise<FileContentResponse> {
            return await getCrashReportsLog(uuid);
        },
        async deleteLog(uuid: string, log: string): Promise<boolean> {
            return await deleteLog(uuid, log);
        },
        async getKnownPlayers(): Promise<PlayerIdentityId[] | null> {
            return await getKnownPlayers();
        },
        async getProfileFiles(uuid: string): Promise<ProfileFileListResponse | null> {
            return await getProfileFilesForServer(uuid);
        },
        async getProfileFile(uuid: string, path: string): Promise<FileContentResponse | null> {
            return await getProfileFileForServer(uuid, path);
        },
        async editProfileFile(uuid: string, path: string, contents: string): Promise<boolean> {
            return await editProfileFile(uuid, path, contents);
        },
        async getStats(uuid: string): Promise<DockerStats | null> {
            return await getStats(uuid);
        },
        async getSize(uuid: string): Promise<ResultSize | null> {
            const result: ResultSize = await getSize(uuid);
            return result;
        },
        async getPublicIp(): Promise<string> {
            if (this.publicIp === '') {
                this.publicIp = await getPublicIp();
            }
            return this.publicIp;
        },
        async getArsStatus(): Promise<ArsStatus> {
            if (this.arsStatus === ArsStatus.Unknown) {
                this.arsStatus = await getArsStatus();
            }
            return this.arsStatus;
        },
        /** Pulls the branch's latest image, or with `version` that version's image */
        async pullImage(branch: Branch, version?: string): Promise<boolean> {
            const result = await postPullImage(branch, version ? { version } : undefined);
            return result.status === 200;
        },
        /** The versions of the branch's image in the registry, newest first */
        async getImageVersions(branch: Branch): Promise<PublishedImageVersion[] | null> {
            const result = await getImageVersions(branch);
            if (result.status === 200) {
                return result.data;
            }
            return null;
        },
        async isRunningUpdate(uuid: string, isRunning: boolean): Promise<void> {
            if (!isRunning) {
                this.markStopped(uuid);
                return;
            }
            const server = this.servers.find(i => i.uuid === uuid);
            if (server) server.isRunning = true;
        },
        /** A stopped server has no players. The backend sends no final player update, so the live data is cleared here. */
        markStopped(uuid: string): void {
            const server = this.servers.find(i => i.uuid === uuid);
            if (server) {
                server.isRunning = false;
                server.playerCount = 0;
            }
            useLiveStore().clear(uuid);
        },
        async playerCountUpdate(uuid: string, playerCount: number): Promise<void> {
            const server = this.servers.find(i => i.uuid === uuid);
            if (server) server.playerCount = playerCount;
        },
        async getImageVersion(branch: Branch): Promise<string | null> {
            const result = await getImageVersion(branch);
            if (result.status === 200) {
                return result.data.version;
            }
            return null;
        }
    }
});
