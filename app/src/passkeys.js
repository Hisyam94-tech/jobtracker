// Passkeys (Face ID, fingerprint, Windows Hello) through Supabase Auth.
// The private key stays on the user's device; only its signature is sent.
import {escapeHtml as e, modal, showError, submitForm} from './ui.js';

const passkeysSupported = () => Boolean(window.PublicKeyCredential && navigator.credentials);
// Phones and tablets only. Computers sign in with a username and password.
export const passkeyDevice = () => passkeysSupported() && matchMedia('(pointer: coarse)').matches;

const toBytes = value => Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const toText = buffer => btoa(String.fromCharCode(...new Uint8Array(buffer))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const descriptors = list => (list || []).map(item => ({...item, id: toBytes(item.id)}));

// Older Safari and Android versions lack the native JSON helpers, hence the fallbacks.
export async function createCredential(options) {
    const publicKey = PublicKeyCredential.parseCreationOptionsFromJSON?.(options) ?? {...options,
        challenge: toBytes(options.challenge), user: {...options.user, id: toBytes(options.user.id)},
        excludeCredentials: descriptors(options.excludeCredentials)};
    const credential = await navigator.credentials.create({publicKey});
    return credential.toJSON?.() ?? serialize(credential, {
        attestationObject: toText(credential.response.attestationObject),
        transports: credential.response.getTransports?.() ?? []});
}
export async function getCredential(options) {
    const publicKey = PublicKeyCredential.parseRequestOptionsFromJSON?.(options) ?? {...options,
        challenge: toBytes(options.challenge), allowCredentials: descriptors(options.allowCredentials)};
    const credential = await navigator.credentials.get({publicKey});
    const {authenticatorData, signature, userHandle} = credential.response;
    return credential.toJSON?.() ?? serialize(credential, {authenticatorData: toText(authenticatorData),
        signature: toText(signature), ...(userHandle ? {userHandle: toText(userHandle)} : {})});
}
function serialize(credential, response) {
    return {id: credential.id, rawId: toText(credential.rawId), type: 'public-key',
        response: {clientDataJSON: toText(credential.response.clientDataJSON), ...response},
        clientExtensionResults: credential.getClientExtensionResults(),
        authenticatorAttachment: credential.authenticatorAttachment ?? undefined};
}

const MESSAGES = {
    NotAllowedError: 'The passkey request was cancelled or timed out.',
    InvalidStateError: 'This device already has a passkey for your account.',
    SecurityError: 'Passkeys do not work on this web address.',
    passkey_disabled: 'Passkeys are not turned on yet. Use your password.',
    webauthn_credential_not_found: 'That passkey is no longer registered. Use your password.',
    webauthn_challenge_expired: 'That took too long. Please try again.',
    too_many_passkeys: 'You have reached the passkey limit. Remove one first.'
};
export const passkeyMessage = error => MESSAGES[error.code] || MESSAGES[error.name] || error.message;

export function deviceName(agent = navigator.userAgent) {
    return [[/iPhone/, 'iPhone'], [/iPad/, 'iPad'], [/Android/, 'Android device'], [/Windows/, 'Windows PC'], [/Macintosh/, 'Mac']]
        .find(([pattern]) => pattern.test(agent))?.[1] || 'This device';
}
// Remembered per device and user, so the setup offer appears only once.
const offerKey = auth => 'jobtracker-passkey-offered:' + auth.session.user.id;
export function markPasskeyOffered(auth) {
    try { localStorage.setItem(offerKey(auth), '1'); } catch { /* storage blocked: offer again next time */ }
}
export function offerPasskey(auth) {
    if (!passkeyDevice() || !auth.session) return;
    try { if (localStorage.getItem(offerKey(auth))) return; } catch { return; }
    const dialog = modal('Set up Face ID?', `<p>Next time, sign in on this phone with Face ID or your fingerprint instead of typing your password.</p><form><p class="error" data-error role="alert" hidden></p><fieldset><div class="dialog-footer"><button class="secondary" type="button" data-later>Not now</button><button class="primary" type="submit">Set up</button></div></fieldset></form>`);
    dialog.classList.add('repair-dialog');
    dialog.querySelector('[data-later]').onclick = () => { markPasskeyOffered(auth); dialog.close(); };
    const form = dialog.querySelector('form');
    form.onsubmit = event => {
        event.preventDefault();
        submitForm(form, async () => {
            try { await auth.registerPasskey(deviceName()); }
            catch (error) {
                // This device already holds one, so there is nothing left to set up.
                if (error.name !== 'InvalidStateError') throw new Error(passkeyMessage(error));
            }
            markPasskeyOffered(auth);
            dialog.close();
        });
    };
}
const day = value => value ? new Date(value).toLocaleDateString('en-MY', {day: 'numeric', month: 'short', year: 'numeric'}) : '';

export function mountPasskeys(container, auth) {
    let disposed = false;
    const mobile = passkeyDevice();
    container.innerHTML = `<p class="muted small">${mobile ? 'Sign in with Face ID, fingerprint or your screen lock instead of a password.' : 'Add passkeys from a phone or tablet. You can remove them here.'}</p><p class="error" data-error role="alert" hidden></p><ul class="passkey-list" aria-label="Your passkeys"></ul>${mobile ? '<button class="secondary" type="button" data-passkey-add>Add a passkey on this device</button>' : ''}`;
    const list = container.querySelector('.passkey-list');
    const add = container.querySelector('[data-passkey-add]');
    async function refresh() {
        try {
            const items = await auth.listPasskeys();
            if (disposed) return;
            list.innerHTML = items.map(item => `<li><span><strong>${e(item.friendly_name || 'Passkey')}</strong><small>Added ${e(day(item.created_at))}${item.last_used_at ? ' &middot; Last used ' + e(day(item.last_used_at)) : ''}</small></span><button class="text-button" type="button" data-passkey-remove="${e(item.id)}">Remove</button></li>`).join('') || '<li class="muted">No passkeys yet.</li>';
        } catch (error) {
            if (disposed) return;
            list.innerHTML = '';
            showError(container, passkeyMessage(error));
        }
    }
    function confirmRemove(id) {
        const dialog = modal('Remove passkey', `<p>This device or another will no longer be able to sign in with this passkey. Your password still works.</p><form><p class="error" data-error role="alert" hidden></p><fieldset><div class="dialog-footer"><button class="secondary" type="button" data-cancel>Cancel</button><button class="danger" type="submit">Remove passkey</button></div></fieldset></form>`);
        dialog.classList.add('repair-dialog');
        dialog.querySelector('[data-cancel]').onclick = () => dialog.close();
        const form = dialog.querySelector('form');
        form.onsubmit = event => {
            event.preventDefault();
            submitForm(form, async () => {
                await auth.removePasskey(id);
                dialog.close();
                if (!disposed) await refresh();
            });
        };
    }
    container.onclick = async event => {
        const remove = event.target.closest('[data-passkey-remove]');
        if (remove) return confirmRemove(remove.dataset.passkeyRemove);
        if (!event.target.closest('[data-passkey-add]')) return;
        add.disabled = true;
        showError(container, '');
        try {
            await auth.registerPasskey(deviceName());
            markPasskeyOffered(auth);
            if (!disposed) await refresh();
        } catch (error) {
            if (!disposed) showError(container, passkeyMessage(error));
        } finally { add.disabled = false; }
    };
    refresh();
    return () => { disposed = true; container.onclick = null; };
}
