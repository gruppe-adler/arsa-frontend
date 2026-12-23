import {
    getServers as apiGetServers,
    getServer as apiGetServer,
    startServer as apiStartServer,
    stopServer as apiStopServer,
    deleteServer as apiDeleteServer,
    isServerRunning as apiIsServerRunning,
    getLogs as apiGetLogs,
    getLogFile as apiGetLogFile,
    getCrashLog as apiGetCrashLog,
    deleteLog as apiDeleteLog,
    getPlayerLog as apiGetPlayerLog,
    getStats as apiGetStats,
    getSizeMethod as apiGetSize,
    postServer as apiPostServer,
    getPublicIp as apiGetPublicIp,
    getStatus as apiGetStatus,
    putServer,
    getPullLogs,
    getDefaults as apiGetDefaults,
    putDefaults as apiPutDefaults,
    userClaims,
    getLoginUrl,
    getLogoutUrl,
    getProfileFiles,
    getProfileFile,
    putProfileFile
} from '../api/backend';
import {
    type PostServerBody,
    type ResultLogs,
    type ResultSize,
    type DockerStats,
    type PlayerIdentityId,
    type Server,
    type LogType,
    type FileContentResponse,
    type LogFileChunkResponse,
    type ProfileFileListResponse,
    type PutServerBody,
    type ServerDefaults,
    type PutDefaultsBody,
    ArsStatus,
    PullLog,
    UuidResponse,
    EditProfileFileRequest,
    Claims
} from '../api/model';
import { API_URL, type FetchOptions } from './fetcher';

// TODO:
// const baseUrl = import.meta.env.VITE_API_URL || 'localhost:8080';
// const protocol = import.meta.env.VITE_API_PROTOCOL || 'http';

// const apiBaseUrl = `${protocol}://${baseUrl}`;

export async function getServers(): Promise<Server[]> {
    const response = await apiGetServers();
    return (response.data || []) as unknown as Server[];
}

export async function getServer(uuid: string): Promise<Server> {
    const response = await apiGetServer(uuid);
    return response.data as unknown as Server;
}

/** Throws an `ApiError` with status 409 and a `PortConflictResponse` body when the server's ports are taken. */
export async function startServer(uuid: string): Promise<boolean> {
    // Port conflicts are shown in a dialog instead of an error toast.
    const response = await apiStartServer(uuid, { silentStatuses: [409] });
    return response.status === 200;
}

export async function stopServer(uuid: string): Promise<boolean> {
    const response = await apiStopServer(uuid);
    return response.status === 200;
}

/** Archives the server, or deletes it and its files for good when `permanent`. */
export async function deleteServer(uuid: string, permanent = false): Promise<boolean> {
    const response = await apiDeleteServer(uuid, permanent ? { permanent } : undefined);
    return response.status === 200;
}

export async function isRunning(uuid: string): Promise<boolean> {
    const response = await apiIsServerRunning(uuid);
    return response.status === 200;
}

export async function getLogs(uuid: string, options?: FetchOptions): Promise<ResultLogs> {
    const response = await apiGetLogs(uuid, options);
    if (response.status === 200) {
        return response.data as ResultLogs;
    }
    throw new Error('Failed to get logs');
}

export async function getLog(
    uuid: string,
    log: string,
    file: LogType,
    offset?: number,
    head?: string,
    options?: FetchOptions
): Promise<LogFileChunkResponse> {
    const response = await apiGetLogFile(uuid, log, file, offset === undefined ? undefined : { offset, head }, options);
    if (response.status === 200) {
        return response.data;
    }
    throw new Error(`Failed to get Log ${log}/${file} for Server with UUID: ${uuid}`);
}

export async function getCrashReportsLog(uuid: string): Promise<FileContentResponse> {
    const response = await apiGetCrashLog(uuid, { silentStatuses: [404] });
    if (response.status === 200) {
        return response.data;
    }
    throw new Error(`FailedCrashReports.log for Server with UUID: ${uuid}`);
}

export async function deleteLog(uuid: string, log: string): Promise<boolean> {
    const response = await apiDeleteLog(uuid, log);
    return response.status === 200;
}

export async function getKnownPlayers(): Promise<PlayerIdentityId[]> {
    const response = await apiGetPlayerLog();
    if (response.status === 200) {
        return response.data as PlayerIdentityId[];
    }
    return [];
}

export async function getStats(uuid: string): Promise<DockerStats> {
    const response = await apiGetStats(uuid);
    if (response.status === 200) {
        return response.data as DockerStats;
    }
    throw new Error('Failed to get stats');
}

export async function getSize(uuid: string): Promise<ResultSize> {
    const response = await apiGetSize(uuid);
    if (response.status === 200) {
        return response.data as ResultSize;
    }
    throw new Error('Failed to get size');
}

export async function addServer(server: Server): Promise<string> {
    const response = await apiPostServer(server as PostServerBody);
    if (response.status === 200) {
        return (response.data as UuidResponse)?.uuid || '';
    }
    return '';
}

export async function updateServer(server: Server): Promise<boolean> {
    const response = await putServer(server as PutServerBody);
    if (response.status === 200 && response.data.success) {
        return response.data.success;
    }
    return false;
}

export async function getDefaults(): Promise<ServerDefaults> {
    const response = await apiGetDefaults();
    return response.data as unknown as ServerDefaults;
}

export async function updateDefaults(defaults: ServerDefaults): Promise<ServerDefaults> {
    const response = await apiPutDefaults(defaults as PutDefaultsBody);
    return response.data as unknown as ServerDefaults;
}

export async function getPublicIp(): Promise<string> {
    const response = await apiGetPublicIp();
    if (response.status === 200) {
        return response.data.ipv4;
    }
    return '';
}

export async function getArsStatus(): Promise<ArsStatus> {
    const response = await apiGetStatus();
    return response.data;
}

export async function getAllPullLogs(): Promise<PullLog[]> {
    const response = await getPullLogs();
    return (response.data || []) as unknown as PullLog[];
}

export async function getProfileFilesForServer(id: string): Promise<ProfileFileListResponse> {
    const response = await getProfileFiles(id);
    if (response.status === 200) {
        return response.data as ProfileFileListResponse;
    }
    throw new Error(`Failed to get profile files for ${id}`);
}

export async function getProfileFileForServer(id: string, path: string): Promise<FileContentResponse> {
    const response = await getProfileFile(id, path);
    if (response.status === 200) {
        return response.data as FileContentResponse;
    }
    throw new Error(`Failed to get profile file ${path} for ${id}`);
}

export async function editProfileFile(id: string, path: string, contents: string): Promise<boolean> {
    const body = { fileContent: contents } as EditProfileFileRequest;
    const response = await putProfileFile(id, path, body);
    return response.status === 200;
}

export async function getUserClaims(): Promise<Claims | null> {
    const response = await userClaims();
    if (response.status === 200) {
        return response.data;
    }
    return null;
}

export async function performLogin(): Promise<void> {
    window.location.assign(API_URL + getLoginUrl());
    return;
}

// Logout is a POST, so other sites can't sign users out. A form, not fetch: the backend answers with
// a redirect to the frontend, which the browser follows.
export async function performLogout(): Promise<void> {
    const form = document.createElement('form');
    form.method = 'POST';
    form.action = API_URL + getLogoutUrl();
    document.body.appendChild(form);
    form.submit();
    return;
}
