import { ServerConfig } from '../api/model';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
// Largest multiple of the alphabet size that fits in a byte: bytes above it are skipped,
// so every character is equally likely.
const LIMIT = 256 - (256 % ALPHABET.length);

/** A random password of letters and digits: no spaces, nothing a config or RCON client could trip over. */
export function generatePassword(length = 24): string {
    let password = '';
    const bytes = new Uint8Array(length * 2);
    while (password.length < length) {
        crypto.getRandomValues(bytes);
        for (const byte of bytes) {
            if (byte < LIMIT && password.length < length) password += ALPHABET[byte % ALPHABET.length];
        }
    }
    return password;
}

/**
 * Gives a new server its own RCON password. Defaults never carry it. The join and admin passwords
 * come from the defaults, they are meant to be the same on every server.
 */
export function randomizePasswords(config: ServerConfig): void {
    config.rcon.password = generatePassword();
}
