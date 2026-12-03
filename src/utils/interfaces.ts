import { ArsStatus, Branch, GlobalLog, LiveStatus, PullLog } from '../api/model';

export interface ServerStatusUpdate {
    type:
        | 'isRunningUpdate'
        | 'arsStatusUpdate'
        | 'message'
        | 'createImageProgress'
        | 'createImageFinished'
        | 'scenariosUpdateFinished'
        | 'error'
        | 'playerCountUpdate'
        | 'playersUpdate'
        | 'rconMessage'
        | 'logUpdate';
}

export interface IsRunningUpdate extends ServerStatusUpdate {
    type: 'isRunningUpdate';
    uuid: string;
    isRunning: boolean;
}

export interface ArsStatusUpdate extends ServerStatusUpdate {
    type: 'arsStatusUpdate';
    arsStatus: ArsStatus;
}

export interface LogUpdate extends ServerStatusUpdate {
    type: 'logUpdate';
    log: GlobalLog;
}

export interface CreateImageProgress extends ServerStatusUpdate {
    type: 'createImageProgress';
    info: PullLog;
}

export interface CreateImageFinished extends ServerStatusUpdate {
    type: 'createImageFinished';
    pullId: string;
}

export interface ScenariosUpdateFinished extends ServerStatusUpdate {
    type: 'scenariosUpdateFinished';
    branch: Branch;
    success: boolean;
    count: number;
    error: string | null;
}

export interface PlayerCountUpdate extends ServerStatusUpdate {
    type: 'playerCountUpdate';
    uuid: string;
    playerCount: number;
}

/** A2S status of a running server, sent every 10 s */
export interface PlayersUpdate extends ServerStatusUpdate {
    type: 'playersUpdate';
    uuid: string;
    status: LiveStatus;
}

/** A message the server sent over RCON on its own, such as a login notice */
export interface RconMessage extends ServerStatusUpdate {
    type: 'rconMessage';
    uuid: string;
    message: string;
}

export interface Error extends ServerStatusUpdate {
    type: 'error';
    error: string;
}
