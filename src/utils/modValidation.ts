import Ajv from 'ajv';
import ajvKeywords from 'ajv-keywords';
import { arsModSchema } from './json-schema';
import { Mod } from '../api/model';

const ajv = new Ajv({ allErrors: true });
ajvKeywords(ajv);
const validateMod = ajv.compile(arsModSchema);

export type ModTextField = 'modId' | 'name' | 'version';

const MESSAGES: Record<ModTextField, string> = {
    modId: 'The modId has 16 characters: 0-9 and A-F.',
    name: 'Enter a name.',
    version: 'A version looks like 1.2.3. Leave it empty to use the latest.'
};

/** What's wrong with the text fields of a mod, by field. Empty if they are all valid. */
export function modFieldErrors(mod: Mod): Partial<Record<ModTextField, string>> {
    const errors: Partial<Record<ModTextField, string>> = {};
    if (validateMod(mod)) return errors;
    for (const error of validateMod.errors ?? []) {
        const field = error.instancePath.slice(1);
        if (field in MESSAGES) errors[field as ModTextField] = MESSAGES[field as ModTextField];
    }
    return errors;
}
