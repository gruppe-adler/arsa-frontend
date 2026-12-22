import { defineStore } from 'pinia';
import { Asset, AssetDetailResponse, GetWorkshopParams, GetWorkshopSort } from '../api/model';
import { getWorkshop, getWorkshopDetail } from '../api/backend';

// Rows per page on the upstream workshop.
const PAGE_SIZE = 16;

/** Detail lookups that are still running, by asset id. */
const inFlightDetails = new Map<string, Promise<AssetDetailResponse | undefined>>();

interface State {
    assets: Asset[];
    totalCount: number;
    page: number;
    searchTerm: string;
    sort: GetWorkshopSort;
    loading: boolean;
    /** True once a search has completed (success or empty), so the UI can tell "no results" from "not searched yet". */
    hasSearched: boolean;
    /** Set when the last search failed (e.g. backend unreachable); cleared on a successful search. */
    error: boolean;
    detailCache: Map<string, AssetDetailResponse>;
    /** Dev-only override (see DebugServer.vue / mockWorkshop.ts) that serves fixtures instead of hitting the real API. */
    mockAssets: Asset[] | null;
    mockDetails: Map<string, AssetDetailResponse> | null;
}

export const useWorkshopStore = defineStore('workshop', {
    state: (): State => {
        return {
            assets: [],
            totalCount: 0,
            page: 1,
            searchTerm: '',
            sort: 'newest',
            loading: false,
            hasSearched: false,
            error: false,
            detailCache: new Map<string, AssetDetailResponse>(),
            mockAssets: null,
            mockDetails: null
        };
    },

    getters: {
        // Workshop pages are a fixed size upstream; derive page count from the total.
        totalPages(state): number {
            return Math.max(1, Math.ceil(state.totalCount / PAGE_SIZE));
        }
    },

    actions: {
        /** Dev-only: see mockWorkshop.ts. Makes runSearch/getDetail serve fixtures instead of calling the real API. */
        useMockData(assets: Asset[], details: Map<string, AssetDetailResponse>) {
            this.mockAssets = assets;
            this.mockDetails = details;
            this.assets = [];
            this.totalCount = 0;
            this.hasSearched = false;
        },

        /** Dev-only: reverts useMockData so other pages go back to hitting the real API. Call on unmount of the dev-only view that enabled it. */
        clearMockData() {
            this.mockAssets = null;
            this.mockDetails = null;
            this.assets = [];
            this.totalCount = 0;
            this.hasSearched = false;
        },

        async runSearch(params: GetWorkshopParams): Promise<void> {
            if (this.mockAssets) {
                const term = (params.search ?? '').toLowerCase();
                const filtered = term ? this.mockAssets.filter(a => a.name.toLowerCase().includes(term)) : this.mockAssets;
                this.assets = filtered;
                this.totalCount = filtered.length;
                this.searchTerm = params.search ?? '';
                this.sort = params.sort ?? 'newest';
                this.page = params.page ?? 1;
                this.hasSearched = true;
                this.error = false;
                return;
            }

            this.loading = true;
            this.error = false;
            try {
                const result = await getWorkshop(params);
                if (result.status === 200) {
                    this.assets = result.data.assets.rows;
                    this.totalCount = result.data.assets.count;
                    this.searchTerm = params.search ?? '';
                    this.sort = params.sort ?? 'newest';
                    this.page = params.page ?? 1;
                }
            } catch {
                // customFetch already surfaced an error toast; flag it so the
                // browser shows "couldn't reach the service" instead of "no results".
                this.error = true;
                this.assets = [];
                this.totalCount = 0;
            } finally {
                this.hasSearched = true;
                this.loading = false;
            }
        },

        /** With `silent`, a failed lookup throws without showing an error toast. */
        async getDetail(id: string, { silent = false } = {}): Promise<AssetDetailResponse | undefined> {
            if (this.mockDetails) {
                return this.mockDetails.get(id);
            }

            const cached = this.detailCache.get(id);
            if (cached) {
                return cached;
            }

            // The mod list looks up many mods at once, so a lookup that is already running is shared.
            const running = inFlightDetails.get(id);
            if (running) return running;

            const request = getWorkshopDetail(id, { silent })
                .then(result => {
                    if (result.status !== 200) return undefined;
                    this.detailCache.set(id, result.data);
                    return result.data;
                })
                .finally(() => inFlightDetails.delete(id));
            inFlightDetails.set(id, request);
            return request;
        }
    }
});
