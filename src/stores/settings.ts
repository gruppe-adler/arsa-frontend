import { defineStore } from 'pinia';
import { getSettings, putSettings } from '../api/backend';
import { Settings } from '../api/model';

/** What the backend keeps deleted servers for when nobody changed it */
export const DEFAULT_ARCHIVE_RETENTION_DAYS = 30;

interface State {
    settings: Settings;
}

export const useSettingsStore = defineStore('settings', {
    state: (): State => ({
        settings: { portGroupsOnly: false, archiveRetentionDays: DEFAULT_ARCHIVE_RETENTION_DAYS }
    }),
    getters: {
        /** Servers must use a port group; the port fields can't be edited by hand. */
        portGroupsOnly: (state): boolean => !!state.settings.portGroupsOnly,
        /** Days a deleted server stays in the archive, 0 for until someone removes it */
        archiveRetentionDays: (state): number => state.settings.archiveRetentionDays ?? DEFAULT_ARCHIVE_RETENTION_DAYS
    },
    actions: {
        async load(): Promise<Settings> {
            this.settings = (await getSettings()).data;
            return this.settings;
        },
        /** Saves the given settings and keeps the others as they are. */
        async update(settings: Settings): Promise<Settings> {
            const response = await putSettings({ ...this.settings, ...settings });
            if (response.status === 200) {
                this.settings = response.data;
            }
            return this.settings;
        }
    }
});
