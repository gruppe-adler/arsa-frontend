import { defineStore } from 'pinia';
import { deleteArchivedServer, getArchivedServers, restoreArchivedServer } from '../api/backend';
import { ArchivedServerResponse } from '../api/model';

interface State {
    servers: ArchivedServerResponse[];
}

/** Deleted servers, kept until the archive retention runs out */
export const useArchiveStore = defineStore('archive', {
    state: (): State => ({
        servers: []
    }),
    actions: {
        async load(): Promise<ArchivedServerResponse[]> {
            const response = await getArchivedServers();
            if (response.status === 200) {
                this.servers = response.data;
            }
            return this.servers;
        },
        /** Puts the server back in the server list, stopped. */
        async restore(uuid: string): Promise<boolean> {
            const response = await restoreArchivedServer(uuid);
            if (response.status === 200) {
                this.servers = this.servers.filter(s => s.uuid !== uuid);
            }
            return response.status === 200;
        },
        /** Deletes the server and its files for good. */
        async remove(uuid: string): Promise<boolean> {
            const response = await deleteArchivedServer(uuid);
            if (response.status === 200) {
                this.servers = this.servers.filter(s => s.uuid !== uuid);
            }
            return response.status === 200;
        }
    }
});
