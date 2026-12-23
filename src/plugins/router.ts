import { createWebHistory, createRouter } from 'vue-router';

import ServersList from '../views/ServersList.vue';

// Every view but the landing page is loaded on demand, so the initial bundle stays small.
const routes = [
    { path: '/:pathMatch(.*)*', component: () => import('../views/PageNotFound.vue') },
    { path: '/servers-list', component: ServersList },
    { path: '/known-players', component: () => import('../views/KnownPlayers.vue') },
    { path: '/workshop', component: () => import('../views/WorkshopSearch.vue') },
    { path: '/defaults', component: () => import('../views/ServerDefaults.vue') },
    { path: '/add-server', component: () => import('../views/AddServer.vue') },
    { path: '/archived-servers', component: () => import('../views/ArchivedServers.vue') },
    { path: '/ars-service', component: () => import('../views/ArsService.vue'), meta: { role: import.meta.env.VITE_API_ADMIN_ROLE } },
    { path: '/edit-server/:id', component: () => import('../views/EditServer.vue') },
    { path: '/view-server/:id', component: () => import('../views/ViewServer.vue') },
    { path: '/server-logs-list/:id', component: () => import('../views/ServerLogsList.vue') },
    { path: '/server-stats/:id', component: () => import('../views/ServerStats.vue') },
    { path: '/server-size/:id', component: () => import('../views/ServerSize.vue') },
    { path: '/players-list/:id', component: () => import('../views/PlayersList.vue') },
    { path: '/view-server-log/:id/:log/:file', component: () => import('../views/ViewServerLog.vue') },
    { path: '/view-crash-reports-log/:id', component: () => import('../views/ViewCrashReportsLog.vue') },
    { path: '/', redirect: '/servers-list' },
    {
        path: '/error',
        name: 'Error',
        component: () => import('../views/ServerErrorView.vue'),
        meta: { accessibleUnauthorized: true }
    },
    ...(import.meta.env.DEV ? [{ path: '/debug-server', component: () => import('../views/DebugServer.vue') }] : [])
];

const router = createRouter({
    history: createWebHistory(),
    routes
});

// After a deploy, a tab still running the old build asks for view chunks that no longer exist: the
// view's JS (a TypeError, worded differently per browser) or its CSS (an Error from Vite's preload
// helper). Load the target page in full instead, which picks up the new build. Only once per
// target: if the chunk fails again after that (deploy not finished, network down), reloading would
// loop forever.
const CHUNK_RELOAD_KEY = 'arsa-chunk-reload';

router.onError((error: unknown, to) => {
    if (!(error instanceof Error && /dynamically imported module|module script|Unable to preload CSS/i.test(error.message))) {
        return;
    }
    if (sessionStorage.getItem(CHUNK_RELOAD_KEY) === to.fullPath) {
        console.error(`Couldn't load the page ${to.fullPath}, even after reloading`, error);
        return;
    }
    sessionStorage.setItem(CHUNK_RELOAD_KEY, to.fullPath);
    window.location.assign(to.fullPath);
});

router.afterEach((_to, _from, failure) => {
    if (!failure) {
        sessionStorage.removeItem(CHUNK_RELOAD_KEY);
    }
});

export default router;
