import { PortConflictResponse, PortGroup, PublishedPorts, Server, ServerConfig } from '../api/model';
import { ApiError } from './fetcher';

// Mirrors arsa-backend's models/port_group.rs: a group is three consecutive ports.
export const rconPort = (group: PortGroup) => group.gamePort + 1;
export const a2sPort = (group: PortGroup) => group.gamePort + 2;

export type PortRole = 'game' | 'rcon' | 'a2s';

/** The host ports a server binds, with what each is for. */
export const PORT_ROLES: { role: PortRole; label: string; purpose: string }[] = [
    { role: 'game', label: 'Game', purpose: 'players connect here' },
    { role: 'rcon', label: 'RCON', purpose: 'remote admin console' },
    { role: 'a2s', label: 'A2S', purpose: 'server browser queries' }
];

/** The roles whose ports are published on the host. The game port always is. */
export function publishedRoles(published: PublishedPorts) {
    return PORT_ROLES.filter(r => r.role === 'game' || published[r.role]);
}

/** Whether only some of a server's ports are on the host, the others only inside its container. */
export function hasUnpublishedPorts(published: PublishedPorts): boolean {
    return !published.rcon || !published.a2s;
}

export function groupPortOf(group: PortGroup, role: PortRole): number {
    switch (role) {
        case 'game':
            return group.gamePort;
        case 'rcon':
            return rconPort(group);
        case 'a2s':
            return a2sPort(group);
    }
}

/** e.g. "Game 2001 · A2S 2003", with only the published ports. */
export function describePorts(portOf: (role: PortRole) => number, published: PublishedPorts): string {
    return publishedRoles(published)
        .map(r => `${r.label} ${portOf(r.role)}`)
        .join(' · ');
}

export const describeConfigPorts = (config: ServerConfig, published: PublishedPorts) =>
    describePorts(role => portOf(config, role), published);

export const describeGroupPorts = (group: PortGroup, published: PublishedPorts) =>
    describePorts(role => groupPortOf(group, role), published);

/** The config's ports a server binds on the host. */
export function hostPortsOfConfig(config: ServerConfig, published: PublishedPorts): number[] {
    return publishedRoles(published).map(r => portOf(config, r.role));
}

/** The group's ports a server binds on the host. */
export function groupHostPorts(group: PortGroup, published: PublishedPorts): number[] {
    return publishedRoles(published).map(r => groupPortOf(group, r.role));
}

/** Merges ports into ranges, e.g. "2001–2003, 2005". */
export function formatPorts(ports: number[]): string {
    const ranges: [number, number][] = [];
    for (const port of [...new Set(ports)].sort((a, b) => a - b)) {
        const last = ranges[ranges.length - 1];
        if (last && port === last[1] + 1) {
            last[1] = port;
        } else {
            ranges.push([port, port]);
        }
    }
    return ranges.map(([from, to]) => (from === to ? `${from}` : `${from}–${to}`)).join(', ');
}

export function portOf(config: ServerConfig, role: PortRole): number {
    switch (role) {
        case 'game':
            return config.bindPort;
        case 'rcon':
            return config.rcon.port;
        case 'a2s':
            return config.a2s.port;
    }
}

/** What the port is used for in this config, e.g. "Game" or "RCON and A2S" when misconfigured. */
export function portRoleLabel(config: ServerConfig, port: number): string {
    return PORT_ROLES.filter(r => portOf(config, r.role) === port)
        .map(r => r.label)
        .join(' and ');
}

export const MIN_GAME_PORT = 1024;
export const MAX_GAME_PORT = 65533;

/** The group's host ports, e.g. "2001–2003", or "2001, 2003" when RCON isn't published. */
export function portRange(group: PortGroup, published: PublishedPorts): string {
    return formatPorts(groupHostPorts(group, published));
}

export function portGroupLabel(group: PortGroup, published: PublishedPorts): string {
    return `${group.name} (${portRange(group, published)})`;
}

/** Sets game, public, RCON and A2S ports of the config to the group's ports. */
export function applyPortGroup(config: ServerConfig, group: PortGroup): void {
    config.bindPort = group.gamePort;
    config.publicPort = group.gamePort;
    config.rcon.port = rconPort(group);
    config.a2s.port = a2sPort(group);
}

/** The group whose ports the config uses, or undefined for custom ports. */
export function matchingPortGroup(config: ServerConfig, groups: PortGroup[]): PortGroup | undefined {
    return groups.find(
        group => config.bindPort === group.gamePort && config.rcon.port === rconPort(group) && config.a2s.port === a2sPort(group)
    );
}

/** Servers (other than `exceptUuid`) set to this group's ports. */
export function serversInPortGroup(group: PortGroup, servers: Server[], exceptUuid?: string): Server[] {
    return servers.filter(server => server.uuid !== exceptUuid && matchingPortGroup(server.config, [group])?.id === group.id);
}

/** The first group no server is set to, so a new server doesn't share ports with an existing one. */
export function firstUnassignedPortGroup(groups: PortGroup[], servers: Server[]): PortGroup | undefined {
    return groups.find(group => serversInPortGroup(group, servers).length === 0);
}

/**
 * The group a new or cloned server should get: one no server uses yet. When all are taken, keep its
 * ports, unless only port groups are allowed and they don't match a group; then take the first group.
 */
export function portGroupForNewServer(
    config: ServerConfig,
    groups: PortGroup[],
    servers: Server[],
    portGroupsOnly: boolean
): PortGroup | undefined {
    const unassigned = firstUnassignedPortGroup(groups, servers);
    if (unassigned || !portGroupsOnly || matchingPortGroup(config, groups)) {
        return unassigned;
    }
    return groups[0];
}

/**
 * The groups' host ports merged into ranges for firewall rules, e.g. "2001–2009, 3001–3003".
 * Unpublished ports need no rule.
 */
export function firewallRanges(groups: PortGroup[], published: PublishedPorts): string {
    return formatPorts(groups.flatMap(group => groupHostPorts(group, published)));
}

/**
 * The next game port after the highest group, or 2001 (the ARS default) when there are none.
 * When that would pass the highest allowed port, the lowest port that overlaps no group.
 */
export function nextGamePort(groups: PortGroup[]): number {
    if (groups.length === 0) {
        return 2001;
    }
    const next = Math.max(...groups.map(a2sPort)) + 1;
    if (next <= MAX_GAME_PORT) {
        return next;
    }
    for (let port = MIN_GAME_PORT; port <= MAX_GAME_PORT; port++) {
        if (groups.every(group => Math.abs(group.gamePort - port) >= 3)) {
            return port;
        }
    }
    return MIN_GAME_PORT;
}

/** The conflict details when starting a server failed because its ports are taken. */
export function asPortConflict(error: unknown): PortConflictResponse | null {
    if (error instanceof ApiError && error.status === 409) {
        const body = error.body as Partial<PortConflictResponse> | null;
        if (body && Array.isArray(body.freePortGroups)) {
            return body as PortConflictResponse;
        }
    }
    return null;
}
