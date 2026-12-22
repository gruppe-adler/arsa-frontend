<script setup lang="ts">
import { v4 as uuidv4 } from 'uuid';
import { computed, nextTick, onUnmounted, ref, watch } from 'vue';
import {
    DialogRoot,
    DialogPortal,
    DialogOverlay,
    DialogContent,
    DialogTitle,
    DialogClose,
    DropdownMenuRoot,
    DropdownMenuTrigger,
    DropdownMenuPortal,
    DropdownMenuContent,
    DropdownMenuItem
} from 'reka-ui';
import InfoTooltip from './InfoTooltip.vue';

import Ajv from 'ajv';
import ajvFormats from 'ajv-formats';
import ajvKeywords from 'ajv-keywords';
import { arsModSchema, arsModsetSchema } from '../utils/json-schema';
import { Asset, Dependency, Mod, ScenarioEntry } from '../api/model';
import { useToast } from '../composables/useToast.ts';
import { ImplicitMod, useImplicitDependencies } from '../composables/useImplicitDependencies';
import { useWorkshopStore } from '../stores/workshop';
import { depIdsOf, reforgerWorkshopUrl } from '../utils/workshop';
import ModEditRow from './ModEditRow.vue';
import WorkshopBrowser from './WorkshopBrowser.vue';

const { toast } = useToast();
const workshopStore = useWorkshopStore();

const ajv = new Ajv({ allErrors: true, useDefaults: true });
ajvFormats(ajv);
ajvKeywords(ajv);

const validateMod = ajv.compile(arsModSchema);
const validateModset = ajv.compile(arsModsetSchema);

const props = defineProps({ readonly: Boolean, name: String, tooltip: String });
const model = defineModel<Mod[]>({ required: true });
const emit = defineEmits<{ setScenario: [path: string]; violation: [isViolating: boolean] }>();

const showImportPanel = ref(false);
const showExportPanel = ref(false);
const showWorkshopPanel = ref(false);
const expanded = ref(false);
const modsWrapEl = ref<HTMLElement | null>(null);
const expandBtnEl = ref<HTMLButtonElement | null>(null);
const importText = ref('');
const exportText = ref('');

function getFocusable(container: HTMLElement): HTMLElement[] {
    return Array.from(
        container.querySelectorAll<HTMLElement>(
            'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
    ).filter(el => el.offsetParent !== null);
}

// Lightweight modal behavior for the expanded overlay (Escape + a Tab focus
// trap), since it's a hand-built Teleport/backdrop rather than reka-ui's
// Dialog — the same content needs to render inline when collapsed, which a
// Dialog's open-gated portal can't do without duplicating the whole template.
function onExpandedKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
        // reka-ui's own DismissableLayer handles Escape for the nested
        // "Search workshop" dialog but doesn't stop propagation, so without
        // this guard both it and the outer overlay would close on one press.
        if (showWorkshopPanel.value) return;
        expanded.value = false;
        return;
    }
    if (e.key === 'Tab' && modsWrapEl.value) {
        const focusable = getFocusable(modsWrapEl.value);
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && document.activeElement === first) {
            e.preventDefault();
            last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first.focus();
        }
    }
}

watch(expanded, async value => {
    if (value) {
        document.body.style.overflow = 'hidden';
        document.addEventListener('keydown', onExpandedKeydown);
        await nextTick();
        modsWrapEl.value?.focus();
    } else {
        document.body.style.overflow = '';
        document.removeEventListener('keydown', onExpandedKeydown);
        await nextTick();
        expandBtnEl.value?.focus();
    }
});

onUnmounted(() => {
    document.body.style.overflow = '';
    document.removeEventListener('keydown', onExpandedKeydown);
});

const modIdInputId = uuidv4();
const nameInputId = uuidv4();
const versionInputId = uuidv4();
const requiredInputId = uuidv4();
const filterInputId = uuidv4();
const importTextId = uuidv4();
const exportTextId = uuidv4();
// Prefix for the ids of the fields in each mod's row.
const rowIdPrefix = uuidv4();

const localMods = ref<Mod[]>(Array.from(model.value));
const modSearchQuery = ref('');
const editingModId = ref<string | null>(null);
const filteredMods = computed(() => {
    const q = modSearchQuery.value.trim().toLowerCase();
    if (!q) return localMods.value;
    // The mod being edited stays visible, so filtering doesn't throw the edit away.
    return localMods.value.filter(
        m => m.modId === editingModId.value || m.name.toLowerCase().includes(q) || m.modId.toLowerCase().includes(q)
    );
});
// A stored list can hold the same mod several times. With modId alone as the key, Vue leaves
// rows behind when the filter changes, so repeated mods are numbered.
const filteredRows = computed(() => {
    const seen = new Map<string, number>();
    return filteredMods.value.map(mod => {
        const count = seen.get(mod.modId) ?? 0;
        seen.set(mod.modId, count + 1);
        return { mod, key: `${mod.modId}-${count}` };
    });
});
// The mods the server also loads because a listed mod depends on them.
const { implicitMods, checking: checkingDeps, unresolvedMods } = useImplicitDependencies(localMods);
const filteredImplicitMods = computed(() => {
    const q = modSearchQuery.value.trim().toLowerCase();
    if (!q) return implicitMods.value;
    return implicitMods.value.filter(m => m.name.toLowerCase().includes(q) || m.modId.toLowerCase().includes(q));
});

function requiredByText(implicit: ImplicitMod): string {
    const names = implicit.requiredBy.map(id => localMods.value.find(m => m.modId === id)?.name || id);
    if (names.length <= 2) return names.join(' and ');
    return `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`;
}

// Listing a dependency lets it be locked to a version, or made optional.
function addImplicitMod(implicit: ImplicitMod) {
    if (props.readonly || localMods.value.some(m => m.modId === implicit.modId)) return;
    localMods.value.push({ modId: implicit.modId, name: implicit.name, required: true });
    model.value = localMods.value;
}

const checkedIds = ref<Set<string>>(new Set());
const selectedModId = ref<string | null>(null);
const highlightedDepIds = ref<Set<string>>(new Set());
// Full dependency count for the selected mod (not just the ones already in
// the list, unlike highlightedDepIds). Null while nothing is selected or the
// lookup hasn't resolved.
const selectedModDepCount = ref<number | null>(null);

watch(
    model,
    value => {
        localMods.value = Array.from(value);
        if (!value.some(m => m.modId === editingModId.value)) editingModId.value = null;
    },
    { immediate: true }
);

function isLocked(mod: Mod): boolean {
    return !!mod.version;
}

// "Any" rather than "every" — a mod that can't be resolved on the workshop
// (added by hand, local, or removed upstream) would otherwise never let
// allLocked become true, permanently stranding the toggle on "Lock all".
// Scoped to filteredMods so the label/action stay in sync with what a search
// filter is currently showing.
const anyLocked = computed(() => filteredMods.value.some(isLocked));
const lockingAll = ref(false);
const localModIds = computed(() => localMods.value.map(m => m.modId));

function isRequired(mod: Mod): boolean {
    return mod.required !== false;
}

function toggleRequired(mod: Mod) {
    if (props.readonly) return;
    mod.required = !isRequired(mod);
    model.value = localMods.value;
}

function isChecked(modId: string): boolean {
    return checkedIds.value.has(modId);
}

function toggleChecked(modId: string) {
    const next = new Set(checkedIds.value);
    if (next.has(modId)) next.delete(modId);
    else next.add(modId);
    checkedIds.value = next;
}

// Scoped to filteredMods rather than localMods: with a search filter active,
// "select all" should only select what's visible, not hidden rows too.
function selectAllMods() {
    checkedIds.value = new Set(filteredMods.value.map(m => m.modId));
}

function clearSelection() {
    checkedIds.value = new Set();
}

async function toggleLock(mod: Mod) {
    if (props.readonly) return;

    if (mod.version) {
        mod.version = undefined;
        model.value = localMods.value;
        return;
    }

    try {
        const detail = await workshopStore.getDetail(mod.modId);
        const version = detail?.asset.currentVersionNumber;
        if (!version) {
            toast.error('Cannot lock version', `No workshop version info found for ${mod.name}.`);
            return;
        }
        mod.version = version;
        model.value = localMods.value;
    } catch {
        toast.error('Cannot lock version', `Could not look up the current version for ${mod.name}.`);
    }
}

const LOCK_ALL_BATCH_SIZE = 5;

async function toggleLockAll() {
    if (props.readonly || filteredMods.value.length === 0 || lockingAll.value) return;

    if (anyLocked.value) {
        filteredMods.value.forEach(mod => {
            mod.version = undefined;
        });
        model.value = localMods.value;
        return;
    }

    lockingAll.value = true;
    let noVersionCount = 0;
    let errorCount = 0;
    try {
        const pending = filteredMods.value.filter(mod => !mod.version);
        for (let i = 0; i < pending.length; i += LOCK_ALL_BATCH_SIZE) {
            const batch = pending.slice(i, i + LOCK_ALL_BATCH_SIZE);
            await Promise.all(
                batch.map(async mod => {
                    try {
                        const detail = await workshopStore.getDetail(mod.modId);
                        const version = detail?.asset.currentVersionNumber;
                        if (version) {
                            mod.version = version;
                        } else {
                            noVersionCount++;
                        }
                    } catch {
                        errorCount++;
                    }
                })
            );
        }
    } finally {
        lockingAll.value = false;
    }

    model.value = localMods.value;
    const parts: string[] = [];
    if (noVersionCount > 0) parts.push(`${noVersionCount} had no workshop version info`);
    if (errorCount > 0) parts.push(`${errorCount} failed to look up`);
    if (parts.length > 0) {
        toast.error('Some mods could not be locked', `${parts.join(', ')}.`);
    }
}

// Dependency links aren't persisted on Mod, so this is resolved on demand from
// the (cached) workshop detail and matched against mods already in the list.
async function selectMod(mod: Mod) {
    if (selectedModId.value === mod.modId) {
        selectedModId.value = null;
        highlightedDepIds.value = new Set();
        selectedModDepCount.value = null;
        return;
    }

    selectedModId.value = mod.modId;
    highlightedDepIds.value = new Set();
    selectedModDepCount.value = null;
    // Give the row's own checkbox a real, independently-toggleable checked
    // state as a side effect of selecting it, rather than faking "checked"
    // purely off selectedModId (which couldn't then be unchecked by the user).
    if (!props.readonly && !checkedIds.value.has(mod.modId)) {
        toggleChecked(mod.modId);
    }

    try {
        const detail = await workshopStore.getDetail(mod.modId, { silent: true });
        const depIds = depIdsOf(detail);
        // The listed and the implicit rows both show it; ids of neither just match no row.
        highlightedDepIds.value = new Set(depIds);
        selectedModDepCount.value = depIds.length;
    } catch {
        // Not a resolvable workshop mod (manually added/local) — nothing to highlight.
    }
}

// Finds mods in `candidates` whose own dependency list includes one of
// `targetIds`, so a removal can say that the server still loads them.
// Candidates that fail to resolve (manually added/local mods) are skipped.
async function findDependents(targetIds: Set<string>, candidates: Mod[]): Promise<Mod[]> {
    const dependents: Mod[] = [];
    await Promise.all(
        candidates.map(async mod => {
            try {
                const detail = await workshopStore.getDetail(mod.modId, { silent: true });
                const depIds = (detail?.version_detail.dependencies ?? []).map(d => d.asset?.id);
                if (depIds.some(id => id && targetIds.has(id))) {
                    dependents.push(mod);
                }
            } catch {
                // Not a resolvable workshop mod — can't tell, skip.
            }
        })
    );
    return dependents;
}

// Resolving a pasted modId reads straight off the clipboard event rather than
// the input's value: the 'paste' event fires before the browser applies the
// paste to the field, so event.target.value would still be the old content.
async function onModIdPaste(event: ClipboardEvent) {
    const pasted = event.clipboardData?.getData('text')?.trim();
    if (!pasted) return;

    try {
        const detail = await workshopStore.getDetail(pasted);
        if (detail?.asset.name) {
            const nameInput = document.getElementById(nameInputId) as HTMLInputElement;
            if (nameInput) nameInput.value = detail.asset.name;
        }
    } catch {
        // Could be a non-workshop id, or the lookup itself failed (network/CORS
        // errors reject here without customFetch's own toast ever firing) —
        // either way, let the user know rather than silently doing nothing.
        toast.error('Could not resolve mod name', `Could not look up a name for ${pasted}. Enter it manually.`);
    }
}

function addMod() {
    const modIdInput = document.getElementById(modIdInputId) as HTMLInputElement;
    const nameInput = document.getElementById(nameInputId) as HTMLInputElement;
    const versionInput = document.getElementById(versionInputId) as HTMLInputElement;
    const requiredInput = document.getElementById(requiredInputId) as HTMLInputElement;

    let version: string | undefined = versionInput?.value || '';
    if (version === '') version = undefined;

    const mod: Mod = {
        modId: modIdInput?.value || '',
        name: nameInput?.value || '',
        version,
        required: requiredInput !== null ? requiredInput.checked : true
    };

    if (!validateMod(mod)) {
        toast.error('Mod validation failed.', ' See browser console for details.');
        // TODO: Rework this when redesigning the Mod/Workshop stuff
        console.error(validateMod.errors);
        return;
    }

    if (localMods.value.some(m => m.modId === mod.modId)) {
        toast.error('Mod already added', `${mod.name || mod.modId} is already in the list.`);
        return;
    }

    if (mod.version === '') mod.version = undefined;
    localMods.value.push(mod);
    modIdInput.value = '';
    nameInput.value = '';
    versionInput.value = '';
    requiredInput.checked = true;

    model.value = localMods.value;
}

async function stopModEdit(modId: string) {
    editingModId.value = null;
    await nextTick();
    // The edit button, or the actions menu that replaces it on narrow screens.
    const triggers = modsWrapEl.value?.querySelectorAll<HTMLElement>(`[data-edit-trigger="${CSS.escape(modId)}"]`) ?? [];
    Array.from(triggers)
        .find(el => el.offsetParent !== null)
        ?.focus();
}

function saveModEdit(modId: string, edited: Mod) {
    localMods.value = localMods.value.map(m => (m.modId === modId ? edited : m));

    if (edited.modId !== modId) {
        if (checkedIds.value.has(modId)) {
            const next = new Set(checkedIds.value);
            next.delete(modId);
            next.add(edited.modId);
            checkedIds.value = next;
        }
        // The dependencies shown belong to the old mod, or may have included it.
        selectedModId.value = null;
        highlightedDepIds.value = new Set();
        selectedModDepCount.value = null;
    }

    model.value = localMods.value;
    stopModEdit(edited.modId);
}

function dependentsText(dependents: Mod[]): string {
    const names = dependents.map(d => d.name || d.modId);
    return `${names.join(', ')} ${names.length === 1 ? 'depends' : 'depend'}`;
}

async function removeMod(modId: string) {
    const mod = localMods.value.find(m => m.modId === modId);
    const remaining = localMods.value.filter(m => m.modId !== modId);

    localMods.value = remaining;

    if (checkedIds.value.has(modId)) {
        const next = new Set(checkedIds.value);
        next.delete(modId);
        checkedIds.value = next;
    }
    if (selectedModId.value === modId) {
        selectedModId.value = null;
        highlightedDepIds.value = new Set();
    }

    model.value = localMods.value;

    // Removing a dependency doesn't stop the server from loading it: it moves to "Loaded as dependencies".
    const dependents = await findDependents(new Set([modId]), remaining);
    if (dependents.length > 0) {
        const unlocked = mod?.version ? ' Its version is no longer locked.' : '';
        toast.info(
            `${mod?.name || modId} is still loaded`,
            `${dependentsText(dependents)} on it, so the server loads it as a dependency.${unlocked}`
        );
    }
}

async function removeChecked() {
    const targetIds = new Set(checkedIds.value);
    const remaining = localMods.value.filter(m => !targetIds.has(m.modId));

    localMods.value = remaining;
    checkedIds.value = new Set();
    selectedModId.value = null;
    highlightedDepIds.value = new Set();
    model.value = localMods.value;

    const dependents = await findDependents(targetIds, remaining);
    if (dependents.length > 0) {
        toast.info(
            'Some removed mods are still loaded',
            `${dependentsText(dependents)} on them, so the server loads them as dependencies.`
        );
    }
}

function importModset() {
    const text = importText.value.trim();
    if (!text) return;

    let modset: Mod[] = [];
    try {
        modset = JSON.parse('[' + text + ']');
    } catch {
        toast.error('Not valid JSON', 'See browser console for details.');
        return;
    }
    if (modset.length === 0) return;

    if (!validateModset(modset)) {
        toast.error('Modset validation failed', 'See browser console for details.');
        console.error(validateModset.errors);
        return;
    }

    const existingIds = new Set(localMods.value.map(m => m.modId));
    let skippedCount = 0;
    modset.forEach(mod => {
        if (existingIds.has(mod.modId)) {
            skippedCount++;
            return;
        }
        existingIds.add(mod.modId);
        if (!mod.required) mod.required = true;
        localMods.value.push(mod);
    });
    importText.value = '';
    showImportPanel.value = false;
    if (skippedCount > 0) {
        toast.info('Some mods skipped', `${skippedCount} mod${skippedCount === 1 ? '' : 's'} already in the list.`);
    }
    model.value = localMods.value;
}

function openExport() {
    const json = JSON.stringify(localMods.value, null, 2);
    exportText.value = json.substring(2, json.length - 2);
    showExportPanel.value = true;
    showImportPanel.value = false;
    showWorkshopPanel.value = false;
}

function openImport() {
    showImportPanel.value = true;
    showExportPanel.value = false;
    showWorkshopPanel.value = false;
}

/** Asset whose detail view the workshop overlay shows; null shows the search results. */
const workshopAssetId = ref<string | null>(null);

function openWorkshop(assetId: string | null = null) {
    workshopAssetId.value = assetId;
    showWorkshopPanel.value = true;
    showImportPanel.value = false;
    showExportPanel.value = false;
}

function ensureModPresent(asset: Asset): boolean {
    if (localMods.value.some(m => m.modId === asset.id)) {
        return false;
    }

    // Mods added from the workshop track the latest version by default — the
    // user opts in to locking via the per-row toggle.
    const mod: Mod = {
        modId: asset.id,
        name: asset.name,
        required: true
    };

    localMods.value.push(mod);
    model.value = localMods.value;
    return true;
}

function depToMod(dep: Dependency): Mod | undefined {
    if (!dep.asset) return undefined;
    return {
        modId: dep.asset.id,
        name: dep.asset.name,
        required: true
    };
}

// The Workshop API only returns one level of dependencies per asset (a
// dependency's own `dependencies` field always comes back empty), so the
// transitive closure has to be walked by fetching each newly-discovered
// dependency's own detail in turn. Dedup by id guards against diamond
// dependencies and cycles.
async function resolveDependencyMods(initialDeps: Dependency[]): Promise<Mod[]> {
    const resolved = new Map<string, Mod>();
    const seen = new Set<string>();
    const queue: Dependency[] = [...initialDeps];

    for (let dep = queue.shift(); dep; dep = queue.shift()) {
        const id = dep.asset?.id;
        if (!id || seen.has(id)) continue;
        seen.add(id);

        const mod = depToMod(dep);
        if (mod) resolved.set(id, mod);

        try {
            const detail = await workshopStore.getDetail(id);
            if (detail) queue.push(...detail.version_detail.dependencies);
        } catch {
            // Best-effort: skip this branch's further dependencies if the lookup fails.
        }
    }

    return Array.from(resolved.values());
}

async function addDependenciesFor(asset: Asset): Promise<number> {
    let addedCount = 0;
    try {
        const detail = await workshopStore.getDetail(asset.id);
        const depMods = await resolveDependencyMods(detail?.version_detail.dependencies ?? []);
        depMods.forEach(mod => {
            if (!localMods.value.some(m => m.modId === mod.modId)) {
                localMods.value.push(mod);
                addedCount++;
            }
        });
        if (addedCount > 0) {
            model.value = localMods.value;
        }
    } catch {
        toast.error('Dependency lookup failed', `Could not resolve dependencies for ${asset.name}. Add them manually if needed.`);
    }
    return addedCount;
}

async function addFromWorkshop(asset: Asset) {
    if (!ensureModPresent(asset)) {
        toast.info('Mod already added', `${asset.name} is already in the list.`);
        return;
    }

    const addedCount = await addDependenciesFor(asset);
    toast.info(
        'Mod added',
        addedCount > 0
            ? `${asset.name} was added, plus ${addedCount} dependenc${addedCount === 1 ? 'y' : 'ies'}.`
            : `${asset.name} was added to the mod list.`
    );
}

async function onSetMission({ asset, scenario }: { asset: Asset; scenario: ScenarioEntry }) {
    const wasAdded = ensureModPresent(asset);
    emit('setScenario', scenario.path);
    showWorkshopPanel.value = false;

    if (wasAdded) {
        const addedCount = await addDependenciesFor(asset);
        toast.info(
            'Mission set',
            addedCount > 0
                ? `${scenario.name} is now the mission scenario. Added ${asset.name} plus ${addedCount} dependenc${addedCount === 1 ? 'y' : 'ies'}.`
                : `${scenario.name} is now the mission scenario.`
        );
    } else {
        toast.info('Mission set', `${scenario.name} is now the mission scenario.`);
    }
}
</script>

<template>
    <div class="form-input-container mods-container">
        <span class="form-input-label">
            {{ name }}
            <InfoTooltip v-if="tooltip" :content="tooltip" />
        </span>
        <Teleport to="body" :disabled="!expanded">
            <div v-if="expanded" class="mods-overlay-backdrop" @click="expanded = false"></div>
            <div
                ref="modsWrapEl"
                class="mods-wrap"
                :class="{ 'mods-wrap-expanded': expanded }"
                :role="expanded ? 'dialog' : undefined"
                :aria-modal="expanded ? 'true' : undefined"
                :tabindex="expanded ? -1 : undefined"
            >
                <!-- Mod list -->
                <div class="mods-list-toolbar">
                    <div v-if="!props.readonly" class="toolbar-actions">
                        <button type="button" class="btn btn-ghost" :disabled="filteredMods.length === 0" @click="selectAllMods">
                            Select all
                        </button>
                        <button type="button" class="btn btn-ghost" :disabled="checkedIds.size === 0" @click="clearSelection">
                            Deselect all
                        </button>
                        <button
                            type="button"
                            class="btn btn-ghost"
                            :disabled="filteredMods.length === 0 || lockingAll"
                            :title="anyLocked ? 'Unlock all versions (always use latest)' : 'Lock all versions to their current release'"
                            @click="toggleLockAll"
                        >
                            {{ anyLocked ? 'Unlock all versions' : 'Lock all versions' }}
                        </button>
                    </div>
                    <div class="toolbar-right">
                        <span v-if="checkingDeps" class="deps-status">Checking dependencies…</span>
                        <span v-else-if="unresolvedMods.length > 0" class="deps-status">
                            Dependencies of {{ unresolvedMods.length }} mod{{ unresolvedMods.length === 1 ? '' : 's' }} unknown
                            <InfoTooltip
                                side="bottom"
                                align="end"
                                :content="`Not found on the Workshop, so the server may load mods that aren't shown here: ${unresolvedMods.map(m => m.name).join(', ')}.`"
                            />
                        </span>
                        <span v-if="selectedModId && selectedModDepCount !== null" class="dep-count">
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                <path d="M10 13a5 5 0 0 0 7.07 0l2.83-2.83a5 5 0 0 0-7.07-7.07L11.5 4.5" />
                                <path d="M14 11a5 5 0 0 0-7.07 0L4.1 13.83a5 5 0 0 0 7.07 7.07L12.5 19.5" />
                            </svg>
                            {{ selectedModDepCount }} deps.
                        </span>
                        <button
                            ref="expandBtnEl"
                            type="button"
                            class="btn-icon expand-btn"
                            :title="expanded ? 'Collapse' : 'Expand mods table'"
                            @click="expanded = !expanded"
                        >
                            <svg
                                v-if="!expanded"
                                width="13"
                                height="13"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                stroke-width="2"
                            >
                                <path d="M8 3H5a2 2 0 0 0-2 2v3M16 3h3a2 2 0 0 1 2 2v3M21 16v3a2 2 0 0 1-2 2h-3M8 21H5a2 2 0 0 1-2-2v-3" />
                            </svg>
                            <svg v-else width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                <path d="M18 6L6 18M6 6l12 12" />
                            </svg>
                        </button>
                    </div>
                </div>
                <div class="mods-list">
                    <div class="mods-list-sticky">
                        <div v-if="localMods.length > 0" class="mods-search">
                            <svg
                                class="mods-search-icon"
                                width="13"
                                height="13"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                stroke-width="2"
                            >
                                <circle cx="11" cy="11" r="7" />
                                <path d="M21 21l-4.3-4.3" />
                            </svg>
                            <label class="sr-only" :for="filterInputId">Filter mods</label>
                            <input
                                :id="filterInputId"
                                v-model="modSearchQuery"
                                type="text"
                                class="mods-search-input"
                                placeholder="Filter by name or modId…"
                            />
                            <button
                                v-if="modSearchQuery"
                                type="button"
                                class="mods-search-clear"
                                aria-label="Clear filter"
                                @click="modSearchQuery = ''"
                            >
                                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                    <path d="M18 6L6 18M6 6l12 12" />
                                </svg>
                            </button>
                            <span v-if="modSearchQuery" class="mods-search-count"
                                >{{ filteredMods.length + filteredImplicitMods.length }} /
                                {{ localMods.length + implicitMods.length }}</span
                            >
                        </div>
                        <div class="mods-list-head">
                            <span class="col-check"></span>
                            <span class="col-name">Mod</span>
                            <span class="col-required" title="Required">Req.</span>
                            <span class="col-version">Version</span>
                            <span class="col-actions"></span>
                        </div>
                    </div>
                    <div v-if="localMods.length === 0" class="mods-list-empty">No mods added yet.</div>
                    <div v-else-if="filteredMods.length === 0 && filteredImplicitMods.length === 0" class="mods-list-empty">
                        No mods match "{{ modSearchQuery }}".
                    </div>
                    <template v-for="{ mod, key } in filteredRows" :key="key">
                        <ModEditRow
                            v-if="!props.readonly && editingModId === mod.modId"
                            :mod="mod"
                            :takenIds="localModIds.filter(id => id !== mod.modId)"
                            @save="edited => saveModEdit(mod.modId, edited)"
                            @cancel="stopModEdit(mod.modId)"
                            @violation="v => emit('violation', v)"
                        />
                        <div
                            v-else
                            class="mods-list-row"
                            :class="{ selected: selectedModId === mod.modId, 'is-dependency': highlightedDepIds.has(mod.modId) }"
                            :title="mod.modId"
                            @click="selectMod(mod)"
                        >
                            <span v-if="!props.readonly" class="col-check">
                                <label class="sr-only" :for="`${rowIdPrefix}-select-${mod.modId}`"
                                    >Select {{ mod.name || mod.modId }}</label
                                >
                                <input
                                    :id="`${rowIdPrefix}-select-${mod.modId}`"
                                    type="checkbox"
                                    class="checkbox"
                                    title="Select mod"
                                    :checked="isChecked(mod.modId)"
                                    @click.stop
                                    @change="toggleChecked(mod.modId)"
                                />
                            </span>
                            <span v-else class="col-check"></span>
                            <span class="col-name">
                                <span class="mod-name-line">
                                    <svg
                                        v-if="highlightedDepIds.has(mod.modId)"
                                        class="dep-icon"
                                        width="12"
                                        height="12"
                                        viewBox="0 0 24 24"
                                        fill="none"
                                        stroke="currentColor"
                                        stroke-width="2"
                                        title="This mod is a dependency of the selected mod"
                                    >
                                        <path d="M10 13a5 5 0 0 0 7.07 0l2.83-2.83a5 5 0 0 0-7.07-7.07L11.5 4.5" />
                                        <path d="M14 11a5 5 0 0 0-7.07 0L4.1 13.83a5 5 0 0 0 7.07 7.07L12.5 19.5" />
                                    </svg>
                                    <span class="mod-name">{{ mod.name }}</span>
                                </span>
                                <span class="id-chip">{{ mod.modId }}</span>
                            </span>
                            <span class="col-required">
                                <label class="sr-only" :for="`${rowIdPrefix}-required-${mod.modId}`"
                                    >Required: {{ mod.name || mod.modId }}</label
                                >
                                <label
                                    class="switch"
                                    :title="isRequired(mod) ? 'Required (click to make optional)' : 'Optional (click to make required)'"
                                >
                                    <input
                                        :id="`${rowIdPrefix}-required-${mod.modId}`"
                                        type="checkbox"
                                        :checked="isRequired(mod)"
                                        :disabled="props.readonly"
                                        @click.stop
                                        @change="toggleRequired(mod)"
                                    />
                                    <span class="switch-track"><span class="switch-thumb"></span></span>
                                </label>
                            </span>
                            <span class="col-version">
                                <span class="badge" :class="isLocked(mod) ? 'locked' : 'latest'">{{
                                    isLocked(mod) ? `v${mod.version}` : 'Latest'
                                }}</span>
                                <button
                                    v-if="!props.readonly"
                                    type="button"
                                    class="btn-icon btn-icon-lock"
                                    :class="{ active: isLocked(mod) }"
                                    :title="isLocked(mod) ? 'Unlock version (always use latest)' : 'Lock to current version'"
                                    @click.stop="toggleLock(mod)"
                                >
                                    <svg
                                        v-if="isLocked(mod)"
                                        width="13"
                                        height="13"
                                        viewBox="0 0 24 24"
                                        fill="none"
                                        stroke="currentColor"
                                        stroke-width="2"
                                    >
                                        <rect x="5" y="11" width="14" height="10" rx="2" />
                                        <path d="M8 11V7a4 4 0 0 1 8 0v4" />
                                    </svg>
                                    <svg
                                        v-else
                                        width="13"
                                        height="13"
                                        viewBox="0 0 24 24"
                                        fill="none"
                                        stroke="currentColor"
                                        stroke-width="2"
                                    >
                                        <rect x="5" y="11" width="14" height="10" rx="2" />
                                        <path d="M8 11V7a4 4 0 0 1 7.5-2" />
                                    </svg>
                                </button>
                            </span>
                            <span class="col-actions">
                                <!-- Mobile: the actions collapse into a menu (see the 480px media query). -->
                                <DropdownMenuRoot>
                                    <DropdownMenuTrigger
                                        class="btn-icon row-actions-menu-trigger"
                                        title="Mod actions"
                                        :data-edit-trigger="mod.modId"
                                        @click.stop
                                    >
                                        <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" stroke="none">
                                            <circle cx="5" cy="12" r="2" />
                                            <circle cx="12" cy="12" r="2" />
                                            <circle cx="19" cy="12" r="2" />
                                        </svg>
                                    </DropdownMenuTrigger>
                                    <DropdownMenuPortal>
                                        <DropdownMenuContent class="row-actions-menu" align="end" :sideOffset="4">
                                            <DropdownMenuItem class="row-actions-item" @select="openWorkshop(mod.modId)">
                                                <svg
                                                    width="13"
                                                    height="13"
                                                    viewBox="0 0 24 24"
                                                    fill="none"
                                                    stroke="currentColor"
                                                    stroke-width="2"
                                                >
                                                    <circle cx="11" cy="11" r="7" />
                                                    <path d="M21 21l-4.3-4.3" />
                                                </svg>
                                                Open in workshop
                                            </DropdownMenuItem>
                                            <DropdownMenuItem asChild>
                                                <a
                                                    class="row-actions-item"
                                                    :href="reforgerWorkshopUrl(mod.modId)"
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                >
                                                    <svg
                                                        width="13"
                                                        height="13"
                                                        viewBox="0 0 24 24"
                                                        fill="none"
                                                        stroke="currentColor"
                                                        stroke-width="2"
                                                    >
                                                        <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
                                                        <path d="M15 3h6v6M10 14L21 3" />
                                                    </svg>
                                                    Open on Reforger Workshop
                                                </a>
                                            </DropdownMenuItem>
                                            <DropdownMenuItem
                                                v-if="!props.readonly"
                                                class="row-actions-item"
                                                @select="editingModId = mod.modId"
                                            >
                                                <svg
                                                    width="13"
                                                    height="13"
                                                    viewBox="0 0 24 24"
                                                    fill="none"
                                                    stroke="currentColor"
                                                    stroke-width="2"
                                                >
                                                    <path d="M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
                                                </svg>
                                                Edit mod
                                            </DropdownMenuItem>
                                            <DropdownMenuItem
                                                v-if="!props.readonly"
                                                class="row-actions-item row-actions-item-danger"
                                                @select="removeMod(mod.modId)"
                                            >
                                                <svg
                                                    width="13"
                                                    height="13"
                                                    viewBox="0 0 24 24"
                                                    fill="none"
                                                    stroke="currentColor"
                                                    stroke-width="2"
                                                >
                                                    <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" />
                                                </svg>
                                                Remove mod
                                            </DropdownMenuItem>
                                        </DropdownMenuContent>
                                    </DropdownMenuPortal>
                                </DropdownMenuRoot>

                                <button
                                    type="button"
                                    class="btn-icon row-action-inline"
                                    title="Open in workshop"
                                    @click.stop="openWorkshop(mod.modId)"
                                >
                                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                        <circle cx="11" cy="11" r="7" />
                                        <path d="M21 21l-4.3-4.3" />
                                    </svg>
                                </button>
                                <a
                                    class="btn-icon row-action-inline"
                                    :href="reforgerWorkshopUrl(mod.modId)"
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    title="Open on the Reforger Workshop (new tab)"
                                    @click.stop
                                >
                                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                        <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
                                        <path d="M15 3h6v6M10 14L21 3" />
                                    </svg>
                                </a>
                                <button
                                    v-if="!props.readonly"
                                    type="button"
                                    class="btn-icon row-action-inline"
                                    title="Edit mod"
                                    :data-edit-trigger="mod.modId"
                                    @click.stop="editingModId = mod.modId"
                                >
                                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                        <path d="M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
                                    </svg>
                                </button>
                                <button
                                    v-if="!props.readonly"
                                    type="button"
                                    class="btn-icon btn-icon-danger row-action-inline"
                                    title="Remove mod"
                                    @click.stop="removeMod(mod.modId)"
                                >
                                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                        <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" />
                                    </svg>
                                </button>
                            </span>
                        </div>
                    </template>

                    <!-- Mods the server loads anyway, because a listed mod depends on them. -->
                    <template v-if="filteredImplicitMods.length > 0">
                        <div class="mods-list-group-head">
                            <span class="mods-list-group-title">Loaded as dependencies · {{ filteredImplicitMods.length }}</span>
                            <span class="mods-list-group-desc"
                                >The server loads these because listed mods depend on them.{{
                                    props.readonly ? '' : ' Add one to the list to lock its version.'
                                }}</span
                            >
                        </div>
                        <div
                            v-for="dep in filteredImplicitMods"
                            :key="`implicit-${dep.modId}`"
                            class="mods-list-row is-implicit"
                            :class="{ 'is-dependency': highlightedDepIds.has(dep.modId) }"
                            :title="dep.modId"
                        >
                            <span class="col-check"></span>
                            <span class="col-name">
                                <span class="mod-name-line">
                                    <svg
                                        v-if="highlightedDepIds.has(dep.modId)"
                                        class="dep-icon"
                                        width="12"
                                        height="12"
                                        viewBox="0 0 24 24"
                                        fill="none"
                                        stroke="currentColor"
                                        stroke-width="2"
                                    >
                                        <path d="M10 13a5 5 0 0 0 7.07 0l2.83-2.83a5 5 0 0 0-7.07-7.07L11.5 4.5" />
                                        <path d="M14 11a5 5 0 0 0-7.07 0L4.1 13.83a5 5 0 0 0 7.07 7.07L12.5 19.5" />
                                    </svg>
                                    <span class="mod-name">{{ dep.name }}</span>
                                </span>
                                <span class="implicit-via">Needed by {{ requiredByText(dep) }}</span>
                                <span class="id-chip">{{ dep.modId }}</span>
                            </span>
                            <span class="col-required"></span>
                            <span class="col-version">
                                <span class="badge auto" title="Loaded automatically as a dependency">Auto</span>
                            </span>
                            <span class="col-actions">
                                <!-- Mobile: the actions collapse into a menu (see the 480px media query). -->
                                <DropdownMenuRoot>
                                    <DropdownMenuTrigger class="btn-icon row-actions-menu-trigger" title="Mod actions">
                                        <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" stroke="none">
                                            <circle cx="5" cy="12" r="2" />
                                            <circle cx="12" cy="12" r="2" />
                                            <circle cx="19" cy="12" r="2" />
                                        </svg>
                                    </DropdownMenuTrigger>
                                    <DropdownMenuPortal>
                                        <DropdownMenuContent class="row-actions-menu" align="end" :sideOffset="4">
                                            <DropdownMenuItem
                                                v-if="!props.readonly"
                                                class="row-actions-item"
                                                @select="addImplicitMod(dep)"
                                            >
                                                <svg
                                                    width="13"
                                                    height="13"
                                                    viewBox="0 0 24 24"
                                                    fill="none"
                                                    stroke="currentColor"
                                                    stroke-width="2"
                                                >
                                                    <path d="M12 5v14M5 12h14" />
                                                </svg>
                                                Add to mod list
                                            </DropdownMenuItem>
                                            <DropdownMenuItem class="row-actions-item" @select="openWorkshop(dep.modId)">
                                                <svg
                                                    width="13"
                                                    height="13"
                                                    viewBox="0 0 24 24"
                                                    fill="none"
                                                    stroke="currentColor"
                                                    stroke-width="2"
                                                >
                                                    <circle cx="11" cy="11" r="7" />
                                                    <path d="M21 21l-4.3-4.3" />
                                                </svg>
                                                Open in workshop
                                            </DropdownMenuItem>
                                            <DropdownMenuItem asChild>
                                                <a
                                                    class="row-actions-item"
                                                    :href="reforgerWorkshopUrl(dep.modId)"
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                >
                                                    <svg
                                                        width="13"
                                                        height="13"
                                                        viewBox="0 0 24 24"
                                                        fill="none"
                                                        stroke="currentColor"
                                                        stroke-width="2"
                                                    >
                                                        <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
                                                        <path d="M15 3h6v6M10 14L21 3" />
                                                    </svg>
                                                    Open on Reforger Workshop
                                                </a>
                                            </DropdownMenuItem>
                                        </DropdownMenuContent>
                                    </DropdownMenuPortal>
                                </DropdownMenuRoot>

                                <button
                                    v-if="!props.readonly"
                                    type="button"
                                    class="btn-icon row-action-inline"
                                    title="Add to mod list"
                                    @click="addImplicitMod(dep)"
                                >
                                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                        <path d="M12 5v14M5 12h14" />
                                    </svg>
                                </button>
                                <button
                                    type="button"
                                    class="btn-icon row-action-inline"
                                    title="Open in workshop"
                                    @click="openWorkshop(dep.modId)"
                                >
                                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                        <circle cx="11" cy="11" r="7" />
                                        <path d="M21 21l-4.3-4.3" />
                                    </svg>
                                </button>
                                <a
                                    class="btn-icon row-action-inline"
                                    :href="reforgerWorkshopUrl(dep.modId)"
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    title="Open on the Reforger Workshop (new tab)"
                                >
                                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                        <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
                                        <path d="M15 3h6v6M10 14L21 3" />
                                    </svg>
                                </a>
                            </span>
                        </div>
                    </template>
                </div>

                <!-- Add mod fields -->
                <div v-if="!props.readonly" class="add-mod-fields">
                    <div class="add-mod-row">
                        <label class="add-mod-label" :for="modIdInputId">modId</label>
                        <input :id="modIdInputId" class="input" type="text" @paste="onModIdPaste" />
                    </div>
                    <div class="add-mod-row">
                        <label class="add-mod-label" :for="nameInputId">name</label>
                        <input :id="nameInputId" class="input" type="text" />
                    </div>
                    <div class="add-mod-row">
                        <label class="add-mod-label" :for="versionInputId">version <span class="optional">(optional)</span></label>
                        <input :id="versionInputId" class="input" type="text" />
                    </div>
                    <div class="add-mod-row">
                        <label class="add-mod-label" :for="requiredInputId">required <span class="optional">(optional)</span></label>
                        <input :id="requiredInputId" class="checkbox" type="checkbox" checked />
                    </div>
                </div>

                <!-- Action clusters -->
                <div v-if="!props.readonly" class="mods-actions">
                    <!-- Add / Delete -->
                    <div class="btn-group">
                        <button class="btn" type="button" @click="addMod">
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                <path d="M12 5v14M5 12h14" />
                            </svg>
                            Add mod
                        </button>
                        <button class="btn btn-danger" type="button" :disabled="checkedIds.size === 0" @click="removeChecked">
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" />
                            </svg>
                            Delete selected
                        </button>
                    </div>

                    <!-- Workshop search -->
                    <button class="btn" type="button" :class="{ 'has-panel': showWorkshopPanel }" @click="openWorkshop()">
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <circle cx="11" cy="11" r="7" />
                            <path d="M21 21l-4.3-4.3" />
                        </svg>
                        Search workshop
                    </button>

                    <!-- Import / Export modset -->
                    <div class="btn-group">
                        <button class="btn" type="button" :class="{ 'has-panel': showImportPanel }" @click="openImport">
                            <svg
                                width="13"
                                height="13"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                stroke-width="2"
                                stroke-linecap="round"
                                stroke-linejoin="round"
                            >
                                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                                <polyline points="7 10 12 15 17 10" />
                                <line x1="12" y1="15" x2="12" y2="3" />
                            </svg>
                            Import modset
                        </button>
                        <button class="btn" type="button" :class="{ 'has-panel': showExportPanel }" @click="openExport">
                            <svg
                                width="13"
                                height="13"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                stroke-width="2"
                                stroke-linecap="round"
                                stroke-linejoin="round"
                            >
                                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                                <polyline points="7 14 12 9 17 14" />
                                <line x1="12" y1="9" x2="12" y2="21" />
                            </svg>
                            Export modset
                        </button>
                    </div>
                </div>

                <!-- Import panel -->
                <div v-if="showImportPanel" class="modset-panel">
                    <div class="modset-panel-head">
                        <label class="modset-panel-title" :for="importTextId">Import modeset</label>
                        <button class="btn btn-ghost" type="button" @click="showImportPanel = false">
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                <path d="M18 6L6 18M6 6l12 12" />
                            </svg>
                        </button>
                    </div>
                    <p class="modset-panel-desc">Paste a modset JSON array (without outer brackets) from Arma Reforger.</p>
                    <textarea
                        :id="importTextId"
                        v-model="importText"
                        class="modset-textarea"
                        placeholder='{ "modId": "...", "name": "..." },'
                    />
                    <div class="modset-panel-foot">
                        <button class="btn btn-ghost" type="button" @click="showImportPanel = false">Cancel</button>
                        <button class="btn btn-primary" type="button" @click="importModset">Apply</button>
                    </div>
                </div>

                <!-- Export panel -->
                <div v-if="showExportPanel" class="modset-panel">
                    <div class="modset-panel-head">
                        <label class="modset-panel-title" :for="exportTextId">Export modeset</label>
                        <button class="btn btn-ghost" type="button" @click="showExportPanel = false">
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                <path d="M18 6L6 18M6 6l12 12" />
                            </svg>
                        </button>
                    </div>
                    <p class="modset-panel-desc">Copy this into Arma Reforger's modset field (no outer brackets).</p>
                    <textarea :id="exportTextId" class="modset-textarea" :value="exportText" readonly />
                    <div class="modset-panel-foot">
                        <button class="btn btn-primary" type="button" @click="showExportPanel = false">Done</button>
                    </div>
                </div>

                <!-- Workshop search overlay -->
                <DialogRoot v-model:open="showWorkshopPanel">
                    <DialogPortal>
                        <DialogOverlay class="workshop-dialog-overlay" />
                        <DialogContent class="workshop-dialog-content">
                            <div class="modset-panel-head">
                                <DialogTitle class="modset-panel-title">Search workshop</DialogTitle>
                                <DialogClose class="btn btn-ghost" type="button">
                                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                        <path d="M18 6L6 18M6 6l12 12" />
                                    </svg>
                                </DialogClose>
                            </div>
                            <div class="workshop-panel-body">
                                <WorkshopBrowser
                                    :selectable="!props.readonly"
                                    :missionSelectable="!props.readonly"
                                    :installedModIds="localModIds"
                                    :assetId="workshopAssetId"
                                    @detailChange="workshopAssetId = $event"
                                    @select="addFromWorkshop"
                                    @setMission="onSetMission"
                                />
                            </div>
                        </DialogContent>
                    </DialogPortal>
                </DialogRoot>
            </div>
        </Teleport>
    </div>
</template>

<style scoped>
.mods-container {
    align-items: start;
}

.mods-wrap {
    display: flex;
    flex-direction: column;
    gap: 10px;
    width: 100%;
}

.mods-list-toolbar {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 6px;
    margin-bottom: -2px;
}
.toolbar-actions {
    display: flex;
    flex-shrink: 0;
    gap: 6px;
}
.mods-list-toolbar .btn {
    padding: 4px 8px;
    font-size: 12px;
    white-space: nowrap;
}
.toolbar-right {
    display: flex;
    align-items: center;
    flex-shrink: 0;
    gap: 10px;
    margin-left: auto;
}
.dep-count {
    display: inline-flex;
    align-items: center;
    white-space: nowrap;
    gap: 4px;
    font-size: 12px;
    color: var(--amber);
}
.expand-btn {
    flex-shrink: 0;
}

/* Mods-table expand overlay */
.mods-overlay-backdrop {
    position: fixed;
    inset: 0;
    z-index: 1000;
    background-color: var(--bg-sunken);
    animation: overlayShow 150ms cubic-bezier(0.16, 1, 0.3, 1);
}
.mods-wrap-expanded {
    position: fixed;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    z-index: 1001;
    width: 96vw;
    max-width: 1100px;
    height: 92vh;
    padding: 20px;
    border-radius: var(--radius-lg);
    background-color: var(--bg);
    box-shadow:
        hsl(206 22% 7% / 35%) 0px 10px 38px -10px,
        hsl(206 22% 7% / 20%) 0px 10px 20px -15px;
    overflow-y: auto;
    animation: contentShow 150ms cubic-bezier(0.16, 1, 0.3, 1);
}
.mods-wrap-expanded .mods-list {
    flex: 1 1 auto;
    height: auto;
    min-height: 320px;
}

/* Mod list */
.mods-list {
    /* Contains the rows' absolutely positioned .sr-only labels, so they scroll and clip with the list. */
    position: relative;
    width: 100%;
    height: 240px;
    min-height: 120px;
    border: 1px solid var(--line-strong);
    border-radius: var(--radius);
    background: var(--bg);
    overflow-y: auto;
    resize: vertical;
}
/* Room for the whole edit form, including its Apply and Cancel buttons. */
.mods-list:has(.mod-edit) {
    min-height: 320px;
}

.mods-list-head,
.mods-list-row {
    display: grid;
    grid-template-columns: 24px 1fr 38px 90px 108px;
    align-items: center;
    gap: 8px;
    padding: 6px 10px;
}

/* The filter and the header stick as one block: the filter is taller inline than in the expanded overlay. */
.mods-list-sticky {
    position: sticky;
    top: 0;
    /* Explicit z-index: rows contain positioned (.switch) elements, which
       would otherwise paint over the sticky block per DOM order. */
    z-index: 2;
}
.mods-search {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 10px;
    background: var(--bg);
    border-bottom: 1px solid var(--line);
}
.mods-search-icon {
    flex-shrink: 0;
    color: var(--ink-4);
}
.mods-search-input {
    flex: 1;
    min-width: 0;
    border: none;
    background: transparent;
    color: var(--ink);
    font: inherit;
    font-size: 12.5px;
    outline: none;
}
.mods-search-input::placeholder {
    color: var(--ink-4);
}
.mods-search-clear {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    width: 18px;
    height: 18px;
    border: none;
    border-radius: var(--radius);
    background: transparent;
    color: var(--ink-4);
    cursor: pointer;
}
.mods-search-clear:hover {
    background: var(--bg-soft);
    color: var(--ink);
}
.mods-search-count {
    flex-shrink: 0;
    font-size: 11px;
    font-family: 'Geist Mono', ui-monospace, monospace;
    color: var(--ink-4);
}

.mods-list-head {
    font-family: 'Geist Mono', ui-monospace, monospace;
    font-size: 11px;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--ink-4);
    background: var(--bg-soft);
    border-bottom: 1px solid var(--line);
}

.mods-list-row {
    font-size: 12.5px;
    color: var(--ink);
    border-bottom: 1px solid var(--line);
    cursor: pointer;
}
.mods-list-row:last-child {
    border-bottom: none;
}
.mods-list-row:hover {
    background: var(--bg-soft);
}
.mods-list-row.is-dependency {
    background: color-mix(in oklab, var(--amber), transparent 88%);
}

/* Mods loaded only as dependencies: tinted, and not selectable like the listed mods. */
.mods-list-group-head {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 8px 10px 6px;
    background: var(--indigo-soft);
    border-top: 1px solid var(--line-strong);
    border-bottom: 1px solid var(--line);
}
.mods-list-group-title {
    font-family: 'Geist Mono', ui-monospace, monospace;
    font-size: 11px;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--indigo);
}
.mods-list-group-desc {
    font-size: 12px;
    color: var(--ink-3);
}
.mods-list-row.is-implicit {
    color: var(--ink-2);
    background: color-mix(in oklab, var(--indigo-soft), var(--bg) 50%);
    cursor: default;
}
.mods-list-row.is-implicit:hover {
    background: var(--indigo-soft);
}
.mods-list-row.is-implicit.is-dependency {
    background: color-mix(in oklab, var(--amber), transparent 88%);
}
.implicit-via {
    flex: 1 1 100%;
    min-width: 0;
    font-size: 11.5px;
    color: var(--ink-3);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.badge.auto {
    color: var(--indigo);
    background: color-mix(in oklab, var(--indigo), transparent 88%);
}
.deps-status {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    white-space: nowrap;
    font-size: 12px;
    color: var(--ink-3);
}

.mods-list-empty {
    padding: 20px;
    text-align: center;
    font-size: 12.5px;
    color: var(--ink-4);
}

.col-check,
.col-actions {
    display: flex;
    justify-content: center;
}
.col-actions {
    justify-content: flex-end;
    gap: 4px;
    margin-left: -4px;
}
/* Compound selector so it beats .btn-icon's display, which is declared later. */
.btn-icon.row-actions-menu-trigger {
    display: none;
}
.row-actions-item {
    display: flex;
    align-items: center;
    gap: 8px;
    border-radius: var(--radius);
    color: var(--ink);
    font-size: 13px;
    padding: 9px 10px;
    text-decoration: none;
    cursor: pointer;
    outline: none;
    user-select: none;
}
.row-actions-item svg {
    flex-shrink: 0;
    color: var(--ink-3);
}
.row-actions-item[data-highlighted] {
    background: var(--bg-soft);
}
.row-actions-item-danger,
.row-actions-item-danger svg {
    color: var(--red);
}
.row-actions-item-danger[data-highlighted] {
    background: var(--red-soft);
}
.col-name {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    align-content: center;
    gap: 2px 8px;
    min-width: 0;
}
/* Name and id always stack on their own line (not just on narrow screens) so
   the id-chip never has to fight the name for horizontal space and overflow
   into neighbouring columns. */
.mod-name-line {
    display: flex;
    align-items: flex-start;
    gap: 4px;
    flex: 1 1 100%;
    min-width: 0;
}
.mod-name {
    min-width: 0;
    white-space: normal;
    word-break: break-word;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
}
.dep-icon {
    flex-shrink: 0;
    margin-top: 2px;
    color: var(--amber);
}
.col-name :deep(.id-chip) {
    flex: 1 1 100%;
    min-width: 0;
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.col-required {
    display: flex;
    justify-content: center;
}
.col-version {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
}
.col-version .badge {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.badge.locked {
    color: var(--amber);
    background: color-mix(in oklab, var(--amber), transparent 85%);
}
.badge.latest {
    color: var(--ink-3);
    background: var(--bg-soft);
}

.btn-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    flex: none;
    border: 1px solid transparent;
    border-radius: var(--radius);
    background: transparent;
    color: var(--ink-3);
    cursor: pointer;
}
.btn-icon:hover {
    background: var(--bg-soft);
    color: var(--ink);
}
.btn-icon.active {
    color: var(--amber);
}
.btn-icon-danger:hover {
    color: var(--red);
    background: color-mix(in oklab, var(--red), transparent 90%);
}
.btn-icon-lock:hover {
    color: var(--amber);
    background: color-mix(in oklab, var(--amber), transparent 90%);
}

/* Toggle switch (used for row select + required) */
.switch {
    position: relative;
    display: inline-flex;
    align-items: center;
    width: 30px;
    height: 17px;
    flex-shrink: 0;
    cursor: pointer;
}
.switch input {
    position: absolute;
    inset: 0;
    margin: 0;
    opacity: 0;
    cursor: pointer;
}
.switch-track {
    position: absolute;
    inset: 0;
    border-radius: 999px;
    background: var(--line-strong);
    transition: background 120ms ease;
}
.switch-thumb {
    position: absolute;
    top: 2px;
    left: 2px;
    width: 13px;
    height: 13px;
    border-radius: 50%;
    background: var(--bg);
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.25);
    transition: transform 120ms ease;
}
.switch:hover .switch-track {
    background: var(--ink-3);
}
.switch input:checked + .switch-track {
    background: var(--ink);
}
.switch input:checked + .switch-track .switch-thumb {
    transform: translateX(13px);
}
.switch input:disabled {
    cursor: not-allowed;
}
.switch input:disabled + .switch-track {
    opacity: 0.45;
}

/* Add-mod fields */
.add-mod-fields {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 12px;
    border: 1px solid var(--line);
    border-radius: var(--radius);
    background: var(--bg-soft);
}
.add-mod-row {
    display: grid;
    grid-template-columns: 160px 1fr;
    gap: 12px;
    align-items: center;
}
.add-mod-label {
    font-family: 'Geist Mono', ui-monospace, monospace;
    font-size: 12px;
    color: var(--ink-2);
}
.optional {
    color: var(--ink-4);
    font-size: 11px;
}

/* Action row */
.mods-actions {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
}

.btn.has-panel {
    color: var(--indigo);
    border-color: color-mix(in oklab, var(--indigo), transparent 60%);
    background: var(--indigo-soft);
}

/* Modset panel */
.modset-panel {
    border: 1px solid var(--line);
    border-radius: var(--radius-lg);
    background: var(--bg);
    overflow: hidden;
}
.modset-panel-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 12px 16px;
    border-bottom: 1px solid var(--line);
    background: var(--bg-soft);
}
.modset-panel-title {
    font-size: 13px;
    font-weight: 600;
    color: var(--ink);
}
.modset-panel-desc {
    margin: 12px 16px 8px;
    font-size: 12.5px;
    color: var(--ink-3);
}
.modset-textarea {
    display: block;
    width: 100%;
    min-height: 140px;
    border: none;
    border-top: 1px solid var(--line);
    border-bottom: 1px solid var(--line);
    background: var(--bg-sunken);
    color: var(--ink);
    font: inherit;
    font-size: 12px;
    font-family: 'Geist Mono', ui-monospace, monospace;
    padding: 12px 16px;
    resize: vertical;
    outline: none;
}
.modset-panel-foot {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    padding: 12px 16px;
}

/* Workshop search overlay */
.workshop-dialog-overlay {
    position: fixed;
    inset: 0;
    z-index: 1000;
    background-color: var(--bg-sunken);
    animation: overlayShow 150ms cubic-bezier(0.16, 1, 0.3, 1);
}
.workshop-dialog-content {
    position: fixed;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    z-index: 1001;
    display: flex;
    flex-direction: column;
    width: 96vw;
    height: 92vh;
    border-radius: var(--radius-lg);
    background-color: var(--bg);
    box-shadow:
        hsl(206 22% 7% / 35%) 0px 10px 38px -10px,
        hsl(206 22% 7% / 20%) 0px 10px 20px -15px;
    overflow: hidden;
    animation: contentShow 150ms cubic-bezier(0.16, 1, 0.3, 1);
}
.workshop-dialog-content:focus {
    outline: none;
}
.workshop-panel-body {
    flex: 1;
    padding: 16px;
    overflow-y: auto;
}

@keyframes overlayShow {
    from {
        opacity: 0;
    }
    to {
        opacity: 1;
    }
}
@keyframes contentShow {
    from {
        opacity: 0;
        transform: translate(-50%, -48%) scale(0.96);
    }
    to {
        opacity: 1;
        transform: translate(-50%, -50%) scale(1);
    }
}

@media (max-width: 480px) {
    .mods-list-head,
    .mods-list-row {
        /* Row actions collapse into a single "⋯" menu button. */
        grid-template-columns: 20px 1fr 38px 92px 24px;
    }
    /* Too narrow for three action icons side by side: show the menu instead. */
    .btn-icon.row-action-inline {
        display: none;
    }
    .btn-icon.row-actions-menu-trigger {
        display: inline-flex;
    }
    .add-mod-row {
        grid-template-columns: 1fr;
        gap: 4px;
    }
    .mods-actions {
        flex-wrap: wrap;
    }
}
</style>

<style>
/* Unscoped on purpose: reka-ui wraps DropdownMenuContent in a popper wrapper
   that takes the scope attribute, so a scoped rule never matches the element
   that actually receives this class. Portalled to <body>, so it must also sit
   above the expanded mods overlay (z-index 1001). */
.row-actions-menu {
    z-index: 1100;
    display: flex;
    flex-direction: column;
    min-width: 210px;
    border: 1px solid var(--line);
    border-radius: var(--radius);
    background: var(--bg);
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
    padding: 4px;
}
</style>
