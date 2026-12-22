import { onUnmounted, ref, Ref, watch } from 'vue';
import { Mod } from '../api/model';
import { useWorkshopStore } from '../stores/workshop';

/** A mod the server loads because a listed mod depends on it, although it isn't in the list itself. */
export interface ImplicitMod {
    modId: string;
    name: string;
    /** The ids of the listed mods whose dependency tree contains this mod. */
    requiredBy: string[];
}

const LOOKUP_BATCH_SIZE = 5;

/**
 * Finds the mods the server loads only as dependencies of the mods in `mods`. The Workshop
 * only returns the direct dependencies of an asset, so the tree is walked one level at a time.
 * The lookup is based on the current version of each mod, not on a locked version.
 */
export function useImplicitDependencies(mods: Ref<Mod[]>) {
    const workshopStore = useWorkshopStore();

    const implicitMods = ref<ImplicitMod[]>([]);
    const checking = ref(false);
    /** Mods whose dependencies could not be looked up, such as local mods. */
    const unresolvedMods = ref<{ modId: string; name: string }[]>([]);

    // Ids that failed once aren't looked up again on every change to the list.
    const failedIds = new Set<string>();
    let run = 0;
    let disposed = false;
    onUnmounted(() => {
        disposed = true;
    });

    async function update(listed: Mod[]) {
        const thisRun = ++run;
        const listedIds = new Set(listed.map(m => m.modId));
        const directDeps = new Map<string, { id: string; name: string }[]>();
        const names = new Map<string, string>();
        const unresolved = new Set<string>();

        checking.value = true;
        let pending = [...listedIds];
        const seen = new Set(pending);
        while (pending.length > 0) {
            const next: string[] = [];
            for (let i = 0; i < pending.length; i += LOOKUP_BATCH_SIZE) {
                await Promise.all(
                    pending.slice(i, i + LOOKUP_BATCH_SIZE).map(async id => {
                        if (failedIds.has(id)) {
                            unresolved.add(id);
                            return;
                        }
                        try {
                            const detail = await workshopStore.getDetail(id, { silent: true });
                            const deps = (detail?.version_detail.dependencies ?? []).flatMap(d =>
                                d.asset ? [{ id: d.asset.id, name: d.asset.name }] : []
                            );
                            directDeps.set(id, deps);
                            for (const dep of deps) {
                                names.set(dep.id, dep.name);
                                if (!seen.has(dep.id)) {
                                    seen.add(dep.id);
                                    next.push(dep.id);
                                }
                            }
                        } catch {
                            failedIds.add(id);
                            unresolved.add(id);
                        }
                    })
                );
            }
            // A newer list replaced this one while it was being looked up.
            if (thisRun !== run || disposed) return;
            pending = next;
        }

        const requiredBy = new Map<string, string[]>();
        for (const root of listed) {
            const visited = new Set<string>([root.modId]);
            const stack = [root.modId];
            for (let id = stack.pop(); id !== undefined; id = stack.pop()) {
                for (const dep of directDeps.get(id) ?? []) {
                    if (visited.has(dep.id)) continue;
                    visited.add(dep.id);
                    stack.push(dep.id);
                    if (listedIds.has(dep.id)) continue;
                    const parents = requiredBy.get(dep.id) ?? [];
                    if (!parents.includes(root.modId)) parents.push(root.modId);
                    requiredBy.set(dep.id, parents);
                }
            }
        }

        implicitMods.value = Array.from(requiredBy, ([modId, parents]) => ({
            modId,
            name: names.get(modId) ?? modId,
            requiredBy: parents
        })).sort((a, b) => a.name.localeCompare(b.name));
        unresolvedMods.value = Array.from(unresolved, id => ({
            modId: id,
            name: listed.find(m => m.modId === id)?.name ?? names.get(id) ?? id
        }));
        checking.value = false;
    }

    // Keyed by the ids only, so changing a mod's version or required flag doesn't start a new lookup.
    watch(
        () => mods.value.map(m => m.modId).join(','),
        () => update(mods.value),
        { immediate: true }
    );

    return { implicitMods, checking, unresolvedMods };
}
