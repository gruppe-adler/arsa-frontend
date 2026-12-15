import Ajv, { ErrorObject } from 'ajv';
import ajvFormats from 'ajv-formats';
import ajvKeywords from 'ajv-keywords';
import { arsConfigSchema } from './json-schema';
import { useToast } from '../composables/useToast';

// No `useDefaults`: checking a config before it's saved must not change it.
const ajv = new Ajv({ allErrors: true });
ajvFormats(ajv);
ajvKeywords(ajv);
const validate = ajv.compile(arsConfigSchema);

// Ajv words failed patterns and choices of schemas in terms of the schema, e.g. `must match
// exactly one schema in oneOf`. These fields get a message that says what to enter instead.
const FIELD_MESSAGES: [RegExp, string][] = [
    [/^publicAddress$/, 'must be an IPv4 address or empty'],
    [/^rcon\.password$/, 'must be empty or have at least 3 characters and no spaces'],
    [/^game\.passwordAdmin$/, 'must not contain spaces'],
    [/^game\.admins\[\d+\]$/, 'must be an identity ID (8-4-4-4-12 hex, lowercase) or a Steam ID (17 digits)'],
    [/^game\.scenarioId$/, 'must look like {59AD59368755F41A}Missions/21_GM_Eden.conf'],
    [/^game\.gameProperties\.serverMinGrassDistance$/, 'must be 0 or between 50 and 150'],
    [/^game\.mods\[\d+\]\.modId$/, 'must be 16 characters of 0-9 and A-F'],
    [/^game\.mods\[\d+\]\.version$/, 'must look like 1.2.3']
];

/** `/game/admins/0` as `game.admins[0]`, the way the backend names fields too. */
function fieldName(error: ErrorObject): string {
    const segments = error.instancePath.split('/').slice(1);
    if (error.keyword === 'required') {
        segments.push(String(error.params.missingProperty));
    }
    return segments.reduce((name, segment) => {
        if (/^\d+$/.test(segment)) return `${name}[${segment}]`;
        return name ? `${name}.${segment}` : segment;
    }, '');
}

/** One message per field, each starting with the field's name. */
export function describeConfigErrors(errors: ErrorObject[] | null | undefined): string[] {
    const messages = new Map<string, string>();
    for (const error of errors ?? []) {
        const field = fieldName(error) || 'config';
        if (messages.has(field)) continue;
        const known = FIELD_MESSAGES.find(([pattern]) => pattern.test(field))?.[1];
        messages.set(field, error.keyword === 'required' ? 'is missing' : (known ?? error.message ?? 'is invalid'));
    }
    return [...messages].map(([field, message]) => `${field} ${message}`);
}

/** Everything that's wrong with a server config. Empty if the backend will accept it. */
export function configProblems(config: unknown): string[] {
    return validate(config) ? [] : describeConfigErrors(validate.errors);
}

/** Thrown instead of sending a config the backend would reject. */
export class InvalidConfigError extends Error {
    constructor(readonly problems: string[]) {
        super(`Invalid server config: ${problems.join('; ')}`);
        this.name = 'InvalidConfigError';
    }
}

const SHOWN_PROBLEMS = 3;

/** Shows what's wrong with a config and throws, so it isn't sent. Does nothing for a valid one. */
export function assertValidConfig(config: unknown): void {
    const problems = configProblems(config);
    if (problems.length === 0) return;

    console.error('Invalid server config:', problems);
    const more = problems.length - SHOWN_PROBLEMS;
    const description = problems.slice(0, SHOWN_PROBLEMS).join('; ') + (more > 0 ? `; and ${more} more` : '');
    useToast().toast.error(`Can't save: ${problems.length} problem${problems.length > 1 ? 's' : ''} in the config`, description);
    throw new InvalidConfigError(problems);
}
