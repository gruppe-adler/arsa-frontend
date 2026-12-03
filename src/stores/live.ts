import { defineStore } from 'pinia';
import { getLivePlayers } from '../api/backend';
import { LiveStatus } from '../api/model';

/** Most server messages kept per server; older ones are dropped. */
const MAX_RCON_MESSAGES = 100;

export interface RconServerMessage {
    message: string;
    receivedAt: Date;
}

/** A command sent from the console, and what came back */
export interface ConsoleEntry {
    command: string;
    sentAt: Date;
    state: 'pending' | 'done' | 'failed';
    /** The command's response; empty for commands that answer with nothing, like `#restart` */
    output?: string;
    error?: string;
}

/** Most console entries and history commands kept per server */
const MAX_CONSOLE_ENTRIES = 200;

interface State {
    /** A2S status per server uuid, from `GET /players` and `playersUpdate` */
    status: Record<string, LiveStatus | undefined>;
    /** Messages the server sent on its own over RCON, per server uuid, oldest first */
    rconMessages: Record<string, RconServerMessage[]>;
    /** Console entries per server uuid, kept while the app is open */
    console: Record<string, ConsoleEntry[]>;
    /** Commands sent per server uuid, oldest first, for the console's up/down keys */
    commandHistory: Record<string, string[]>;
}

/**
 * The list for a server in a reactive record, created if missing. Read back through the record,
 * because `record[uuid] ??= []` evaluates to the plain array: changes made through it, like the
 * response of the first console command, wouldn't show up.
 */
function reactiveList<T>(record: Record<string, T[]>, uuid: string): T[] {
    if (!record[uuid]) {
        record[uuid] = [];
    }
    return record[uuid];
}

/** Live data of running servers: the A2S status and messages the server sends over RCON. */
export const useLiveStore = defineStore('live', {
    state: (): State => ({
        status: {},
        rconMessages: {},
        console: {},
        commandHistory: {}
    }),
    actions: {
        /** Loads the status once, e.g. when a view opens. Later updates come over the WebSocket. */
        async load(uuid: string): Promise<void> {
            try {
                const result = await getLivePlayers(uuid, { silentStatuses: [404] });
                if (result.status === 200 && result.data) {
                    this.status[uuid] = result.data;
                } else {
                    this.status[uuid] = undefined;
                }
            } catch {
                this.status[uuid] = undefined;
            }
        },
        update(uuid: string, status: LiveStatus): void {
            this.status[uuid] = status;
        },
        /** Drops the live data of a server that stopped. The backend sends no final update then. */
        clear(uuid: string): void {
            this.status[uuid] = undefined;
        },
        addRconMessage(uuid: string, message: string): void {
            const messages = reactiveList(this.rconMessages, uuid);
            messages.push({ message, receivedAt: new Date() });
            if (messages.length > MAX_RCON_MESSAGES) {
                messages.splice(0, messages.length - MAX_RCON_MESSAGES);
            }
        },
        /** Adds a command to the console and history, and returns its entry to fill in once it answered. */
        addConsoleEntry(uuid: string, command: string): ConsoleEntry {
            const entries = reactiveList(this.console, uuid);
            entries.push({ command, sentAt: new Date(), state: 'pending' });
            if (entries.length > MAX_CONSOLE_ENTRIES) {
                entries.splice(0, entries.length - MAX_CONSOLE_ENTRIES);
            }
            const history = reactiveList(this.commandHistory, uuid);
            if (history[history.length - 1] !== command) {
                history.push(command);
                if (history.length > MAX_CONSOLE_ENTRIES) {
                    history.splice(0, history.length - MAX_CONSOLE_ENTRIES);
                }
            }
            // The reactive proxy, so changes to the entry show up.
            return entries[entries.length - 1];
        },
        clearConsole(uuid: string): void {
            this.console[uuid] = [];
            this.rconMessages[uuid] = [];
        }
    }
});
